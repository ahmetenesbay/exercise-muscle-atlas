import { describe, it, expect } from 'vitest';
import { thighOwnsBelowHip, ownSideLeg, PELVIS_REACH, PELVIS_FADE } from '../hip-weights.js';

const JOINTS = ['pelvis', 'spine', 'thigh_L', 'thigh_R', 'shin_L'];
const HIP_Y = 0.86;

/** One vertex: position, 4 bone indices, 4 weights. */
function vertex([x, y, z], pairs) {
  const idx = new Uint16Array(4), w = new Float32Array(4);
  pairs.forEach(([j, wt], c) => { idx[c] = JOINTS.indexOf(j); w[c] = wt; });
  return { pos: new Float32Array([x, y, z]), idx, w };
}
const weightOf = (v, joint) => [0, 1, 2, 3].reduce((s, c) => s + (v.w[c] && JOINTS[v.idx[c]] === joint ? v.w[c] : 0), 0);
const run = (v) => thighOwnsBelowHip(v.pos, v.idx, v.w, JOINTS, HIP_Y);

describe('thighOwnsBelowHip', () => {
  it('a thigh-muscle vertex well below the sit bone follows the thigh, not the pelvis', () => {
    // Hamstring 17 cm below the hip joint was fully tied to the pelvis: it stuck out behind the hip when the trunk tipped forward.
    const v = vertex([0.07, HIP_Y - 0.17, -0.06], [['pelvis', 1]]);
    run(v);
    expect(weightOf(v, 'pelvis')).toBe(0);
    expect(weightOf(v, 'thigh_L')).toBeCloseTo(1, 5);
  });

  it('the right side goes to the right thigh', () => {
    const v = vertex([-0.07, HIP_Y - 0.17, -0.06], [['pelvis', 0.6], ['thigh_R', 0.4]]);
    run(v);
    expect(weightOf(v, 'pelvis')).toBe(0);
    expect(weightOf(v, 'thigh_R')).toBeCloseTo(1, 5);
  });

  it('down to the sit bone the pelvis keeps its weight (muscle origins stay on the bone)', () => {
    const v = vertex([0.07, HIP_Y - PELVIS_REACH + 0.005, -0.06], [['pelvis', 0.7], ['thigh_L', 0.3]]);
    run(v);
    expect(weightOf(v, 'pelvis')).toBeCloseTo(0.7, 5);
  });

  it('between the sit bone and the fade end the hand-over is gradual', () => {
    const v = vertex([0.07, HIP_Y - PELVIS_REACH - PELVIS_FADE / 2, -0.06], [['pelvis', 1]]);
    run(v);
    expect(weightOf(v, 'pelvis')).toBeGreaterThan(0.2);
    expect(weightOf(v, 'pelvis')).toBeLessThan(0.8);
    expect(weightOf(v, 'pelvis') + weightOf(v, 'thigh_L')).toBeCloseTo(1, 5);
  });

  it('midline (pelvic floor) and other joints are left alone', () => {
    const mid = vertex([0.01, HIP_Y - 0.15, 0], [['pelvis', 1]]);
    run(mid);
    expect(weightOf(mid, 'pelvis')).toBe(1);
    const knee = vertex([0.07, 0.45, 0], [['thigh_L', 0.5], ['shin_L', 0.5]]);
    run(knee);
    expect(weightOf(knee, 'shin_L')).toBeCloseTo(0.5, 5);
  });

  it('inner-thigh vertices near the midline follow their own side when the mesh side is known', () => {
    // Gracilis and semimembranosus come within 3 cm of the midline at the top of the thigh.
    const v = vertex([0.02, HIP_Y - 0.16, -0.04], [['thigh_L', 0.6], ['pelvis', 0.4]]);
    thighOwnsBelowHip(v.pos, v.idx, v.w, JOINTS, HIP_Y, 'L');
    expect(weightOf(v, 'pelvis')).toBe(0);
    expect(weightOf(v, 'thigh_L')).toBeCloseTo(1, 5);
  });

  it('the thigh weight is merged into the existing thigh slot, weights still sum to 1', () => {
    const v = vertex([0.07, HIP_Y - 0.2, -0.06], [['pelvis', 0.5], ['thigh_L', 0.3], ['spine', 0.2]]);
    run(v);
    expect(weightOf(v, 'thigh_L')).toBeCloseTo(0.8, 5);
    expect(weightOf(v, 'spine')).toBeCloseTo(0.2, 5);
    expect(v.w.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 5);
  });
});

describe('ownSideLeg', () => {
  it('a right inner-thigh vertex partly tied to the left thigh moves fully to the right thigh', () => {
    // Gracilis__R vertices were 30% bound to the left thigh: when the right knee rose the left leg pulled them down and caused a bulge.
    const v = vertex([-0.02, 0.6, -0.04], [['thigh_R', 0.7], ['thigh_L', 0.3]]);
    const n = ownSideLeg(v.idx, v.w, JOINTS, 'R');
    expect(n).toBe(1);
    expect(weightOf(v, 'thigh_R')).toBeCloseTo(1, 6);
    expect(weightOf(v, 'thigh_L')).toBe(0);
  });

  it('an opposite-side leg bone with no own-side slot is renamed in place', () => {
    const v = vertex([0.02, 0.4, 0], [['shin_L', 0.6], ['pelvis', 0.4]]);
    ownSideLeg(v.idx, v.w, JOINTS, 'L');
    expect(weightOf(v, 'shin_L')).toBeCloseTo(0.6, 6);
    const w = vertex([-0.02, 0.4, 0], [['shin_L', 0.6], ['pelvis', 0.4]]);
    ownSideLeg(w.idx, w.w, [...JOINTS, 'shin_R'], 'R');
    expect([0, 1, 2, 3].some((c) => w.w[c] && [...JOINTS, 'shin_R'][w.idx[c]] === 'shin_L')).toBe(false);
  });

  it('leaves unsided meshes and own-side weights alone', () => {
    const v = vertex([0, 0.8, 0], [['thigh_R', 0.5], ['thigh_L', 0.5]]);
    expect(ownSideLeg(v.idx, v.w, JOINTS, undefined)).toBe(0);
    expect(weightOf(v, 'thigh_L')).toBe(0.5);
  });
});
