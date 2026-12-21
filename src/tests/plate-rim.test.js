// A plate held with both hands (russian twist) is gripped by its two side rims (visual review russian_twist #1, 2026-12-19: hands in the middle of the plate's
// front face, fingers interlocked, forearm appearing to pass through the plate; #2: plate at chest height, detached from the torso).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripPoint, palmNormal } from '../motion/hands.js';
import { createProp, placeProp } from '../motion/props.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const J = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });

describe('a plate held in both hands is gripped by its two side edges', () => {
  const m = motionOf('russian_twist');
  const spec = m.props.find((p) => p.type === 'plate');
  const obj = createProp(spec);
  const r = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3()).x / 2;

  it('each hand sits on the rim on opposite sides, palms facing each other, every phase', () => {
    for (let i = 0; i < 16; i++) {
      const F = fk(samplePose(m.keys, i / 16));
      placeProp(obj, J(F));
      const c = obj.position, n = new THREE.Vector3(0, 0, 1).applyQuaternion(obj.quaternion);
      const rim = {};
      for (const s of ['L', 'R']) {
        const g = gripPoint(F, s, new THREE.Vector3()), v = g.clone().sub(c);
        const inPlane = v.clone().addScaledVector(n, -v.dot(n));
        expect(inPlane.length(), `${i} ${s} grip to the plate centre (rim ${r.toFixed(3)})`).toBeGreaterThan(r - 0.02);
        expect(inPlane.length(), `${i} ${s} grip to the plate centre`).toBeLessThan(r + 0.04);
        rim[s] = inPlane.normalize();
        const pn = palmNormal(F, s, new THREE.Vector3());
        expect(pn.dot(rim[s]), `${i} ${s} palm faces the plate centre`).toBeLessThan(-0.6);
      }
      expect(rim.L.dot(rim.R), `${i} hands on opposite edges`).toBeLessThan(-0.85);
    }
  });

  it('the plate is held low, close to the belly, and comes down toward the hip at each end of the twist', () => {
    const at = (t) => { const F = fk(samplePose(m.keys, t)); placeProp(obj, J(F)); return { F, c: obj.position.clone() }; };
    for (let i = 0; i < 16; i++) {
      const { F, c } = at(i / 16);
      const sh = (F.pos.upperarm_L.y + F.pos.upperarm_R.y) / 2;
      expect(sh - c.y, `${i} the plate centre ≥ 12 cm below the shoulders`).toBeGreaterThan(0.12);
      expect(c.distanceTo(F.pos.pelvis), `${i} within 32 cm of the pelvis`).toBeLessThan(0.32);
    }
    const mid = at(0.25).c.y;
    for (const t of [0, 0.5]) expect(mid - at(t).c.y, `end ${t} lower than the middle`).toBeGreaterThan(0.03);
  });
});
