// Sırtta bar taşınan hareketler: avuç barın üstüne oturur (avuç içi aşağı-öne, bara dik), parmaklar barın üstünden öne uzanır,
// tutma cebi barda, bilek nötre yakın. Eskiden el ayarlanmıyordu: avuç geriye bakıyor, düz parmaklar barın üstünde yukarı pençe
// gibi açık, bilek geriye kırıktı (barbell_back_squat, kullanıcının ekran görüntüsü).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripPoint, palmNormal, fingerDir } from '../motion/hands.js';
import { createProp, placeProp } from '../motion/props.js';
import { measure } from '../motion/anatomy.js';

const N = 12;
const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const jointsOf = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const ids = Object.keys(catalog).filter((id) => motionOf(id).props.some((p) => p.type === 'barbell' && p.attach === 'back'));
const D = 180 / Math.PI;

describe('a bar carried on the back is held from above', () => {
  it('covers the back-bar exercises', () => expect(ids).toEqual(expect.arrayContaining(['barbell_back_squat', 'good_morning'])));
  for (const id of ids) {
    it(id, () => {
      const m = motionOf(id);
      const bar = createProp(m.props.find((p) => p.type === 'barbell' && p.attach === 'back'));
      for (let f = 0; f < N; f++) {
        const pose = samplePose(m.keys, f / N);
        const F = fk(pose);
        placeProp(bar, jointsOf(F));
        bar.updateMatrixWorld(true);
        const c = bar.position, ax = new THREE.Vector3(1, 0, 0).applyQuaternion(bar.quaternion);
        const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.chest);
        const ms = measure(pose);
        for (const s of ['L', 'R']) {
          const tag = `${id} t=${(f / N).toFixed(2)} ${s}`;
          const g = gripPoint(F, s, new THREE.Vector3()).sub(c);
          expect(g.addScaledVector(ax, -g.dot(ax)).length(), `${tag}: grip pocket off the bar`).toBeLessThanOrEqual(0.02);
          const n = palmNormal(F, s, new THREE.Vector3());
          expect(Math.abs(n.dot(ax)), `${tag}: palm normal across the bar`).toBeLessThan(0.25);
          // Gövde çerçevesinde (good morning'de gövde yataya iner: "aşağı" gövdenin ayak yönü).
          const down = new THREE.Vector3(0, -1, 0).applyQuaternion(F.quat.chest);
          expect(n.dot(fwd) + n.dot(down), `${tag}: palm faces forward / down onto the bar`).toBeGreaterThan(0.5);
          const up = fingerDir(F, s, new THREE.Vector3()).angleTo(new THREE.Vector3(0, 1, 0)) * D;
          expect(up, `${tag}: fingers point up (claw)`).toBeGreaterThanOrEqual(60);
          expect(ms[`wrist_flex_${s}`], `${tag}: wrist bent back`).toBeGreaterThanOrEqual(-30);
        }
      }
    });
  }
});
