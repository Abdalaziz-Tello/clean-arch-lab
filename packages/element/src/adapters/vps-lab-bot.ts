import type { ActivityEvent, ActivityLogger, AuthAdapter, LabUser, SavedSession, StorageAdapter } from '../session';
import { LoginError, LocalStorageAdapter } from '../session';

/**
 * Adapter for a site that already runs the VPS-lab Telegram bot backend:
 * the student gets a code from the bot, logs in once, and the lab saves the session and every
 * action under that student on the server.
 *
 * Endpoints (same origin, cookie session):
 *   POST {base}/login {code}            -> { id, username, firstName } + HttpOnly cookie
 *   GET  {base}/me                      -> { id, username, firstName } | 401
 *   POST {base}/logout
 *   GET  {base}/arch/state              -> { state: string, updatedAt } | 404
 *   PUT  {base}/arch/state { state, baseUpdatedAt } -> { updatedAt } | 409 { updatedAt }
 *   POST {base}/arch/log { entries: ActivityEvent[] } -> { ok }
 *
 * A local copy is kept in localStorage so a reload never loses work, even offline; the server copy wins when it is newer.
 */
export interface VpsLabBotOptions {
  /** API base, default `/api/lab`. */
  base?: string;
  /** Link to the Telegram bot that hands out codes. */
  botUrl?: string;
  help?: AuthAdapter['help'];
}

export interface VpsLabBotAdapter {
  auth: AuthAdapter;
  storage: StorageAdapter;
  activity: ActivityLogger;
}

export function createVpsLabBotAdapter(opts: VpsLabBotOptions = {}): VpsLabBotAdapter {
  const base = (opts.base ?? '/api/lab').replace(/\/$/, '');
  const local = new LocalStorageAdapter('arch-lab:bot:');
  let serverUpdatedAt: number | null = null;
  let saving: Promise<void> = Promise.resolve();

  const toUser = (j: { id: number; username?: string | null; firstName?: string | null; dev?: boolean }): LabUser => ({
    id: j.id, username: j.username ?? undefined, name: j.firstName ?? j.username ?? undefined, ...(j.dev === true ? { dev: true } : {}),
  });
  const jsonReq = (method: string, body?: unknown, keepalive = false): RequestInit => ({
    method, credentials: 'same-origin', keepalive,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const auth: AuthAdapter = {
    help: opts.help ?? {
      en: 'Send any message to the Telegram bot to get your access code. The same code brings back your work on any device.',
      ar: 'أرسل أي رسالة إلى بوت تيليجرام لتحصل على رمز الدخول. الرمز نفسه يعيد عملك على أي جهاز.',
    },
    helpUrl: opts.botUrl,
    async me() {
      try {
        const r = await fetch(`${base}/me`, { credentials: 'same-origin' });
        if (!r.ok) return null;
        return toUser(await r.json());
      } catch {
        return null;
      }
    },
    async login(code) {
      let r: Response;
      try {
        r = await fetch(`${base}/login`, jsonReq('POST', { code }));
      } catch {
        throw new LoginError('network');
      }
      if (r.status === 401) throw new LoginError('invalid_code');
      if (r.status === 429) throw new LoginError('rate_limited');
      if (!r.ok) throw new LoginError('server_error');
      return toUser(await r.json());
    },
    async logout() {
      await fetch(`${base}/logout`, jsonReq('POST', {})).catch(() => undefined);
    },
  };

  const storage: StorageAdapter = {
    async load(id) {
      const mine = await local.load(id);
      try {
        const r = await fetch(`${base}/arch/state`, { credentials: 'same-origin' });
        if (r.status === 404) { serverUpdatedAt = null; return mine; }
        if (!r.ok) return mine;
        const j = (await r.json()) as { state: string; updatedAt: number };
        serverUpdatedAt = j.updatedAt;
        const remote = JSON.parse(j.state) as SavedSession;
        return !mine || remote.updatedAt >= mine.updatedAt ? remote : mine;
      } catch {
        return mine;
      }
    },
    save(id, s) {
      // keep saves ordered; the local copy is written first and never fails the save
      saving = saving.then(async () => {
        await local.save(id, s);
        const body = (baseUpdatedAt: number | null) => jsonReq('PUT', { state: JSON.stringify({ ...s, lastRun: trimRun(s.lastRun) }), baseUpdatedAt }, true);
        let r = await fetch(`${base}/arch/state`, body(serverUpdatedAt));
        if (r.status === 409) {
          // another tab or device saved meanwhile: this save is the newest action, so it wins
          const j = (await r.json().catch(() => ({}))) as { updatedAt?: number | null };
          serverUpdatedAt = j.updatedAt ?? null;
          r = await fetch(`${base}/arch/state`, body(serverUpdatedAt));
        }
        if (r.ok) serverUpdatedAt = ((await r.json()) as { updatedAt: number }).updatedAt;
        else if (r.status !== 429) throw new Error(`save failed: ${r.status}`);
      }).catch((e) => { console.warn('[arch-lab] server save failed; kept locally', e); });
      return saving;
    },
  };

  const activity: ActivityLogger = {
    async log(events: ActivityEvent[]) {
      for (let i = 0; i < events.length; i += 50) {
        const r = await fetch(`${base}/arch/log`, jsonReq('POST', { entries: events.slice(i, i + 50) }, true));
        if (!r.ok && r.status !== 429) throw new Error(`log failed: ${r.status}`);
      }
    },
  };

  return { auth, storage, activity };
}

/** Keep the server copy small: the console and packets of the last run, not every hop detail twice. */
function trimRun(r: SavedSession['lastRun']) {
  if (!r) return r;
  return { ...r, console: r.console.slice(-200), packets: r.packets.slice(-20), applied: r.applied.slice(0, 60) };
}
