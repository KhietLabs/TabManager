export const LIMIT = 1024 * 1024;
const colors = new Set([
  "grey",
  "blue",
  "red",
  "yellow",
  "green",
  "pink",
  "purple",
  "cyan",
  "orange",
]);
export function eligibleUrl(value) {
  if (
    typeof value !== "string" ||
    value.length > 32768 ||
    !/^https?:\/\//i.test(value) ||
    /[\\\u0000-\u0020\u007f]/.test(value)
  )
    return false;
  try {
    const parsed = new URL(value);
    return Boolean(parsed.hostname && !parsed.username && !parsed.password);
  } catch {
    return false;
  }
}
export function eligibleTabs(tabs) {
  return tabs.filter(
    (tab) => !tab.incognito && eligibleUrl(tab.pendingUrl || tab.url),
  );
}
export function filterTabs(tabs, term, duplicatesOnly) {
  const counts = new Map();
  if (duplicatesOnly) {
    for (const tab of tabs) counts.set(tab.url, (counts.get(tab.url) || 0) + 1);
  }
  const query = term.trim().toLocaleLowerCase();
  return tabs.filter(
    (tab) =>
      (!duplicatesOnly || counts.get(tab.url) > 1) &&
      (tab.title + " " + tab.url).toLocaleLowerCase().includes(query),
  );
}
export function snapshot(name, tabs) {
  const eligible = eligibleTabs(tabs);
  const result = {
    id: crypto.randomUUID(),
    name: name.trim(),
    tabs: eligible.map((t) => ({
      url: t.pendingUrl || t.url,
      title: (t.title || "").slice(0, 512),
      pinned: Boolean(t.pinned),
    })),
  };
  return validateSession(result);
}
function validateSession(value) {
  if (
    !value ||
    typeof value.name !== "string" ||
    !value.name.trim() ||
    value.name.length > 100 ||
    typeof value.id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value.id,
    ) ||
    !Array.isArray(value.tabs) ||
    !value.tabs.length ||
    value.tabs.length > 500
  )
    throw Error("invalid");
  const tabs = value.tabs.map((tab) => {
    if (
      !tab ||
      !eligibleUrl(tab.url) ||
      typeof tab.title !== "string" ||
      tab.title.length > 512 ||
      typeof tab.pinned !== "boolean"
    )
      throw Error("invalid");
    return { url: tab.url, title: tab.title, pinned: tab.pinned };
  });
  return { id: value.id, name: value.name.trim(), tabs };
}
export function decodeBackup(text) {
  if (new TextEncoder().encode(text).length > LIMIT) throw Error("large");
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error("invalid");
  }
  if (
    data?.version !== 1 ||
    !Array.isArray(data.sessions) ||
    data.sessions.length > 200
  )
    throw Error("invalid");
  const sessions = data.sessions.map(validateSession);
  if (new Set(sessions.map((s) => s.id)).size !== sessions.length)
    throw Error("invalid");
  return sessions;
}
export function encodeBackup(sessions) {
  const text = JSON.stringify({ version: 1, sessions }, null, 2);
  decodeBackup(text);
  return text;
}
export function mergeSessions(existing, imported) {
  const result = new Map(existing.map(validateSession).map((s) => [s.id, s]));
  for (const item of imported) {
    if (
      result.has(item.id) &&
      JSON.stringify(result.get(item.id).tabs) !== JSON.stringify(item.tabs)
    )
      throw Error("conflict");
    if (result.has(item.id) && result.get(item.id).name !== item.name)
      throw Error("conflict");
    result.set(item.id, item);
  }
  const sessions = [...result.values()];
  encodeBackup(sessions);
  return sessions;
}
export function missingTabs(wanted, current) {
  const count = new Map();
  const key = (t) => JSON.stringify([t.pendingUrl || t.url, t.pinned]);
  for (const t of eligibleTabs(current))
    count.set(key(t), (count.get(key(t)) || 0) + 1);
  return wanted.filter((t) => {
    const k = key(t),
      n = count.get(k) || 0;
    if (n) {
      count.set(k, n - 1);
      return false;
    }
    return true;
  });
}
export function groupColor(value) {
  return colors.has(value) ? value : "grey";
}

export function duplicateExtraIds(tabs) {
  const groups = new Map();
  for (const tab of eligibleTabs(tabs)) {
    const u = tab.pendingUrl || tab.url;
    if (!groups.has(u)) groups.set(u, []);
    groups.get(u).push(tab);
  }
  const extras = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
    for (let i = 1; i < sorted.length; i++) {
      if (!sorted[i].pinned && sorted[i].id !== undefined) extras.push(sorted[i].id);
    }
  }
  return extras;
}

export function formatMarkdown(tabs) {
  return tabs
    .map((t) => {
      const u = t.pendingUrl || t.url;
      const rawTitle = (t.title || u || "").replace(/[\r\n]+/g, " ").trim();
      const safeTitle = rawTitle.replace(/\[/g, "\\[").replace(/\]/g, "\\]");
      return "- [" + safeTitle + "](" + u + ")";
    })
    .join("\n");
}

const palette = ["blue", "green", "cyan", "purple", "orange", "pink", "yellow", "red"];
export function domainGroups(tabs) {
  const byHost = new Map();
  for (const tab of eligibleTabs(tabs)) {
    if (tab.pinned || tab.id === undefined) continue;
    const host = new URL(tab.pendingUrl || tab.url).hostname
      .toLowerCase()
      .replace(/^www\./, "");
    if (!byHost.has(host)) byHost.set(host, []);
    byHost.get(host).push(tab.id);
  }
  const out = [];
  for (const [host, tabIds] of byHost.entries()) {
    if (tabIds.length >= 2) {
      out.push({
        title: host.slice(0, 80),
        color: palette[out.length % palette.length],
        tabIds,
      });
    }
  }
  return out;
}

export function hibernatableTabIds(tabs) {
  return eligibleTabs(tabs)
    .filter(
      (t) =>
        t.id !== undefined &&
        !t.active &&
        !t.pinned &&
        !t.audible &&
        !t.discarded,
    )
    .map((t) => t.id);
}
