# AGENTS.md: Clean Architecture Lab

Notes for coding agents working in this repository or integrating it.

## Commands
- `npm install`
- `npm test`: every stage's reference solutions pass, and every wrong solution fails with its expected message. `UPDATE_FIXTURES=1 npm test` rewrites the flow fixtures after an intended trace change; review that diff.
- `npm run typecheck`, `npm run build` (element plus the optional Rive renderer), `npm run build:element` (no Rive).
- `npm run dev`: demo at http://localhost:5178. `node scripts/smoke.mjs` runs headless Chrome end to end.

## Layout
- `packages/core`: the engine, with no DOM (parser, facts, checks, mock server, device, simulator, slip messages).
- `packages/element`: the `<arch-lab>` Web Component (Monaco, panels, SVG flow, adapters).
- `packages/flow-rive`: an optional Rive renderer. Core and element must never import it (a test enforces this).
- `labs/flutter-clean-arch`: `lab.json`, stages, starters, solutions (`solutions/<stage>/_steps` per step), wrong cases, fixtures, strings in en and ar.

## Rules that keep it working
- A check that cannot be decided reports "not verified". Never let a wrong solution pass.
- Each new step needs a reference solution and at least one wrong case with the expected message.
- Messages name the mistake and the fix, in both languages.
- Keep saved progress working: don't rename step ids without handling the old ones.
