// A legacy worker may not answer after a same-ID upgrade. Probe without
// mutating state. Choose exactly one writer before the user can edit.
export async function workerReady(api, delay = 600) {
  let timer;
  try {
    return (
      (
        await Promise.race([
          api.runtime.sendMessage({ type: "selectionReady" }),
          new Promise((resolve) => {
            timer = setTimeout(resolve, delay);
          }),
        ])
      )?.ready === true
    );
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function saveChoice(api, change, count, delay = 900, localStore) {
  if (localStore) {
    await localStore.choose(
      change.id,
      change.token,
      change.index,
      change.checked,
    );
    return { saved: true };
  }
  let timer;
  const expired = Symbol();
  try {
    const response = await Promise.race([
      api.runtime.sendMessage(change),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(expired), delay);
      }),
    ]);
    if (response !== expired) return response;
    const { restoreChoices } = await api.storage.local.get("restoreChoices");
    const saved = restoreChoices?.[change.id];
    if (saved?.token !== change.token) return { error: "changedSelection" };
    const indices = saved.indices;
    if (!Array.isArray(indices)) return { error: "selectionFailed" };
    const matches =
      change.index === null
        ? change.checked
          ? indices.length === count && indices.every((value, i) => value === i)
          : indices.length === 0
        : indices.includes(change.index) === change.checked;
    return matches ? { saved: true } : { error: "selectionFailed" };
  } finally {
    clearTimeout(timer);
  }
}
