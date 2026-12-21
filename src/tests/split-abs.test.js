import { describe, it, expect } from 'vitest';
import { splitIndexByHeight, abdominalCut, UMBILICUS_FRACTION } from '../split-abs.js';
import { loadBody } from './helpers/body-model.js';
import muscles from '../data/muscles.json';
import catalog from '../data/exercises.json';
import { allowedJoints } from '../muscle-joints.js';

describe('splitIndexByHeight', () => {
  // Two triangles: one at y=0..0.1, one at y=0.5..0.6.
  const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0.1, 0, 0, 0.5, 0, 1, 0.5, 0, 0, 0.6, 0]);
  const index = new Uint32Array([0, 1, 2, 3, 4, 5]);
  it('puts each triangle on the side of the cut its centre lies on', () => {
    const { upper, lower } = splitIndexByHeight(index, pos, 0.3, (x, y) => y);
    expect([...upper]).toEqual([3, 4, 5]);
    expect([...lower]).toEqual([0, 1, 2]);
  });
});

describe('upper and lower rectus abdominis', async () => {
  const { meshes } = await loadBody();
  const ra = meshes.filter((m) => m.key === 'rectus_abdominis');
  it('the cut sits at the navel: 40% of the way from the pubis to the xiphoid', () => {
    let lo = Infinity, hi = -Infinity;
    for (const m of ra.filter((x) => x.side !== 'C')) for (let i = 1; i < m.positions.length; i += 3) { lo = Math.min(lo, m.positions[i]); hi = Math.max(hi, m.positions[i]); }
    expect(UMBILICUS_FRACTION).toBe(0.4);
    expect(abdominalCut(ra.filter((x) => x.side !== 'C').map((m) => m.positions), (p, i) => p[i + 1])).toBeCloseTo(lo + 0.4 * (hi - lo), 5);
  });
  it('both halves of each side get a fair share of the muscle', () => {
    const cut = abdominalCut(ra.filter((x) => x.side !== 'C').map((m) => m.positions), (p, i) => p[i + 1]);
    for (const m of ra.filter((x) => x.side !== 'C')) {
      const { upper, lower } = splitIndexByHeight(m.index, m.positions, cut, (x, y) => y);
      expect(upper.length + lower.length).toBe(m.index.length);
      expect(upper.length / m.index.length).toBeGreaterThan(0.35);
      // The lower half is shorter and its mesh sparse: ~18% of the triangles.
      expect(lower.length / m.index.length).toBeGreaterThan(0.12);
    }
  });
});

describe('data uses the two halves', () => {
  it('has names for the upper and lower parts and none for the whole', () => {
    expect(muscles.rectus_abdominis_upper.tr).toMatch(/üst/i);
    expect(muscles.rectus_abdominis_lower.tr).toMatch(/alt/i);
    expect(muscles.rectus_abdominis).toBeUndefined();
  });
  it('no exercise names the whole muscle any more', () => {
    for (const [id, e] of Object.entries(catalog)) {
      expect(e.targets, id).not.toContain('rectus_abdominis');
      expect(Object.keys(e.emg ?? {}), id).not.toContain('rectus_abdominis');
    }
  });
  it('the sit-up keeps both values from the same table (upper 38, lower 44)', () => {
    expect(catalog.sit_up.emg.rectus_abdominis_upper.pct).toBe(38);
    expect(catalog.sit_up.emg.rectus_abdominis_lower.pct).toBe(44);
  });
  it('a lower-only measurement stays on the lower half (ab wheel)', () => {
    // The lower abs value is not copied to the upper abs; the upper abs value (if any) comes from another measurement.
    const { rectus_abdominis_lower: low, rectus_abdominis_upper: up } = catalog.ab_wheel_rollout.emg;
    expect(low.pct).toBe(140);
    if (up) expect(up.src === low.src && up.pct === low.pct).toBe(false);
  });
  it('both halves are bound to the trunk bones', () => {
    expect(allowedJoints('rectus_abdominis_upper', 'L')).toEqual(allowedJoints('rectus_abdominis', 'L'));
    expect(allowedJoints('rectus_abdominis_lower', 'R')).toEqual(allowedJoints('rectus_abdominis', 'R'));
  });
});
