# @arch-lab/flow-rive

A `FlowRenderer` (from `@arch-lab/core`) that plays a `Trace` in a Rive file.
`labs/flutter-clean-arch/flow/flow.riv` draws all the boxes, edges and packets. This package only
writes the file's view model, using the [official Rive web runtime](https://rive.app/docs/runtimes/web)
(`@rive-app/canvas`).

```
labs/flutter-clean-arch/flow/
  flow.riv            the published file (what the renderer loads)
  rive/               its editable source (Rive CLI project, RML)
    rive.yaml  data.rml  components.rml  stages.rml
    fonts/            Flow Mono (OFL subset of IBM Plex Mono + IBM Plex Sans Arabic)
    tools/build_fonts.py
packages/flow-rive/
  src/                renderer.ts, plan.ts (trace → scenes), geometry.ts (mirror of stages.rml)
  fixtures/           extra traces (cache hit, offline, sync, stage 4/5, zero-hop stop)
  demo/               fixture player
  scripts/build-riv.mjs
```

## How the lab loads it

`npm run build -w @arch-lab/flow-rive` writes `dist/`:

```
dist/index.js            ES module; exports createFlowRenderer, RiveFlowRenderer, planTrace, …
dist/flow.riv            copied from labs/flutter-clean-arch/flow/flow.riv
dist/rive.wasm           Rive runtime
dist/rive_fallback.wasm  for browsers without wasm SIMD
```

`lab.json` points at the module. The URL is relative to lab.json:

```json
"flowRenderer": { "module": "../../packages/flow-rive/dist/index.js", "export": "createFlowRenderer" }
```

The lab calls `createFlowRenderer()`, then `mount(div, stageId)` once per stage (the div is already sized),
and `reset()` before each `play(trace, { speed })`. The `.riv` and `.wasm` files are resolved against
`import.meta.url`, so serve all four files from the same folder. To put them elsewhere:

```ts
const flow = createFlowRenderer({
  theme: 'light',                                // 'dark' (default) or 'light'; flow.setTheme('dark') later
  src: '/assets/flow.riv',
  wasmUrl: '/assets/rive.wasm',
  wasmFallbackUrl: '/assets/rive_fallback.wasm',
  strings: { queued: (n) => `${n} في الانتظار`, roles: { ui: 'الواجهة' } },  // text that does not come from the trace
  loadTimeoutMs: 15000,
});
```

- `theme`: the file has both palettes built in. `light` uses the site's tokens (text #0b1220, muted #5b6475,
  accent #2f55f5, ok #18874f, fail #c93a36). `setTheme()` switches it at any time, even mid-play, and keeps the
  node states. The canvas is transparent, so the panel behind it shows through.
- `mount` builds a `<div dir="ltr">` with a canvas inside. The diagram stays left to right on an RTL
  page. It fits the box (contain, centred) and re-renders crisply on resize; there is no raster.
- `play` resolves after the last hop lands or at the stop. A `reset()` or `destroy()` during play makes
  it resolve at once.
- `prefers-reduced-motion: reduce`: the packet jumps to each hop's end state, holds it for 0.5 s,
  and does not shake.
- Labels come from `trace.nodeLabels` and `hop.label`. Long class names shrink to fit their box.
  The fonts cover Latin, Arabic and `✕ → ✓ … ،`.

The demo shows every fixture: `npm run demo -w @arch-lab/flow-rive` opens `http://localhost:5181/demo/`.
It has a speed control, a reset button, a light-page toggle and an RTL-page toggle.

## What the file shows

| | |
|---|---|
| artboards | `Stage 1` … `Stage 5`, one per stage, 310 px high, columns 208 px apart |
| layout | UI on the left through Server on the right. `local` sits under `remote` and `storage` under `server` (stage 3: under `service`), so the remote/local branch shows. Stage 5 has Presentation / **Domain** (tinted blue) / Data lanes |
| edges | solid = in-app call, dashed = network, dotted = device storage |
| packet | ● call/return, ◆ request/response, ■ read/write. Filled blue = going out (call, request); hollow green = coming back (return, response); purple = storage (filled write, hollow read) |
| hop label | a pill above the packet, or beside it on vertical and diagonal edges |
| nodes | `pending` (dim) → `active` (blue, the packet just arrived) → `reached` (green); `error` (red) |
| failure | red packet core and ring, red label pill, a short shake |
| offline | the server link turns red with ✕; a write while it is down puts "n queued" under the writer (local) |

### Playback rules (`src/plan.ts`)

- Every hop plays in order. All nodes start `pending`.
- When a hop departs, any other `active` node becomes `reached`. When it lands, `from` is reached
  and `to` is active. Without a stop, the last node ends `reached`.
- **Stop:** when `trace.stoppedAt` is set, the last hop is where the run stops. A failing last hop halts
  partway along its edge (55%) and turns red; an ok last hop lands. Then `stoppedAt.node` turns
  `error` and stays that way until `reset()`. Nodes never visited stay dim. A stoppedAt with zero hops
  shows that node in error straight away.
- A failing hop that isn't last (the run goes on after it, e.g. a caught exception) travels the whole
  edge as a red packet. A failing **request** to or from `server` is offline instead: it halts at 25%,
  the link breaks (✕), and it stays broken until an ok network hop. A failing response (401) is not offline.
- A cache hit just never has a hop to `server`, so the server stays dim.

`test/plan.test.ts` plays every fixture (the lab's and this package's) and checks these rules,
including that the stop matches `stoppedAt`. `test/geometry.test.ts` checks `geometry.ts` against `stages.rml`.

## The file's inputs

Everything is view-model data on the `Flow` view model; there are no state-machine inputs. Each
artboard runs `Flow Machine` and binds the default `Flow` instance (`autoBind`).

| path | type | |
|---|---|---|
| `ui`, `bloc`, `usecase`, `repo`, `service`, `remote`, `local`, `server`, `storage` | `Node` | one per NodeId; unused ones are ignored by the stage |
| `<node>/role` | string | small caption (`DEFAULT_ROLES`) |
| `<node>/label` | string | `nodeLabels[node]` |
| `<node>/state` | enum `NodeState` | `idle` `pending` `active` `reached` `error` |
| `<node>/badge` | string | empty hides it; e.g. `1 queued` |
| `packet/kind` | enum `PacketKind` | `none` (hidden) `call` `return` `request` `response` `read` `write` |
| `packet/status` | enum `PacketStatus` | `ok` `fail` |
| `packet/label` | string | hop label (the renderer pads it with NBSP for the pill) |
| `packet/still` | boolean | reduced motion: no shake |
| `packet/labelBeside` | boolean | label to the right instead of above |
| `packetX`, `packetY` | number | packet centre in artboard units; eased by an interpolator converter |
| `hopSeconds` | number | how long that easing takes; 0 jumps |
| `linkDown` | boolean | shows the broken server link |
| `light`, `packet/light`, `<node>/light` | boolean | light palette (the renderer sets them all together) |

The renderer works out positions from `src/geometry.ts`, which must match `stages.rml`.

## Rebuilding the .riv

Needs the [Rive CLI](https://rive.app/docs/cli) (`rive`, 1.14+), signed in.

```sh
cd labs/flutter-clean-arch/flow/rive
rive . --verify                                  # check the RML
rive inspect . --summary
rive . --screenshot=/tmp/s4.png --artboard="Stage 4" --data=linkDown=true --advance=60
npm run riv -w @arch-lab/flow-rive               # verify, publish, copy to flow/flow.riv
npm run riv -w @arch-lab/flow-rive -- --rev      # also write flow/flow.rev (for the Rive editor)
```

`--publish` counts against the Rive workspace's monthly publish allowance. On a free workspace the
published file plays with a Rive splash for about 1.5 s after load; a paid workspace or an export
from the Rive editor removes it.

Fonts: `python3 tools/build_fonts.py <plex-mono-400.woff> <plex-mono-600.woff> <plex-sans-arabic-400.woff>`
(fontTools) rewrites `fonts/FlowMono-*.ttf`. Add a glyph to the subset list in the script if labels need one.

## Adding a node

1. `@arch-lab/core`: add the id to `NodeId` (a contract change: agree it with the lab).
2. `rive/data.rml`: add a `Node` instance (`ViewModelInstance` under `Node`) and a
   `ViewModelPropertyViewModel` named after the id on `Flow`, pointing at it. Ids are `client:object`
   and must be unique across the project.
3. `rive/stages.rml`: in each stage that shows it, add a `NestedArtboard` of `Node` with
   `dataBindPathIds` set to the new Flow property, and its edges (solid, dashed or dotted, copying a
   neighbour). Nested artboards ignore origin: `x`/`y` is the box's centre.
4. `src/geometry.ts`: add its centre to those stages. `src/renderer.ts`: add a `DEFAULT_ROLES` entry.
   If it talks to `server`, check `isNetwork` in `plan.ts`.
5. `npm test -w @arch-lab/flow-rive` (the geometry test compares 3 and 4), then `npm run riv`.

## Adding a stage

1. `@arch-lab/core`: add the `StageId`.
2. `rive/stages.rml`: copy a `Stage N` artboard with a new name and fresh ids. Keep the `Flow`
   binding, the nested `Packet` (first child, so it draws on top) with its `packetX`/`packetY`
   bindings through converter `0:30`, and `Flow Machine`. Width = 184 + 208·(columns−1)
   (see `geometry.ts`), height 310.
3. `src/geometry.ts`: add an entry to `STAGES` (artboard name, size, node centres).
4. Add a success and a failure fixture, run the tests, rebuild the .riv, and check it in the demo.
