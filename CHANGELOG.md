# 0.1.2 · Local Chromium candidate

The workspace saves each restore selection on this device. Reopening a saved session brings back the checked pages, including an empty selection. For an older session or a newly imported backup, choose the pages to open. Both languages explain this in the workspace. A new window snapshot starts with every saved page selected.

Deleting a session clears its selection. Importing the same backup into an existing session keeps its current selection. Restore preserves duplicate occurrences and pin state and can resume after a tab creation fails. The restore planner waits briefly for missing addresses and asks you to retry if a loading tab remains unidentified. [Chrome and Edge results](evidence/selection-native.json) [Candidate evidence](evidence/selection-offline.json)

## 0.1.1 · Separate GitHub candidate

The manual Chromium package displays KhietLabs TabManager in the extension manager, toolbar and workspace. Session format, runtime scripts and permissions match 0.1.0. Chrome and Edge both lost the pending subset during the upgrade. The release remains on hold. [Native results](evidence/upgrade.json)

## 0.1.0 · Desktop candidate

Initial Chromium implementation includes cross-window search and focus, exact URL duplicate review, native grouping, named local snapshots, selective restore with occurrence counting, and bounded JSON import/export. The UI supports English and Vietnamese. Saved records survive a page reload. Native tests cover Chrome and Edge.

## 0.1.3 · Chromium candidate

New bilingual KhietLabs workspace. Probe the worker before editing and use the same locked storage directly if the worker cannot answer. Verify uncertain acknowledgements without replaying edits. Older sessions require explicit selection. Actual 0.1.2 subsets survive the upgrade. No permission expansion.

## 0.1.4 · Local candidate
Increase language selector contrast in light mode and respect system colors. Existing restores, browser permissions and session data format stay unchanged.

The previous 0.1.3 build was released on GitHub on 2026-12-13. Its hash and download remain unchanged.
