// Kavrama: tutulan sap (bar, kablo sapı, tekerlek sapı) avuç ile bükülü parmakların arasındaki cebe oturur, parmaklar onu sarar.
// Parmaklar tek parça büküldüğü için cebin yeri bükme açısına bağlıdır: fazla bükülen parmaklar avuca yapışır, sap parmakların
// içinden geçer ("parmaklar sapı sarmıyor": ab wheel, cable crunch, woodchopper, hanging leg raise denetimleri).
// Ölçü modelin kendi el köşelerinden: el bağlama duruşunda, orta parmak dilimi (işaret..yüzük), parmaklar GRIP_CURL kadar bükülü.
import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import { loadBody } from './helpers/body-model.js';
import { BIND_POS } from '../motion/fk.js';
import { GRIP_LOCAL, GRIP_CURL } from '../motion/hands.js';

/** Sap yarıçapları (props.js): barfiks 1,6 · kablo sapı 1,65 · tekerlek sapı 2,15 cm. */
const RADII = [0.016, 0.0165, 0.0215];

describe('a held handle sits in the pocket between palm and curled fingers', () => {
  let pts;
  beforeAll(async () => {
    const { jointOf, meshes } = await loadBody();
    const H = new THREE.Vector3(...BIND_POS.hand_L), K = new THREE.Vector3(...BIND_POS.fingers_L);
    const hi = jointOf.indexOf('hand_L'), fi = jointOf.indexOf('fingers_L');
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((GRIP_CURL * Math.PI) / 180, 0, 0));
    const seen = new Map(), v = new THREE.Vector3();
    for (const m of meshes) for (let i = 0; i < m.positions.length / 3; i++) {
      let wf = 0, wh = 0;
      for (let c = 0; c < 4; c++) {
        const j = m.skinIndex[i * 4 + c];
        if (j === fi) wf += m.skinWeight[i * 4 + c];
        if (j === hi) wh += m.skinWeight[i * 4 + c];
      }
      if (wf + wh < 0.9) continue;
      v.fromArray(m.positions, i * 3);
      if (Math.abs(v.x - H.x) > 0.03) continue;
      if (wf > 0.5) v.sub(K).applyQuaternion(q).add(K);
      // El ekleminin yerel düzlemi: aşağı (parmak yönü) ve öne (avuç içi).
      const p = [v.y - H.y, v.z - H.z];
      seen.set(`${Math.round(p[0] * 400)},${Math.round(p[1] * 400)}`, p);
    }
    pts = [...seen.values()];
  }, 60000);

  for (const r of RADII) {
    it(`handle r=${(r * 100).toFixed(2)} cm: does not cut into the hand, fingers wrap more than half of it`, () => {
      const c = [GRIP_LOCAL.L[1], GRIP_LOCAL.L[2]];
      const clear = Math.min(...pts.map(([y, z]) => Math.hypot(y - c[0], z - c[1])));
      // Sapın yüzeyi deriye en çok 4 mm gömülebilir (deri yumuşak, köşeler seyrek).
      expect(clear, 'hand surface → handle axis (m)').toBeGreaterThan(r - 0.004);
      // Saptan dışa her yönde (5° adım) 2 cm içinde el var mı: avuç + parmaklar sapı en az 220° sarar.
      let cover = 0;
      for (let k = 0; k < 72; k++) {
        const t = (k / 72) * 2 * Math.PI, u = [Math.cos(t), Math.sin(t)];
        if (pts.some(([y, z]) => {
          const d = [y - c[0], z - c[1]], along = d[0] * u[0] + d[1] * u[1];
          return along > 0 && along < r + 0.02 && Math.abs(d[0] * u[1] - d[1] * u[0]) < 0.004;
        })) cover += 5;
      }
      expect(cover, 'degrees of the handle wrapped by palm + fingers').toBeGreaterThanOrEqual(220);
    });
  }
});

// Tek elde dambıl: sapın ortası avucun ortasında (başparmak–serçe ekseni boyunca). Dambıl tutma noktasına elin dönüşüyle yerleşir
// (props.js), bu yüzden kayma her harekette aynıdır: elin kendi çerçevesinde bir kez ölçülür. Ölçü (2026-12-19, 26 tek elli dambıl
// hareketi, pozlanmış deri): bükülü parmakların sap boyunca kapladığı aralığın ortası sapın ortasından 0,8 cm, eklem çizgisinin
// (parmak kökleri) ortası 0,2 cm; kayık değil (parmak uçları modelde başparmak yanına eğik).
describe('a one-hand dumbbell sits in the middle of the fist', () => {
  it('handle centre within 1 cm of the middle of the curled fingers; the dumbbell is placed at the grip point', async () => {
    const { jointOf, meshes } = await loadBody();
    const H = new THREE.Vector3(...BIND_POS.hand_L), fi = jointOf.indexOf('fingers_L');
    let lo = Infinity, hi = -Infinity;
    for (const m of meshes) for (let i = 0; i < m.positions.length / 3; i++) {
      let wf = 0;
      for (let c = 0; c < 4; c++) if (m.skinIndex[i * 4 + c] === fi) wf += m.skinWeight[i * 4 + c];
      if (wf < 0.5) continue;
      const x = m.positions[i * 3] - H.x;
      lo = Math.min(lo, x); hi = Math.max(hi, x);
    }
    expect(Math.abs((lo + hi) / 2 - GRIP_LOCAL.L[0]), 'fingers span centre − handle centre (m)').toBeLessThan(0.01);
    const { createProp, placeProp } = await import('../motion/props.js');
    const { fk } = await import('../motion/fk.js');
    const { buildPose } = await import('../motion/pose.js');
    const { gripPoint } = await import('../motion/hands.js');
    const F = fk(buildPose({}));
    const obj = createProp({ type: 'dumbbell', attach: 'hand_L' });
    placeProp(obj, { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
    expect(obj.position.distanceTo(gripPoint(F, 'L', new THREE.Vector3())), 'dumbbell centre → grip point (m)').toBeLessThan(1e-6);
  }, 60000);
});

