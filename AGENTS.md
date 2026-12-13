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
- `labs/flutter-clean-arch`: `lab.json`, stages, starters, solutions (`solutions/<stage>/_steps` per step), wrong cases, fixtures, strings in en and ar. Stage 1 teaches dio in 8 steps (`s1-pub` to `s1-ui-errors`); stage 2 is Bloc on top of it.
- Slip messages (the named mistakes, such as a dio call with `body:` instead of `data:`) live in `packages/core/src/slips.ts`.
- `flow="none"` (or `flowRenderer = null`) must keep working: no Flow tab, no SVG or Rive renderer loaded, everything else unchanged.

## Rules that keep it working
- A check that cannot be decided reports "not verified". Never let a wrong solution pass.
- Each new step needs a reference solution and at least one wrong case with the expected message.
- Messages name the mistake and the fix, in both languages.
- Keep saved progress working: don't rename step ids without handling the old ones.

## Publishing

- The npm package `clean-arch-lab` is the repository root: `npm run build:package` builds the element and assembles `dist/` (bundle + `dist/labs`, without tests, wrong cases, solutions, fixtures or Rive sources) with `scripts/package-dist.mjs`. `prepublishOnly` runs typecheck, tests and that build.
- `packages/*` and `labs/*` are private workspaces: they are not published on their own.
