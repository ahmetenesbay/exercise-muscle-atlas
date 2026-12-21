// Elde tutulan alet (dambıl, kablo tutamağı) başa / yüze yaklaşmaz. Denetimde: concentration curl'de tepede dambılın plakası çene
// altına dayalı görünüyordu (yeniden denetim 2026-12-19, d1994cf: yeni D), yan yatarak iç rotasyonda başlangıçta dambıl yüzün önünde
// (yeniden denetim (b)). Ölçü: aletin görünür yüzey köşeleri (kablo / ip çizgisi hariç) ile başa bağlı deri köşeleri arasındaki en kısa
// uzaklık, 24 evrede.
// Tarama (2026-12-19, 141 hareket, 16 evre): başa 8 cm'den yakın aletler: cable crunch halatı 0,2, baş üstü triceps 0,5, preacher tepesi
// 2,3, face pull halatı 3,6, oturarak dambıl omuz presi 3,7, arnold press 4,8, skull crusher 7,6 cm. Halat başa / yüze gelir (cable crunch,
// face pull) ve dambıl başın arkasından iner (baş üstü triceps): hareketin kendisi, burada yok. Omuz preslerinde dambıllar itişin ilk
// çeyreğinde şakağın 3,5 cm yanından, preacher tepesinde bar çenenin 2 cm önünden geçiyordu; gerçekte ~10 cm (2026-12-19 boyama-yüz).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { createProp, placeProp } from '../motion/props.js';
import { eachVertex } from './helpers/body-verts.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const J = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
/** Noktaları 8 mm'lik ızgarada seyreltir. */
const thin = (pts, s = 0.008) => {
  const m = new Map();
  for (const p of pts) m.set(`${Math.round(p.x / s)},${Math.round(p.y / s)},${Math.round(p.z / s)}`, p);
  return [...m.values()];
};
/** Aletin görünür yüzey köşeleri (dünyada); kablo / ip çizgisi alet sayılmaz. */
function toolPoints(obj) {
  obj.updateMatrixWorld(true);
  const out = [];
  obj.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    for (let p = o; p; p = p.parent) if (/line|seg_/.test(p.name || '')) return;
    const a = o.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld));
  });
  return thin(out);
}
/** En az uzaklık (m): hareket → başa en yakın alet noktası. İstenen 8 cm (concentration curl tepesinde 10); yan yatarak iç rotasyon
 *  8,1–8,2 cm'de sınırdaydı (evre ve ızgara örneklemesi ±4 mm): pay için 9 cm. */
const MIN_GAP = {
  concentration_curl: 0.1, side_lying_internal_rotation: 0.09, side_lying_external_rotation: 0.08, cable_woodchopper: 0.08,
  seated_dumbbell_shoulder_press: 0.08, arnold_press: 0.08, preacher_curl: 0.08,
  // Skull crusher: bar alına / başın tepesine doğru iner (adı da buradan); gerçekte altta alnın 3–5 cm üstünde. Eşik yalnız değmemesi için.
  skull_crusher: 0.03,
};
/** Elde tutulan aletler: dambıl, kablo tutamağı, iki elle tutulan bar (EZ / düz). */
const HELD = ['dumbbell', 'cable', 'ez_bar', 'barbell'];

describe('a held tool stays clear of the head and face', () => {
  for (const [id, gap] of Object.entries(MIN_GAP)) {
    it(`${id}: tool ≥ ${gap * 100} cm from the head at every phase`, async () => {
      const m = motionOf(id);
      const held = m.props.filter((p) => HELD.includes(p.type) && /hand/.test(p.attach ?? ''));
      expect(held.length).toBeGreaterThan(0);
      for (let i = 0; i < 24; i++) {
        const F = fk(samplePose(m.keys, i / 24));
        const head = [];
        await eachVertex(F, (x, y, z, mesh, j) => { if (j === 'head') head.push(new THREE.Vector3(x, y, z)); });
        const H = thin(head);
        let d = Infinity;
        for (const spec of held) {
          const obj = createProp(spec);
          placeProp(obj, J(F));
          for (const p of toolPoints(obj)) for (const h of H) d = Math.min(d, p.distanceTo(h));
        }
        expect(d, `phase ${i}/24: tool → head (m)`).toBeGreaterThanOrEqual(gap);
      }
    }, 120000);
  }
});
