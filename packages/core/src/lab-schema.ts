/**
 * lab.json schema. A lab is pure data: the engine in @arch-lab/core interprets it.
 * See docs/lab-schema.md for an annotated walkthrough.
 */
import type { NodeId, Trace } from './trace';

export type Locale = 'en' | 'ar';
/** Plain string (same in every locale) or one string per locale. */
export type Localized = string | Partial<Record<Locale, string>>;

export interface LabDefinition {
  id: string;
  version: number;
  title: Localized;
  /** Dart package name of the app; `package:<appPackage>/x.dart` resolves to `lib/x.dart`. */
  appPackage: string;
  /** UI strings for the element chrome, per locale (overrides built-in defaults). */
  strings?: Partial<Record<Locale, Record<string, string> | string>>;
  /** Packages the fake `flutter pub add` knows about. */
  packages: Record<string, PackageInfo>;
  /** Packages present from the start (flutter sdk deps). */
  preinstalled: string[];
  /** Mock HTTP server definition, or a path to a JSON file holding it. */
  server: ServerDefinition | string;
  /** Optional custom flow renderer module (URL relative to lab.json). */
  flowRenderer?: { module: string; export?: string };
  /** Node labels shared by all stages (per locale). */
  nodeLabels: Record<NodeId, Localized>;
  /** Stage definitions, inline or paths to JSON files relative to lab.json. */
  stages: Array<StageDefinition | string>;
}

export interface PackageInfo {
  version: string;
  /** Lines printed by `flutter pub add` after "Resolving dependencies...". */
  adds?: string[];
  description?: Localized;
}

export type StageId = Trace['stageId'];

export interface StageDefinition {
  id: StageId;
  title: Localized;
  intro?: Localized;
  nodes: NodeId[];
  /** Packages `flutter pub add` accepts in this stage. */
  allowedPackages: string[];
  files: Record<string, StageFile>;
  scenarios: Scenario[];
  /** Checks shared by several steps or used as hop gates; steps reference them by id. */
  checks?: CheckDefinition[];
  steps: StepDefinition[];
  /** Side-by-side request comparison (used by a step with panels: ['compare']). */
  compare?: { http: CodeRef; dio: CodeRef; scenario: string; errorScenario?: string };
  /** Class whose responsibilities are listed by a step with panels: ['jobs']. */
  jobs?: { file: string; class: string };
  /**
   * What each node is in this stage's code (class names, not translated), shown inside the flow boxes.
   * Overrides the lab-level `nodeLabels`, which stay the role names (captions). Missing nodes fall back to the lab map.
   */
  nodeLabels?: Partial<Record<NodeId, Localized>>;
}

export interface StageFile {
  /**
   * Where the initial content comes from:
   *  - `starter`: path (relative to lab.json) or inline `content`.
   *  - carry: if the same path (or `movedFrom`) existed in the previous stage, the
   *    student's code is kept and the starter is ignored (unless `owner: 'lab'`).
   */
  starter?: string;
  content?: string;
  /** 'lab' files are replaced by the stage starter on entry (never carried). */
  owner?: 'student' | 'lab';
  /** Read-only copy of another file as it was at the end of a previous stage. */
  snapshotOf?: { stage: StageId; path: string };
  /** Carry the student's code from this path of the previous stage (stage-5 moves). */
  movedFrom?: string;
  /** Badge shown on the tab, e.g. "before". */
  badge?: Localized;
}

export type FileAccess = 'edit' | 'readonly';

export type OutputPanel = 'console' | 'flow' | 'network' | 'storage' | 'terminal' | 'problems' | 'jobs';

export interface StepDefinition {
  id: string;
  title: Localized;
  /** Markdown-ish text: paragraphs, `code`, **bold**, and - bullets. */
  instructions: Localized;
  /** Files visible in this step. Every other file is hidden. */
  files: Record<string, FileAccess>;
  /** Tabs opened on entering the step (defaults to the edit files). */
  open?: string[];
  /** Inline checks or ids of stage-level checks. All must pass to complete the step. */
  checks: Array<CheckDefinition | string>;
  /** Scenario selected by default for Run. */
  scenario?: string;
  /**
   * Output tabs that matter for this step, most important first; the first one opens when the step does.
   * The other tabs stay one click away behind "more". Omitted: derived from the step (Terminal first when it
   * installs packages, Storage only when the stage stores something).
   */
  outputs?: OutputPanel[];
  /** Extra panels to show for this step: 'compare' (http vs dio), 'jobs', 'storageCompare'. */
  panels?: Array<'compare' | 'jobs' | 'storageCompare'>;
  /** Text shown once the step is complete. */
  done?: Localized;
}

// ---------------------------------------------------------------- checks

export interface CheckBase {
  id: string;
  /** Message shown when the check fails (the "why"). Supports {placeholders} from the engine. */
  message: Localized;
  /** Label of the check in the "checks applied" list. Defaults to a generated description. */
  label?: Localized;
}

export type CheckDefinition = CheckBase & CheckSpec;

export type CheckSpec =
  | { type: 'packageInstalled'; package: string }
  | { type: 'imports'; file: string; uri: string; not?: boolean }
  | { type: 'importsNone'; files: string; patterns: string[] }
  | { type: 'class'; file: string; class: string; extends?: string; implements?: string; abstract?: boolean; not?: boolean }
  | { type: 'method'; file: string; class: string; method: string; returns?: string; async?: boolean; params?: string[]; kind?: 'method' | 'factory' | 'getter' }
  | { type: 'fields'; file: string; class: string; fields: string[] }
  | { type: 'calls'; file: string; class?: string; method?: string; callee: CalleePattern; not?: boolean; arg?: string }
  | { type: 'dependsOn'; file: string; class: string; on: string; not?: boolean }
  | { type: 'catches'; file: string; class: string; method: string; exception?: string }
  | { type: 'guardsStatus'; file: string; class: string; method: string }
  | { type: 'emits'; file: string; class: string; event: string; states: string[]; onError?: string }
  | { type: 'registered'; file: string; service: string; impl?: string; lifetime?: 'singleton' | 'lazySingleton' | 'factory' }
  | { type: 'diComplete'; file: string }
  | { type: 'jsonKeys'; file: string; class: string; sample: string }
  | { type: 'namedArg'; file: string; call: string; arg: string; equals: string }
  | { type: 'storageKeysMatch'; write: CodeRef; read: CodeRef }
  | { type: 'jobs'; file: string; class: string; expect: number }
  /** Header every dio request carries (BaseOptions headers + interceptors). Stored values read by the interceptor are `TOKEN`. */
  | { type: 'dioHeader'; header: string; equals: string }
  | { type: 'scenario'; scenario: string; online: boolean; expect: 'complete' };

/** Matches a call expression. `receiverType` resolves the receiver through fields,
 * constructor parameters, locals and get_it lookups. */
export interface CalleePattern {
  /** Method or constructor name; `A|B` accepts either. */
  name: string;
  receiver?: string;
  receiverType?: string;
}

export interface CodeRef {
  file: string;
  class: string;
  method: string;
}

// ---------------------------------------------------------------- scenarios

export interface Scenario {
  id: string;
  title: Localized;
  /** Values the simulated user types / the app passes (email, password, sessionId...). */
  inputs?: Record<string, string>;
  /** Per-scenario node labels, over the stage's (e.g. AuthRepository for login, SessionsRepository for sessions). */
  nodeLabels?: Partial<Record<NodeId, Localized>>;
  /** Scenarios run silently first when the device has not run them yet. `id` runs online, `id@offline` offline. */
  setup?: string[];
  /**
   * Outcomes the scenario must reach once `step` is unlocked, e.g. online login must end with a successful request
   * (`conds: ['ok']`) and offline sessions must come from the cache (`conds: ['hit']`). Without them an error branch
   * that is handled would count as "complete" even when the request itself was wrong.
   */
  expect?: { step: string; when?: Condition[]; conds: Condition[]; reason?: Localized }[];
  /** Mark the device as logged in when this scenario completes. */
  setsSession?: boolean;
  hops: HopSpec[];
}

export type Condition = 'online' | 'offline' | 'ok' | 'error' | 'hit' | 'miss' | 'queued' | 'empty';

export interface HopSpec {
  from: NodeId;
  to: NodeId;
  kind: 'call' | 'return' | 'read' | 'write' | 'request';
  label: Localized;
  /** Code that runs in this hop (prints are taken from it). */
  ref?: CodeRef;
  /** Step that unlocks this hop; hops of later steps are not simulated yet. */
  step: string;
  /** Check ids (stage-level) that must pass; the first failure stops the trace here. */
  gate?: string[];
  /** All conditions must hold for the hop to run. */
  when?: Condition[];
  /** Console lines printed when the hop runs. {placeholders}: {status}, {key}, {count}, {user}... */
  console?: Localized[];
  /** Hop marked as failing but recoverable (exception propagating up). */
  fails?: boolean;
  action?: HopAction;
}

export type HopAction =
  | { type: 'http'; ref: CodeRef; expect: number }
  | { type: 'storage'; op: 'write' | 'read' | 'enqueue' | 'drain' | 'clear'; ref: CodeRef; store: 'prefs' | 'secure'; value?: string }
  | { type: 'emit'; ref: CodeRef; event: string; phase: 'start' | 'success' | 'failure'; /** Print only this state (handlers with branches). */ state?: string }
  | { type: 'forEachQueued'; hops: HopSpec[] };

// ---------------------------------------------------------------- mock server

export interface ServerDefinition {
  baseUrl: string;
  /** Reject string bodies sent without `Content-Type: application/json` (what the http package does). */
  requireJsonContentType?: boolean;
  /** Simulated latency in ms per route (default 80). */
  latency?: number;
  data: Record<string, unknown>;
  routes: RouteDefinition[];
}

export interface RouteDefinition {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Path with {params}, e.g. /sessions/{id}/check-in */
  path: string;
  auth?: 'bearer';
  requiredBody?: string[];
  handler:
    | { type: 'static'; status: number; body: unknown }
    | { type: 'credentials'; collection: string; match: string[]; respond: Record<string, string>; failStatus: number; failBody: unknown }
    | { type: 'record'; collection: string; status: number; body: unknown };
}
