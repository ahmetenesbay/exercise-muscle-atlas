// Barbell upright row: with an overhand grip the bar rises vertically from the thigh, close to the torso; at the top the bar is at the upper chest, just below the clavicles,
// elbows out to the side, at shoulder level and above the wrists (forearm slanted in and up). The palm target at the top used to be ~22 cm below the shoulder:
// the bar stayed at lower rib / upper abdomen level, and with the elbows at shoulder level the forearms hung nearly vertical
// (visual review barbell_upright_row #1, #2).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripPoint } from '../motion/hands.js';
import { loadBody, skinMatrices, skin } from './helpers/body-model.js';

const ID = 'barbell_upright_row';
const PHASES = 24;
/** Radius of the bar (props.js barbell handle ~2.8 cm diameter). */
const BAR_R = 0.014;

describe('barbell upright row: the bar rises to the upper chest, elbows lead above the wrists', async () => {
  const m = PATTERNS[catalog[ID].pattern](catalog[ID].params, ID);
  const frames = Array.from({ length: PHASES }, (_, i) => fk(samplePose(m.keys, i / PHASES)));
  const barMid = (F) => gripPoint(F, 'L', new THREE.Vector3()).add(gripPoint(F, 'R', new THREE.Vector3())).multiplyScalar(0.5);
  const top = frames.reduce((b, F, i) => (barMid(F).y > barMid(frames[b]).y ? i : b), 0);
  const T = frames[top];
  const clavicle = (F) => (F.pos.clavicle_L.y + F.pos.clavicle_R.y) / 2;

  it('at the top the bar centre is ≤ 10 cm below the collarbones', () => {
    expect(clavicle(T) - barMid(T).y, `phase ${top}: collarbone − bar (m)`).toBeLessThanOrEqual(0.1);
  });

  it('at the top the elbows are above the wrists and at most a little above the shoulders', () => {
    for (const s of ['L', 'R']) {
      const e = T.pos[`forearm_${s}`].y;
      expect(e - T.pos[`hand_${s}`].y, `${s}: elbow above the wrist (m)`).toBeGreaterThan(0.03);
      expect(e - T.pos[`upperarm_${s}`].y, `${s}: elbow above the shoulder (m)`).toBeLessThan(0.05);
    }
  });

  it('the bar never goes into the torso', async () => {
    const body = await loadBody();
    const J = body.jointOf;
    const TORSO = new Set(['pelvis', 'spine', 'chest', 'neck', 'clavicle_L', 'clavicle_R']);
    const domOf = (mm, i) => { let b = 0, w = -1; for (let c = 0; c < 4; c++) if (mm.skinWeight[i * 4 + c] > w) { w = mm.skinWeight[i * 4 + c]; b = mm.skinIndex[i * 4 + c]; } return J[b]; };
    const torso = body.meshes.filter((x) => x.kind === 'muscle').map((x) => ({ x, dom: Array.from({ length: x.positions.length / 3 }, (_, i) => domOf(x, i)) }))
      .filter(({ dom }) => dom.some((d) => TORSO.has(d)));
    for (const [i, F] of frames.entries()) {
      const mats = skinMatrices(F, J);
      // The section of the bar between the two hands.
      const bar = new THREE.Line3(gripPoint(F, 'L', new THREE.Vector3()), gripPoint(F, 'R', new THREE.Vector3()));
      let d = Infinity;
      const q = new THREE.Vector3(), v = new THREE.Vector3();
      for (const { x, dom } of torso) {
        const p = skin(x, mats);
        dom.forEach((dd, k) => {
          if (!TORSO.has(dd)) return;
          v.set(p[k * 3], p[k * 3 + 1], p[k * 3 + 2]);
          d = Math.min(d, bar.closestPointToPoint(v, true, q).distanceTo(v));
        });
      }
      expect(d, `phase ${i}: bar axis → torso surface (m)`).toBeGreaterThanOrEqual(BAR_R);
    }
  }, 120000);
});
