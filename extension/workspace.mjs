import { saveChoice, workerReady } from "./save-choice.mjs";
let localWriter;
import {
  decodeBackup,
  domainGroups,
  encodeBackup,
  duplicateExtraIds, eligibleTabs, formatMarkdown,
  filterTabs,
  groupColor,
  hibernatableTabIds,
  LIMIT,
  snapshot,
} from "./model.mjs";
import { labels as baseLabels } from "./strings.mjs";
import {
  SelectionStore,
  selectionLabels,
  restoreSelection,
} from "./selection.mjs";
const labels = { ...baseLabels, ...selectionLabels };
const $ = (id) => document.getElementById(id);
const node = (tag, text) => {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  return n;
};
let lang = navigator.language.startsWith("vi") ? "vi" : "en",
  currentWindow,
  all = [],
  saved = [],
  choices = {},
  epoch = 0;
const selected = new Set();
const t = (k) => labels[k][lang === "vi" ? 1 : 0];
const message = (s) => {
  $("status").textContent = s;
};
const report = (e) =>
  message(t(Object.hasOwn(labels, e.message) ? e.message : "failed"));
const act =
  (fn) =>
  (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch(report);
const local = chrome.storage.local;
const store = new SelectionStore(local, navigator.locks);
const views = new Map();
const pending = new Map();
async function refreshSaved() {
  const state = await store.read();
  const rebuild =
    state.sessions.length !== saved.length ||
    state.sessions.some(
      (s, i) =>
        s.id !== saved[i]?.id ||
        state.choices[s.id].token !== choices[s.id]?.token,
    );
  saved = state.sessions;
  choices = state.choices;
  if (rebuild) paintSaved();
  else for (const update of views.values()) update();
}
function updateKpis() {
  if ($("valOpen")) $("valOpen").textContent = String(all.length);
  if ($("valSleeping")) {
    const sc = all.filter((t) => t.discarded).length;
    $("valSleeping").textContent = sc ? `${sc} (~${sc * 55} MB)` : "0";
  }
  if ($("valPinned")) $("valPinned").textContent = String(all.filter((t) => t.pinned).length);
  if ($("valDup")) $("valDup").textContent = String(duplicateExtraIds(all).length);
  if ($("valSessions")) $("valSessions").textContent = String(saved.length);
}
function paintTabs() {
  updateKpis();
  const frag = document.createDocumentFragment(),
    list = filterTabs(all, $("search").value, $("duplicates").checked);
  const visible = new Set(list.map((tab) => tab.id));
  for (const id of selected) if (!visible.has(id)) selected.delete(id);
  if (!list.length) frag.append(node("li", t("empty")));
  for (const tab of list) {
    const row = node("li");
    row.className = "tab";
    const box = node("input");
    box.type = "checkbox";
    box.checked = selected.has(tab.id);
    box.setAttribute("aria-label", t("select") + " " + (tab.title || tab.url));
    box.onchange = () =>
      box.checked ? selected.add(tab.id) : selected.delete(tab.id);
    const focus = node("button");
    focus.className = "focus";
    focus.dataset.tabId = tab.id;
    if (tab.pinned) {
      const pin = node("span", t("pinned"));
      pin.className = "pin-pill";
      focus.append(pin);
    }
    if (tab.discarded) {
      const sl = node("span", t("sleepingBadge"));
      sl.className = "sleep-pill";
      focus.append(sl);
    }
    try {
      const h = new URL(tab.url).hostname.replace(/^www\./, "");
      const hp = node("span", h);
      hp.className = "host-pill";
      focus.append(hp);
    } catch {}
    focus.append(tab.title || tab.url);
    focus.append(node("small", tab.url));
    focus.onclick = act(async () => {
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
    });
    row.append(box, focus);
    frag.append(row);
  }
  $("tabs").replaceChildren(frag);
}
async function refreshTabs() {
  const rev = ++epoch,
    result = await chrome.tabs.query({ windowType: "normal" });
  if (rev !== epoch) return;
  const tabs = eligibleTabs(result).map((tab) => ({
    id: tab.id,
    windowId: tab.windowId,
    title: tab.title,
    url: tab.pendingUrl || tab.url,
    pinned: Boolean(tab.pinned),
    active: Boolean(tab.active),
    audible: Boolean(tab.audible),
    discarded: Boolean(tab.discarded),
  }));
  if (
    JSON.stringify(tabs) === JSON.stringify(all) &&
    $("tabs").childElementCount
  )
    return;
  all = tabs;
  paintTabs();
}
function paintSaved() {
  updateKpis();
  views.clear();
  const previous = new Map(
    [...$("saved").querySelectorAll("details")].map((el) => [
      el.dataset.session,
      el,
    ]),
  );
  const rows = document.createDocumentFragment();
  if (!saved.length) rows.append(node("li", t("noSessions")));
  for (const s of saved) {
    const row = node("li"),
      details = node("details"),
      summary = node("summary", s.name + " (" + s.tabs.length + ")");
    const prior = previous.get(s.id);
    const { token } = choices[s.id];
    details.open = prior?.open ?? false;
    details.dataset.session = s.id;
    details.append(summary);
    const guide = node("p", t("reviewSelection"));
    details.append(guide);
    const allLabel = node("label");
    const toggle = node("input");
    toggle.type = "checkbox";
    allLabel.append(toggle, " " + t("all"));
    details.append(allLabel);
    const boxes = [];
    const restore = node("button", t("restore"));
    let restoring = false;
    function syncControls() {
      const checked = boxes.filter((box) => box.checked).length;
      toggle.checked = checked === boxes.length;
      toggle.indeterminate = checked > 0 && checked < boxes.length;
      restore.disabled = !checked || pending.has(token) || restoring;
    }
    const display = () => {
      if (!pending.has(token)) {
        const indices = choices[s.id].indices;
        const selected = new Set(indices);
        boxes.forEach((box, i) => {
          box.checked = selected.has(i);
        });
        guide.hidden = indices !== null;
      }
      syncControls();
    };
    views.set(token, display);
    async function change(index, checked) {
      pending.set(token, (pending.get(token) ?? 0) + 1);
      syncControls();
      message(t("savingSelection"));
      try {
        const response = await saveChoice(chrome, {
          type: "changeRestoreSelection",
          id: s.id,
          token,
          index,
          checked,
        }, boxes.length, 900, localWriter);
        if (!response?.saved) throw Error(response?.error ?? "selectionFailed");
        await refreshSaved();
        if (
          pending.size === 1 &&
          pending.get(token) === 1 &&
          $("status").textContent === t("savingSelection")
        )
          message(t("done"));
      } catch (e) {
        report(e.message === "changedSelection" ? e : Error("selectionFailed"));
      } finally {
        const remaining = pending.get(token) - 1;
        if (remaining) pending.set(token, remaining);
        else pending.delete(token);
        views.get(token)?.();
      }
    }
    toggle.onchange = () => {
      for (const box of boxes) box.checked = toggle.checked;
      return change(null, toggle.checked);
    };
    for (const tab of s.tabs) {
      const label = node("label"),
        box = node("input");
      box.type = "checkbox";
      const index = boxes.length;
      box.onchange = () => change(index, box.checked);
      label.className = "sessionTab";
      label.append(box, " " + (tab.title || tab.url) + " · " + tab.url);
      details.append(label);
      boxes.push(box);
    }
    display();
    restore.onclick = act(async () => {
      if (pending.has(token) || restoring) return;
      restoring = true;
      syncControls();
      try {
        const displayed = boxes.flatMap((box, i) => (box.checked ? [i] : []));
        const count = await restoreSelection(
          store,
          navigator.locks,
          chrome.tabs,
          currentWindow,
          s.id,
          token,
          displayed,
        );
        message(t("restored") + " · " + count);
      } finally {
        restoring = false;
        syncControls();
      }
    });
    const remove = node("button", t("remove"));
    remove.onclick = act(async () => {
      if (confirm(t("confirm"))) await store.remove(s.id, token);
    });
    details.append(restore, remove);
    row.append(details);
    rows.append(row);
  }
  $("saved").replaceChildren(rows);
}
function translate() {
  document.documentElement.lang = lang;
  $("lang").value = lang;
  for (const el of document.querySelectorAll("[data-i]"))
    el.textContent = t(el.dataset.i);
  const previous = $("color").value;
  $("color").replaceChildren(
    ...["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"].map((c) => {
      const o = node("option", t(c));
      o.value = c;
      return o;
    }),
  );
  $("color").value = previous || "grey";
  paintTabs();
  paintSaved();
}
$("lang").onchange = act(async () => {
  lang = $("lang").value;
  translate();
  await local.set({ lang });
});
$("search").oninput = $("duplicates").onchange = () => {
  selected.clear();
  paintTabs();
};
$("save").onsubmit = (e) => {
  e.preventDefault();
  act(async () => {
    const tabs = (await chrome.tabs.query({ windowId: currentWindow })).filter(
      (t) => t.url !== location.href,
    );
    const s = snapshot($("name").value, tabs);
    await store.merge([s], true);
    $("name").value = "";
    message(
      t("done") + " " + t("skipped") + " · " + (tabs.length - s.tabs.length),
    );
  })();
};
$("group").onsubmit = (e) => {
  e.preventDefault();
  act(async () => {
    const ids = [...selected],
      live = await Promise.all(ids.map((id) => chrome.tabs.get(id)));
    if (
      !live.length ||
      live.some(
        (tab) =>
          tab.pinned || tab.incognito || tab.windowId !== live[0].windowId,
      )
    )
      throw Error("selectSame");
    const title = $("groupName").value.trim();
    if (!title) throw Error("invalid");
    const groupId = await chrome.tabs.group({
      tabIds: ids,
      createProperties: { windowId: live[0].windowId },
    });
    await chrome.tabGroups.update(groupId, {
      title,
      color: groupColor($("color").value),
    });
    selected.clear();
    paintTabs();
    message(t("grouped"));
  })();
};
$("export").onclick = act(async () => {
  const text = encodeBackup((await store.read()).sessions),
    url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = node("a");
  a.href = url;
  a.download = "tabmanager-sessions.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
});
if ($("importBtn")) $("importBtn").onclick = () => $("file").click();
$("file").onchange = act(async () => {
  const file = $("file").files[0];
  $("file").value = "";
  if (!file) return;
  if (file.size > LIMIT) throw Error("large");
  const incoming = decodeBackup(await file.text());
  await store.merge(incoming);
  message(t("done"));
});
async function init() {
  localWriter = await workerReady(chrome) ? null : store;
  currentWindow = (await chrome.windows.getCurrent()).id;
  let timer;
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(act(refreshTabs), 90);
  };
  for (const event of [
    chrome.tabs.onCreated,
    chrome.tabs.onRemoved,
    chrome.tabs.onUpdated,
    chrome.tabs.onMoved,
    chrome.tabs.onAttached,
    chrome.tabs.onDetached,
  ])
    event.addListener(changed);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.sessions || changes.restoreChoices)
      refreshSaved().catch(report);
    if (changes.lang && changes.lang.newValue !== lang) {
      lang = changes.lang.newValue;
      translate();
    }
  });
  const { lang: storedLang } = await local.get("lang");
  if (["en", "vi"].includes(storedLang)) lang = storedLang;
  await refreshSaved();
  translate();
  await refreshTabs();
}
init().catch(report);

if ($("hibernateBtn")) {
  $("hibernateBtn").onclick = act(async () => {
    const scopeTabs = all.filter((t) => t.windowId === currentWindow && t.url !== location.href);
    const ids = hibernatableTabIds(scopeTabs);
    if (!ids.length) {
      message(t("noHibernate"));
      return;
    }
    let count = 0;
    for (const id of ids) {
      try {
        await chrome.tabs.discard(id);
        count++;
      } catch {}
    }
    await refreshTabs();
    message(`${t("hibernatedDone")}: ${count} tabs (~${count * 55} MB RAM)`);
  });
}

$("dedupBtn").onclick = act(async () => {
  const scopeTabs = all.filter((t) => t.windowId === currentWindow);
  const ids = duplicateExtraIds(scopeTabs);
  if (!ids.length) {
    message(t("noDup"));
    return;
  }
  await chrome.tabs.remove(ids);
  await refreshTabs();
  message(t("dedupDone") + " · " + ids.length);
});

$("copyMdBtn").onclick = act(async () => {
  const visible = filterTabs(all, $("search").value, $("duplicates").checked);
  const picked = selected.size ? visible.filter((t) => selected.has(t.id)) : visible;
  if (!picked.length) throw Error("empty");
  await navigator.clipboard.writeText(formatMarkdown(picked));
  message(t("copiedMd") + " · " + picked.length);
});

if ($("autoGroupBtn")) {
  $("autoGroupBtn").onclick = act(async () => {
    const scopeTabs = all.filter((t) => t.windowId === currentWindow);
    const clusters = domainGroups(scopeTabs);
    if (!clusters.length) {
      message(t("noDomainGroups"));
      return;
    }
    for (const c of clusters) {
      const gid = await chrome.tabs.group({
        tabIds: c.tabIds,
        createProperties: { windowId: currentWindow },
      });
      await chrome.tabGroups.update(gid, { title: c.title, color: c.color });
    }
    await refreshTabs();
    message(t("autoGrouped") + " · " + clusters.length);
  });
}
