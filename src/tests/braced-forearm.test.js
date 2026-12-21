// Ön kolu uyluğa dayalı bilek / ön kol hareketleri: sehpada oturur, ön kolun orta üçte biri aynı taraftaki uyluğun üstüne yaslanır,
// bilek dizin hemen ötesinde boşta; yalnız el (bilek, parmaklar, ön kol dönmesi) hareket eder, ön kol yerinde kalır. Wrist curl'de
// ön kolun arka yüzü uylukta, avuç yukarı; reverse wrist curl'de ön yüzü uylukta, avuç aşağı; pronasyon / supinasyonda dambıl
// başparmak yukarıda (nötr) başlar. Eskiden ön kol göğüs çerçevesinde bir yöndü (forearmOnThigh), uyluğa göre ölçülmüyordu: ön kol
// kas yüzeyi uyluktan 16 cm yukarıda, aşağı-öne ve dışa uzanıyordu (2026-12-18 concentration curl notu, açık kalan).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { palmNormal, thumbAxis } from '../motion/hands.js';
import { loadBody, skinMatrices, skin } from './helpers/body-model.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
/** Ön kolu uyluğa dayalı hareketler: dayalı ön kollar, avuç yönü kuralı. */
const BRACED = {
  wrist_curl: { sides: ['L', 'R'], palm: 'up' },
  reverse_wrist_curl: { sides: ['L', 'R'], palm: 'down' },
  // Parmak açmada gövde dik (dikeyden ≤ 30°), ön kol dirseğe doğru 15° yükselir: uyluğa bilek ucundaki üçte biriyle dayanır (kullanıcı
  // 2026-12-19: gövde uyluklara yatmıştı; ön kol uyluk boyunca yatınca omuz dirseğe ancak gövde 46° eğilince yetişiyordu).
  band_finger_extension: { sides: ['L', 'R'], rest: [2 / 3, 1] },
  dumbbell_pronation: { sides: ['R'], turn: 'pronation' },
  dumbbell_supination: { sides: ['R'], turn: 'supination' },
};
const PHASES = 12;
const UP = new THREE.Vector3(0, 1, 0);
/** Başparmak yönü (sağ elde elin yerel +x'i serçe parmağa bakar). */
const thumbOf = (F, s) => thumbAxis(F, s, new THREE.Vector3()).multiplyScalar(s === 'L' ? 1 : -1);
/** İki doğru parçasının en yakın noktaları (birinciden 41 örnek). */
function closestOnSegs(a, b, c, d) {
  const line = new THREE.Line3(c, d);
  let best = null;
  for (let i = 0; i <= 40; i++) {
    const p = a.clone().lerp(b, i / 40), q = line.closestPointToPoint(p, true, new THREE.Vector3());
    const dd = p.distanceTo(q);
    if (!best || dd < best.d) best = { d: dd, p, q };
  }
  return best;
}

describe('braced-forearm wrist work: the forearm rests on the thigh, the wrist is free past the knee', async () => {
  const body = await loadBody();
  const J = body.jointOf;
  /** Köşenin en ağır bağlı olduğu eklem. */
  const domOf = (m, i) => { let b = 0, w = -1; for (let c = 0; c < 4; c++) if (m.skinWeight[i * 4 + c] > w) { w = m.skinWeight[i * 4 + c]; b = m.skinIndex[i * 4 + c]; } return J[b]; };
  const muscles = body.meshes.filter((m) => m.kind === 'muscle').map((m) => ({ m, dom: Array.from({ length: m.positions.length / 3 }, (_, i) => domOf(m, i)) }));
  /** Pozdaki kas köşeleri, en ağır eklemi `joint` olanlar. */
  const surface = (F, joint) => {
    const mats = skinMatrices(F, J), out = [];
    for (const { m, dom } of muscles) {
      if (!dom.includes(joint)) continue;
      const p = skin(m, mats);
      dom.forEach((d, i) => { if (d === joint) out.push(new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])); });
    }
    return out;
  };

  for (const [id, { sides, palm, turn, rest = [1 / 3, 2 / 3] }] of Object.entries(BRACED)) {
    const m = motionOf(id);
    const frames = Array.from({ length: PHASES }, (_, i) => fk(samplePose(m.keys, i / PHASES)));

    it(`${id}: the ${rest[0] < 0.5 ? 'middle' : 'wrist-end'} third of the forearm lies on top of the thigh (≤ 2 cm, not sunk in) in every phase`, () => {
      for (const [i, F] of frames.entries()) for (const s of sides) {
        const E = F.pos[`forearm_${s}`], Wr = F.pos[`hand_${s}`], fa = Wr.clone().sub(E);
        const H = F.pos[`thigh_${s}`], K = F.pos[`shin_${s}`];
        const along = (v) => v.clone().sub(E).dot(fa) / fa.lengthSq();
        // Ön kolun orta üçte birinin ekseninden 15 cm'den uzak köşeler temas adayı değil (hız).
        const near = (v) => new THREE.Line3(E.clone().lerp(Wr, rest[0]), E.clone().lerp(Wr, rest[1])).closestPointToPoint(v, true, new THREE.Vector3()).distanceTo(v) < 0.15;
        const fore = surface(F, `forearm_${s}`), thigh = surface(F, `thigh_${s}`).filter(near);
        const mid = fore.filter((v) => along(v) > rest[0] && along(v) < rest[1]);
        let d = Infinity;
        for (const p of mid) for (const q of thigh) d = Math.min(d, p.distanceToSquared(q));
        expect(Math.sqrt(d), `phase ${i} ${s}: forearm resting third → thigh surface (m)`).toBeLessThanOrEqual(0.02);
        // Gömülme: iki eksenin en yakın noktaları arasında, uyluğun o yöndeki yarıçapı + ön kolun karşı yöndeki yarıçapı eksen
        // uzaklığını en çok 1,5 cm aşar (yumuşak doku ezilmesi). Yarıçaplar en yakın noktaların ±3 cm'lik dilimlerinden.
        const { p: P, q: Q } = closestOnSegs(E.clone().lerp(Wr, rest[0]), E.clone().lerp(Wr, rest[1]), H, K);
        const n = P.clone().sub(Q).normalize(), ta = K.clone().sub(H).normalize(), fu = fa.clone().normalize();
        const reach = (pts, o, ax, dir) => Math.max(...pts.filter((v) => Math.abs(v.clone().sub(o).dot(ax)) < 0.03).map((v) => v.clone().sub(o).dot(dir)));
        const depth = reach(thigh, Q, ta, n) + reach(fore, P, fu, n.clone().negate()) - P.distanceTo(Q);
        expect(depth, `phase ${i} ${s}: forearm sunk into the thigh (m)`).toBeLessThanOrEqual(0.015);
        // Ön kol uyluğun üstünde (yanında değil).
        expect(n.dot(UP), `phase ${i} ${s}: forearm on top of the thigh`).toBeGreaterThan(0.7);
      }
    }, 120000); // her evrede bütün kaslar derilenir

    it(`${id}: the forearm stays put on the thigh (≤ 1 cm over the rep)`, () => {
      for (const s of sides) {
        const loc = (F, j) => F.pos[`${j}_${s}`].clone().sub(F.pos[`shin_${s}`]);
        for (const [i, F] of frames.entries()) for (const j of ['forearm', 'hand']) {
          expect(loc(F, j).distanceTo(loc(frames[0], j)), `phase ${i} ${s}: ${j === 'forearm' ? 'elbow' : 'wrist'} drift (m)`).toBeLessThanOrEqual(0.01);
        }
      }
    });

    it(`${id}: the wrist is just past the knee (the hand is free, not over the thigh)`, () => {
      for (const [i, F] of frames.entries()) for (const s of sides) {
        const H = F.pos[`thigh_${s}`], K = F.pos[`shin_${s}`], ta = K.clone().sub(H).normalize();
        const past = F.pos[`hand_${s}`].clone().sub(K).dot(ta);
        expect(past, `phase ${i} ${s}: wrist past the knee joint along the thigh (m)`).toBeGreaterThanOrEqual(0.03);
        expect(past, `phase ${i} ${s}: wrist past the knee joint along the thigh (m)`).toBeLessThanOrEqual(0.12);
      }
    });

    if (palm) it(`${id}: palms face ${palm} through the rep`, () => {
      for (const [i, F] of frames.entries()) for (const s of sides) {
        const y = palmNormal(F, s, new THREE.Vector3()).y;
        if (palm === 'up') expect(y, `phase ${i} ${s}: palm up`).toBeGreaterThan(0.25);
        else expect(y, `phase ${i} ${s}: palm down`).toBeLessThan(-0.25);
      }
    });

    if (turn) it(`${id}: the dumbbell starts thumb-up (neutral) and turns the palm ${turn === 'pronation' ? 'down' : 'up'}`, () => {
      const s = sides[0];
      const start = fk(m.keys[0]), end = fk(m.keys[1]);
      expect(thumbOf(start, s).y, 'start: thumb up').toBeGreaterThan(0.7);
      const y = palmNormal(end, s, new THREE.Vector3()).y;
      if (turn === 'pronation') expect(y, 'end: palm down').toBeLessThan(-0.5);
      else expect(y, 'end: palm up').toBeGreaterThan(0.5);
    });
  }
});
