// Shoulder presses, phase 0 (2026-12-18 shoulder visual review, arnold_press / seated_dumbbell_shoulder_press, barbell_overhead_press):
// when reach() put the palm exactly on target, the bottom pose's elbow fell behind the shoulder, the forearm leaned out, the dumbbell handle tilted 45°; in the Arnold
// the palm did not face the face; in the barbell press the bar went 8–10 cm below the clavicle. Rule: in the bottom pose the elbow is in front of or beside the torso,
// forearm vertical, dumbbell handle horizontal; in the Arnold the palm turns to the face; bar at clavicle level. Measurements in the chest frame (y towards head, z forward).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { fk } from '../motion/fk.js';
import { gripPoint, thumbAxis, palmNormal } from '../motion/hands.js';

const D = 180 / Math.PI;
const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const toChest = (F, p) => p.clone().sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert());
const dirChest = (F, v) => v.clone().applyQuaternion(F.quat.chest.clone().invert());
const Y = new THREE.Vector3(0, 1, 0);

describe('shoulder presses, bottom of the rep: elbows in front of / beside the trunk, forearms vertical', () => {
  for (const id of ['seated_dumbbell_shoulder_press', 'arnold_press', 'barbell_overhead_press']) {
    const F = fk(motionOf(id).keys[0]);
    for (const s of ['L', 'R']) {
      it(`${id} ${s}: elbow not behind the shoulder, forearm within 20° of vertical`, () => {
        const sh = toChest(F, F.pos[`upperarm_${s}`]), el = toChest(F, F.pos[`forearm_${s}`]), wr = toChest(F, F.pos[`hand_${s}`]);
        expect(el.z - sh.z, 'elbow ahead of the shoulder (m)').toBeGreaterThan(-0.02);
        expect(wr.clone().sub(el).angleTo(Y) * D, 'forearm from vertical (deg)').toBeLessThan(20);
      });
    }
  }
  for (const id of ['seated_dumbbell_shoulder_press', 'arnold_press']) {
    it(`${id}: dumbbell handles level (≤ 15° from horizontal)`, () => {
      const F = fk(motionOf(id).keys[0]);
      for (const s of ['L', 'R']) {
        const a = dirChest(F, thumbAxis(F, s, new THREE.Vector3()));
        expect(Math.abs(Math.asin(a.y)) * D, `${s} handle tilt (deg)`).toBeLessThan(15);
      }
    });
  }
  it('arnold_press: palms face the face at the bottom', () => {
    const F = fk(motionOf('arnold_press').keys[0]);
    for (const s of ['L', 'R']) expect(-dirChest(F, palmNormal(F, s, new THREE.Vector3())).z, `${s} palm toward the face`).toBeGreaterThan(0.7);
  });
  it('seated_dumbbell_shoulder_press: palms face forward at the bottom', () => {
    const F = fk(motionOf('seated_dumbbell_shoulder_press').keys[0]);
    for (const s of ['L', 'R']) expect(dirChest(F, palmNormal(F, s, new THREE.Vector3())).z, `${s} palm forward`).toBeGreaterThan(0.7);
  });
  it('face_pull: the pull ends at eye level, hands beside the head (face_pull visual review)', () => {
    const F = fk(motionOf('face_pull').keys[1]);
    const head = toChest(F, F.pos.head); // head joint (base of the skull); eye level ~8 cm above
    const g = (s) => toChest(F, gripPoint(F, s, new THREE.Vector3()));
    for (const s of ['L', 'R']) {
      expect(g(s).y - head.y, `${s} hand above the skull base (eye level)`).toBeGreaterThan(0.05);
      const el = toChest(F, F.pos[`forearm_${s}`]);
      expect(g(s).y - el.y, `${s} forearm points up from the elbow`).toBeGreaterThan(0.12);
    }
    // Hand spacing 1.2–1.8 times the head width (~16 cm).
    expect(g('L').distanceTo(g('R'))).toBeGreaterThan(0.19);
    expect(g('L').distanceTo(g('R'))).toBeLessThan(0.3);
  });
  it('barbell_overhead_press: the bar rests at collarbone height in front of the neck', () => {
    const F = fk(motionOf('barbell_overhead_press').keys[0]);
    const bar = toChest(F, gripPoint(F, 'L', new THREE.Vector3()).add(gripPoint(F, 'R', new THREE.Vector3())).multiplyScalar(0.5));
    // Clavicle (sternoclavicular joint) in the chest frame y ≈ 0.27, z ≈ 0.07.
    expect(bar.y, 'bar height').toBeGreaterThan(0.235);
    expect(bar.z, 'bar in front of the collarbones').toBeGreaterThan(0.1);
    expect(bar.z).toBeLessThan(0.25);
  });
});
