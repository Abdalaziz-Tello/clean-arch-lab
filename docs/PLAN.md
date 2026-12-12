# arch-lab — build plan

## Parser decision (verified first)
`web-tree-sitter@0.25.10` + the Dart grammar shipped in `tree-sitter-wasms@0.1.13`
(`tree-sitter-dart.wasm`, ABI 15) parses Dart 3 (sealed/final classes, switch
expressions, records, patterns) with zero ERROR nodes. The older npm
`tree-sitter-dart@1.0.0` wasm (ABI 13) fails on the same input, so it is not used.
Known grammar quirk handled in the extractor: a statement `a.b<T>(x)` is parsed as
`(a.b < T) > (x)`; the extractor rebuilds it as a generic call.

## Packages
- `packages/core` (`@arch-lab/core`): no DOM. Parser wrapper, fact extraction,
  project index (imports, exports, classes), compile diagnostics (syntax,
  missing package, missing file, undefined project type), declarative checks,
  string/URL evaluator, request builder (http and dio), mock server,
  fake `flutter pub add`, device-storage model, scenario simulator -> Trace,
  workspace builder (carry-forward, read-only snapshots, stage-5 moves with import
  rewriting), lab loader and validator.
- `packages/element` (`@arch-lab/element`): `<arch-lab>` custom element (light
  DOM, scoped CSS, so Monaco styles work in any host), Monaco editor, panels,
  SVG FlowRenderer, storage adapters (localStorage + REST example), demo page.
- `labs/flutter-clean-arch`: lab.json + stages/*.json, starters, reference
  solutions per step, wrong solutions with expected failures, mock server
  fixtures, i18n strings (en, ar), flow fixtures.

## Order
1. Core skeleton + Trace contract + lab schema + validator.
2. Stage 1 end to end: content, checks, simulation, tests (reference passes,
   wrong solutions fail with the expected message), element UI, demo page.
3. Stages 2–5 content and the engine features they need, with tests per stage.
4. Flow fixtures, README.

## Correctness rules
- A check returns `pass`, `fail` or `unverified`. A step completes only when every
  check is `pass`. `unverified` is shown as "not verified", never as a pass.
- Requests are built only from what the student wrote. Anything that cannot be
  evaluated statically (non-constant URL, unknown body value) marks the request
  `unverified`, and the scenario stops there.
- Each run is labelled as a prediction and lists the checks applied.
