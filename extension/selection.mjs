import { eligibleTabs, mergeSessions, missingTabs } from "./model.mjs";

export const selectionLabels = {
  loadingTabs: [
    "Some tabs are still loading. Wait for their addresses and try again.",
    "Một số thẻ đang tải. Hãy chờ địa chỉ xuất hiện rồi thử lại.",
  ],
  backupHelp: [
    "Backups contain saved page titles and addresses. Keep the file private. Restore selections are saved on this device.",
    "Bản sao lưu chứa tiêu đề và địa chỉ trang đã lưu. Hãy giữ tệp ở nơi riêng tư. Các lựa chọn khôi phục được lưu trên thiết bị này.",
  ],
  reviewSelection: [
    "This session has no saved restore selection. Choose the pages to open.",
    "Phiên này chưa có lựa chọn khôi phục đã lưu. Hãy chọn các trang muốn mở.",
  ],
  changedSelection: [
    "This session changed. Review the selected pages and try again.",
    "Phiên đã thay đổi. Hãy kiểm tra các trang đã chọn rồi thử lại.",
  ],
  savingSelection: ["Saving selection…", "Đang lưu lựa chọn…"],
  selectionFailed: [
    "Could not save your selection. Check the boxes again before restoring.",
    "Không lưu được lựa chọn. Hãy kiểm tra lại các ô trước khi khôi phục.",
  ],
};

function validChoice(choice, count) {
  return (
    typeof choice?.token === "string" &&
    choice.token.length > 0 &&
    (choice.indices === null ||
      (Array.isArray(choice.indices) &&
        choice.indices.every(
          (n, i, a) =>
            Number.isInteger(n) &&
            n >= 0 &&
            n < count &&
            (i === 0 || n > a[i - 1]),
        )))
  );
}

const freshChoice = (indices) => ({ token: crypto.randomUUID(), indices });

// The token distinguishes two imports of the same backup across a deletion.
// Missing choices belong to legacy sessions and backups. [] is a saved choice.
export class SelectionStore {
  constructor(local, locks) {
    this.local = local;
    this.locks = locks;
  }

  transaction(edit) {
    return this.locks.request("tabmanager.sessions", async () => {
      const { sessions = [], restoreChoices = {} } = await this.local.get([
        "sessions",
        "restoreChoices",
      ]);
      const previous = restoreChoices ?? {};
      const choices = {};
      for (const session of sessions) {
        const choice = previous[session.id];
        choices[session.id] = validChoice(choice, session.tabs.length)
          ? choice
          : freshChoice(null);
      }
      const state = { sessions, choices };
      const result = edit(state);
      const changes = {};
      if (state.sessions !== sessions) changes.sessions = state.sessions;
      const ids = Object.keys(choices);
      if (
        ids.length !== Object.keys(previous).length ||
        ids.some((id) => choices[id] !== previous[id])
      )
        changes.restoreChoices = choices;
      if (Object.keys(changes).length) await this.local.set(changes);
      return result;
    });
  }

  read() {
    return this.transaction((state) => state);
  }

  merge(incoming, newSnapshot = false) {
    return this.transaction((state) => {
      state.sessions = mergeSessions(state.sessions, incoming);
      for (const s of incoming) {
        state.choices[s.id] ??= freshChoice(
          newSnapshot ? s.tabs.map((_, i) => i) : null,
        );
      }
    });
  }

  remove(id, token) {
    return this.transaction((state) => {
      requireSession(state, id, token);
      state.sessions = state.sessions.filter((s) => s.id !== id);
      delete state.choices[id];
    });
  }

  choose(id, token, index, checked) {
    return this.transaction((state) => {
      const session = requireSession(state, id, token);
      if (
        index !== null &&
        (!Number.isInteger(index) || index < 0 || index >= session.tabs.length)
      )
        throw Error("changedSelection");
      const selected = new Set(state.choices[id].indices);
      const indices = session.tabs
        .map((_, i) => i)
        .filter((i) =>
          index === null || i === index ? checked : selected.has(i),
        );
      state.choices[id] = { token, indices };
    });
  }

  wanted(id, token, displayed) {
    return this.transaction((state) => {
      const session = requireSession(state, id, token);
      const { indices } = state.choices[id];
      if (indices === null) throw Error("reviewSelection");
      if (JSON.stringify(indices) !== JSON.stringify(displayed))
        throw Error("changedSelection");
      if (!indices.length) throw Error("choose");
      return indices.map((i) => session.tabs[i]);
    });
  }
}

function requireSession({ sessions, choices }, id, token) {
  if (!choices[id] || choices[id].token !== token)
    throw Error("changedSelection");
  return sessions.find((s) => s.id === id);
}

// A live [B, A] matches the last two occurrences of a saved [A, B, A].
// Find the longest ordered match first, then reuse any remaining live
// occurrences even if the user has moved them into a different order.
function matchOccurrences(wanted, strip) {
  const key = (tab) => JSON.stringify([tab.pendingUrl || tab.url, tab.pinned]);
  const desired = wanted.map(key);
  const relevant = new Set(desired);
  const live = eligibleTabs(strip).filter((tab) => relevant.has(key(tab)));
  const keys = live.map(key);
  const lengths = Array.from(
    { length: wanted.length + 1 },
    () => new Uint16Array(live.length + 1),
  );
  for (let i = wanted.length - 1; i >= 0; i--) {
    for (let j = live.length - 1; j >= 0; j--) {
      lengths[i][j] =
        desired[i] === keys[j]
          ? 1 + lengths[i + 1][j + 1]
          : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const matches = Array(wanted.length);
  const used = new Set();
  let i = 0,
    j = 0;
  while (i < wanted.length && j < live.length) {
    if (desired[i] === keys[j]) {
      matches[i] = live[j];
      used.add(live[j]);
      i++;
      j++;
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) i++;
    else j++;
  }
  const occurrences = new Map();
  for (const tab of live.reverse()) {
    if (used.has(tab)) continue;
    const k = key(tab);
    if (!occurrences.has(k)) occurrences.set(k, []);
    occurrences.get(k).push(tab);
  }
  return desired.map((k, i) => matches[i] ?? occurrences.get(k)?.pop());
}

// Insert around existing matches without moving any tab in the window.
function restorePlan(wanted, current) {
  if (!missingTabs(wanted, current).length) return [];
  const strip = [...current].sort((a, b) => a.index - b.index);
  const matches = matchOccurrences(wanted, strip);
  const next = new Map();
  const anchors = [];
  for (let i = wanted.length - 1; i >= 0; i--) {
    const { pinned } = wanted[i];
    anchors[i] = next.get(pinned);
    if (matches[i]) next.set(pinned, matches[i]);
  }

  const create = [];
  const previous = new Map();
  for (const [i, tab] of wanted.entries()) {
    const after = strip.indexOf(previous.get(tab.pinned)) + 1;
    if (matches[i]) {
      if (strip.indexOf(matches[i]) >= after)
        previous.set(tab.pinned, matches[i]);
      continue;
    }
    let index = anchors[i] ? strip.indexOf(anchors[i]) : strip.length;
    if (tab.pinned && !anchors[i]) {
      const firstUnpinned = strip.findIndex((live) => !live.pinned);
      if (firstUnpinned >= 0) index = firstUnpinned;
    }
    index = Math.max(after, index);
    const addition = { url: tab.url, pinned: tab.pinned, index };
    create.push(addition);
    strip.splice(index, 0, addition);
    previous.set(tab.pinned, addition);
  }
  return create;
}

export function restoreSelection(
  store,
  locks,
  tabs,
  windowId,
  id,
  token,
  displayed,
) {
  return locks.request("tabmanager.restore." + windowId, async () => {
    // A navigating tab can briefly expose neither URL. Counting it as
    // missing here would create a duplicate, including a second pinned tab.
    let current = await tabs.query({ windowId });
    for (const delay of [40, 80, 160, 320, 640, null]) {
      if (
        !current.some((t) => t.status === "loading" && !t.pendingUrl && !t.url)
      )
        break;
      if (delay === null) throw Error("loadingTabs");
      await new Promise((resolve) => setTimeout(resolve, delay));
      current = await tabs.query({ windowId });
    }
    const wanted = await store.wanted(id, token, displayed);
    const missing = restorePlan(wanted, current);
    for (const tab of missing) {
      try {
        await tabs.create({
          windowId,
          active: false,
          ...tab,
        });
      } catch {
        throw Error("partial");
      }
    }
    return missing.length;
  });
}
