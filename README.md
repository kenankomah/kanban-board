# Kanban board

A Next.js application for managing boards, columns, tasks and subtasks. Use the sidebar or the mobile board picker to switch projects. Open a task to edit its details or choose its status. To drag with the keyboard, focus a card, press Space, move with the arrow keys, then press Space again to drop or Escape to cancel.

## Local development

Use Node 22.13 or newer and npm. Keep dependencies available locally if your project directory syncs to cloud storage.

```sh
npm ci
npm run dev
```

Open the address printed by Next.js. The first visit starts with the example boards from `src/board/data.json`. Changes persist in this browser under `kanban.workspace.v1`. Each origin has its own data. There is no server backup or multi-tab merge. Clearing site data deletes saved changes. Invalid saved data is left untouched and a warning appears.

## Structure

- `src/app` contains the server layout, route, fallback and responsive styles.
- `src/board/model.ts` defines the storage schema and pure board operations. Stable IDs are independent of names and positions. A task's containing column determines its status.
- `WorkspaceProvider.tsx` loads and validates browser storage after hydration. Forms own their drafts until submission.
- `BoardView.tsx` selects one native dialog at a time. `Columns.tsx` handles drag events. Dragging and status selection share the reducer.
- `tests/fixtures/large-board.json` is the larger sample used by the schema tests.

## Verification

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Playwright launches the production build on port 3187. Set `CHROME_CHANNEL=chrome` to use an installed Chrome browser. Browser tests include axe accessibility checks. CI repeats the checks on pushes and pull requests.
