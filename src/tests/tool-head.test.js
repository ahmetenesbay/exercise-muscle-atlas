// A hand-held implement (dumbbell, cable handle) does not come close to the head / face. In the visual review: at the top of the concentration curl the dumbbell plate
// looked propped under the chin (re-review 2026-12-19, d1994cf: new D), in side lying internal rotation the dumbbell was in front of the face at the start
// (re-review (b)). Measure: shortest distance between the implement's visible surface vertices (cable / rope line excluded) and the skin vertices bound to the head,
// over 24 phases.
// Scan (2026-12-19, 141 movements, 16 phases): implements closer than 8 cm to the head: cable crunch rope 0.2, overhead triceps 0.5, top of preacher
// 2.3, face pull rope 3.6, seated dumbbell shoulder press 3.7, arnold press 4.8, skull crusher 7.6 cm. The rope comes to the head / face (cable crunch,
// face pull) and the dumbbell goes down behind the head (overhead triceps): that is the movement itself, not listed here. In shoulder presses the dumbbells passed
// 3.5 cm beside the temple in the first quarter of the press, at the top of the preacher the bar passed 2 cm in front of the chin; in reality ~10 cm (2026-12-19).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { createProp, placeProp } from '../motion/props.js';
import { eachVertex } from './helpers/body-verts.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const J = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
/** Thins the points on an 8 mm grid. */
const thin = (pts, s = 0.008) => {
  const m = new Map();
  for (const p of pts) m.set(`${Math.round(p.x / s)},${Math.round(p.y / s)},${Math.round(p.z / s)}`, p);
  return [...m.values()];
};
/** Visible surface vertices of the implement (in world); cable / rope line does not count as implement. */
function toolPoints(obj) {
  obj.updateMatrixWorld(true);
  const out = [];
  obj.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    for (let p = o; p; p = p.parent) if (/line|seg_/.test(p.name || '')) return;
    const a = o.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld));
  });
  return thin(out);
}
/** Minimum distance (m): movement → implement point closest to the head. Wanted 8 cm (10 at the top of the concentration curl); side lying internal rotation
 *  was at the limit at 8.1–8.2 cm (phase and grid sampling ±4 mm): 9 cm for margin. */
const MIN_GAP = {
  concentration_curl: 0.1, side_lying_internal_rotation: 0.09, side_lying_external_rotation: 0.08, cable_woodchopper: 0.08,
  seated_dumbbell_shoulder_press: 0.08, arnold_press: 0.08, preacher_curl: 0.08,
  // Skull crusher: the bar comes down towards the forehead / top of the head (hence the name); in reality 3–5 cm above the forehead at the bottom. The threshold is only so it does not touch.
  skull_crusher: 0.03,
};
/** Hand-held implements: dumbbell, cable handle, bar held with both hands (EZ / straight). */
const HELD = ['dumbbell', 'cable', 'ez_bar', 'barbell'];

describe('a held tool stays clear of the head and face', () => {
  for (const [id, gap] of Object.entries(MIN_GAP)) {
    it(`${id}: tool ≥ ${gap * 100} cm from the head at every phase`, async () => {
      const m = motionOf(id);
      const held = m.props.filter((p) => HELD.includes(p.type) && /hand/.test(p.attach ?? ''));
      expect(held.length).toBeGreaterThan(0);
      for (let i = 0; i < 24; i++) {
        const F = fk(samplePose(m.keys, i / 24));
        const head = [];
        await eachVertex(F, (x, y, z, mesh, j) => { if (j === 'head') head.push(new THREE.Vector3(x, y, z)); });
        const H = thin(head);
        let d = Infinity;
        for (const spec of held) {
          const obj = createProp(spec);
          placeProp(obj, J(F));
          for (const p of toolPoints(obj)) for (const h of H) d = Math.min(d, p.distanceTo(h));
        }
        expect(d, `phase ${i}/24: tool → head (m)`).toBeGreaterThanOrEqual(gap);
      }
    }, 120000);
  }
});
