# LISBOA

An original open-world game set in a real-data recreation of Lisbon, Monsanto and Alfragide. The current Phase 0 scene uses a one-tile fixture. Walk with WASD, hold Shift to run and press E beside the turquoise car to enter. Drive with WASD, brake with Space and press E again to exit.

```sh
npm ci
npm run dev
```

```sh
npm run lint
npm run format:check
npm run build
npm test
npx playwright install chromium
npm run smoke
```

The smoke check starts its own Vite server and runs Chromium headlessly for 30 seconds. See [SPEC.md](SPEC.md) for milestones, [STATUS.md](STATUS.md) for the current build state and [DECISIONS.md](DECISIONS.md) for shared decisions.
