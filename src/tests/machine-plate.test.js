// Foot plate (leg press): no limb passes through the plate, both soles press on it. The plate used to turn to match only the left foot
// and be placed midway between the ankles; the two soles were not parallel (with the knees turned out the foot leans with the shin,
// the two soles form a ~22° "V"): the left sole's toe muscles and bones came out 2 cm from the back of the plate at phase 0.4–0.5
// (visual review leg_press #1: a detached hand at the plate).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { createProp, placeProp } from '../motion/props.js';
import { loadBody, skinMatrices, skin } from './helpers/body-model.js';
import { fixMuscleWeights } from '../skin-weights.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const jointsOf = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
/** Half dimensions of the plate (props.js footPlate: 0.7 × 0.45 m steel, 2.8 cm thick) and top face of the rubber ribs (local y). */
const HALF = { x: 0.35, z: 0.225 }, RUBBER_TOP = 0.019;
/** The soft tissue of the sole compresses at most this much (m): more than 1.4 cm below the top of the ribs counts as inside the plate. */
const SQUASH = 0.014;
const PHASES = 12;

describe('no limb passes through a machine foot plate; both soles press on it', async () => {
  const body = await loadBody();
  const meshes = body.meshes.map((m) => {
    const c = { ...m, skinIndex: m.skinIndex.slice(), skinWeight: m.skinWeight.slice() };
    fixMuscleWeights(c.name, c.positions, c.skinIndex, c.skinWeight, body.jointOf);
    return c;
  });
  const ids = Object.keys(catalog).filter((id) => motionOf(id).props.some((p) => p.type === 'platform'));
  it('finds the foot plate exercises', () => expect(ids).toEqual(expect.arrayContaining(['leg_press', 'leg_press_calf_raise'])));
  for (const id of ids) {
    it(id, () => {
      const m = motionOf(id);
      const plate = createProp(m.props.find((p) => p.type === 'platform'));
      for (let i = 0; i < PHASES; i++) {
        const F = fk(samplePose(m.keys, i / PHASES));
        placeProp(plate, jointsOf(F));
        const inv = plate.quaternion.clone().invert();
        const mats = skinMatrices(F, body.jointOf);
        let deepest = Infinity, where = '';
        const sole = { L: Infinity, R: Infinity };
        for (const mesh of meshes) {
          const p = skin(mesh, mats);
          for (let k = 0; k < p.length; k += 3) {
            const v = new THREE.Vector3(p[k], p[k + 1], p[k + 2]).sub(plate.position).applyQuaternion(inv);
            if (Math.abs(v.x) > HALF.x || Math.abs(v.z) > HALF.z || v.y < -0.5) continue;
            if (v.y < deepest) { deepest = v.y; where = mesh.name; }
            const s = v.x > 0.03 ? 'L' : v.x < -0.03 ? 'R' : null;
            if (s) sole[s] = Math.min(sole[s], v.y);
          }
        }
        expect(deepest, `${id} phase ${i}: ${where} through the plate (m above the rubber top)`).toBeGreaterThanOrEqual(RUBBER_TOP - SQUASH);
        for (const s of ['L', 'R']) expect(sole[s], `${id} phase ${i}: ${s} sole off the plate (m)`).toBeLessThan(RUBBER_TOP + 0.015);
      }
    });
  }
});
