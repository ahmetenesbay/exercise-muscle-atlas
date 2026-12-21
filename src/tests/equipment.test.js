import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose, JOINT_NAMES } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { createProp, placeProp } from '../motion/props.js';
import { MACHINE_OF } from '../motion/equipment.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const jointsOf = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const frames = (m, n = 8) => Array.from({ length: n }, (_, f) => fk(samplePose(m.keys, f / n)));

describe('cable stations', () => {
  // The lat pulldown's pulley is on the machine's own tower (pull-gear.test.js).
  const anchored = Object.keys(catalog).filter((id) => MACHINE_OF[id] !== 'pulldown' && motionOf(id).props.some((p) => (p.type === 'cable' || p.type === 'band') && p.anchor));
  it('finds the anchored cable and band exercises', () => expect(anchored.length).toBeGreaterThan(20));
  for (const id of anchored) {
    it(`${id}: a tower stands on the floor with its pulley at every cable anchor, clear of the body`, () => {
      const m = motionOf(id);
      for (const p of m.props.filter((q) => (q.type === 'cable' || q.type === 'band') && q.anchor)) {
        const st = m.props.find((q) => q.type === 'station' && q.anchor === p.anchor);
        expect(st, 'station for anchor ' + p.anchor).toBeTruthy();
        const obj = createProp(st);
        const { pulley, column } = obj.userData;
        expect(pulley.distanceTo(new THREE.Vector3(...p.anchor))).toBeLessThan(0.01);
        expect(column.base.y).toBe(0);
        expect(column.top.y).toBeGreaterThanOrEqual(p.anchor[1]);
        // If the attachment point is just above the body, the tower does not come between the camera and the body.
        const P = fk(m.keys[0]).pos.pelvis;
        if (Math.hypot(p.anchor[0] - P.x, p.anchor[2] - P.z) < 0.6) {
          const a = THREE.MathUtils.degToRad(m.camera.azimuth);
          const tx = column.base.x - P.x, tz = column.base.z - P.z, n = Math.hypot(tx, tz);
          expect((tx * Math.sin(a) + tz * Math.cos(a)) / n, `${id} tower toward the camera`).toBeLessThanOrEqual(0.3);
        }
        for (const F of frames(m)) for (const j of JOINT_NAMES) {
          const q = F.pos[j];
          expect(Math.hypot(q.x - column.base.x, q.z - column.base.z), `${id} ${j} vs tower`).toBeGreaterThan(0.12);
        }
      }
    });
  }
});

describe('machines', () => {
  const machineIds = Object.keys(catalog).filter((id) => catalog[id].params.load === 'machine' || /lat_pulldown/.test(id));
  it('every machine exercise is known', () => expect(machineIds.filter((id) => !MACHINE_OF[id])).toEqual([]));
  for (const id of machineIds) {
    it(`${id}: has its machine model`, () => {
      expect(motionOf(id).props.filter((p) => p.type === 'machine').map((p) => p.kind)).toEqual([MACHINE_OF[id]]);
    });
  }

  const withBackrest = machineIds.filter((id) => ['chest_press', 'shoulder_press', 'pec_deck', 'hip_ab', 'leg_ext', 'leg_curl_seated', 'calf_seated'].includes(MACHINE_OF[id]));
  for (const id of withBackrest) {
    it(`${id}: the back rests on the backrest through the whole rep`, () => {
      const m = motionOf(id);
      const obj = createProp(m.props.find((p) => p.type === 'machine'));
      const { point, normal } = obj.userData.backrest;
      for (const F of frames(m)) for (const j of ['chest', 'spine']) {
        const d = new THREE.Vector3().subVectors(F.pos[j], point).dot(normal);
        expect(d, `${id} ${j} in front of the pad (m)`).toBeGreaterThan(0.05);
        expect(d, `${id} ${j} touches the pad (m)`).toBeLessThan(0.17);
      }
    });
  }

  for (const id of machineIds.filter((i) => ['hack_squat', 'calf_frame'].includes(MACHINE_OF[i]))) {
    it(`${id}: shoulder pads sit on the shoulders`, () => {
      const m = motionOf(id);
      const obj = createProp(m.props.find((p) => p.type === 'machine'));
      for (const F of frames(m)) {
        placeProp(obj, jointsOf(F));
        for (const s of ['L', 'R']) {
          const pad = obj.getObjectByName(`shoulder_${s}`).position;
          const sh = F.pos[`upperarm_${s}`];
          expect(pad.y - sh.y).toBeGreaterThan(0.02);
          expect(pad.distanceTo(sh)).toBeLessThan(0.14);
        }
      }
    });
  }

  it('leg press rails follow the direction the feet travel', () => {
    const m = motionOf('leg_press');
    const obj = createProp(m.props.find((p) => p.type === 'machine'));
    const a = fk(m.keys[0]).pos, b = fk(m.keys[1]).pos;
    const travel = b.foot_L.clone().add(b.foot_R).sub(a.foot_L).sub(a.foot_R).normalize();
    expect(Math.abs(obj.userData.rail.dot(travel))).toBeGreaterThan(Math.cos(THREE.MathUtils.degToRad(15)));
  });
});
