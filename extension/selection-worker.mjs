import "./worker.js";
import { SelectionStore } from "./selection.mjs";

const store = new SelectionStore(chrome.storage.local, navigator.locks);
const workspace = chrome.runtime.getURL("workspace.html");

// Start the write in the background so closing the workspace after dispatch
// does not cancel a lock request owned by that document.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (
    message?.type !== "changeRestoreSelection" ||
    sender.id !== chrome.runtime.id ||
    sender.tab?.incognito ||
    sender.url?.split(/[?#]/, 1)[0] !== workspace
  )
    return;
  const { id, token, index, checked } = message;
  if (
    typeof id !== "string" ||
    typeof token !== "string" ||
    typeof checked !== "boolean" ||
    (index !== null && !Number.isInteger(index))
  ) {
    reply({ error: "changedSelection" });
    return;
  }
  store.choose(id, token, index, checked).then(
    () => reply({ saved: true }),
    (error) =>
      reply({
        error:
          error.message === "changedSelection"
            ? "changedSelection"
            : "selectionFailed",
      }),
  );
  return true;
});

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg?.type === "selectionReady" && sender.id === chrome.runtime.id &&
      sender.url === workspace && !sender.tab?.incognito) respond({ready: true});
});
