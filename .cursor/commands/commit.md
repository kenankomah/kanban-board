# Commit changes

You are preparing a git commit for this repository. Follow these steps in order.

1. **Inspect** — Run `git status` in the project root and list what is modified, added, or untracked.

2. **Stage** — Stage only files that belong in version control. Do **not** use `git add -f` to override `.gitignore`. If the user asked to commit specific paths, stage those; otherwise stage all intentional changes with `git add` on the relevant files (or `git add -A` only when it would not pick up ignored artifacts like `node_modules`, `.next`, `.env`, etc.).

3. **Message** — Propose a single-line subject plus optional body using **clear, complete sentences** and **conventional-commit** style when it fits (e.g. `feat:`, `fix:`, `chore:`). Keep the subject under about 72 characters.

4. **Commit** — Run `git commit` with the agreed message (use `-m` for a one-line message, or multiple `-m` for subject and body). If there is nothing to commit, say so and stop.

5. **Confirm** — Show the latest commit with `git log -1 --oneline` after a successful commit.

If anything is ambiguous (e.g. whether generated files should be included), ask the user before committing.
