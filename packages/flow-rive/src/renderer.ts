// FlowRenderer on the official Rive web runtime: flow.riv draws everything, this module only writes its view model.
// The names it writes are listed in README.md ("The file's inputs").
import { Alignment, Fit, Layout, Rive, RuntimeLoader, type ViewModelInstance } from '@rive-app/canvas';
import type { FlowRenderer, NodeId, Trace } from '@arch-lab/core';
import { STAGES, stageNodes, type StageId } from './geometry';
import { DEFAULT_STRINGS, idleScene, planTrace, type PlanStrings, type Scene } from './plan';

/** Which palette flow.riv draws in. The canvas itself is transparent: the page's panel shows through. */
export type FlowTheme = 'light' | 'dark';

export interface FlowRiveOptions {
  /** Default 'dark'. Change it later with setTheme(). */
  theme?: FlowTheme;
  /** URL of flow.riv. Default: flow.riv next to this module. */
  src?: string;
  /** URL of the Rive runtime's rive.wasm. Default: rive.wasm next to this module. */
  wasmUrl?: string;
  /** URL of rive_fallback.wasm (browsers without wasm SIMD). Default: next to this module. */
  wasmFallbackUrl?: string;
  /** Texts the file shows that do not come from the trace. */
  strings?: Partial<PlanStrings & { roles: Partial<Record<NodeId, string>> }>;
  /** Give up loading after this long (ms). Default 15000. */
  loadTimeoutMs?: number;
}

/** The caption above each class name. */
export const DEFAULT_ROLES: Record<NodeId, string> = {
  ui: 'UI', bloc: 'Bloc', usecase: 'Use case', repo: 'Repository', service: 'Service',
  remote: 'Remote source', local: 'Local source', server: 'Server', storage: 'Storage',
};

/** Seconds, at speed 1. */
export const TIMING = {
  /** the packet along one edge */
  travel: 0.85,
  /** the packet crossing a node to the next edge's start */
  pass: 0.14,
  /** a pause after each hop lands */
  dwell: 0.22,
  /** how long a halted (offline) packet stays before playback goes on */
  haltHold: 0.7,
  /** reduced motion: how long each hop's end state shows */
  still: 0.5,
  /** the stage before the first hop */
  lead: 0.2,
} as const;

// Resolved against the built bundle (dist/index.js), where the build copies the wasm and flow.riv.
// Kept out of Vite's `new URL(literal, import.meta.url)` pattern on purpose, so nothing is inlined.
const here = import.meta.url;
const besideModule = (file: string) => new URL(file, here).href;

const NBSP = ' ';
const pad = (s: string) => (s ? `${NBSP}${s}${NBSP}` : '');

export class RiveFlowRenderer implements FlowRenderer {
  private readonly opts: FlowRiveOptions;
  private readonly strings: PlanStrings;
  private readonly roles: Record<NodeId, string>;
  private theme: FlowTheme;
  private rive: Rive | null = null;
  private vm: ViewModelInstance | null = null;
  private stage: StageId | null = null;
  private host: HTMLElement | null = null;
  private resizeObs: ResizeObserver | null = null;
  private reducedQuery: MediaQueryList | null = null;
  /** Bumped by reset()/destroy()/play(): a play whose generation is stale stops at its next await. */
  private gen = 0;
  /** Values last written, so a scene writes only what changed. */
  private written = new Map<string, string | number | boolean>();
  /** Ends a load still in flight (destroy() during mount()): mount() then resolves with nothing shown. */
  private abortLoad: (() => void) | null = null;

  constructor(opts: FlowRiveOptions = {}) {
    this.opts = opts;
    this.strings = { ...DEFAULT_STRINGS, ...(opts.strings?.queued ? { queued: opts.strings.queued } : {}) };
    this.roles = { ...DEFAULT_ROLES, ...(opts.strings?.roles ?? {}) };
    this.theme = opts.theme === 'light' ? 'light' : 'dark';
  }

  /** Switches the palette; works before or after mount() and during play(). */
  setTheme(theme: FlowTheme): void {
    this.theme = theme === 'light' ? 'light' : 'dark';
    this.writeTheme();
  }

  private writeTheme(): void {
    if (!this.stage) return;
    const light = this.theme === 'light';
    this.setBool('light', light);
    this.setBool('packet/light', light);
    for (const n of stageNodes(this.stage)) this.setBool(`${n}/light`, light);
  }

  async mount(el: HTMLElement, stageId: StageId): Promise<void> {
    if (this.rive) this.destroy();
    const layout = STAGES[stageId];
    if (!layout) throw new Error(`flow-rive: unknown stage ${String(stageId)}`);
    this.stage = stageId;

    // the picture is a left-to-right diagram whatever the page's direction
    const host = document.createElement('div');
    host.dir = 'ltr';
    host.className = 'flow-rive';
    host.style.cssText = 'position:relative;width:100%;height:100%;direction:ltr;';
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%;';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Data flow between the architecture layers');
    host.appendChild(canvas);
    el.appendChild(host);
    this.host = host;

    RuntimeLoader.setWasmUrl(this.opts.wasmUrl ?? besideModule('rive.wasm'));
    RuntimeLoader.setWasmFallbackUrl(this.opts.wasmFallbackUrl ?? besideModule('rive_fallback.wasm'));

    const gen = ++this.gen;
    const vm = await new Promise<ViewModelInstance | null>((resolve, reject) => {
      let settled = false;
      this.abortLoad = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(null);
      };
      const fail = (e: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      };
      const timer = setTimeout(() => fail(new Error('flow-rive: load timed out')), this.opts.loadTimeoutMs ?? 15000);
      const r = new Rive({
        src: this.opts.src ?? besideModule('flow.riv'),
        canvas,
        artboard: layout.artboard,
        stateMachine: 'Flow Machine',
        autoplay: true,
        autoBind: true,
        enableRiveAssetCDN: false,
        layout: new Layout({ fit: Fit.Contain, alignment: Alignment.Center }),
        onLoadError: (e) => fail(new Error(`flow-rive: could not load flow.riv (${String((e as { data?: unknown })?.data ?? e)})`)),
        onLoad: () => {
          if (settled) return;
          try {
            r.resizeDrawingSurfaceToCanvas();
            const vm = r.viewModelInstance;
            if (!vm) throw new Error('flow-rive: flow.riv has no view model instance');
            settled = true;
            clearTimeout(timer);
            resolve(vm);
          } catch (e) { fail(e); }
        },
      });
      this.rive = r;
    });
    this.abortLoad = null;
    if (!vm || gen !== this.gen) return; // destroyed while loading
    this.vm = vm;

    this.resizeObs = new ResizeObserver(() => this.rive?.resizeDrawingSurfaceToCanvas());
    this.resizeObs.observe(host);
    this.reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    this.writeTheme();
    // before any trace, each box names its layer
    for (const n of stageNodes(stageId)) {
      this.setStr(`${n}/role`, '');
      this.setStr(`${n}/label`, this.roles[n]);
    }
    this.apply(idleScene(stageId), 0);
  }

  async play(trace: Trace, opts: { speed?: number } = {}): Promise<void> {
    if (!this.vm || !this.stage) throw new Error('flow-rive: play() before mount()');
    if (trace.stageId !== this.stage) {
      console.warn(`flow-rive: a ${trace.stageId} trace on the ${this.stage} picture; nodes it does not draw are skipped`);
    }
    const gen = ++this.gen;
    const speed = Math.min(8, Math.max(0.1, opts.speed ?? 1));
    const plan = planTrace({ ...trace, stageId: this.stage }, this.strings);
    for (const s of plan.skipped) console.warn(`flow-rive: hop ${s.index} skipped: ${s.reason}`);

    const live = () => gen === this.gen && this.vm !== null;
    const sec = (s: number) => s / speed;

    for (const n of stageNodes(this.stage)) {
      this.setStr(`${n}/role`, this.roles[n]);
      this.setStr(`${n}/label`, trace.nodeLabels?.[n] ?? '');
    }
    this.apply(plan.start, 0);
    await wait(sec(TIMING.lead));

    let packetShown = false;
    for (const step of plan.steps) {
      if (!live()) return;
      const reduced = this.reduced();
      this.setBool('packet/still', reduced);

      // 1. to the start of this edge: a short glide across the node, or a jump when nothing is showing
      const glide = packetShown && !reduced ? sec(TIMING.pass) : 0;
      this.apply(step.depart, glide);
      packetShown = true;
      if (glide) await wait(glide);
      else await nextFrames(2);
      if (!live()) return;

      // 2. along the edge (reduced motion: straight to where it ends)
      const travel = reduced ? 0 : sec(TIMING.travel);
      this.setNum('hopSeconds', travel);
      this.setPoint(step.arrive.packet.at);
      if (travel) await wait(travel);
      else await nextFrames(2);
      if (!live()) return;

      // 3. it lands (or halts): nodes, link, badges, red packet
      this.apply(step.arrive, travel);
      if (step.stops) return;
      await wait(reduced ? sec(TIMING.still) : sec(step.halted ? TIMING.haltHold : TIMING.dwell));
    }
  }

  reset(): void {
    this.gen++;
    if (!this.vm || !this.stage) return;
    this.apply(idleScene(this.stage), 0);
    for (const n of stageNodes(this.stage)) {
      this.setStr(`${n}/role`, '');
      this.setStr(`${n}/label`, this.roles[n]);
    }
  }

  destroy(): void {
    this.gen++;
    this.abortLoad?.();
    this.abortLoad = null;
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    try { this.rive?.cleanup(); } catch { /* already gone */ }
    this.rive = null;
    this.vm = null;
    this.host?.remove();
    this.host = null;
    this.stage = null;
    this.written.clear();
  }

  // ---- writing the view model ----

  private reduced(): boolean {
    return this.reducedQuery?.matches ?? false;
  }

  /** Writes a whole scene; the packet glides to its point over `seconds` (0 jumps). */
  private apply(s: Scene, seconds: number): void {
    if (!this.stage) return;
    for (const n of stageNodes(this.stage)) {
      this.setEnum(`${n}/state`, s.nodes[n] ?? 'idle');
      this.setStr(`${n}/badge`, pad(s.badges[n] ?? ''));
    }
    this.setBool('linkDown', s.linkDown);
    this.setEnum('packet/kind', s.packet.kind);
    this.setEnum('packet/status', s.packet.status);
    this.setStr('packet/label', pad(s.packet.label));
    this.setBool('packet/labelBeside', s.packet.labelBeside);
    this.setNum('hopSeconds', seconds);
    this.setPoint(s.packet.at);
  }

  private setPoint(p: { x: number; y: number }): void {
    this.setNum('packetX', Math.round(p.x * 10) / 10);
    this.setNum('packetY', Math.round(p.y * 10) / 10);
  }

  /** `a/b` reaches property b of the nested view model a. A missing name is skipped, never thrown. */
  private target(path: string): { vm: ViewModelInstance; name: string } | null {
    if (!this.vm) return null;
    const parts = path.split('/');
    let vm: ViewModelInstance | null = this.vm;
    for (const p of parts.slice(0, -1)) vm = vm?.viewModel(p) ?? null;
    return vm ? { vm, name: parts[parts.length - 1] } : null;
  }

  private changed(path: string, v: string | number | boolean): boolean {
    if (this.written.get(path) === v) return false;
    this.written.set(path, v);
    return true;
  }

  private setStr(path: string, v: string): void {
    if (!this.changed(path, v)) return;
    const t = this.target(path);
    const p = t?.vm.string(t.name);
    if (p) p.value = v;
  }

  private setNum(path: string, v: number): void {
    if (!this.changed(path, v)) return;
    const t = this.target(path);
    const p = t?.vm.number(t.name);
    if (p) p.value = v;
  }

  private setBool(path: string, v: boolean): void {
    if (!this.changed(path, v)) return;
    const t = this.target(path);
    const p = t?.vm.boolean(t.name);
    if (p) p.value = v;
  }

  private setEnum(path: string, v: string): void {
    if (!this.changed(path, v)) return;
    const t = this.target(path);
    const p = t?.vm.enum(t.name);
    if (p) p.value = v;
  }
}

const wait = (seconds: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, seconds * 1000)));
const nextFrames = (n: number) =>
  new Promise<void>((r) => {
    const tick = (left: number) => (left <= 0 ? r() : requestAnimationFrame(() => tick(left - 1)));
    tick(n);
  });
