// Cable, rope and band do not pass through the head (user report: the thing being held goes through the face). In the cable crunch the rope knot was at the nape and
// the cable went out to the pulley through the skull; in the face pull the rope arm went through the cheek.
// Head: an ellipsoid from the box of the model's vertices bound to the head bone (in the head joint's local axes; measured in the bind pose).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { createProp, placeProp } from '../motion/props.js';
import { gripPoint } from '../motion/hands.js';
import { measure } from '../motion/anatomy.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const FRAMES = 16;
/** Head ellipsoid: centre and semi-axes (m, head joint frame; x sideways, y up, z forward). */
const HEAD = { center: new THREE.Vector3(0, 0.05, 0.012), axes: new THREE.Vector3(0.077, 0.105, 0.1) };

const ends = (m) => {
  const h = new THREE.Vector3(0, m.scale.y / 2, 0).applyQuaternion(m.quaternion);
  return [m.position.clone().sub(h), m.position.clone().add(h)];
};
const segDist = (p, a, b) => {
  const ab = b.clone().sub(a);
  const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / (ab.lengthSq() || 1), 0, 1);
  return a.clone().addScaledVector(ab, t).distanceTo(p);
};

describe('one cable handle held in both hands (woodchopper)', () => {
  // Each hand used to have a separate handle and two short ropes to the cable (Y connection); one hand was on the handle, the other on the connector ball.
  for (const id of ['cable_woodchopper']) {
    it(`${id}: a single handle, both hands side by side on it, every frame`, () => {
      const m = motionOf(id), spec = m.props.find((p) => p.type === 'cable');
      expect(spec.grip).toBe('single');
      const obj = createProp(spec);
      for (let f = 0; f < FRAMES; f++) {
        const F = fk(samplePose(m.keys, f / FRAMES));
        placeProp(obj, { pos: (j, o) => o.copy(F.pos[j]), quat: (j, o) => o.copy(F.quat[j]) });
        expect(['handle_L', 'handle_R', 'handle_C'].filter((n) => obj.getObjectByName(n).visible).length, 'visible handles').toBe(1);
        expect(['rope_L', 'rope_R'].some((n) => obj.getObjectByName(n).visible), 'no Y strands').toBe(false);
        const [g1, g2] = obj.userData.grips;
        expect(g1.a.distanceTo(g2.a) + g1.b.distanceTo(g2.b), 'both hands report the same handle').toBeLessThan(1e-6);
        const gL = gripPoint(F, 'L', new THREE.Vector3()), gR = gripPoint(F, 'R', new THREE.Vector3());
        expect(gL.distanceTo(gR), `${id} f${f} hands side by side (m)`).toBeGreaterThan(0.075);
        expect(gL.distanceTo(gR), `${id} f${f} hands side by side (m)`).toBeLessThan(0.12);
      }
    });
    it(`${id}: arms stay long through the chop (elbows bent 40° at most)`, () => {
      // At the start the right elbow used to be bent ~70° with the hands above the head (the movement turned into a lat pulldown).
      const m = motionOf(id);
      for (let f = 0; f < FRAMES; f++) {
        const M = measure(samplePose(m.keys, f / FRAMES));
        for (const s of ['L', 'R']) expect(M[`elbow_flex_${s}`], `${id} f${f} elbow ${s} (°)`).toBeLessThan(40);
      }
    });
  }
});

describe('cables, ropes and bands never pass through the head', () => {
  const lines = Object.keys(catalog).flatMap((id) => motionOf(id).props
    .filter((p) => p.anchor && ['cable', 'band', 'landmine'].includes(p.type) && p.attach !== 'head').map((p) => [id, p]));
  it('covers the cable machine exercises', () => expect(lines.length).toBeGreaterThan(20));

  for (const [id, spec] of lines) {
    it(`${id} ${spec.type}@${spec.attach}: line and rope strands stay outside the skull, every frame`, () => {
      const m = motionOf(id), obj = createProp(spec);
      for (let f = 0; f < FRAMES; f++) {
        const F = fk(samplePose(m.keys, f / FRAMES));
        placeProp(obj, { pos: (j, o) => o.copy(F.pos[j]), quat: (j, o) => o.copy(F.quat[j]) });
        const inv = F.quat.head.clone().invert();
        // The ellipsoid is mapped to the unit sphere: segment distance to the centre > 1 → does not enter the skull.
        const local = (p) => p.clone().sub(F.pos.head).applyQuaternion(inv).sub(HEAD.center).divide(HEAD.axes);
        for (const n of ['line', 'rope_L', 'rope_R']) {
          const o = obj.getObjectByName(n);
          if (!o?.visible) continue;
          const [a, b] = ends(o);
          expect(segDist(new THREE.Vector3(), local(a), local(b)), `${id} f${f} ${n} (1 = skull surface)`).toBeGreaterThan(1);
        }
      }
    });
  }
});

describe('cable crunch: kneeling in front of the tower, rope beside the head', () => {
  const m = motionOf('cable_crunch');
  const spec = m.props.find((p) => p.type === 'cable');
  it('the kneeler faces the tower: its column stands in front of the body', () => {
    const tower = m.props.find((p) => p.type === 'station');
    const F = fk(m.keys[0]);
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.pelvis).setY(0).normalize();
    const to = new THREE.Vector3(tower.column[0], 0, tower.column[1]).sub(F.pos.pelvis.clone().setY(0));
    expect(to.dot(fwd), 'tower ahead of the pelvis (m)').toBeGreaterThan(0.4);
    expect(Math.abs(to.x), 'tower straight ahead, not at the side (m)').toBeLessThan(0.15);
  });
  it('hands one on each side of the head every frame; upright, the knot is in front of and above the forehead', () => {
    const obj = createProp(spec);
    for (let f = 0; f < FRAMES; f++) {
      const F = fk(samplePose(m.keys, f / FRAMES));
      placeProp(obj, { pos: (j, o) => o.copy(F.pos[j]), quat: (j, o) => o.copy(F.quat[j]) });
      const inv = F.quat.head.clone().invert();
      const local = (p) => p.clone().sub(F.pos.head).applyQuaternion(inv);
      const gL = local(gripPoint(F, 'L', new THREE.Vector3())), gR = local(gripPoint(F, 'R', new THREE.Vector3()));
      expect(gL.x, `f${f} left fist beside the head`).toBeGreaterThan(HEAD.axes.x);
      expect(gR.x, `f${f} right fist beside the head`).toBeLessThan(-HEAD.axes.x);
      expect(gL.y, `f${f} fists at temple height, not on the neck`).toBeGreaterThan(0);
      const knot = local(ends(obj.getObjectByName('line'))[0]);
      expect(knot.clone().sub(HEAD.center).divide(HEAD.axes).length(), `f${f} knot outside the skull`).toBeGreaterThan(1.2);
      if (f > 0) continue;
      // At the upright start (phase 0) the knot is in front of and above the forehead; as you crunch the head moves forward and down, the cable comes from above, the knot stays above the head.
      expect(knot.z, `f${f} knot in front of the forehead`).toBeGreaterThan(HEAD.center.z + 0.06);
      expect(knot.y, `f${f} knot above the eyes`).toBeGreaterThan(HEAD.center.y + 0.04);
    }
  });
  it('elbows point forward-down, not winged out (elbow at most 6 cm outside the shoulder)', () => {
    // Visual review D#3: the elbows flared out to the sides like wings.
    for (let f = 0; f < FRAMES; f++) {
      const F = fk(samplePose(m.keys, f / FRAMES));
      const x = new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.chest);
      for (const [s, sg] of [['L', 1], ['R', -1]]) {
        const out = F.pos[`forearm_${s}`].clone().sub(F.pos[`upperarm_${s}`]).dot(x) * sg;
        expect(out, `f${f} ${s} elbow outside the shoulder (m)`).toBeLessThan(0.06);
      }
    }
  });
});
