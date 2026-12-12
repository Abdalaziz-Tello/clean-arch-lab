import type { DeviceState, Locale, RunResult, StageFiles, StageId, Trace, CheckResult, Diagnostic, Packet, ConsoleLine } from '@arch-lab/core';
import { emptyDevice } from '@arch-lab/core';

/** Everything a student has done, saved after each change. */
export interface SavedSession {
  version: 1;
  labId: string;
  stageId: StageId;
  stepId: string;
  /** Completed step ids, across stages. */
  completed: string[];
  /** Code per file per stage. Each stage keeps its own copy, so earlier stages stay as the student left them. */
  files: Partial<Record<StageId, StageFiles>>;
  installed: string[];
  device: DeviceState;
  online: boolean;
  scenarioId?: string;
  /** Terminal transcript (commands and output). */
  terminal: string[];
  lastRun?: RunSnapshot;
  updatedAt: number;
}

/** A RunResult without heavy parts, safe to persist. */
export interface RunSnapshot {
  stageId: StageId;
  stepId: string;
  scenarioId?: string;
  online: boolean;
  at: number;
  checks: CheckResult[];
  applied: CheckResult[];
  stepComplete: boolean;
  trace: Trace;
  packets: Packet[];
  console: ConsoleLine[];
  diagnostics: Diagnostic[];
  notes?: string[];
  compare?: RunResult['compare'];
  jobs?: RunResult['jobs'];
}

export function snapshot(r: RunResult): RunSnapshot {
  return {
    stageId: r.stageId, stepId: r.stepId, scenarioId: r.scenarioId, online: r.online, at: Date.now(),
    checks: r.checks, applied: r.applied, stepComplete: r.stepComplete, trace: r.trace, packets: r.packets, console: r.console,
    diagnostics: r.diagnostics.slice(0, 50), notes: r.notes, compare: r.compare, jobs: r.jobs,
  };
}

export function newSession(labId: string, stageId: StageId, stepId: string): SavedSession {
  return { version: 1, labId, stageId, stepId, completed: [], files: {}, installed: [], device: emptyDevice(), online: true, terminal: [], updatedAt: Date.now() };
}

// ------------------------------------------------------------------ storage

/** Where sessions are kept. The default is localStorage; see RestStorageAdapter and createVpsLabBotAdapter. */
export interface StorageAdapter {
  load(sessionId: string): Promise<SavedSession | null>;
  save(sessionId: string, session: SavedSession): Promise<void>;
}

export class LocalStorageAdapter implements StorageAdapter {
  constructor(private prefix = 'arch-lab:') {}
  async load(id: string) {
    try {
      const raw = localStorage.getItem(this.prefix + id);
      return raw ? (JSON.parse(raw) as SavedSession) : null;
    } catch {
      return null;
    }
  }
  async save(id: string, s: SavedSession) {
    try {
      localStorage.setItem(this.prefix + id, JSON.stringify(s));
    } catch {
      // quota: drop the heavy last run and retry once
      localStorage.setItem(this.prefix + id, JSON.stringify({ ...s, lastRun: undefined }));
    }
  }
}

/**
 * Example REST adapter: GET {baseUrl}/{sessionId} returns the session JSON (404 when new),
 * PUT {baseUrl}/{sessionId} stores it. Add auth headers through `headers`.
 */
export class RestStorageAdapter implements StorageAdapter {
  constructor(private baseUrl: string, private headers: Record<string, string> = {}) {}
  async load(id: string) {
    const r = await fetch(`${this.baseUrl}/${encodeURIComponent(id)}`, { headers: this.headers, credentials: 'include' });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`load failed: ${r.status}`);
    return (await r.json()) as SavedSession;
  }
  async save(id: string, s: SavedSession) {
    const r = await fetch(`${this.baseUrl}/${encodeURIComponent(id)}`, {
      method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json', ...this.headers }, body: JSON.stringify(s),
    });
    if (!r.ok) throw new Error(`save failed: ${r.status}`);
  }
}

// ------------------------------------------------------------------ auth + activity

export interface LabUser {
  id: string | number; name?: string; username?: string;
  /** Developer session (the site's local dev code): every stage and step opens without completing the previous ones. */
  dev?: boolean;
}

/** Optional login gate. When set, the lab shows a code form until `me()` returns a user. */
export interface AuthAdapter {
  me(): Promise<LabUser | null>;
  login(code: string): Promise<LabUser>;
  logout(): Promise<void>;
  /** Text under the code field explaining how to get a code (per locale). */
  help?: Partial<Record<Locale, string>>;
  /** Link shown next to the help text, e.g. the Telegram bot. */
  helpUrl?: string;
}

/** One thing the student did. */
export interface ActivityEvent {
  ts: number;
  stage: StageId;
  step: string;
  kind: 'run' | 'terminal' | 'step-complete' | 'stage-enter' | 'scenario' | 'online' | 'wipe-device' | 'open' | 'reset';
  data: Record<string, unknown>;
}

/** Receives every activity event (batched). */
export interface ActivityLogger {
  log(events: ActivityEvent[]): Promise<void>;
}

export class LoginError extends Error {
  constructor(public code: 'invalid_code' | 'rate_limited' | 'network' | 'server_error', message?: string) {
    super(message ?? code);
  }
}
