// Floor-supported movements: the support limbs (hands, forearms, knees, toes) touch the mat at every phase. The torso tilt used to be
// a fixed number, not solved from the support point: in the mountain climber both feet were 6–42 cm above the mat at every phase (like
// swimming; 2026-12-18 user report), at the top of the push-up the toes were 9–10 cm, in the scapular push-up 8–13 cm in the air at every phase; in the stomach vacuum
// the knees rose 10 cm when the back rounded. Measured from the muscle surface (skin-weighted muscle and tendon vertices): the lowest vertex of the limb.
// Penetration is not tested here: the model's foot is one piece (toes do not bend), in the plank the toe goes into the mat.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { measure } from '../motion/anatomy.js';
import { palmNormal, fingerDir } from '../motion/hands.js';
import { toeTip } from '../motion/kit.js';
import { loadBody, skinMatrices, skin } from './helpers/body-model.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
/** Top face of the pad (1 cm rubber) and contact tolerance. */
const MAT_TOP = 0.01, TOUCH = 0.015;
const PHASES = 24;
const both = (u) => [`${u}_L`, `${u}_R`];
/**
 * Support: at every phase at least `need` limbs of each group touch the mat (all of them if there is no need). Limbs: hand (hand + fingers), forearm, knee
 * (10 cm around the knee), foot.
 */
const SUPPORTS = {
  plank: [{ limbs: both('forearm') }, { limbs: both('foot') }],
  push_up: [{ limbs: both('hand') }, { limbs: both('foot') }],
  close_grip_push_up: [{ limbs: both('hand') }, { limbs: both('foot') }],
  scapular_push_up: [{ limbs: both('hand') }, { limbs: both('foot') }],
  mountain_climber: [{ limbs: both('hand') }, { limbs: both('foot'), need: 1 }],
  bird_dog: [{ limbs: both('hand'), need: 1 }, { limbs: both('knee'), need: 1 }],
  stomach_vacuum: [{ limbs: both('hand') }, { limbs: both('knee') }],
  side_plank: [{ limbs: ['forearm_R'] }, { limbs: ['foot_R'] }],
  ab_wheel_rollout: [{ limbs: both('knee') }],
};

describe('floor-supported exercises: the supporting limbs touch the mat in every phase', async () => {
  const body = await loadBody();
  const J = body.jointOf;
  const domOf = (m, i) => { let b = 0, w = -1; for (let c = 0; c < 4; c++) if (m.skinWeight[i * 4 + c] > w) { w = m.skinWeight[i * 4 + c]; b = m.skinIndex[i * 4 + c]; } return J[b]; };
  const JOINTS = new Set(['L', 'R'].flatMap((s) => [`hand_${s}`, `fingers_${s}`, `forearm_${s}`, `shin_${s}`, `thigh_${s}`, `foot_${s}`]));
  const meshes = body.meshes.filter((m) => m.kind === 'muscle' || m.kind === 'tendon')
    .map((m) => ({ m, dom: Array.from({ length: m.positions.length / 3 }, (_, i) => domOf(m, i)) }))
    .filter(({ dom }) => dom.some((d) => JOINTS.has(d)));
  /** Height of the lowest vertex of each limb (m). */
  const lowest = (F) => {
    const mats = skinMatrices(F, J), out = {};
    const put = (k, y) => { out[k] = Math.min(out[k] ?? Infinity, y); };
    for (const { m, dom } of meshes) {
      const p = skin(m, mats);
      dom.forEach((d, i) => {
        if (!JOINTS.has(d)) return;
        const s = d.slice(-1), y = p[i * 3 + 1];
        if (d.startsWith('hand') || d.startsWith('fingers')) put(`hand_${s}`, y);
        else if (d.startsWith('forearm')) put(`forearm_${s}`, y);
        else if (d.startsWith('foot')) put(`foot_${s}`, y);
        else if (new THREE.Vector3(p[i * 3], y, p[i * 3 + 2]).distanceTo(F.pos[`shin_${s}`]) < 0.1) put(`knee_${s}`, y);
      });
    }
    return out;
  };

  for (const [id, groups] of Object.entries(SUPPORTS)) {
    it(`${id}: ${groups.map((g) => `${g.need ? `≥ ${g.need} of ` : ''}${g.limbs.join(' + ')}`).join(', ')} within ${TOUCH * 100} cm of the mat`, () => {
      const m = motionOf(id);
      for (let i = 0; i < PHASES; i++) {
        const low = lowest(fk(samplePose(m.keys, i / PHASES)));
        for (const g of groups) {
          const gaps = g.limbs.map((l) => low[l] - MAT_TOP).sort((a, b) => a - b);
          const need = g.need ?? g.limbs.length;
          expect(gaps[need - 1], `phase ${i}/${PHASES}: ${g.limbs.join(', ')} gap above the mat (m) [${gaps.map((x) => x.toFixed(3))}]`).toBeLessThanOrEqual(TOUCH);
        }
      }
    }, 120000);
  }
});

describe('mountain climber: high plank, one foot on the mat, the other knee driven to the chest', () => {
  const m = motionOf('mountain_climber');
  const t = Array.from({ length: PHASES }, (_, i) => i / PHASES);
  const poses = t.map((p) => samplePose(m.keys, p));
  const frames = poses.map((p) => fk(p));
  const hip = poses.map((p) => measure(p));
  const kneeBend = (F, s) => F.pos[`shin_${s}`].clone().sub(F.pos[`thigh_${s}`]).angleTo(F.pos[`foot_${s}`].clone().sub(F.pos[`shin_${s}`])) * 180 / Math.PI;

  it('each knee is driven in: hip flexion ≥ 80° and knee bent ≥ 90° at its top', () => {
    for (const s of ['L', 'R']) {
      const i = hip.reduce((b, h, k) => (h[`hip_flex_${s}`] > hip[b][`hip_flex_${s}`] ? k : b), 0);
      expect(hip[i][`hip_flex_${s}`], `${s} hip flexion at the top (°)`).toBeGreaterThanOrEqual(80);
      expect(kneeBend(frames[i], s), `${s} knee bend at the top (°)`).toBeGreaterThanOrEqual(90);
    }
  });

  it('the legs alternate half a cycle apart', () => {
    for (let i = 0; i < PHASES; i++) {
      const j = (i + PHASES / 2) % PHASES;
      expect(Math.abs(hip[i].hip_flex_L - hip[j].hip_flex_R), `phase ${i}: L vs R half a cycle later (°)`).toBeLessThan(3);
    }
  });

  it('arms straight, palms under the shoulders; the body stays a plank (hips at most a little above the shoulder–ankle line)', () => {
    for (const [i, F] of frames.entries()) {
      for (const s of ['L', 'R']) {
        const sh = F.pos[`upperarm_${s}`], el = F.pos[`forearm_${s}`], wr = F.pos[`hand_${s}`];
        expect(el.clone().sub(sh).angleTo(wr.clone().sub(el)) * 180 / Math.PI, `phase ${i} ${s}: elbow bend (°)`).toBeLessThan(20);
        const palm = wr.clone().addScaledVector(fingerDir(F, s, new THREE.Vector3()), 0.04).addScaledVector(palmNormal(F, s, new THREE.Vector3()), 0.015);
        expect(Math.hypot(palm.x - sh.x, palm.z - sh.z), `phase ${i} ${s}: palm under the shoulder (m)`).toBeLessThan(0.12);
      }
      // support leg: the one with the lower toe (the driving foot's ankle can be lower than the support ankle)
      const s = toeTip(F, 'L').y < toeTip(F, 'R').y ? 'L' : 'R';
      const sh = F.pos.upperarm_L.clone().add(F.pos.upperarm_R).multiplyScalar(0.5);
      const line = new THREE.Line3(sh, F.pos[`foot_${s}`]);
      const on = line.closestPointToPoint(F.pos.pelvis, true, new THREE.Vector3());
      const rise = F.pos.pelvis.y - on.y;
      expect(rise, `phase ${i}: hips above the shoulder–ankle line (m)`).toBeLessThan(0.12);
      expect(rise, `phase ${i}: hips sag below the shoulder–ankle line (m)`).toBeGreaterThan(-0.04);
    }
  });
});
