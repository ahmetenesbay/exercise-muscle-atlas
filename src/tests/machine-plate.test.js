// Ayak plakası (leg press): hiçbir uzuv plakanın içinden geçmez, iki taban da plakaya basar. Eskiden plaka yalnız sol ayağın duruşuna
// göre dönüyor ve iki ayak bileğinin ortasına konuyordu; iki taban birbirine paralel değildi (diz dışa açık bacakta ayak kavalla birlikte
// yana yatıyor, iki taban ~22° "V"): sol tabanın parmak kasları ve kemikleri evre 0,4–0,5'te plakanın arka yüzünden 2 cm çıkıyordu
// (denetim leg_press #1: "plakada kopuk el").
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
/** Plakanın yarı boyutları (props.js footPlate: 0,7 × 0,45 m çelik, 2,8 cm kalın) ve kauçuk nervürlerin üst yüzü (yerel y). */
const HALF = { x: 0.35, z: 0.225 }, RUBBER_TOP = 0.019;
/** Taban yumuşak dokusu en çok bu kadar (m) ezilir: nervürlerin üstünden 1,4 cm aşağısı plakanın içi sayılır. */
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
