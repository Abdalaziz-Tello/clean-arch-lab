// Demo: every fixture, played through the built renderer (dist/index.js), the same file the lab loads.
import type { FlowRenderer, Trace } from '@arch-lab/core';
// @ts-expect-error the built bundle has no .d.ts; its types are src/index.ts
import { createFlowRenderer } from '../dist/index.js';

const own = import.meta.glob<Trace>('../fixtures/*.json', { eager: true, import: 'default' });
const lab = import.meta.glob<Trace>('../../../labs/flutter-clean-arch/flow/fixtures/*.json', { eager: true, import: 'default' });

interface Fixture { name: string; source: string; trace: Trace }
const fixtures: Fixture[] = [
  // names are unique across both folders: lab/<file> and flow-rive/<file>
  ...Object.entries(lab).map(([p, trace]) => ({ name: `lab/${p.split('/').pop()!.replace('.json', '')}`, source: 'lab fixtures (engine)', trace })),
  ...Object.entries(own).map(([p, trace]) => ({ name: `flow-rive/${p.split('/').pop()!.replace('.json', '')}`, source: 'flow-rive fixtures', trace })),
].sort((a, b) => a.source.localeCompare(b.source) || a.name.localeCompare(b.name));

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const panel = $('panel');
const info = $('info');
const speedSel = $<HTMLSelectElement>('speed');

let renderer: ReturnType<typeof createFlowRenderer> | null = null;
const theme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark') as 'light' | 'dark';
let mountedStage: Trace['stageId'] | null = null;
let current: Fixture | null = null;
let runId = 0;

async function ensureStage(stage: Trace['stageId']): Promise<FlowRenderer> {
  if (renderer && mountedStage === stage) return renderer;
  renderer?.destroy();
  renderer = createFlowRenderer({ theme: theme() });
  mountedStage = stage;
  (window as unknown as { flowRenderer: unknown }).flowRenderer = renderer; // for scripted checks
  await renderer.mount(panel, stage);
  return renderer;
}

function describe(f: Fixture, state: string): void {
  const t = f.trace;
  const stop = t.stoppedAt ? `\n<b>stoppedAt</b> ${t.stoppedAt.node}: ${t.stoppedAt.reason}` : '';
  info.innerHTML = `<b>${f.name}</b> · ${t.stageId} · ${t.hops.length} hops · ${state}${stop}`.replace(/&(?!amp;)/g, '&amp;');
}

async function play(f: Fixture, speed = Number(speedSel.value) || 1): Promise<void> {
  const id = ++runId;
  current = f;
  document.querySelectorAll('#list button').forEach((b) => b.setAttribute('aria-current', String(b.textContent === f.name)));
  describe(f, 'loading…');
  const r = await ensureStage(f.trace.stageId);
  if (id !== runId) return;
  r.reset();
  describe(f, 'playing…');
  const t0 = performance.now();
  await r.play(f.trace, { speed });
  if (id !== runId) return;
  describe(f, `done in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}

const list = $('list');
let lastSource = '';
for (const f of fixtures) {
  if (f.source !== lastSource) {
    const h = document.createElement('div');
    h.className = 'src';
    h.textContent = f.source;
    list.appendChild(h);
    lastSource = f.source;
  }
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = f.name;
  b.onclick = () => void play(f);
  list.appendChild(b);
}

$('play').onclick = () => { if (current) void play(current); };
$('reset').onclick = () => { runId++; renderer?.reset(); if (current) describe(current, 'reset'); };
$<HTMLInputElement>('light').onchange = (e) => {
  document.documentElement.dataset.theme = (e.target as HTMLInputElement).checked ? 'light' : 'dark';
  renderer?.setTheme(theme());
};
$<HTMLInputElement>('rtl').onchange = (e) => { document.documentElement.dir = (e.target as HTMLInputElement).checked ? 'rtl' : 'ltr'; };

// for scripted checks (test/screens.mjs): play a fixture by name and wait for it to finish
(window as unknown as { demo: unknown }).demo = {
  names: fixtures.map((f) => f.name),
  play: (name: string, speed = 1) => {
    const f = fixtures.find((x) => x.name === name);
    if (!f) throw new Error(`no fixture ${name}`);
    return play(f, speed);
  },
};

if (fixtures[0]) void play(fixtures[0]);
