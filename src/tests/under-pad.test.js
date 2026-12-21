// The pad under the torso (attach 'under') does not cut into the body: pelvis, hip and chest joints and the thigh bone do not go into the pad / seat
// boxes. That the pad touches the body (the old "back surface 10 cm from the joint" approximation) is tested in pad-contact.test.js
// with the measured surface of the body (hull): lying on the side the pad rests on the bottom shoulder, not the ribs.
import { describe, it, expect } from 'vitest';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { createProp, placeProp } from '../motion/props.js';

const J = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const cases = Object.keys(catalog).flatMap((id) => {
  const m = PATTERNS[catalog[id].pattern](catalog[id].params, id);
  return m.props.filter((p) => p.type === 'pad' && p.attach === 'under').map((p) => [id, m, p]);
});

/** Is world point p inside the box (the group's local size userData.box); 1 cm tolerance. */
function inside(group, p) {
  const { size, center } = group.userData.box;
  group.updateWorldMatrix(true, false);
  const l = group.worldToLocal(p.clone());
  return [0, 1, 2].every((i) => Math.abs(l.getComponent(i) - center[i]) < size[i] / 2 - 0.01);
}

describe("the 'under' pad never cuts the body", () => {
  it('finds the pad exercises', () => expect(cases.length).toBeGreaterThan(10));
  for (const [id, m, spec] of cases) {
    it(id, () => {
      const obj = createProp(spec);
      for (let i = 0; i < 8; i++) {
        const F = fk(samplePose(m.keys, i / 8));
        placeProp(obj, J(F));
        obj.updateMatrixWorld(true);
        const boxes = [];
        obj.traverse((o) => { if (o.userData.box && o.visible) boxes.push(o); });
        expect(boxes.length).toBeGreaterThan(0);
        const pts = [F.pos.pelvis, F.pos.thigh_L, F.pos.thigh_R, F.pos.chest];
        for (const s of ['L', 'R']) for (let k = 1; k <= 4; k++) pts.push(F.pos[`thigh_${s}`].clone().lerp(F.pos[`shin_${s}`], k / 5));
        for (const b of boxes) for (const p of pts) expect(inside(b, p), `${id} ${b.name} contains a body point (${p.toArray().map((v) => v.toFixed(2))})`).toBe(false);
      }
    });
  }
});
