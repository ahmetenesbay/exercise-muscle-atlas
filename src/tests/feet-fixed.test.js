import { describe, it, expect } from 'vitest';
import { PATTERNS } from '../motion/patterns.js';
import { fk } from '../motion/fk.js';
import { samplePose } from '../motion/pose.js';
import catalog from '../data/exercises.json';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const N = 48;
const frames = (m) => Array.from({ length: N }, (_, i) => fk(samplePose(m.keys, i / N)));
const toe = (F, s) => F.pos[`foot_${s}`].clone().add(F.pos[`foot_${s}`].clone().set(0, -0.05, 0.14).applyQuaternion(F.quat[`foot_${s}`]));
/** Is the point inside the box (`pad` in from the edges). */
const inside = (p, box, pad = 0.01) => {
  const [cx, , cz] = box.pos, [w, h, d] = box.size;
  return Math.abs(p.x - cx) < w / 2 - pad && p.y < h - pad && Math.abs(p.z - cz) < d / 2 - pad;
};
const along = (a, b, n = 6) => Array.from({ length: n + 1 }, (_, i) => a.clone().lerp(b, i / n));

describe('feet stay put and legs stay out of the box', () => {
  it('Bulgarian split squat: both feet fixed all rep (front on the floor, rear on the bench)', () => {
    const F = frames(motionOf('bulgarian_split_squat'));
    for (const s of ['L', 'R']) {
      const p0 = F[0].pos[`foot_${s}`];
      for (const f of F) expect(f.pos[`foot_${s}`].distanceTo(p0)).toBeLessThan(0.035);
    }
  });

  it('Bulgarian split squat: the bench sits under the rear foot, and no leg point goes into it', () => {
    const m = motionOf('bulgarian_split_squat');
    const box = m.props.find((p) => p.type === 'box');
    const F = frames(m);
    expect(F[0].pos.foot_R.y - box.size[1]).toBeGreaterThan(0.03);
    expect(F[0].pos.foot_R.y - box.size[1]).toBeLessThan(0.1);
    for (const f of F) for (const p of [...along(f.pos.shin_R, f.pos.foot_R), toe(f, 'R')]) expect(inside(p, box)).toBe(false);
  });

  it('step-up: the trailing leg never passes through the box, and the standing foot stays on it', () => {
    const m = motionOf(Object.keys(catalog).find((k) => catalog[k].pattern === 'step_up'));
    const box = m.props.find((p) => p.type === 'box');
    const F = frames(m);
    const p0 = F[0].pos.foot_L;
    for (const f of F) {
      expect(f.pos.foot_L.distanceTo(p0)).toBeLessThan(0.035);
      for (const p of [...along(f.pos.shin_R, f.pos.foot_R), toe(f, 'R'), ...along(f.pos.thigh_R, f.pos.shin_R)]) expect(inside(p, box)).toBe(false);
    }
    // Back foot on the floor at the bottom, on top of the box at the top.
    expect(F[0].pos.foot_R.y).toBeLessThan(0.08);
    expect(F[N / 2].pos.foot_R.y).toBeGreaterThan(box.size[1]);
  });
});
