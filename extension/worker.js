chrome.action.onClicked.addListener(async (tab) => {
  if (tab.incognito) return;
  const url = chrome.runtime.getURL("workspace.html");
  const existing = (await chrome.tabs.query({ windowId: tab.windowId })).find(
    (t) => t.url === url,
  );
  if (existing) await chrome.tabs.update(existing.id, { active: true });
  else await chrome.tabs.create({ windowId: tab.windowId, url });
});
