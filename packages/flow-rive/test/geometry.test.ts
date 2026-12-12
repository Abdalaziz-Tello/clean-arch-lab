// flow.riv's markup and src/geometry.ts must agree on where every node and edge is.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STAGES, edge, type StageId } from '../src/geometry';

const rml = readFileSync(resolve(__dirname, '../../../labs/flutter-clean-arch/flow/rive/stages.rml'), 'utf8');

function artboard(name: string): string {
  const start = rml.indexOf(`name="${name}"`);
  expect(start, name).toBeGreaterThan(0);
  const end = rml.indexOf('</Artboard>', start);
  return rml.slice(rml.lastIndexOf('<Artboard', start), end);
}

describe.each(Object.entries(STAGES) as [StageId, (typeof STAGES)[StageId]][])('%s', (_, layout) => {
  const src = artboard(layout.artboard);

  it('has the same size', () => {
    expect(src).toContain(`width="${layout.width}" height="${layout.height}"`);
  });

  it('places the same nodes at the same points', () => {
    const placed: Record<string, { x: number; y: number }> = {};
    for (const m of src.matchAll(/<NestedArtboard artboardId="0:300"[^>]*x="([\d.]+)" y="([\d.]+)" name="(\w+)"/g)) {
      placed[m[3]] = { x: +m[1], y: +m[2] };
    }
    expect(placed).toEqual(layout.nodes);
  });

  it('draws each edge where a packet travels', () => {
    for (const m of src.matchAll(/<PointsPath isClosed="false" name="(\w+)-(\w+)">\s*<StraightVertex x="([-\d.]+)" y="([-\d.]+)"\/>\s*<StraightVertex x="([-\d.]+)" y="([-\d.]+)"\/>/g)) {
      const [, a, b, x0, y0, x1, y1] = m;
      const nodes = layout.nodes as Record<string, { x: number; y: number }>;
      expect(nodes[a], a).toBeDefined();
      expect(nodes[b], b).toBeDefined();
      const e = edge(nodes[a], nodes[b]);
      expect(+x0).toBeCloseTo(e.start.x, 0);
      expect(+y0).toBeCloseTo(e.start.y, 0);
      expect(+x1).toBeCloseTo(e.end.x, 0);
      expect(+y1).toBeCloseTo(e.end.y, 0);
    }
  });
});
