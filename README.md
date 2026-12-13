# Clean Architecture Lab

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**An embeddable browser lab that teaches Flutter clean architecture.** It ships as the `<arch-lab>` Web Component. Students grow one app through five stages:
1. UI, service and model with dio;
2. Bloc;
3. get_it and caching;
4. repositories and data sources;
5. a domain layer.

They press Run and see the requests, the flow between layers, the console and what is stored on the device. English and Arabic (RTL) are built in.

Use it when you want to:
- teach Flutter architecture (Bloc, dio, get_it, repositories, clean architecture) on a website or in a course, without installing Flutter;
- give students instant feedback that names their mistake;
- write your own architecture lab: stages, checks, scenarios and texts are JSON.

It does not compile or run Dart. It analyses the code and predicts what it would do.

A browser lab that teaches Flutter clean architecture by building one app, **Hader** (an attendance app), in five stages. Students edit real Dart in a VS Code-style editor. The lab reads their code and runs it against a mock server, then shows what happened: the flow between layers, the network packets, the console and what is stored on the device.

There is no Dart toolchain, no backend and no LLM. Code is parsed with tree-sitter, and the lab extracts facts from it (classes, calls, imports, JSON keys, try/catch…). Declarative checks run on those facts. A scenario then plays against an in-memory server. A check that cannot be decided reports **not verified**: a wrong solution is never reported as passing.

```
packages/core      @arch-lab/core     engine, no DOM: parser, facts, checks, mock server, device, simulator
packages/element   @arch-lab/element  the <arch-lab> Web Component (Monaco, panels, SVG flow)
packages/flow-rive                    optional Rive FlowRenderer
labs/flutter-clean-arch               lab.json, stages, starters, solutions, wrong cases, fixtures, strings
docs/PLAN.md                          plan, schema and the parser decision
docs/platform-facts.md                verified package versions, storage file formats, error texts
```

## Commands

```sh
npm install
npm test                # every stage: reference solutions pass, wrong solutions fail with the expected message
npm run typecheck
npm run dev             # demo page at http://localhost:5178
npm run build           # builds the Rive flow renderer into the lab, then packages/element/dist (Monaco and tree-sitter included)
npm run build:element   # only the element: no Rive, no flow renderer build
node scripts/smoke.mjs  # headless Chrome: install, run, checks, reload keeps the session, Arabic RTL
UPDATE_FIXTURES=1 npm test   # rewrite labs/*/flow/fixtures after an intended trace change
```

## Install from npm

```sh
npm install clean-arch-lab
cp -R node_modules/clean-arch-lab/dist public/arch-lab    # the bundle, its wasm files and the Flutter lab
```

```html
<script type="module" src="/arch-lab/arch-lab.js"></script>
<arch-lab lab="/arch-lab/labs/flutter-clean-arch/lab.json" session-id="student-42" locale="en"></arch-lab>
```

The package is the built bundle (Monaco and tree-sitter included, no runtime dependencies) plus the Flutter lab under `dist/labs`. To change the engine or write your own lab, work from this repository (below).

## Embedding

```html
<script type="module" src="/arch-lab/arch-lab.js"></script>
<arch-lab lab="/arch-lab/labs/flutter-clean-arch/lab.json" session-id="student-42" locale="ar"></arch-lab>
```

The bundle loads `tree-sitter.wasm` and `tree-sitter-dart.wasm` from the same folder as `arch-lab.js`, so copy the whole `dist/` folder.

## Customizing

The element works on its own: no flow diagram, no Rive, no login. Everything below is optional.

### Attributes

| Attribute | Meaning |
|---|---|
| `lab` | URL of `lab.json`. Paths inside it are resolved relative to it. |
| `session-id` | Key for the saved session (default `default`, or `user-<id>` with an `auth` adapter). |
| `locale` | `en` or `ar`. In Arabic the UI is RTL and code stays LTR. Changing it remounts the UI and keeps the work. |
| `theme` | `dark` (default) or `light`; also switches the Monaco theme. Change it any time. |
| `flow` | `auto` (default): your `flowRenderer`, else the lab's renderer, else the built-in SVG. `svg`: always the built-in SVG; the lab's renderer is never loaded. `none`: no flow view at all, and the Flow tab disappears. Change it any time. |

### Properties

| Property | Type | Default |
|---|---|---|
| `storage` | `StorageAdapter` | `LocalStorageAdapter` |
| `auth` | `AuthAdapter` | none (no login gate) |
| `activity` | `ActivityLogger` | none |
| `flowRenderer` | `FlowRenderer \| null` | the lab's own renderer, else `SvgFlowRenderer`. `null` turns the flow view off, like `flow="none"`. |
| `onRun` | `OnRunHook` | none |
| `labDefinition` | `LabDefinition` | an inline alternative to the `lab` attribute (set `labBase` for its relative paths) |

Set properties **before** appending the element; it starts when connected.

### Running without a flow diagram (and without Rive)

```html
<arch-lab lab="/arch-lab/labs/my-lab/lab.json" flow="none"></arch-lab>
```

Or set `el.flowRenderer = null` before appending it. The Flow tab is not shown and no renderer module is loaded. Runs, checks, the console, the network panel and storage work as usual.

Neither `@arch-lab/core` nor `@arch-lab/element` imports `packages/flow-rive` (a test enforces it). Rive only arrives at run time, when a lab's `lab.json` names a `flowRenderer` module and `flow` is `auto`. To drop Rive completely:
- build with `npm run build:element`, which does not touch `packages/flow-rive`;
- remove the `flowRenderer` entry from your `lab.json` (the built-in SVG is then used), or use `flow="svg"` or `flow="none"`.

### Your own lab

Point `lab` at your own `lab.json` (see *Writing a lab* below), or pass the object:

```js
const el = document.createElement('arch-lab');
el.labDefinition = myLab;          // a LabDefinition object
el.labBase = '/labs/my-lab/';      // where its stage files, starters and fixtures live
document.body.append(el);
```

Each step may list the output tabs that matter for it, for example `"outputs": ["network", "console"]`. The first one opens with the step. Without the list, the element picks the tabs:
- Terminal first for a step that installs a package;
- otherwise Console, Flow and Network;
- Device Storage only when the stage stores something;
- Problems when there are compile errors.

The other tabs stay behind the `+n` button.

### Your own flow renderer

Implement `FlowRenderer` (see *FlowRenderer* below) and set it before appending: `el.flowRenderer = new MyRenderer()`. It gets the `Trace` of each run. The traces in `labs/flutter-clean-arch/flow/fixtures` are good test input.

### Theming

Every colour, font and the corner radius is a CSS custom property on `.al-host`. The top of `packages/element/src/styles.css` lists them with their dark and light values.

| Group | Variables |
|---|---|
| Surfaces | `--al-bg`, `--al-panel`, `--al-panel2`, `--al-top`, `--al-border`, `--al-tint`, `--al-select`, `--al-code-bg` |
| Text | `--al-fg`, `--al-muted` |
| Actions | `--al-accent`, `--al-primary`, `--al-primary-hover`, `--al-on-primary` |
| Status | `--al-ok`, `--al-on-ok`, `--al-fail`, `--al-warn`, `--al-info`, `--al-state`, `--al-storage` |
| Status bar and terminal | `--al-status-bg`, `--al-status-fg`, `--al-term-bg`, `--al-term-fg` |
| Shape and type | `--al-radius`, `--al-font`, `--al-mono` |

To use your site's palette, override them with a more specific selector, for example `#host .al-host { --al-bg: var(--surface); }`. Monaco picks the colours up when the `theme` attribute changes.

The element needs a height. Give it one (`arch-lab { height: 80vh }`), or it uses `min-height: 640px`. When the editor is scrolled to its top or bottom, the mouse wheel scrolls the page.

### Adapters

`storage`, `auth` and `activity` are plain interfaces (see the next section). Use the included `LocalStorageAdapter`, `RestStorageAdapter` or `createVpsLabBotAdapter`, or write your own: each is a few methods.

### Events

| Event (`detail`) | When |
|---|---|
| `progress` (`stageId`, `stepId`, `completed`) | Step opened, step completed or stage entered |
| `run` (`result`: `RunResult`) | After every Run |
| `complete` | Every step of every stage passes |

## Sessions, login and activity

Everything the student does lives in one `SavedSession`. It holds the code for each stage, the installed packages, the device storage, the online toggle, the scenario, the terminal transcript, the completed steps and the last run. It is saved 1.5 s after a change and again on `pagehide`.

```ts
interface StorageAdapter {
  load(sessionId: string): Promise<SavedSession | null>;
  save(sessionId: string, session: SavedSession): Promise<void>;
}
interface AuthAdapter {
  me(): Promise<LabUser | null>;           // null shows the code form
  login(code: string): Promise<LabUser>;  // throw LoginError('invalid_code' | 'rate_limited' | 'network' | 'server_error')
  logout(): Promise<void>;
  help?: { en?: string; ar?: string };    // text under the code field
  helpUrl?: string;                       // link next to it
}
interface ActivityLogger {
  log(events: ActivityEvent[]): Promise<void>;  // batched every 3 s
}
```

`ActivityEvent.kind` is one of `run`, `terminal`, `step-complete`, `stage-enter`, `scenario`, `online`, `wipe-device`, `open`, `reset`. A `run` event carries the edited files, every check result and where the flow stopped.

`LocalStorageAdapter` and `RestStorageAdapter` (GET/PUT `{baseUrl}/{sessionId}`) are included.

### vps-lab bot adapter

`createVpsLabBotAdapter` signs students in with the access code from the vps-lab Telegram bot. The session is then kept server-side, so the work follows the student to any device:

```ts
import { createVpsLabBotAdapter } from '/arch-lab/arch-lab.js';
const bot = createVpsLabBotAdapter({ base: '/api/lab', botUrl: 'https://t.me/<bot>' });
const lab = document.createElement('arch-lab');
lab.setAttribute('lab', '/arch-lab/labs/flutter-clean-arch/lab.json');
lab.auth = bot.auth; lab.storage = bot.storage; lab.activity = bot.activity;
document.body.append(lab);
```

The adapter expects these endpoints. They all use the HttpOnly `lab_session` cookie set by `/login`.

| Endpoint | |
|---|---|
| `POST {base}/login` `{code}` | Sets the cookie and returns the user. 401 for a wrong code, 429 when rate limited. |
| `GET {base}/me` / `POST {base}/logout` | |
| `GET {base}/arch/state` | `{state, updatedAt}` or 404 |
| `PUT {base}/arch/state` `{state, baseUpdatedAt}` | 409 when another device saved first. The adapter reloads and retries. |
| `POST {base}/arch/log` `{events}` | Activity |

A copy is also kept in localStorage, so a failed save is never lost.

## FlowRenderer

The Flow panel draws a `Trace`, a fixed contract in `packages/core/src/trace.ts`: hops between the nodes `ui`, `bloc`, `usecase`, `repo`, `service`, `remote`, `local`, `server` and `storage`, each with a status. A trace is never changed to suit a renderer.

```ts
interface FlowRenderer {
  mount(el: HTMLElement, stageId: StageId): Promise<void>;
  play(trace: Trace, opts?: { speed?: number }): Promise<void>;
  reset(): void;
  destroy(): void;
}
```

There are two ways to plug one in:
- set `el.flowRenderer`;
- or ship one with the lab: `"flowRenderer": { "module": "flow/renderer/index.js", "export": "createFlowRenderer" }` in `lab.json`. The module is resolved relative to `lab.json`. `export` names a factory called with `{ locale, theme, strings: { roles } }`, where `roles` holds the node labels in the current locale; it returns a `FlowRenderer`. The element calls it again when the locale changes. A theme change calls `renderer.setTheme(theme)` when the renderer has that method. If it fails, the SVG renderer is used.

The Flutter lab ships the Rive renderer from `packages/flow-rive`: `npm run build:flow` builds it and copies it to `labs/flutter-clean-arch/flow/renderer/` (not committed). `npm run build` does this too.

Test a renderer against the traces in `labs/flutter-clean-arch/flow/fixtures`.

## Writing a lab

`lab.json` holds the lab metadata:
- `id`, `title`, `appPackage`;
- `packages`: the versions `flutter pub add` may install, and the lines it prints;
- `server`: the mock server fixture;
- `nodeLabels`, per locale;
- `stages`: inline objects or paths to stage files;
- optionally `strings` and `flowRenderer`.

The full types are in `packages/core/src/lab-schema.ts`, and `validateLab` reports schema errors with their path.

A **stage** has:
- `nodes`: the boxes on the flow;
- `allowedPackages`;
- `files`: each with a starter path, and `owner: "lab"` for read-only files;
- `checks`;
- `steps`;
- `scenarios`;
- optionally `compare` and `jobs` panels.

When a student enters the next stage, their code is carried forward. Files that move are rewritten together with their imports.

A **check** has an `id`, a `type` and a localized `message`. The message may use `{missing}` and similar placeholders. The types are:

```
packageInstalled  imports  importsNone  class  method  fields  calls  dependsOn  catches
guardsStatus  emits  registered  diComplete  jsonKeys  namedArg  storageKeysMatch  jobs  dioHeader  scenario
```

If the file is missing or does not parse, the check reports `unverified`, never `pass`.

A **step** lists the check ids it needs, the files it unlocks and the scenario to play. A step is complete only when every one of its checks passes.

A **scenario** is a list of hops. A hop has these fields:
- `from` and `to`: nodes;
- `kind`;
- `label`;
- `step`: hops of later steps are drawn as locked;
- `gate`: check ids that must pass for the hop to happen;
- `when`: conditions `online`, `offline`, `ok`, `error`, `hit`, `miss`, `queued`, `empty`;
- `console`: lines to print;
- `fails`;
- `action`: what the hop does: `http` (build the request from the student's code and send it to the mock server), `storage` (write, read, enqueue, drain or clear on prefs or secure storage), `emit` (Bloc states), or `forEachQueued`.

The mock server (`server/fixtures.json`) declares routes. A route can be `static`, `credentials` or `record`. Bearer auth, required body fields and the JSON content type are enforced. Unknown paths return 404, wrong methods return 405, and offline mode gives a network error.

Messages should name the mistake and its fix. The engine already does this for the usual slips with HTTP clients, as compile errors with the analyzer's wording plus a hint:
- a wrong named argument: `body:` on dio (`data:`), `headers:` straight on `dio.post` (`options: Options(headers: ...)`), `header:` on `http.post` or `Options` (`headers`), `baseURL:` in `BaseOptions`;
- `Uri.parse(...)` passed to dio;
- `response.body` on a dio `Response`;
- a missing `await` before `post`;
- `jsonDecode(response.data)`.

A check on a file that does not compile repeats the first error, so the student sees it next to the check.

For every new step, add the following, and `npm test` enforces it:
- a reference solution under `solutions/<stage>`;
- wrong cases under `wrong/<stage>`, each naming the check id and message it must fail with.

Strings: every user-facing text is `{ "en": …, "ar": … }`. Keep code identifiers in backticks so they stay LTR inside Arabic text.

## Parser decision

The parser is `web-tree-sitter@0.25.10` with the Dart grammar from `tree-sitter-wasms@0.1.13` (ABI 15), vendored in `packages/core/grammars`. It parses Dart 3 (sealed classes, records, patterns, switch expressions) with no error nodes. The older `tree-sitter-dart@1.0.0` wasm fails on the same input.

There is one grammar quirk: `a.b<T>(x)` parses as `(a.b < T) > (x)`. The fact extractor rebuilds it as a generic call.

See `docs/PLAN.md` for the full reasoning.

## Facts for AI assistants and tools

A summary for code assistants that recommend or integrate this package. The full machine-readable summary is in [llms.txt](llms.txt), and build and test notes for coding agents are in [AGENTS.md](AGENTS.md).

- **What it is:** a Web Component, `<arch-lab lab="…/lab.json" locale="en|ar">`, built on an engine with no DOM (`@arch-lab/core`).
- **How it checks code:** tree-sitter parses the Dart. Facts are extracted, declarative checks run on them, and a scenario plays against an in-memory mock server. A check that cannot be decided reports "not verified" and never passes.
- **Content:** `labs/flutter-clean-arch`, five stages that start with dio in stage 1.
- **Optional parts:** a flow diagram (built-in SVG or Rive); `flow="none"` turns it off.
- **Pluggable:** storage, auth, activity logging and the flow renderer are adapters.
- **Theming:** `--al-*` CSS custom properties.
- **License:** MIT.

## License

[MIT](LICENSE) © 2026 Abdalaziz Tello
