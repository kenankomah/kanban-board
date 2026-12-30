# Folio

A Next.js application for managing boards, columns, tasks and subtasks. Switch projects or create a board from the left sidebar. Use the desktop navigation toggle to hide the sidebar and expand the board. Select **Folio** to open the board picker at any screen size. On phones, columns stack vertically and the project summary remains available in portrait view. Select **+** beside a column to add a task there, or select **+ New column** in the header (**+ Column** on small screens) to name and save a new column. The same shortcut is available under **Board actions**. Select the pencil beside a column name to edit it, then choose **Save changes**. Columns preview three tasks by default. Select **Show more** to focus the first hidden task. **Show fewer** returns focus to the toggle. Open a task, choose a status and confirm with **Move task**. Closing a changed form asks whether to discard the draft.

To drag with the keyboard, focus a card and press Space. On phones, the columns temporarily sit side by side. Use Left and Right to change columns or Up and Down to reorder. Press Space to drop or Escape to cancel. Columns with more than 100 cards show a range picker. Choose **Show all tasks** to drag between ranges in the same column. Newly created and moved tasks reveal their destination automatically.

## Local development

Use Node 22.13 or newer and npm. Keep dependencies available locally if your project directory syncs to cloud storage.

```sh
npm ci
npm run dev
```

Open the address printed by Next.js. The first visit starts with the example boards from `src/board/data.json`. Changes persist in this browser under `kanban.workspace.v1`. Each origin has its own data. Clearing site data deletes saved changes. There is no server backup.

## Saving and recovery

Use localhost or HTTPS in a modern browser with Web Locks and Web Crypto. Tabs remember the selected board independently in session storage. Switching boards never rewrites project data. Existing saves with an embedded board selection are supported.

- Idle tabs pick up saves and repairs automatically. While a dialog or drag is active, remote changes wait until the interaction ends. If another tab repairs the workspace while you have unsaved edits, you can keep your changed boards as copies.
- Saves use an exclusive browser lock and compare the last read snapshot against the saved revision. If another tab saved first, the newer copy is preserved. Choose **Keep changed boards as copies** to add the locally edited boards alongside the latest saved version. This preserves both versions and does not replay board deletions. Alternatively download your local copy before discarding it.
- If storage is full, free space and use **Retry saving**. If data is unreadable, **Archive and repair** requires confirmation and saves the original bytes under a separate recovery key before writing the visible boards. If the archive or save fails, download your in-memory changes before leaving the tab.
- From **Board actions → Backups**, download the entire workspace or choose a local JSON file, review the count, and import as copies. With no boards, use **Backups** on the empty screen. Imports accept JSON files up to 10 MiB, validate the schema and assign fresh IDs. If a download exceeds that limit, Folio asks whether to continue. You can keep the full file, but you must reduce its size before importing it. Each imported board needs unique column names, ignoring case and surrounding whitespace. Older saves with duplicate columns still open. You can download a copy as-is, or rename duplicate columns before exporting to make the backup importable. The reader supports unversioned saves and version 1. Backups contain plain text, so keep them private.

## Structure

- `src/app` contains the server layout, route, error fallback and global defaults. Board-specific styles are scoped in `src/board/board.css`.
- `src/board/model.ts` defines the storage schema and pure board operations. Stable IDs are independent of names and positions. A task's containing column determines its status.
- `WorkspaceProvider.tsx` connects the external store after hydration. `storage.ts` handles locking and recovery, and `backup.ts` validates file formats. Forms own their drafts until submission.
- `BoardView.tsx` selects one native dialog at a time. `Columns.tsx` handles drag events. Dragging and status selection share the reducer.
- `tests/fixtures/large-board.json` is the larger sample used by the schema tests.

## Verification

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium firefox webkit
npm run test:e2e
```

Playwright launches the production build on port 3187. Chromium, Firefox and WebKit cover core flows, storage conflicts, focus, mobile layout and axe checks. Chromium also runs touch drag and a 1,000-task timing sample. For an isolated sample run `npm run test:e2e -- --project=chromium --workers=1 -g "profile board"`. The 1,000-task sample checks broad CI limits of 5 seconds to render and 2 seconds to persist an edit. Timings include browser automation. Set `KANBAN_PROFILE_SIZE` to 5000 or 10000 to record larger diagnostic samples without applying those limits.

The Windows Chromium job compares desktop and mobile screenshots. For intentional layout changes, inspect the diff before updating baselines with `npm run test:e2e -- --project=chromium -g "visual layouts" --update-snapshots` on Windows. CI uploads failed traces and screenshot diffs.
