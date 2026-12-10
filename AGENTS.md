# LISBOA working agreement

The primary checkout on `main` is the authoritative source. T3-managed worker worktrees are isolated source branches for assigned files. `dist/`, browser reports, downloaded source caches, and generated world tiles are outputs. Regenerate those outputs from source.

Read `SPEC.md`, `STATUS.md`, `DECISIONS.md` and the assigned brief in `.agents/worker-briefs.md`. Check `.agents/board.md` for current claims. Claim assigned files before editing with a machine-clock timestamp (`date "+%Y-%m-%d %H:%M"`). Keep worker claims and handoff notes local to the worker worktree or in the worker report. The lead records them on `main`. Ship commits containing only the assigned paths. Only the lead may change `src/contracts/`, the entry point, global tooling, the board, and milestone files on `main`.

Install pinned dependencies with `npm ci`. Verify with `npm run lint`, `npm run format:check`, `npm run build`, `npm test` and `npm run smoke`. `npm run smoke` starts `npm run dev`, launches headless Chromium and verifies the game keeps running for 30 seconds. Install Chromium with `npx playwright install chromium` if it is missing.
