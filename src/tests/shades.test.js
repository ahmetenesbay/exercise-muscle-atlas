import { describe, it, expect } from 'vitest';
import { contactGraph, assignShades, MUSCLE_SHADES } from '../shades.js';

const pts = (...xyz) => new Float32Array(xyz.flat());

describe('contactGraph', () => {
  it('links muscles whose surfaces come within one cell', () => {
    const g = contactGraph([
      { key: 'a', positions: pts([0, 0, 0], [0.5, 0, 0]) },
      { key: 'b', positions: pts([0.503, 0, 0]) },
      { key: 'c', positions: pts([3, 3, 3]) },
    ], 0.01);
    expect(g.get('a').get('b')).toBeGreaterThan(0);
    expect(g.get('b').get('a')).toBeGreaterThan(0);
    expect(g.get('c').size).toBe(0);
  });

  it('weights a long shared border above a single touching point', () => {
    const line = (x) => pts(...Array.from({ length: 20 }, (_, i) => [x, i * 0.05, 0]));
    const g = contactGraph([
      { key: 'a', positions: line(0) },
      { key: 'b', positions: line(0.002) },
      { key: 'c', positions: pts([0.002, 0, 0.004]) },
    ], 0.01);
    expect(g.get('a').get('b')).toBeGreaterThan(g.get('a').get('c'));
  });

  it('merges the left and right meshes of one muscle and never links a muscle to itself', () => {
    const g = contactGraph([
      { key: 'a', positions: pts([0, 0, 0]) },
      { key: 'a', positions: pts([0.001, 0, 0]) },
    ], 0.01);
    expect([...g.keys()]).toEqual(['a']);
    expect(g.get('a').size).toBe(0);
  });
});

const graph = (edges, keys) => {
  const g = new Map(keys.map((k) => [k, new Map()]));
  for (const [a, b, w] of edges) { g.get(a).set(b, w); g.get(b).set(a, w); }
  return g;
};

describe('assignShades', () => {
  it('gives touching muscles different shades', () => {
    const s = assignShades(graph([['a', 'b', 5], ['b', 'c', 5]], ['a', 'b', 'c']));
    expect(s.get('a')).not.toBe(s.get('b'));
    expect(s.get('b')).not.toBe(s.get('c'));
  });

  it('when shades run out, lets the weakest contact share a shade', () => {
    const s = assignShades(graph([['a', 'b', 50], ['b', 'c', 50], ['a', 'c', 1]], ['a', 'b', 'c']), { paletteSize: 2 });
    expect(s.get('a')).not.toBe(s.get('b'));
    expect(s.get('b')).not.toBe(s.get('c'));
    expect(s.get('a')).toBe(s.get('c'));
  });

  it('returns palette indices deterministically', () => {
    const keys = Array.from({ length: 30 }, (_, i) => `m${i}`);
    const edges = keys.flatMap((a, i) => keys.slice(i + 1).map((b, j) => [a, b, (i * 7 + j) % 5 + 1]));
    const s1 = assignShades(graph(edges, keys)), s2 = assignShades(graph(edges, keys));
    for (const [k, v] of s1) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(MUSCLE_SHADES.length);
      expect(s2.get(k)).toBe(v);
    }
  });
});

describe('MUSCLE_SHADES', () => {
  const hsl = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    let h = 0;
    if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, l };
  };

  it('uses only realistic muscle reds', () => {
    for (const c of MUSCLE_SHADES) {
      const { h } = hsl(c);
      expect(h <= 20 || h >= 345, `${c} ton ${h.toFixed(0)}°`).toBe(true);
    }
  });

  it('keeps neighbouring shades apart by lightness', () => {
    const ls = MUSCLE_SHADES.map((c) => hsl(c).l).sort((a, b) => a - b);
    expect(ls.at(-1) - ls[0]).toBeGreaterThan(0.2);
  });
});
