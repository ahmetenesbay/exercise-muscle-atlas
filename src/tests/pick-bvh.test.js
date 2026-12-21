import { describe, it, expect } from 'vitest';
import { buildBvh, rayBvh, rayHitsBvh } from '../pick-bvh.js';

/** Brute force: try every triangle (Möller–Trumbore, double sided). */
function brute(pos, index, o, d) {
  let best = Infinity;
  const n = index ? index.length / 3 : pos.length / 9;
  const v = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
  for (let t = 0; t < n; t++) {
    const [a, b, c] = index ? [v(index[t * 3]), v(index[t * 3 + 1]), v(index[t * 3 + 2])] : [v(t * 3), v(t * 3 + 1), v(t * 3 + 2)];
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det, s = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
    const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) * inv;
    if (u < 0 || u > 1) continue;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const w = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * inv;
    if (w < 0 || u + w > 1) continue;
    const dist = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
    if (dist > 0 && dist < best) best = dist;
  }
  return best;
}

function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) / 2147483647); }

describe('pick-bvh', () => {
  it('finds the same nearest distance as brute force in a random triangle soup', () => {
    const r = rng(7);
    const nv = 3000, nt = 4000;
    const pos = new Float32Array(nv * 3).map(() => r() * 2 - 1);
    const index = new Uint32Array(nt * 3).map(() => Math.floor(r() * nv));
    const bvh = buildBvh(pos, index);
    for (let k = 0; k < 200; k++) {
      const o = [r() * 4 - 2, r() * 4 - 2, 3];
      const d0 = [r() * 0.6 - 0.3, r() * 0.6 - 0.3, -1];
      const l = Math.hypot(...d0), d = d0.map((x) => x / l);
      const want = brute(pos, index, o, d);
      const got = rayBvh(bvh, o, d);
      if (want === Infinity) expect(got).toBe(Infinity);
      else expect(got).toBeCloseTo(want, 5);
    }
  });

  it('also works on non-indexed geometry and gives the bounding box', () => {
    const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const bvh = buildBvh(pos, null);
    expect(rayBvh(bvh, [0.2, 0.2, 5], [0, 0, -1])).toBeCloseTo(5, 6);
    expect(rayBvh(bvh, [0.9, 0.9, 5], [0, 0, -1])).toBe(Infinity);
    expect(bvh.min).toEqual([0, 0, 0]);
    expect(bvh.max).toEqual([1, 1, 0]);
  });
});

describe('rayHitsBvh', () => {
  it('returns every crossing along the ray up to the limit, not only the nearest', () => {
    // Three parallel squares (z = 0.1, 0.2, 0.5), ray along the z axis.
    const quad = (z) => [-1, -1, z, 1, -1, z, 1, 1, z, -1, -1, z, 1, 1, z, -1, 1, z];
    const bvh = buildBvh(new Float32Array([...quad(0.1), ...quad(0.2), ...quad(0.5)]), null);
    const hits = rayHitsBvh(bvh, [0.2, 0.3, 0], [0, 0, 1], 0.3).sort((a, b) => a - b);
    expect(hits.length).toBe(2);
    expect(hits[0]).toBeCloseTo(0.1, 6);
    expect(hits[1]).toBeCloseTo(0.2, 6);
    expect(rayHitsBvh(bvh, [5, 5, 0], [0, 0, 1], 1)).toEqual([]);
  });
});
