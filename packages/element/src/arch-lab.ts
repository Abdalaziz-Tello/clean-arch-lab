import {
  createEngine, enterStage, loadLab, loc, fill, makeT, emptyDevice, stepChecks,
  type Engine, type FlowRenderer, type LabDefinition, type Locale, type ResolvedLab, type RunResult, type StageDefinition,
  type StageFiles, type StageId, type StepDefinition, type Diagnostic, type CheckResult, type Trace,
} from '@arch-lab/core';
import { monaco } from './monaco';
import { browserParser } from './parser-browser';
import { h, ltr, markdown } from './dom';
import { UI } from './strings';
import { SvgFlowRenderer } from './flow-svg';
import { consolePanel, networkPanel, storagePanel, problemsPanel, jobsPanel, checkList, type PanelCtx } from './panels';
import {
  LocalStorageAdapter, LoginError, newSession, snapshot,
  type ActivityEvent, type ActivityLogger, type AuthAdapter, type LabUser, type SavedSession, type StorageAdapter,
} from './session';
import css from './styles.css?inline';

/** Optional hook called after every run. Return notes to append to the console as reviewer notes. */
export type OnRunHook = (ctx: { stageId: StageId; stepId: string; files: StageFiles; analysis: RunResult }) => Promise<{ notes?: string[] } | void> | { notes?: string[] } | void;

/** lab.json "flowRenderer" export: called with the locale and localized node captions. */
type LabRendererFactory = (opts: { locale: Locale; theme: 'light' | 'dark'; strings: { roles: Record<string, string> } }) => FlowRenderer & { setTheme?(theme: 'light' | 'dark'): void };

type PanelId = 'console' | 'flow' | 'network' | 'storage' | 'terminal' | 'problems' | 'jobs';
const ALL_PANELS: PanelId[] = ['console', 'flow', 'network', 'storage', 'terminal', 'problems'];

const STYLE_ID = 'arch-lab-styles';

/**
 * <arch-lab lab="lab.json" session-id="..." locale="ar|en" theme="dark|light" flow="auto|svg|none">
 *
 * Properties: storage (StorageAdapter), auth (AuthAdapter), activity (ActivityLogger), flowRenderer (FlowRenderer | null), onRun.
 * `flow="none"` or `flowRenderer = null` turns the flow view off: no Flow tab, no renderer is loaded.
 * `flow="svg"` ignores the lab's own renderer (lab.json flowRenderer) and draws the built-in SVG.
 * Events: `progress` {stageId, stepId, completed}, `run` {result}, `complete` {}.
 */
export class ArchLabElement extends HTMLElement {
  static get observedAttributes() { return ['locale', 'theme', 'flow']; }

  storage: StorageAdapter = new LocalStorageAdapter();
  auth?: AuthAdapter;
  activity?: ActivityLogger;
  /** Your own flow renderer. `null` turns the flow view off; undefined uses the lab's renderer, else the built-in SVG. */
  flowRenderer?: FlowRenderer | null;
  private labRendererFactory?: LabRendererFactory;
  private labDef?: LabDefinition;
  private labRendererTried = false;
  private showAllPanels = false;
  private stepsOpen = false;
  onRun?: OnRunHook;
  /** Lab definition object (alternative to the `lab` attribute). */
  labDefinition?: LabDefinition;
  /** Base URL for relative paths in an object lab (defaults to the page URL). */
  labBase?: string;

  private engine?: Engine;
  private lab?: ResolvedLab;
  private s!: SavedSession;
  private user: LabUser | null = null;
  private renderer?: FlowRenderer;
  private rendererStage?: StageId;
  private editor?: import('monaco-editor').editor.IStandaloneCodeEditor;
  private models = new Map<string, import('monaco-editor').editor.ITextModel>();
  private openTabs: string[] = [];
  private activeTab?: string;
  private panel: PanelId = 'console';
  private diagnostics: Diagnostic[] = [];
  private analyzeTimer = 0;
  private saveTimer = 0;
  private pending: ActivityEvent[] = [];
  private flushTimer = 0;
  private running = false;
  private platform: 'android' | 'ios' = 'android';
  private saveState: 'saved' | 'saving' | 'offline' = 'saved';
  private els: Record<string, HTMLElement> = {};
  private started = false;
  private onKey = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && this.contains(document.activeElement)) { e.preventDefault(); void this.run(); }
  };

  private onHide = () => { if (this.s) { void this.storage.save(this.sessionId(), this.s); void this.flushActivity(); } };

  get locale(): Locale { return this.getAttribute('locale') === 'ar' ? 'ar' : 'en'; }

  attributeChangedCallback(name: string) {
    // Let the page's styles for the new theme apply, then read the tokens.
    if (name === 'theme') {
      requestAnimationFrame(() => monaco.editor.setTheme(this.monacoTheme()));
      (this.renderer as { setTheme?(t: 'light' | 'dark'): void } | undefined)?.setTheme?.(this.themeName());
      return;
    }
    if (name === 'flow') {
      if (this.renderer && this.renderer !== this.flowRenderer) this.renderer.destroy();
      this.renderer = undefined;
      this.rendererStage = undefined;
      if (this.els.flowHost) this.els.flowHost.replaceChildren();
      if (this.started && this.s && this.els.root) this.renderBottom();
      return;
    }
    if (!this.started || !this.lab || !this.s) return;
    this.rendererStage = undefined; // remount so node labels and direction follow the new locale
    if (this.labRendererFactory && this.renderer && this.renderer !== this.flowRenderer) {
      this.renderer.destroy(); // the lab's renderer bakes in localized captions: build it again
      this.renderer = undefined;
    }
    this.els.flowHost?.setAttribute('dir', this.locale === 'ar' ? 'rtl' : 'ltr');
    this.renderAll();
  }

  connectedCallback() {
    if (this.started) return;
    this.started = true;
    if (!document.getElementById(STYLE_ID)) document.head.append(h('style', { id: STYLE_ID }, css));
    this.classList.add('al-host');
    document.addEventListener('keydown', this.onKey);
    window.addEventListener('pagehide', this.onHide);
    queueMicrotask(() => void this.init());
  }

  disconnectedCallback() {
    document.removeEventListener('keydown', this.onKey);
    window.removeEventListener('pagehide', this.onHide);
    void this.flushActivity();
    this.renderer?.destroy();
    this.editor?.dispose();
    this.models.forEach((m) => m.dispose());
  }

  // ------------------------------------------------------------------ i18n

  private t = (key: string, vars: Record<string, string | number | undefined> = {}): string => {
    const lab = this.lab?.strings ?? {};
    const table = { ...UI.en, ...(lab.en ?? {}), ...UI[this.locale], ...(lab[this.locale] ?? {}) };
    return fill(table[key] ?? key, vars);
  };
  private tv = (v: string) => (this.t(v) !== v ? this.t(v) : v);

  // ------------------------------------------------------------------ boot

  private async init() {
    this.replaceChildren(h('div', { class: 'al-boot' }, this.t('app.loading')));
    try {
      const { def, fetchText } = await this.resolveLabSource();
      const [lab, parser] = await Promise.all([loadLab(def, fetchText), browserParser()]);
      this.lab = lab;
      this.engine = createEngine(lab, parser);
      this.labDef = def;
      void fetchText;
      if (this.auth) {
        this.user = await this.auth.me();
        if (!this.user) return this.renderLogin();
      }
      await this.startSession();
    } catch (e) {
      console.error(e);
      this.replaceChildren(h('div', { class: 'al-boot al-error' }, this.t('app.loadError', { error: String((e as Error).message ?? e) })));
    }
  }

  private async resolveLabSource(): Promise<{ def: LabDefinition; fetchText: (p: string) => Promise<string>; base: string }> {
    const attr = this.getAttribute('lab');
    let def = this.labDefinition;
    let base = this.labBase ?? document.baseURI;
    if (!def && attr) {
      if (attr.trim().startsWith('{')) def = JSON.parse(attr) as LabDefinition;
      else {
        base = new URL(attr, document.baseURI).href;
        const r = await fetch(base);
        if (!r.ok) throw new Error(`${attr}: HTTP ${r.status}`);
        def = (await r.json()) as LabDefinition;
      }
    }
    if (!def) throw new Error('missing lab attribute');
    const fetchText = async (p: string) => {
      const r = await fetch(new URL(p, base));
      if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
      return r.text();
    };
    return { def, fetchText, base };
  }

  /** No flow view at all: `flow="none"` or `flowRenderer = null`. */
  private get flowOff(): boolean { return this.flowRenderer === null || this.getAttribute('flow') === 'none'; }

  /**
   * Load the lab's own FlowRenderer module (lab.json flowRenderer) the first time the Flow tab needs it; fall back to SVG.
   * Skipped when the host set its own renderer, turned the flow off, or asked for the built-in SVG (`flow="svg"`).
   */
  private async loadLabRenderer(def: LabDefinition | undefined): Promise<LabRendererFactory | undefined> {
    if (!def?.flowRenderer || this.flowRenderer !== undefined || this.getAttribute('flow') === 'svg' || this.flowOff) return undefined;
    try {
      const attr = this.getAttribute('lab');
      const base = attr && !attr.trim().startsWith('{') ? new URL(attr, document.baseURI).href : (this.labBase ?? document.baseURI);
      const mod = await import(/* @vite-ignore */ new URL(def.flowRenderer.module, base).href);
      const factory = mod[def.flowRenderer.export ?? 'createFlowRenderer'] ?? mod.default;
      return typeof factory === 'function' ? factory : undefined;
    } catch (e) {
      console.warn('[arch-lab] custom flow renderer failed to load, using SVG', e);
      return undefined;
    }
  }

  private renderLogin(error?: string) {
    const input = h('input', { class: 'al-input', dir: 'ltr', autocomplete: 'one-time-code', placeholder: 'XXXX-XXXX', 'aria-label': this.t('login.code'), maxlength: 32 });
    const msg = h('div', { class: 'al-login-error', role: 'alert' }, error ?? '');
    const btn = h('button', { class: 'al-btn al-primary', type: 'submit' }, this.t('login.submit'));
    const form = h('form', { class: 'al-login', onsubmit: async (e: Event) => {
      e.preventDefault();
      btn.setAttribute('disabled', '');
      try {
        this.user = await this.auth!.login(input.value);
        await this.startSession();
      } catch (err) {
        const code = err instanceof LoginError ? err.code : 'server_error';
        msg.textContent = this.t('login.' + code);
        btn.removeAttribute('disabled');
      }
    } },
      h('h2', {}, loc(this.lab!.title, this.locale)),
      h('h3', {}, this.t('login.title')),
      h('label', {}, this.t('login.code'), input),
      btn, msg,
      this.auth?.help ? h('p', { class: 'al-muted' }, this.auth.help[this.locale] ?? this.auth.help.en ?? '') : null,
      this.auth?.helpUrl ? h('a', { href: this.auth.helpUrl, target: '_blank', rel: 'noopener', class: 'al-btn' }, this.t('login.openBot')) : null,
    );
    this.replaceChildren(h('div', { class: 'al-root al-login-wrap', dir: this.locale === 'ar' ? 'rtl' : 'ltr' }, form));
    input.focus();
  }

  private sessionId() {
    return this.getAttribute('session-id') ?? (this.user ? `user-${this.user.id}` : 'default');
  }

  private async startSession() {
    const lab = this.lab!;
    const first = lab.stages[0];
    const saved = await this.storage.load(this.sessionId()).catch(() => null);
    this.s = saved && saved.labId === lab.id ? saved : newSession(lab.id, first.id, first.steps[0].id);
    this.s.device ??= emptyDevice();
    if (!lab.stages.some((x) => x.id === this.s.stageId)) { this.s.stageId = first.id; this.s.stepId = first.steps[0].id; }
    this.ensureStageFiles(this.s.stageId);
    this.buildLayout();
    this.openStepTabs();
    this.diagnostics = this.engine!.analyze({ files: this.files(), installed: this.s.installed });
    this.resetPanel();
    this.renderAll();
    this.analyzeNow();
    this.log('open', { session: this.sessionId() });
    this.emit('progress');
  }

  private stage(): StageDefinition { return this.lab!.stages.find((x) => x.id === this.s.stageId)!; }
  private step(): StepDefinition { const st = this.stage(); return st.steps.find((x) => x.id === this.s.stepId) ?? st.steps[0]; }
  private files(): StageFiles { return this.s.files[this.s.stageId]!; }

  private ensureStageFiles(id: StageId) {
    if (!this.s.files[id]) this.s.files[id] = enterStage(this.lab!, id, this.s.files);
  }

  // ------------------------------------------------------------------ layout

  private buildLayout() {
    const dir = this.locale === 'ar' ? 'rtl' : 'ltr';
    const root = h('div', { class: 'al-root', dir });
    const top = h('header', { class: 'al-top' });
    const stages = h('nav', { class: 'al-stages', 'aria-label': 'stages' });
    const controls = h('div', { class: 'al-controls' });
    top.append(h('div', { class: 'al-title' }), stages, controls);
    const side = h('aside', { class: 'al-side-panel' });
    const tabs = h('div', { class: 'al-tabs', role: 'tablist' });
    const editorHost = h('div', { class: 'al-editor', dir: 'ltr' });
    const bottomTabs = h('div', { class: 'al-bottom-tabs', role: 'tablist' });
    const bottom = h('div', { class: 'al-bottom-body' });
    const flowHost = h('div', { class: 'al-flow-host', dir });
    const main = h('main', { class: 'al-main' }, tabs, editorHost, h('section', { class: 'al-bottom' }, bottomTabs, bottom, flowHost));
    const status = h('footer', { class: 'al-status' });
    root.append(top, h('div', { class: 'al-body' }, side, main), status);
    this.replaceChildren(root);
    this.els = { root, top, stages, controls, side, tabs, editorHost, bottomTabs, bottom, flowHost, status };

    this.editor = monaco.editor.create(editorHost, {
      automaticLayout: true, minimap: { enabled: false }, fontSize: 13, theme: this.monacoTheme(), scrollBeyondLastLine: false,
      tabSize: 2, renderWhitespace: 'none', wordWrap: 'off', fixedOverflowWidgets: true,
      // The wheel scrolls the page once the editor is at its top or bottom, instead of being swallowed by Monaco.
      scrollbar: { alwaysConsumeMouseWheel: false },
    });
    this.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => void this.run());
  }

  private renderAll() {
    if (!this.els.root) return;
    this.els.root.setAttribute('dir', this.locale === 'ar' ? 'rtl' : 'ltr');
    this.renderTop();
    this.renderSide();
    this.renderTabs();
    this.renderBottom();
    this.renderStatus();
  }

  private renderTop() {
    const lab = this.lab!;
    this.els.top.querySelector('.al-title')!.replaceChildren(h('strong', {}, loc(lab.title, this.locale)));
    const reached = lab.stages.filter((s) => this.s.files[s.id]).map((s) => s.id);
    // One dropdown instead of a row of stage buttons: the top bar stays on one line.
    const stageSelect = h('select', {
      class: 'al-select al-stage-select', 'aria-label': this.t('top.stage'),
      onchange: (e: Event) => this.gotoStage((e.target as HTMLSelectElement).value as StageId),
    }, lab.stages.map((st) => {
      const done = st.steps.every((x) => this.s.completed.includes(x.id));
      const can = reached.includes(st.id) || this.dev;
      return h('option', { value: st.id, selected: st.id === this.s.stageId, disabled: !can, title: can ? '' : this.t('stage.locked') },
        `${done ? '✓ ' : ''}${loc(st.title, this.locale)}${can ? '' : ' 🔒'}`);
    }));
    this.els.stages.replaceChildren(stageSelect);
    const st = this.stage();
    const select = h('select', { class: 'al-select', 'aria-label': this.t('top.scenario'), onchange: (e: Event) => {
      this.s.scenarioId = (e.target as HTMLSelectElement).value;
      this.log('scenario', { scenario: this.s.scenarioId });
      this.touch();
    } }, st.scenarios.map((sc) => h('option', { value: sc.id, selected: sc.id === this.currentScenario() }, loc(sc.title, this.locale))));
    const online = h('button', {
      type: 'button', class: `al-toggle ${this.s.online ? 'al-online' : 'al-offline'}`, 'aria-pressed': String(this.s.online),
      onclick: () => { this.s.online = !this.s.online; this.log('online', { online: this.s.online }); this.touch(); this.renderTop(); },
    }, h('span', { class: 'al-dot' }), this.s.online ? this.t('top.online') : this.t('top.offline'));
    const run = h('button', { type: 'button', class: 'al-btn al-primary al-run', disabled: this.running, onclick: () => void this.run(), title: 'Ctrl/⌘ + Enter' },
      '▶ ', this.running ? this.t('top.running') : this.t('top.run'));
    this.els.controls.replaceChildren(
      h('label', { class: 'al-field', title: this.t('top.scenario') }, select), online, run,
      ...(this.user ? [h('span', { class: 'al-user' }, this.user.name ?? String(this.user.id), ' ', h('button', { type: 'button', class: 'al-link', onclick: () => void this.logout() }, this.t('top.logout')))] : []),
    );
  }

  private currentScenario(): string {
    const st = this.stage();
    const id = this.s.scenarioId;
    return id && st.scenarios.some((x) => x.id === id) ? id : this.step().scenario ?? st.scenarios[0]?.id ?? '';
  }

  private renderSide() {
    const st = this.stage();
    const step = this.step();
    const firstOpen = st.steps.findIndex((x) => !this.s.completed.includes(x.id));
    const steps = h('ol', { class: 'al-steps' }, st.steps.map((x, i) => {
      const done = this.s.completed.includes(x.id);
      const can = done || this.dev || i <= (firstOpen < 0 ? st.steps.length : firstOpen);
      return h('li', {}, h('button', {
        type: 'button', class: `al-step ${x.id === step.id ? 'al-current' : ''} ${done ? 'al-done' : ''}`, disabled: !can,
        onclick: () => this.gotoStep(x.id),
      }, h('span', { class: 'al-step-n' }, done ? '✓' : String(i + 1)), loc(x.title, this.locale)));
    }));
    const run = this.s.lastRun && this.s.lastRun.stepId === step.id && this.s.lastRun.stageId === st.id ? this.s.lastRun : undefined;
    const complete = this.s.completed.includes(step.id);
    const idx = st.steps.indexOf(step);
    const stageIdx = this.lab!.stages.indexOf(st);
    const lastStep = idx === st.steps.length - 1;
    const lastStage = stageIdx === this.lab!.stages.length - 1;
    const next = complete
      ? lastStep
        ? lastStage ? h('div', { class: 'al-done-msg' }, this.t('side.allDone')) : h('button', { type: 'button', class: 'al-btn al-primary', onclick: () => this.nextStage() }, this.t('side.nextStage'), ' →')
        : h('button', { type: 'button', class: 'al-btn al-primary', onclick: () => this.gotoStep(st.steps[idx + 1].id) }, this.t('side.next'), ' →')
      : null;
    const visible = Object.entries(step.files);
    const explorer = h('ul', { class: 'al-explorer' }, visible.map(([p, access]) => {
      const badge = st.files[p]?.badge;
      return h('li', {}, h('button', { type: 'button', class: `al-file-btn ${p === this.activeTab ? 'al-current' : ''}`, onclick: () => this.openTab(p) },
        ltr(p.replace(/^lib\//, ''), 'al-path'), access === 'readonly' ? h('span', { class: 'al-lock', title: this.t('side.readonly') }, '🔒') : null,
        badge ? h('span', { class: 'al-badge' }, loc(badge, this.locale)) : null));
    }));
    const doneCount = st.steps.filter((x) => this.s.completed.includes(x.id)).length;
    // The current step comes first; the stage's step list and the files fold away below it.
    const stageList = h('details', { class: 'al-sec al-fold', open: this.stepsOpen, ontoggle: (e: Event) => { this.stepsOpen = (e.target as HTMLDetailsElement).open; } },
      h('summary', { class: 'al-sec-title' }, loc(st.title, this.locale), h('span', { class: 'al-badge' }, this.t('side.progress', { done: doneCount, total: st.steps.length }))),
      st.intro ? markdown(loc(st.intro, this.locale)) : null, steps);
    this.els.side.replaceChildren(
      h('section', { class: 'al-sec al-step-card' },
        h('div', { class: 'al-sec-title' }, this.t('side.stepOf', { n: idx + 1, total: st.steps.length })),
        h('h3', { class: 'al-step-title' }, loc(step.title, this.locale)),
        markdown(loc(step.instructions, this.locale)),
        complete ? h('div', { class: 'al-done-msg' }, '✓ ', this.t('side.stepDone'), step.done ? [' · ', loc(step.done, this.locale)] : null) : null, next),
      h('section', { class: 'al-sec' }, h('div', { class: 'al-sec-title' }, this.t('side.checks')), run ? checkList(this.ctx(), run.checks) : h('p', { class: 'al-muted' }, this.t('side.noRun'))),
      stageList,
      h('details', { class: 'al-sec al-fold', open: true }, h('summary', { class: 'al-sec-title' }, this.t('side.explorer')), explorer),
    );
  }

  // ------------------------------------------------------------------ editor

  private uri(path: string) { return monaco.Uri.parse(`file:///${this.s.stageId}/${path}`); }

  private model(path: string) {
    const key = `${this.s.stageId}/${path}`;
    let m = this.models.get(key);
    const content = path === 'pubspec.yaml' ? this.engine!.withPubspec({}, this.s.installed)['pubspec.yaml'] : this.files()[path] ?? '';
    if (!m) {
      m = monaco.editor.createModel(content, path.endsWith('.yaml') ? 'yaml' : 'dart', this.uri(path));
      m.onDidChangeContent(() => {
        if (path === 'pubspec.yaml' || this.access(path) !== 'edit') return;
        this.files()[path] = m!.getValue();
        this.touch();
        this.scheduleAnalyze();
      });
      this.models.set(key, m);
    } else if (m.getValue() !== content) {
      m.setValue(content);
    }
    return m;
  }

  private access(path: string) { return this.step().files[path]; }

  private openStepTabs() {
    const step = this.step();
    const edits = Object.entries(step.files).filter(([, a]) => a === 'edit').map(([p]) => p);
    this.openTabs = step.open ?? (edits.length ? edits : Object.keys(step.files).slice(0, 1));
    this.openTabs = this.openTabs.filter((p) => step.files[p]);
    this.openTab(this.openTabs[0]);
  }

  private openTab(path?: string, line?: number) {
    if (!path || !this.editor) return;
    if (!this.step().files[path]) return;
    if (!this.openTabs.includes(path)) this.openTabs.push(path);
    this.activeTab = path;
    const m = this.model(path);
    this.editor.setModel(m);
    this.editor.updateOptions({ readOnly: this.access(path) !== 'edit' });
    if (line) { this.editor.revealLineInCenter(line); this.editor.setPosition({ lineNumber: line, column: 1 }); this.editor.focus(); }
    this.renderTabs();
    this.renderSideExplorerActive();
    this.applyMarkers();
  }

  private renderSideExplorerActive() {
    this.els.side?.querySelectorAll('.al-file-btn').forEach((b, i) => b.classList.toggle('al-current', Object.keys(this.step().files)[i] === this.activeTab));
  }

  private renderTabs() {
    if (!this.els.tabs) return;
    const st = this.stage();
    this.els.tabs.replaceChildren(...this.openTabs.map((p) => {
      const ro = this.access(p) !== 'edit';
      const hasErr = this.diagnostics.some((d) => d.file === p && d.severity === 'error');
      const badge = st.files[p]?.badge;
      return h('div', { class: `al-tab ${p === this.activeTab ? 'al-current' : ''} ${hasErr ? 'al-has-error' : ''}`, role: 'tab', 'aria-selected': String(p === this.activeTab) },
        h('button', { type: 'button', class: 'al-tab-open', onclick: () => this.openTab(p) }, ltr(p.split('/').pop()!), ro ? ' 🔒' : '', badge ? h('span', { class: 'al-badge' }, loc(badge, this.locale)) : null),
        this.openTabs.length > 1 ? h('button', { type: 'button', class: 'al-tab-close', 'aria-label': 'close', onclick: () => this.closeTab(p) }, '×') : null);
    }));
  }

  private closeTab(p: string) {
    this.openTabs = this.openTabs.filter((x) => x !== p);
    if (this.activeTab === p) this.openTab(this.openTabs[0]);
    else this.renderTabs();
  }

  private scheduleAnalyze() {
    clearTimeout(this.analyzeTimer);
    this.analyzeTimer = window.setTimeout(() => this.analyzeNow(), 400);
  }

  private analyzeNow() {
    this.diagnostics = this.engine!.analyze({ files: this.files(), installed: this.s.installed });
    this.applyMarkers();
    this.renderTabs();
    // tabs only: re-rendering the body would take the focus away from the editor (Terminal input)
    if (this.els.bottomTabs) this.renderBottomTabs();
    if (this.panel === 'problems') this.renderBottomBody();
    this.renderStatus();
  }

  private applyMarkers() {
    for (const [key, m] of this.models) {
      if (!key.startsWith(this.s.stageId + '/')) continue;
      const path = key.slice(this.s.stageId.length + 1);
      const ds = this.diagnostics.filter((d) => d.file === path).map((d) => ({
        severity: d.severity === 'error' ? monaco.MarkerSeverity.Error : d.severity === 'warning' ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Info,
        message: d.message + (d.code ? ` (${d.code})` : ''), startLineNumber: d.line, startColumn: d.col, endLineNumber: d.endLine ?? d.line, endColumn: d.endCol ?? d.col + 200,
      }));
      const run = this.s.lastRun?.stageId === this.s.stageId ? this.s.lastRun : undefined;
      const cs = (run?.checks ?? []).filter((c) => c.status !== 'pass' && c.file === path).map((c) => ({
        severity: c.status === 'fail' ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Info,
        message: `${c.label}: ${c.message ?? ''}`, startLineNumber: c.line ?? 1, startColumn: 1, endLineNumber: c.line ?? 1, endColumn: 400,
      }));
      monaco.editor.setModelMarkers(m, 'arch-lab', [...ds, ...cs]);
    }
  }

  // ------------------------------------------------------------------ bottom panels

  private ctx(): PanelCtx {
    return { t: this.t, tv: this.tv, goto: (f, l) => { if (this.step().files[f]) this.openTab(f, l); } };
  }

  /**
   * Output tabs that matter for the current step, most important first: the step's `outputs` when the lab lists them,
   * else Terminal first for a step that installs packages, Storage only when the stage stores something.
   * Problems appears when there are compile errors. The rest stay behind "more".
   */
  private relevantPanels(): PanelId[] {
    const st = this.stage();
    const step = this.step();
    let ids: PanelId[];
    if (step.outputs?.length) ids = [...step.outputs];
    else if (stepChecks(st, step.id).some((c) => c.type === 'packageInstalled')) ids = ['terminal', 'console'];
    else {
      ids = ['console', 'flow', 'network'];
      if (stageStores(st)) ids.push('storage');
    }
    if (step.panels?.includes('storageCompare') && !ids.includes('storage')) ids.push('storage');
    if (step.panels?.includes('jobs') && !ids.includes('jobs')) ids.push('jobs');
    if (this.diagnostics.some((d) => d.severity === 'error') && !ids.includes('problems')) ids.push('problems');
    return ids.filter((id) => id !== 'flow' || !this.flowOff);
  }

  private panels(): PanelId[] {
    const ids = this.relevantPanels();
    if (this.showAllPanels) for (const id of ALL_PANELS) if (!ids.includes(id) && (id !== 'flow' || !this.flowOff)) ids.push(id);
    // a tab the student opened stays visible until the step changes
    if (!ids.includes(this.panel) && (this.panel !== 'flow' || !this.flowOff) && (ALL_PANELS.includes(this.panel) || this.step().panels?.includes('jobs'))) ids.push(this.panel);
    return ids;
  }

  /** Back to the step's first output tab (on entering a step). */
  private resetPanel() {
    this.showAllPanels = false;
    this.panel = this.relevantPanels()[0] ?? 'console';
  }

  private renderBottom() {
    this.renderBottomTabs();
    this.renderBottomBody();
  }

  private renderBottomTabs() {
    const ids = this.panels();
    if (!ids.includes(this.panel)) this.panel = ids[0] ?? 'console';
    const errs = this.diagnostics.filter((d) => d.severity === 'error').length;
    const hiddenCount = ALL_PANELS.filter((id) => !ids.includes(id) && (id !== 'flow' || !this.flowOff)).length;
    this.els.bottomTabs.replaceChildren(...ids.map((id) => h('button', {
      type: 'button', role: 'tab', 'aria-selected': String(id === this.panel), class: `al-btab ${id === this.panel ? 'al-current' : ''}`,
      onclick: () => { this.panel = id; this.renderBottom(); },
    }, this.t('panel.' + id), id === 'problems' && errs ? h('span', { class: 'al-count' }, String(errs)) : null)),
    ...(hiddenCount || this.showAllPanels ? [h('button', {
      type: 'button', class: 'al-btab al-btab-more', 'aria-expanded': String(this.showAllPanels),
      title: this.showAllPanels ? this.t('panel.fewer') : this.t('panel.more'),
      onclick: () => { this.showAllPanels = !this.showAllPanels; this.renderBottom(); },
    }, this.showAllPanels ? '‹' : `+${hiddenCount}`)] : []));
  }

  private renderBottomBody() {
    const run = this.s.lastRun && this.s.lastRun.stageId === this.s.stageId ? this.s.lastRun : undefined;
    const ctx = this.ctx();
    this.els.flowHost.hidden = this.panel !== 'flow' || this.flowOff;
    this.els.bottom.hidden = this.panel === 'flow';
    switch (this.panel) {
      case 'console': this.els.bottom.replaceChildren(consolePanel(ctx, run)); break;
      case 'flow': void this.ensureRenderer().then(() => { if (!run) this.els.flowHost.querySelector('.al-flow-caption')?.replaceChildren(this.t('flow.empty')); }); break;
      case 'network': this.els.bottom.replaceChildren(networkPanel(ctx, run, this.step().panels?.includes('compare') ? run?.compare : undefined)); break;
      case 'storage': this.els.bottom.replaceChildren(storagePanel(ctx, this.s.device, {
        platform: this.platform, sideBySide: !!this.step().panels?.includes('storageCompare'),
        onPlatform: (p) => { this.platform = p; this.renderBottom(); },
        onWipe: () => { this.s.device = emptyDevice(); this.log('wipe-device', {}); this.touch(); this.renderBottom(); },
      })); break;
      case 'terminal': this.els.bottom.replaceChildren(this.terminalPanel()); break;
      case 'problems': this.els.bottom.replaceChildren(problemsPanel(ctx, this.diagnostics, (run?.checks ?? []).filter((c: CheckResult) => c.status !== 'pass'))); break;
      case 'jobs': this.els.bottom.replaceChildren(run?.jobs ? jobsPanel(ctx, run.jobs) : h('div', { class: 'al-empty' }, this.t('console.empty'))); break;
    }
  }

  private async ensureRenderer() {
    if (this.flowOff) return;
    const st = this.s.stageId;
    if (!this.labRendererTried) {
      this.labRendererTried = true;
      this.labRendererFactory = await this.loadLabRenderer(this.labDef);
    }
    if (this.flowOff) return;
    if (!this.renderer) this.renderer = this.flowRenderer ?? (this.getAttribute('flow') === 'svg' ? undefined : this.makeLabRenderer()) ?? new SvgFlowRenderer();
    if (this.rendererStage !== st) {
      try {
        await this.renderer.mount(this.els.flowHost, st);
      } catch (e) {
        console.warn('[arch-lab] flow renderer mount failed, using SVG', e);
        this.renderer = new SvgFlowRenderer();
        await this.renderer.mount(this.els.flowHost, st);
      }
      this.rendererStage = st;
      const run = this.s.lastRun?.stageId === st ? this.s.lastRun : undefined;
      const stage = this.stage();
      // Box labels as the engine builds them (scenario, then stage, then the lab's role names), in the current locale.
      const scenarioId = run?.scenarioId ?? this.s.scenarioId;
      const scenario = stage.scenarios.find((x) => x.id === scenarioId) ?? stage.scenarios[0];
      const labels = Object.fromEntries(Object.entries(this.lab!.nodeLabels).map(([k, v]) => {
        const n = k as keyof Trace['nodeLabels'];
        return [k, loc(scenario?.nodeLabels?.[n] ?? stage.nodeLabels?.[n] ?? v, this.locale)];
      })) as Trace['nodeLabels'];
      await this.renderer.play(run ? { ...run.trace, nodeLabels: labels } : { stageId: st, nodes: stage.nodes, nodeLabels: labels, hops: [] }, { speed: 4 });
    }
  }

  /** The lab's own renderer, given the node captions in the current locale. */
  private makeLabRenderer(): FlowRenderer | undefined {
    if (!this.labRendererFactory) return undefined;
    try {
      const roles = Object.fromEntries(Object.entries(this.lab!.nodeLabels).map(([k, v]) => [k, loc(v, this.locale)]));
      return this.labRendererFactory({ locale: this.locale, theme: this.themeName(), strings: { roles } });
    } catch (e) {
      console.warn('[arch-lab] custom flow renderer failed, using SVG', e);
      this.labRendererFactory = undefined;
      return undefined;
    }
  }

  /**
   * Monaco theme built from the element's colour tokens, so the editor matches the host page:
   * Monaco's vs or vs-dark syntax colours on the --al-bg background (theme="light" picks vs).
   */
  private themeName(): 'light' | 'dark' { return this.getAttribute('theme') === 'light' ? 'light' : 'dark'; }

  private monacoTheme() {
    const light = this.themeName() === 'light';
    const name = light ? 'arch-lab-light' : 'arch-lab-dark';
    const cs = getComputedStyle(this);
    const tok = (v: string) => toHex(cs.getPropertyValue(v));
    const bg = tok('--al-bg'), fg = tok('--al-fg'), muted = tok('--al-muted'), accent = tok('--al-accent'), border = tok('--al-border');
    const colors: Record<string, string> = {};
    if (bg) Object.assign(colors, { 'editor.background': bg, 'editorGutter.background': bg, 'minimap.background': bg, 'editorStickyScroll.background': bg });
    if (fg) colors['editor.foreground'] = fg;
    if (muted) colors['editorLineNumber.foreground'] = muted + 'aa';
    if (fg) colors['editorLineNumber.activeForeground'] = fg;
    if (accent) Object.assign(colors, { 'editorCursor.foreground': accent, 'editor.selectionBackground': accent + '40', 'focusBorder': accent + '80' });
    if (border) Object.assign(colors, { 'editor.lineHighlightBorder': border, 'editorWidget.border': border });
    monaco.editor.defineTheme(name, { base: light ? 'vs' : 'vs-dark', inherit: true, rules: [], colors });
    return name;
  }

  private async playFlow() {
    const run = this.s.lastRun;
    if (!run || this.flowOff) return;
    await this.ensureRenderer();
    if (!this.renderer) return;
    this.renderer!.reset();
    await this.renderer!.play(run.trace, { speed: 1 });
  }

  private terminalPanel(): HTMLElement {
    const out = h('pre', { class: 'al-term-out', dir: 'ltr' }, this.s.terminal.join('\n'));
    const input = h('input', { class: 'al-term-input', dir: 'ltr', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'terminal' });
    const prompt = `student@hader:~/${this.lab!.appPackage}$ `;
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const cmd = input.value.trim();
      input.value = '';
      if (!cmd) return;
      const r = this.engine!.terminal(cmd, this.s.stageId, this.s.installed);
      this.s.terminal.push(prompt + cmd, ...r.lines);
      this.s.terminal = this.s.terminal.slice(-400);
      if (r.ok) {
        this.s.installed = r.installed;
        const pm = this.models.get(`${this.s.stageId}/pubspec.yaml`);
        if (pm) pm.setValue(this.engine!.withPubspec({}, this.s.installed)['pubspec.yaml']);
        this.analyzeNow();
      }
      this.log('terminal', { command: cmd, ok: r.ok, output: r.lines.join('\n').slice(0, 2000) });
      this.touch(true);
      out.textContent = this.s.terminal.join('\n');
      out.scrollTop = out.scrollHeight;
    });
    queueMicrotask(() => { out.scrollTop = out.scrollHeight; input.focus(); });
    return h('div', { class: 'al-terminal', dir: 'ltr', onclick: () => input.focus() }, h('div', { class: 'al-muted' }, this.t('terminal.hint')), out, h('div', { class: 'al-term-line' }, h('span', { class: 'al-prompt' }, prompt), input));
  }

  private renderStatus() {
    if (!this.els.status) return;
    const errs = this.diagnostics.filter((d) => d.severity === 'error').length;
    this.els.status.replaceChildren(
      h('span', {}, errs ? `✕ ${errs}` : '✓ 0'),
      h('span', {}, ltr(this.activeTab ?? '')),
      h('span', { class: 'al-save' }, this.t('save.' + this.saveState)),
      h('span', { class: 'al-badge' }, this.t('app.prediction')),
    );
  }

  // ------------------------------------------------------------------ actions

  async run(): Promise<RunResult | undefined> {
    if (!this.engine || this.running) return;
    this.running = true;
    this.renderTop();
    try {
      const st = this.stage();
      const step = this.step();
      let result = this.engine.run({
        stageId: st.id, stepId: step.id, files: this.files(), installed: this.s.installed, online: this.s.online,
        scenarioId: this.currentScenario(), device: this.s.device, locale: this.locale,
      });
      if (this.onRun) {
        try {
          const extra = await this.onRun({ stageId: st.id, stepId: step.id, files: { ...this.files() }, analysis: result });
          if (extra && extra.notes?.length) result = { ...result, notes: [...(result.notes ?? []), ...extra.notes] };
        } catch (e) { console.warn('[arch-lab] onRun failed', e); }
      }
      this.s.device = result.device;
      this.s.lastRun = snapshot(result);
      this.diagnostics = result.diagnostics;
      const newly = result.stepComplete && !this.s.completed.includes(step.id);
      if (newly) this.s.completed.push(step.id);
      // the code the student ran, for every file they can edit in this step
      const edited = Object.fromEntries(Object.entries(step.files).filter(([p, a]) => a === 'edit' && this.files()[p] != null).map(([p]) => [p, this.files()[p]]));
      this.log('run', {
        scenario: result.scenarioId, online: result.online, complete: result.stepComplete,
        checks: result.checks.map((c) => ({ id: c.id, status: c.status, message: c.status === 'pass' ? undefined : c.message })),
        stoppedAt: result.trace.stoppedAt ?? null, hops: result.trace.hops.length, errors: result.diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.file}:${d.line} ${d.message}`).slice(0, 10),
        files: edited,
      });
      if (newly) this.log('step-complete', { step: step.id });
      this.touch(true);
      this.renderAll();
      this.applyMarkers();
      // after a run, show its output: leave Terminal/Problems for the step's first result tab
      if (this.panel === 'terminal' || this.panel === 'problems') this.panel = this.relevantPanels().find((p) => p !== 'terminal' && p !== 'problems') ?? 'console';
      this.renderBottom();
      this.emit('run', { result });
      if (newly) this.emit('progress');
      if (newly && this.allDone()) this.emit('complete');
      void this.playFlow();
      return result;
    } finally {
      this.running = false;
      this.renderTop();
    }
  }

  private allDone() {
    return this.lab!.stages.every((st) => st.steps.every((x) => this.s.completed.includes(x.id)));
  }

  private gotoStep(id: string) {
    this.s.stepId = id;
    this.touch();
    this.openStepTabs();
    this.resetPanel();
    this.renderAll();
    this.analyzeNow();
    this.emit('progress');
  }

  /** Developer session: stages and steps open without completing the earlier ones. */
  private get dev(): boolean { return this.user?.dev === true; }

  private gotoStage(id: StageId) {
    if (!this.s.files[id] && this.dev) {
      // Build the skipped stages in order, so each one carries the code of the one before (as Next stage does).
      for (const st of this.lab!.stages) { this.ensureStageFiles(st.id); if (st.id === id) break; }
    }
    if (!this.s.files[id]) return;
    this.s.stageId = id;
    const st = this.stage();
    this.s.stepId = (st.steps.find((x) => !this.s.completed.includes(x.id)) ?? st.steps[st.steps.length - 1]).id;
    this.s.scenarioId = undefined;
    this.touch();
    this.openStepTabs();
    this.resetPanel();
    this.renderAll();
    this.analyzeNow();
    this.emit('progress');
  }

  private nextStage() {
    const i = this.lab!.stages.indexOf(this.stage());
    const next = this.lab!.stages[i + 1];
    if (!next) return;
    this.ensureStageFiles(next.id);
    this.log('stage-enter', { stage: next.id });
    this.gotoStage(next.id);
  }

  private async logout() {
    await this.flushActivity();
    await this.auth?.logout();
    this.user = null;
    this.editor?.dispose();
    this.editor = undefined;
    this.models.forEach((m) => m.dispose());
    this.models.clear();
    this.renderer?.destroy();
    this.renderer = undefined;
    this.rendererStage = undefined;
    this.renderLogin();
  }

  // ------------------------------------------------------------------ persistence

  private touch(now = false) {
    this.s.updatedAt = Date.now();
    clearTimeout(this.saveTimer);
    this.saveState = 'saving';
    this.renderStatus();
    this.saveTimer = window.setTimeout(() => void this.save(), now ? 0 : 1500);
  }

  private async save() {
    try {
      await this.storage.save(this.sessionId(), this.s);
      this.saveState = 'saved';
    } catch {
      this.saveState = 'offline';
    }
    this.renderStatus();
  }

  private log(kind: ActivityEvent['kind'], data: Record<string, unknown>) {
    if (!this.activity || !this.s) return;
    this.pending.push({ ts: Date.now(), stage: this.s.stageId, step: this.s.stepId, kind, data });
    clearTimeout(this.flushTimer);
    this.flushTimer = window.setTimeout(() => void this.flushActivity(), 3000);
  }

  private async flushActivity() {
    if (!this.activity || !this.pending.length) return;
    const batch = this.pending.splice(0);
    try {
      await this.activity.log(batch);
    } catch {
      this.pending.unshift(...batch.slice(-200));
    }
  }

  private emit(name: 'progress' | 'run' | 'complete', detail: Record<string, unknown> = {}) {
    const base = { stageId: this.s.stageId, stepId: this.s.stepId, completed: [...this.s.completed] };
    this.dispatchEvent(new CustomEvent(name, { detail: { ...base, ...detail }, bubbles: true, composed: true }));
  }

  /** Current saved session (read-only copy), e.g. for a teacher dashboard. */
  getSession(): SavedSession { return structuredClone(this.s); }
}

export function defineArchLab(tag = 'arch-lab') {
  if (!customElements.get(tag)) customElements.define(tag, ArchLabElement);
}

/** A computed CSS colour (#rgb, #rrggbb or rgb()/rgba()) as #rrggbb, or '' when it is something else. */
function toHex(value: string): string {
  const v = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  if (/^#[0-9a-f]{3}$/i.test(v)) return '#' + [...v.slice(1)].map((c) => c + c).join('');
  const m = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
  if (m) return '#' + m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
  if (!v || typeof document === 'undefined') return '';
  // var() chains and color-mix(): let the browser resolve it.
  const probe = document.createElement('span');
  probe.style.color = v;
  document.body.append(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  return resolved && resolved !== v ? toHex(resolved) : '';
}

/** Does any scenario of the stage read or write device storage? (Then the Storage tab is worth showing.) */
function stageStores(st: StageDefinition): boolean {
  const walk = (hops: StageDefinition['scenarios'][number]['hops']): boolean =>
    hops.some((x) => x.action?.type === 'storage' || (x.action?.type === 'forEachQueued' && walk(x.action.hops)));
  return st.scenarios.some((sc) => walk(sc.hops));
}
