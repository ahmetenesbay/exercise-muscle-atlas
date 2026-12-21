import { describe, it, expect } from 'vitest';
import { fiberAttributes, fiberOverride } from '../muscle-fibers.js';

/** Ring points along the y axis with radius r(u) (u: 0..1). */
function spindle(radiusAt, { length = 0.3, rings = 60, around = 16, x0 = 0.2 } = {}) {
  const out = [];
  for (let i = 0; i <= rings; i++) {
    const u = i / rings, r = radiusAt(u);
    for (let k = 0; k < around; k++) {
      const a = (k / around) * Math.PI * 2;
      out.push(x0 + Math.cos(a) * r, u * length, Math.sin(a) * r);
    }
  }
  return new Float32Array(out);
}

const at = (arr, i) => [arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]];
const len = (v) => Math.hypot(...v);

describe('fiberAttributes', () => {
  it('gives every vertex a unit fibre direction running along a spindle-shaped muscle', () => {
    const pos = spindle((u) => 0.002 + 0.03 * Math.sin(Math.PI * u));
    const { fiber } = fiberAttributes(pos);
    const n = pos.length / 3;
    for (let i = 0; i < n; i++) expect(len(at(fiber, i))).toBeCloseTo(1, 3);
    // vertices in the middle of the body: along the fibre axis (y)
    for (let i = Math.floor(n * 0.3); i < n * 0.7; i++) expect(Math.abs(at(fiber, i)[1])).toBeGreaterThan(0.9);
  });

  it('makes fibres of a fan-shaped muscle converge on its narrow end', () => {
    // wide end y=0 (x: -0.1..0.1), narrow end y=0.2 (x≈0)
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const u = i / 40, half = 0.1 * (1 - u) + 0.004;
      for (let k = 0; k <= 20; k++) for (const z of [-0.004, 0.004]) pts.push(-half + (2 * half * k) / 20, u * 0.2, z);
    }
    const pos = new Float32Array(pts);
    const { fiber } = fiberAttributes(pos);
    const left = at(fiber, 0); // (-0.104, 0, -0.004): left corner of the wide end
    const right = at(fiber, 40); // right corner of the wide end
    expect(left[0]).toBeGreaterThan(0.2); // towards the right (centre)
    expect(right[0]).toBeLessThan(-0.2); // towards the left (centre)
    expect(left[1]).toBeGreaterThan(0.5); // upwards, towards the narrow end
  });

  it('marks the thin cord-like ends as tendon and leaves the belly as muscle', () => {
    const r = (u) => (u < 0.15 || u > 0.85 ? 0.003 : 0.03);
    const pos = spindle(r);
    const { tendon } = fiberAttributes(pos);
    const around = 16, rings = 60;
    const ring = (i) => Math.max(...Array.from({ length: around }, (_, k) => tendon[i * around + k]));
    expect(ring(1)).toBeGreaterThan(0.5);
    expect(ring(rings - 1)).toBeGreaterThan(0.5);
    expect(ring(rings / 2)).toBe(0);
    for (const t of tendon) expect(t >= 0 && t <= 1).toBe(true);
  });

  it('uses a fixed direction when the muscle has an override', () => {
    const pos = spindle((u) => 0.02 + 0.01 * u);
    const { fiber } = fiberAttributes(pos, { override: [3, -4, 0] });
    for (let i = 0; i < pos.length / 3; i++) {
      const f = at(fiber, i);
      expect(f[0]).toBeCloseTo(0.6, 4);
      expect(f[1]).toBeCloseTo(-0.8, 4);
    }
  });
});

describe('fiberOverride', () => {
  it('mirrors the oblique fibre direction for the other side and has none for ordinary muscles', () => {
    const L = fiberOverride('external_oblique', 'L'), R = fiberOverride('external_oblique', 'R');
    expect(L).toHaveLength(3);
    expect(R[0]).toBeCloseTo(-L[0]);
    expect(R[1]).toBeCloseTo(L[1]);
    expect(R[2]).toBeCloseTo(L[2]);
    expect(L[1]).toBeLessThan(0); // external oblique: down and in ("hands in pockets")
    expect(fiberOverride('internal_oblique', 'L')[1]).toBeGreaterThan(0); // internal oblique: up and in
    expect(fiberOverride('biceps_brachii_long', 'L')).toBeNull();
  });
});
