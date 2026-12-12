import type { CheckResult, Diagnostic, Packet, StorageFileView, DeviceState, CompareResult, JobsResult } from '@arch-lab/core';
import { storageViews, readQueue } from '@arch-lab/core';
import { h, ltr } from './dom';
import type { RunSnapshot } from './session';

export interface PanelCtx {
  t(key: string, vars?: Record<string, string | number | undefined>): string;
  /** Translate a value if it is a known string key, else return it as is. */
  tv(v: string): string;
  goto(file: string, line: number): void;
}

const loc = (ctx: PanelCtx, file?: string, line?: number) =>
  file ? h('button', { class: 'al-loc', type: 'button', onclick: () => ctx.goto(file, line ?? 1) }, ltr(`${file.split('/').pop()}:${line ?? 1}`)) : null;

export function consolePanel(ctx: PanelCtx, run: RunSnapshot | undefined): HTMLElement {
  if (!run) return h('div', { class: 'al-empty' }, ctx.t('console.empty'));
  const root = h('div', { class: 'al-console' });
  root.append(h('div', { class: 'al-prediction-banner' }, h('span', { class: 'al-badge' }, ctx.t('app.prediction')), ' ', ctx.t('app.predictionNote')));
  for (const l of run.console) {
    root.append(h('div', { class: `al-line al-${l.kind}` }, h('span', { class: 'al-text', dir: 'ltr' }, l.text), loc(ctx, l.file, l.line)));
  }
  if (run.notes?.length) {
    root.append(h('div', { class: 'al-notes' }, h('strong', {}, ctx.t('console.notes')), h('ul', {}, run.notes.map((n) => h('li', {}, n)))));
  }
  const det = h('details', { class: 'al-applied' }, h('summary', {}, ctx.t('console.applied', { count: run.applied.length })));
  det.append(checkList(ctx, run.applied));
  root.append(det);
  return root;
}

export function checkList(ctx: PanelCtx, checks: CheckResult[]): HTMLElement {
  return h('ul', { class: 'al-checks' }, checks.map((c) =>
    h('li', { class: `al-check al-${c.status}` },
      h('span', { class: 'al-check-icon', 'aria-label': ctx.t('check.' + c.status) }, c.status === 'pass' ? '✓' : c.status === 'fail' ? '✕' : '?'),
      h('div', {},
        h('div', { class: 'al-check-label', dir: 'auto' }, c.label),
        c.status !== 'pass' && c.message ? h('div', { class: 'al-check-msg' }, c.message, ' ', loc(ctx, c.file, c.line)) : null,
      ),
    )));
}

const pretty = (v: unknown) => (v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v, null, 2));

export function networkPanel(ctx: PanelCtx, run: RunSnapshot | undefined, compare?: CompareResult): HTMLElement {
  const root = h('div', { class: 'al-network' });
  if (compare) root.append(comparePanel(ctx, compare));
  const packets = run?.packets ?? [];
  if (!packets.length) { root.append(h('div', { class: 'al-empty' }, ctx.t('network.empty'))); return root; }
  for (const p of packets) root.append(packetView(ctx, p, packets.length === 1));
  return root;
}

function packetView(ctx: PanelCtx, p: Packet, open: boolean): HTMLElement {
  const ok = p.status != null && p.status >= 200 && p.status < 300;
  const det = h('details', { class: `al-packet ${p.error || !ok ? 'al-bad' : 'al-good'}`, open },
    h('summary', {},
      h('span', { class: 'al-method' }, p.method), ' ', ltr(p.url, 'al-url'), ' ',
      h('span', { class: 'al-status' }, p.status != null ? `${p.status} ${p.statusText ?? ''}` : '✕'), ' ',
      h('span', { class: 'al-time' }, ctx.t('network.timing', { ms: p.timeMs })),
      h('span', { class: 'al-client' }, p.client),
    ),
  );
  const grid = h('div', { class: 'al-packet-grid' });
  grid.append(
    h('section', {}, h('h4', {}, ctx.t('network.request')),
      h('div', { class: 'al-kv-title' }, ctx.t('network.headers')), kv(p.requestHeaders),
      p.requestBody !== undefined ? [h('div', { class: 'al-kv-title' }, `${ctx.t('network.body')} (${p.bodyKind})`), h('pre', { dir: 'ltr' }, pretty(p.requestBody))] : null,
      p.timeout ? h('div', { class: 'al-muted' }, `connectTimeout: ${p.timeout}`) : null),
    h('section', {}, h('h4', {}, ctx.t('network.response')),
      p.error ? h('pre', { class: 'al-error', dir: 'ltr' }, p.error) : null,
      p.responseHeaders ? [h('div', { class: 'al-kv-title' }, ctx.t('network.headers')), kv(p.responseHeaders)] : null,
      p.responseBody !== undefined && p.responseBody !== null ? [h('div', { class: 'al-kv-title' }, ctx.t('network.body')), h('pre', { dir: 'ltr' }, pretty(p.responseBody))] : null),
  );
  det.append(grid, h('div', { class: 'al-muted' }, ctx.t('network.source', { file: p.source.file, line: p.source.line }), ' ', loc(ctx, p.source.file, p.source.line)));
  return det;
}

function kv(o: Record<string, string>): HTMLElement {
  const entries = Object.entries(o);
  if (!entries.length) return h('div', { class: 'al-muted' }, '-');
  return h('table', { class: 'al-kv', dir: 'ltr' }, entries.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, v))));
}

export function comparePanel(ctx: PanelCtx, c: CompareResult): HTMLElement {
  const root = h('div', { class: 'al-compare' }, h('h3', {}, ctx.t('compare.title')));
  if (c.error) { root.append(h('div', { class: 'al-error' }, c.error)); return root; }
  root.append(h('table', { class: 'al-compare-table' },
    h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'package:http (auth_service_http.dart)'), h('th', {}, 'package:dio (auth_service.dart)'))),
    h('tbody', {}, c.rows.map((r) => h('tr', {}, h('th', {}, ctx.tv(r.key)), h('td', {}, cell(ctx, r.http)), h('td', {}, cell(ctx, r.dio))))),
  ));
  return root;
}

const cell = (ctx: PanelCtx, v: string) => (/^compare\./.test(v) ? ctx.tv(v) : ltr(v));

export function storagePanel(ctx: PanelCtx, device: DeviceState, opts: { platform: 'android' | 'ios'; sideBySide: boolean; onPlatform(p: 'android' | 'ios'): void; onWipe(): void }): HTMLElement {
  const views = storageViews(device);
  const root = h('div', { class: 'al-storage' });
  root.append(h('div', { class: 'al-storage-bar' },
    h('span', {}, ctx.t('storage.platform') + ': '),
    ...(['android', 'ios'] as const).map((p) => h('button', { type: 'button', class: `al-chip ${opts.platform === p ? 'al-on' : ''}`, onclick: () => opts.onPlatform(p) }, p === 'android' ? 'Android' : 'iOS')),
    h('button', { type: 'button', class: 'al-chip al-danger', onclick: opts.onWipe }, ctx.t('storage.wipe')),
  ));
  const mine = views.filter((v) => v.platform === opts.platform);
  const prefs = mine.filter((v) => !v.encrypted);
  const secure = mine.filter((v) => v.encrypted);
  if (opts.sideBySide) {
    root.append(h('div', { class: 'al-side' },
      h('div', {}, h('h4', {}, ctx.t('storage.before')), prefs.map((v) => fileView(ctx, v))),
      h('div', {}, h('h4', {}, ctx.t('storage.after')), secure.map((v) => fileView(ctx, v))),
    ));
  } else {
    root.append(...prefs.map((v) => fileView(ctx, v)), ...secure.filter((v) => !v.empty).map((v) => fileView(ctx, v)));
  }
  // pending queue: any prefs value that holds a JSON list of check-ins
  const queueKeys = Object.keys(device.prefs).filter((k) => readQueue(device, k).some((x) => x && typeof x === 'object' && 'sessionId' in x));
  const q = h('div', { class: 'al-queue' }, h('h4', {}, ctx.t('storage.queue')));
  if (!queueKeys.length) q.append(h('div', { class: 'al-muted' }, ctx.t('storage.queueEmpty')));
  for (const k of queueKeys) {
    q.append(h('div', { class: 'al-muted' }, ltr(`prefs['${k}']`)), h('table', { class: 'al-kv', dir: 'ltr' },
      h('tr', {}, h('th', {}, '#'), h('th', {}, 'sessionId'), h('th', {}, 'checkedAt')),
      readQueue(device, k).map((it, i) => h('tr', {}, h('td', {}, String(i + 1)), h('td', {}, it.sessionId), h('td', {}, it.checkedAt)))));
  }
  root.append(q);
  return root;
}

function fileView(ctx: PanelCtx, v: StorageFileView): HTMLElement {
  return h('div', { class: `al-file ${v.encrypted ? 'al-enc' : 'al-plain'}` },
    h('div', { class: 'al-file-head' }, ltr(v.path, 'al-path'), h('span', { class: 'al-badge' }, ctx.t(v.encrypted ? 'storage.encrypted' : 'storage.plain'))),
    h('pre', { dir: 'ltr' }, v.empty ? ctx.t('storage.emptyFile') : v.content),
    h('div', { class: 'al-note' }, ctx.t(v.noteKey)),
  );
}

export function problemsPanel(ctx: PanelCtx, diags: Diagnostic[], failing: CheckResult[]): HTMLElement {
  if (!diags.length && !failing.length) return h('div', { class: 'al-empty' }, ctx.t('problems.empty'));
  return h('ul', { class: 'al-problems' },
    diags.map((d) => h('li', { class: `al-${d.severity}` }, h('span', { class: 'al-sev' }, d.severity === 'error' ? '✕' : '!'), h('span', { dir: 'ltr' }, d.message), d.code ? h('span', { class: 'al-muted' }, ` ${d.code}`) : null, ' ', loc(ctx, d.file, d.line))),
    failing.map((c) => h('li', { class: `al-check-${c.status}` }, h('span', { class: 'al-sev' }, c.status === 'fail' ? '✕' : '?'), h('span', {}, c.message ?? c.label), ' ', loc(ctx, c.file, c.line))),
  );
}

export function jobsPanel(ctx: PanelCtx, j: JobsResult): HTMLElement {
  return h('div', { class: 'al-jobs' },
    h('h3', {}, ctx.t('jobs.title', { class: j.class, count: j.jobs.length })),
    j.jobs.map((job) => h('div', { class: 'al-job' }, h('h4', {}, ctx.t('jobs.' + job.kind)), h('ul', {}, job.evidence.map((e) => h('li', { dir: 'ltr' }, e))))),
  );
}
