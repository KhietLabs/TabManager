import assert from "node:assert/strict";
import test from "node:test";
import { domainGroups, duplicateExtraIds, formatMarkdown, groupColor } from "../extension/model.mjs";

test("domainGroups clusters 2+ unpinned tabs sharing hostname", () => {
  const groups = domainGroups([
    { id: 10, url: "https://www.github.com/KhietLabs", title: "KL", pinned: false },
    { id: 11, url: "https://github.com/KhietLabs/LinkCleaner", title: "LC", pinned: false },
    { id: 12, url: "https://github.com/KhietLabs/TabManager", title: "TM", pinned: true },
    { id: 13, url: "https://docs.cloudflare.com/workers", title: "CF", pinned: false },
  ]);
  assert.deepEqual(groups, [{ title: "github.com", color: "blue", tabIds: [10, 11] }]);
});

test("duplicateExtraIds preserves pinned tab and removes unpinned duplicates", () => {
  const tabs = [
    { id: 1, url: "https://example.org/a", title: "A1", pinned: false },
    { id: 2, url: "https://example.org/a", title: "A2", pinned: true },
    { id: 3, url: "https://example.org/a", title: "A3", pinned: false },
    { id: 4, url: "https://example.org/b", title: "B1", pinned: false },
  ];
  assert.deepEqual(duplicateExtraIds(tabs), [1, 3]);
});

test("formatMarkdown escapes brackets and formats Markdown links", () => {
  const md = formatMarkdown([{ url: "https://khietlabs.github.io/", title: "[Docs] KhietLabs" }]);
  assert.equal(md, "- [\\[Docs\\] KhietLabs](https://khietlabs.github.io/)");
  assert.equal(groupColor("purple"), "purple");
});
