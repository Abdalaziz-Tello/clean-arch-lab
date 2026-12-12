import type { FlowRenderer, Hop, NodeId, Trace } from '@arch-lab/core';

const NS = 'http://www.w3.org/2000/svg';

/** Grid position of every node: column (layer, left to right) and row (0 top, 1 middle, 2 bottom). */
const GRID: Record<NodeId, [number, number]> = {
  ui: [0, 1], bloc: [1, 1], usecase: [2, 1], repo: [3, 1], service: [3, 1],
  remote: [4, 0], local: [4, 2], server: [5, 0], storage: [5, 2],
};
const DEFAULT_LABELS: Record<NodeId, string> = {
  ui: 'UI', bloc: 'Bloc', usecase: 'Use case', repo: 'Repository', service: 'Service', remote: 'Remote', local: 'Local', server: 'Server', storage: 'Storage',
};

const W = 150, H = 54, GX = 60, GY = 46;

/**
 * Default FlowRenderer: plain SVG, no dependencies. Nodes sit in layers; each hop moves a packet
 * along its edge. Failed hops turn red and stop half way; stoppedAt marks the node.
 */
export class SvgFlowRenderer implements FlowRenderer {
  private root?: HTMLElement;
  private svg?: SVGSVGElement;
  private stageId: Trace['stageId'] = 'stage1';
  private nodes: NodeId[] = [];
  private pos = new Map<NodeId, { x: number; y: number }>();
  private edges = new Map<string, SVGPathElement>();
  private layer?: SVGGElement;
  private caption?: HTMLDivElement;
  private token = 0;

  async mount(el: HTMLElement, stageId: Trace['stageId']): Promise<void> {
    this.root = el;
    this.stageId = stageId;
    el.innerHTML = '';
    el.classList.add('al-flow-svg');
    this.caption = document.createElement('div');
    this.caption.className = 'al-flow-caption';
    el.append(this.caption);
    this.layout(STAGE_NODES[stageId], DEFAULT_LABELS);
  }

  private layout(nodes: NodeId[], labels: Record<NodeId, string>) {
    if (!this.root) return;
    this.svg?.remove();
    this.nodes = nodes;
    const cols = [...new Set(nodes.map((n) => GRID[n][0]))].sort((a, b) => a - b);
    const rows = [...new Set(nodes.map((n) => GRID[n][1]))].sort((a, b) => a - b);
    const rtl = getComputedStyle(this.root).direction === 'rtl';
    const width = cols.length * W + (cols.length - 1) * GX + 40;
    const height = rows.length * H + (rows.length - 1) * GY + 40;
    this.pos.clear();
    for (const n of nodes) {
      const ci = cols.indexOf(GRID[n][0]);
      const ri = rows.indexOf(GRID[n][1]);
      const x = 20 + (rtl ? cols.length - 1 - ci : ci) * (W + GX);
      this.pos.set(n, { x, y: 20 + ri * (H + GY) });
    }
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('role', 'img');
    svg.classList.add('al-flow');
    const defs = document.createElementNS(NS, 'defs');
    defs.innerHTML = `<marker id="al-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker>`;
    svg.append(defs);
    const edgeLayer = document.createElementNS(NS, 'g');
    svg.append(edgeLayer);
    this.edges.clear();
    // static edges between neighbours that exist in this stage
    for (const [a, b] of PAIRS) {
      if (!nodes.includes(a) || !nodes.includes(b)) continue;
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', this.edgePath(a, b));
      path.classList.add('al-edge');
      edgeLayer.append(path);
      this.edges.set(key(a, b), path);
    }
    for (const n of nodes) {
      const p = this.pos.get(n)!;
      const g = document.createElementNS(NS, 'g');
      g.classList.add('al-node');
      g.dataset.node = n;
      g.innerHTML = `<rect x="${p.x}" y="${p.y}" width="${W}" height="${H}" rx="10"/><text x="${p.x + W / 2}" y="${p.y + H / 2 + 5}" text-anchor="middle"></text>`;
      g.querySelector('text')!.textContent = labels[n] ?? n;
      svg.append(g);
    }
    this.layer = document.createElementNS(NS, 'g');
    svg.append(this.layer);
    this.svg = svg;
    this.root.append(svg);
  }

  private center(n: NodeId) {
    const p = this.pos.get(n)!;
    return { x: p.x + W / 2, y: p.y + H / 2 };
  }

  /** Point where the segment from the centre of `n` toward `to` leaves the box. */
  private port(n: NodeId, to: { x: number; y: number }) {
    const c = this.center(n);
    const dx = to.x - c.x, dy = to.y - c.y;
    const sx = dx === 0 ? Infinity : (W / 2) / Math.abs(dx);
    const sy = dy === 0 ? Infinity : (H / 2) / Math.abs(dy);
    const s = Math.min(sx, sy);
    return { x: c.x + dx * s, y: c.y + dy * s };
  }

  private edgePath(a: NodeId, b: NodeId) {
    const ca = this.center(a), cb = this.center(b);
    const pa = this.port(a, cb), pb = this.port(b, ca);
    return `M${pa.x},${pa.y} L${pb.x},${pb.y}`;
  }

  async play(trace: Trace, opts: { speed?: number } = {}): Promise<void> {
    if (!this.root) return;
    if (trace.stageId !== this.stageId || trace.nodes.join() !== this.nodes.join()) this.stageId = trace.stageId;
    this.layout(trace.nodes, { ...DEFAULT_LABELS, ...trace.nodeLabels });
    const my = ++this.token;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dur = reduced ? 0 : 650 / (opts.speed ?? 1);
    if (this.caption) this.caption.textContent = '';
    for (let i = 0; i < trace.hops.length; i++) {
      if (my !== this.token) return;
      await this.animateHop(trace.hops[i], i, dur);
    }
    if (my !== this.token) return;
    if (trace.stoppedAt) {
      const g = this.svg?.querySelector(`[data-node="${trace.stoppedAt.node}"]`);
      g?.classList.add('al-stopped');
      if (this.caption) {
        this.caption.className = 'al-flow-caption al-fail';
        this.caption.textContent = `✕ ${trace.nodeLabels[trace.stoppedAt.node] ?? trace.stoppedAt.node}: ${trace.stoppedAt.reason}`;
      }
    } else if (this.caption) {
      this.caption.className = 'al-flow-caption al-ok';
      this.caption.textContent = trace.hops.length ? '✓' : '';
    }
  }

  private animateHop(h: Hop, index: number, dur: number): Promise<void> {
    if (!this.svg || !this.layer || !this.pos.has(h.from) || !this.pos.has(h.to)) return Promise.resolve();
    const a = this.center(h.from), b = this.center(h.to);
    const pa = this.port(h.from, b), pb = this.port(h.to, a);
    // offset outgoing vs returning traffic so both directions stay readable
    const back = h.kind === 'return' || h.kind === 'response';
    const nx = -(pb.y - pa.y), ny = pb.x - pa.x;
    const len = Math.hypot(nx, ny) || 1;
    const off = back ? 7 : -7;
    const s = { x: pa.x + (nx / len) * off, y: pa.y + (ny / len) * off };
    const e = { x: pb.x + (nx / len) * off, y: pb.y + (ny / len) * off };
    const fail = h.status === 'fail';
    const endT = fail && (h.kind === 'request' || h.kind === 'call') ? 0.55 : 1;
    const line = document.createElementNS(NS, 'line');
    line.setAttribute('x1', String(s.x)); line.setAttribute('y1', String(s.y));
    line.setAttribute('x2', String(s.x + (e.x - s.x) * endT)); line.setAttribute('y2', String(s.y + (e.y - s.y) * endT));
    line.classList.add('al-hop', `al-${h.kind}`, fail ? 'al-fail' : 'al-ok');
    line.setAttribute('marker-end', 'url(#al-arrow)');
    const label = document.createElementNS(NS, 'text');
    const mx = s.x + (e.x - s.x) * endT * 0.5, my = s.y + (e.y - s.y) * endT * 0.5;
    label.setAttribute('x', String(mx));
    label.setAttribute('y', String(my + (back ? 14 : -6)));
    label.setAttribute('text-anchor', 'middle');
    label.classList.add('al-hop-label', fail ? 'al-fail' : 'al-ok');
    label.textContent = `${index + 1}. ${h.label}${fail ? ' ✕' : ''}`;
    // only the latest label stays bold; older ones fade
    this.layer.querySelectorAll('.al-hop-label').forEach((t) => t.classList.add('al-old'));
    const dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('r', '6');
    dot.classList.add('al-packet', fail ? 'al-fail' : 'al-ok');
    this.layer.append(line, label, dot);
    if (!dur) { dot.remove(); return Promise.resolve(); }
    const total = Math.hypot(e.x - s.x, e.y - s.y) * endT;
    line.style.strokeDasharray = `${total}`;
    line.style.strokeDashoffset = `${total}`;
    const t0 = performance.now();
    return new Promise((resolve) => {
      const tick = (now: number) => {
        const t = Math.min(1, (now - t0) / dur);
        const k = t * endT;
        dot.setAttribute('cx', String(s.x + (e.x - s.x) * k));
        dot.setAttribute('cy', String(s.y + (e.y - s.y) * k));
        line.style.strokeDashoffset = `${total * (1 - t)}`;
        if (t < 1) requestAnimationFrame(tick);
        else { if (!fail) dot.remove(); resolve(); }
      };
      requestAnimationFrame(tick);
    });
  }

  reset(): void {
    this.token++;
    if (this.layer) this.layer.innerHTML = '';
    this.svg?.querySelectorAll('.al-stopped').forEach((n) => n.classList.remove('al-stopped'));
    if (this.caption) { this.caption.textContent = ''; this.caption.className = 'al-flow-caption'; }
  }

  destroy(): void {
    this.token++;
    if (this.root) this.root.innerHTML = '';
    this.root = undefined;
  }
}

const key = (a: NodeId, b: NodeId) => [a, b].sort().join('|');

const PAIRS: [NodeId, NodeId][] = [
  ['ui', 'service'], ['ui', 'bloc'], ['bloc', 'service'], ['bloc', 'usecase'], ['bloc', 'repo'], ['usecase', 'repo'],
  ['repo', 'remote'], ['repo', 'local'], ['remote', 'server'], ['local', 'storage'], ['service', 'server'], ['service', 'storage'],
];

export const STAGE_NODES: Record<Trace['stageId'], NodeId[]> = {
  stage1: ['ui', 'service', 'server'],
  stage2: ['ui', 'bloc', 'service', 'server'],
  stage3: ['ui', 'bloc', 'service', 'server', 'storage'],
  stage4: ['ui', 'bloc', 'repo', 'remote', 'local', 'server', 'storage'],
  stage5: ['ui', 'bloc', 'usecase', 'repo', 'remote', 'local', 'server', 'storage'],
};
