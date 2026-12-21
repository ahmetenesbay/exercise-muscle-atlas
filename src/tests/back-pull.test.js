// Back / pull visual review (2026-12-18): at the top of the pull-up the chin stayed below the bar and the top beam was at head height (pull_up #1,
// chin_up #1–2); in the shrug the shoulder rose only ~1.5–3 cm (barbell_shrug #1, dumbbell_shrug #2); in the seated cable rows the feet
// were in the air, there was no foot plate (single_arm_cable_row #1, seated_cable_row #1, wide_grip_seated_cable_row #2).
// Measurements are taken from the model's own bone geometry (chin tip, skull, acromion, sole).
import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk, BIND_POS } from '../motion/fk.js';
import { gripPoint } from '../motion/hands.js';
import { createProp } from '../motion/props.js';
import { baseJoint } from '../twist-bones.js';
import { loadBody } from './helpers/body-model.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const frames = (m, n = 32) => Array.from({ length: n }, (_, f) => fk(samplePose(m.keys, f / n)));
/** Point in the joint's local frame (relative to the bind pose) → world. */
const world = (F, joint, local) => local.clone().applyQuaternion(F.quat[joint]).add(F.pos[joint]);

/** Vertices of the skeleton mesh bound to a joint (≥ 90%), relative to the joint's bind position. */
let bone;
beforeAll(async () => {
  const body = await loadBody();
  const sk = body.meshes.find((m) => m.name === 'b__skeleton');
  bone = (joint) => {
    const out = [], o = new THREE.Vector3(...BIND_POS[joint]);
    for (let v = 0; v < sk.positions.length / 3; v++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (baseJoint(body.jointOf[sk.skinIndex[v * 4 + k]]) === joint) w += sk.skinWeight[v * 4 + k];
      if (w >= 0.9) out.push(new THREE.Vector3().fromArray(sk.positions, v * 3).sub(o));
    }
    return out;
  };
}, 120000);

describe('pull-up / chin-up: at the top the chin clears the bar, the head clears the frame', () => {
  for (const id of ['pull_up', 'chin_up']) {
    it(`${id}: at the top the chin is at or above the bar; the skull keeps ≥ 2 cm from the rig's top beam in every frame`, () => {
      const skull = bone('head');
      // Chin tip (menton): the lowest midline point of the skeleton vertices bound to the head.
      const chin = skull.filter((p) => Math.abs(p.x) < 0.02).reduce((a, p) => (p.y < a.y ? p : a));
      const m = motionOf(id);
      const fs = frames(m);
      let best = -Infinity;
      for (const F of fs) {
        const bar = gripPoint(F, 'L', new THREE.Vector3()).add(gripPoint(F, 'R', new THREE.Vector3())).multiplyScalar(0.5);
        best = Math.max(best, world(F, 'head', chin).y - bar.y);
      }
      expect(best, 'chin above the bar axis at the top (m)').toBeGreaterThanOrEqual(0);
      // Triangles of the frame above the bar that surround the head (top beam, upright ends); nearest distance to the skull vertices.
      const rig = createProp(m.props.find((p) => p.type === 'rig'));
      rig.updateMatrixWorld(true);
      const bar0 = gripPoint(fs[0], 'L', new THREE.Vector3()).add(gripPoint(fs[0], 'R', new THREE.Vector3())).multiplyScalar(0.5);
      const zone = new THREE.Box3(new THREE.Vector3(bar0.x - 0.4, bar0.y + 0.03, bar0.z - 0.5), new THREE.Vector3(bar0.x + 0.4, 4, bar0.z + 0.5));
      const tris = [];
      rig.traverse((o) => {
        const P = o.geometry?.attributes.position;
        if (!P) return;
        const I = o.geometry.index, n = I ? I.count : P.count;
        const at = (k) => new THREE.Vector3().fromBufferAttribute(P, I ? I.getX(k) : k).applyMatrix4(o.matrixWorld);
        for (let k = 0; k < n; k += 3) {
          const t = new THREE.Triangle(at(k), at(k + 1), at(k + 2));
          if (new THREE.Box3().setFromPoints([t.a, t.b, t.c]).intersectsBox(zone)) tris.push(t);
        }
      });
      const pts = skull.filter((_, i) => i % 7 === 0), q = new THREE.Vector3();
      let gap = Infinity;
      for (const F of fs) {
        for (const p of pts) {
          const w = world(F, 'head', p);
          for (const t of tris) gap = Math.min(gap, t.closestPointToPoint(w, q).distanceTo(w));
        }
      }
      expect(gap, 'skull to the rig above the bar (m)').toBeGreaterThanOrEqual(0.02);
    });
  }
});

describe('shrugs: the shoulder girdle visibly rises', () => {
  for (const id of ['barbell_shrug', 'dumbbell_shrug']) {
    it(`${id}: each acromion rises 4–8 cm from phase 0 to 0.5`, () => {
      const m = motionOf(id);
      const F0 = fk(samplePose(m.keys, 0)), F1 = fk(samplePose(m.keys, 0.5));
      for (const s of ['L', 'R']) {
        const pts = bone(`clavicle_${s}`);
        // Acromion: the top of the outer end of the shoulder blade (above the shoulder joint).
        const acr = pts.filter((p) => Math.abs(p.x) > 0.13).reduce((a, p) => (p.y > a.y ? p : a));
        const rise = world(F1, `clavicle_${s}`, acr).y - world(F0, `clavicle_${s}`, acr).y;
        expect(rise, `${s} acromion rise (m)`).toBeGreaterThanOrEqual(0.04);
        expect(rise, `${s} acromion rise (m)`).toBeLessThanOrEqual(0.08);
      }
    });
  }
});

describe('seated cable rows: the feet push against a foot plate', () => {
  // Heel and toe-base points of the sole in the ankle joint's frame (from the model's foot bones: 5.7 cm below the ankle joint).
  const SOLE = [new THREE.Vector3(0, -0.057, -0.035), new THREE.Vector3(0, -0.057, 0.12)];
  for (const id of ['seated_cable_row', 'wide_grip_seated_cable_row', 'single_arm_cable_row']) {
    it(`${id}: a fixed foot plate; heel and ball of both soles stay within 1.5 cm of its surface and inside it, every frame`, () => {
      const m = motionOf(id);
      const plate = m.props.find((p) => p.type === 'foot_plate');
      expect(plate, 'foot plate prop').toBeTruthy();
      expect(plate.attach).toBe('fixed');
      const c = new THREE.Vector3(...plate.pos), n = new THREE.Vector3(...plate.normal).normalize();
      const across = new THREE.Vector3(1, 0, 0), up = new THREE.Vector3().crossVectors(n, across).normalize();
      for (const [f, F] of frames(m).entries()) {
        for (const s of ['L', 'R']) for (const [i, q] of SOLE.entries()) {
          const p = world(F, `foot_${s}`, q).sub(c);
          expect(Math.abs(p.dot(n)), `f${f} ${s} sole point ${i} to the plate (m)`).toBeLessThanOrEqual(0.015);
          expect(Math.abs(p.dot(across)), `f${f} ${s} sole point ${i} across the plate`).toBeLessThan(plate.size[0] / 2);
          expect(Math.abs(p.dot(up)), `f${f} ${s} sole point ${i} along the plate`).toBeLessThan(plate.size[1] / 2);
        }
      }
      // The plate is held by a foot resting on the floor: its lowest point reaches the floor.
      const obj = createProp(plate);
      obj.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(obj);
      expect(box.min.y).toBeLessThan(0.01);
      expect(box.containsPoint(c)).toBe(true);
    });
  }
});
