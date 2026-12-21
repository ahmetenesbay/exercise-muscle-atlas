// Ayak bileği hareketlerinde ayak bir ucunun üstünde döner: calf raise'te ayak topu (ön taban) basamakta / zeminde kalır, topuk kalkar;
// tibialis raise'te topuk yerde / topuk plakasında kalır, ön ayak kalkar. Eskiden ayakta calf raise'te kök sabit 7 cm kaldırılıyordu,
// ayak sabitlemesi de en alçak noktayı yere koyuyordu: tepede bütün ayak basamağın 6–7 cm üstündeydi (denetim standing_calf_raise #1);
// oturarak tibialis'te topuk zemindeydi, topuk plakası (3,6 cm) ayağın içinden geçiyordu (denetim seated_tibialis_raise #1, tarama 3,9 cm).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { FOOT_HULL } from '../motion/hulls.js';
import { CALF_STEP, TIB_HEEL_Y } from '../motion/machine-geom.js';
import { CRATE_RUBBER } from '../motion/props.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const PHASES = 16;
/** Ön taban (metatars başları ve parmaklar) ve topuk: ayağın yerel z'sinde (bilekten öne, m). */
const FORE = FOOT_HULL.filter((p) => p[2] >= CALF_STEP.edge);
const HEEL = FOOT_HULL.filter((p) => p[2] <= -0.03);
// Kabuk sol ayağın; sağda x aynalanır (hulls.js hullLow).
const world = (F, s, p) => new THREE.Vector3(s === 'R' ? -p[0] : p[0], p[1], p[2]).applyQuaternion(F.quat[`foot_${s}`]).add(F.pos[`foot_${s}`]);
const low = (F, pts) => {
  let best = null;
  for (const s of ['L', 'R']) for (const p of pts) {
    const w = world(F, s, p);
    if (!best || w.y < best.y) best = { ...w, s, p };
  }
  return best;
};

const CASES = {
  // id: [dönülen uç, öbür uç, dayanak üstü (m)]
  standing_calf_raise: [FORE, HEEL, 0.07 + CRATE_RUBBER],
  tibialis_raise: [HEEL, FORE, 0],
  seated_tibialis_raise: [HEEL, FORE, TIB_HEEL_Y],
};

describe('an ankle exercise pivots the foot on one end that stays on its support', () => {
  for (const [id, [pivot, other, top]] of Object.entries(CASES)) {
    it(id, () => {
      const m = motionOf(id);
      // Ayak katı (parmak kemiği yok): uç döndükçe dayanaktaki nokta tabanda yuvarlanır (ayak topu → parmak ucu). Kaymayı tepedeki
      // dayanma noktası ölçer: onun z'si hareket boyunca aynı kalır.
      const tip = low(fk(samplePose(m.keys, 0.5)), pivot), z0 = tip.z;
      let rise = 0;
      for (let i = 0; i < PHASES; i++) {
        const F = fk(samplePose(m.keys, i / PHASES)), p = low(F, pivot);
        expect(p.y - top, `${id} phase ${i}/${PHASES}: pivot end off its support (m)`).toBeLessThanOrEqual(0.01);
        expect(p.y - top, `${id} phase ${i}/${PHASES}: pivot end inside its support (m)`).toBeGreaterThanOrEqual(-0.005);
        expect(Math.abs(world(F, tip.s, tip.p).z - z0), `${id} phase ${i}/${PHASES}: pivot end slides (m)`).toBeLessThanOrEqual(0.015);
        rise = Math.max(rise, low(F, other).y - top);
      }
      expect(rise, `${id}: the other end of the foot rises (m)`).toBeGreaterThanOrEqual(0.04);
    });
  }
});
