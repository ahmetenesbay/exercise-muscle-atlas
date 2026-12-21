// Dirseği uyluğa dayalı curl (concentration curl): sehpada oturur, ayaklar omuzdan geniş açık, gövde öne eğik; çalışan kolun dirseğinin
// arka yüzü aynı taraftaki iç uyluğa (diz yakınında) dayanır, kol iki diz arasında sarkar, dambıl iki ayak arasında; boştaki el öbür
// dizde. Eskiden bacaklar kalça genişliğindeydi (diz arası omuz ekleminin 0,72 katı), kol omzun önünden sarkıyordu ve dirsek uyluğun
// 8,5–13 cm üstünde/dışında havada duruyordu (denetim concentration_curl #1, #2).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripPoint, thumbAxis, palmNormal, fingerDir, dumbbellRadius } from '../motion/hands.js';
import { loadBody, skinMatrices, skin } from './helpers/body-model.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
/** Dirseği uyluğa dayalı hareketler: çalışan kol (boştaki öbür kol). */
const BRACED = { concentration_curl: 'R' };
const PHASES = 12;
const other = (s) => (s === 'L' ? 'R' : 'L');
/** Noktanın doğru parçasına uzaklığı. */
const pointSeg = (p, a, b) => new THREE.Line3(a, b).closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p);
/** İki doğru parçası arasındaki en kısa uzaklık (birinciden 41 örnek; 30 cm'lik sapta ≤ 4 mm adım). */
const segSeg = (a, b, c, d) => Math.min(...Array.from({ length: 41 }, (_, i) => pointSeg(a.clone().lerp(b, i / 40), c, d)));

describe('braced-elbow curls: the working elbow rests on the inner thigh, the dumbbell hangs between the knees', async () => {
  const body = await loadBody();
  const J = body.jointOf;
  /** Köşenin en ağır bağlı olduğu eklem. */
  const domOf = (m, i) => { let b = 0, w = -1; for (let c = 0; c < 4; c++) if (m.skinWeight[i * 4 + c] > w) { w = m.skinWeight[i * 4 + c]; b = m.skinIndex[i * 4 + c]; } return J[b]; };
  const muscles = body.meshes.filter((m) => m.kind === 'muscle').map((m) => ({ m, dom: Array.from({ length: m.positions.length / 3 }, (_, i) => domOf(m, i)) }));
  /** Pozdaki kas köşeleri, en ağır eklemi `joints` içinde olanlar. */
  const surface = (F, joints) => {
    const mats = skinMatrices(F, J), out = [];
    for (const { m, dom } of muscles) {
      if (!dom.some((d) => joints.includes(d))) continue;
      const p = skin(m, mats);
      dom.forEach((d, i) => { if (joints.includes(d)) out.push(new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])); });
    }
    return out;
  };
  const closest = (A, B) => {
    let best = Infinity, a = null, b = null;
    for (const p of A) for (const q of B) { const d = p.distanceToSquared(q); if (d < best) { best = d; a = p; b = q; } }
    return { d: Math.sqrt(best), a, b };
  };

  for (const [id, s] of Object.entries(BRACED)) {
    const m = motionOf(id);
    const frames = Array.from({ length: PHASES }, (_, i) => fk(samplePose(m.keys, i / PHASES)));
    // Gövdenin yan ekseni: s tarafının içi (orta hatta doğru) +medial.
    const medialOf = (F) => new THREE.Vector3(s === 'R' ? 1 : -1, 0, 0).applyQuaternion(F.quat.pelvis);

    it(`${id}: knees at least 1.3 × shoulder width apart`, () => {
      for (const [i, F] of frames.entries()) {
        const knees = F.pos.shin_L.distanceTo(F.pos.shin_R), sh = F.pos.upperarm_L.distanceTo(F.pos.upperarm_R);
        expect(knees / sh, `phase ${i}: knee gap / shoulder width`).toBeGreaterThanOrEqual(1.3);
      }
    });

    it(`${id}: the back of the working elbow is ≤ 2 cm from the inner thigh near the knee in every phase`, () => {
      for (const [i, F] of frames.entries()) {
        const E = F.pos[`forearm_${s}`];
        const elbow = surface(F, [`upperarm_${s}`, `forearm_${s}`]).filter((v) => v.distanceTo(E) < 0.06);
        const thigh = surface(F, [`thigh_${s}`]);
        const { d, a, b } = closest(elbow, thigh);
        expect(d, `phase ${i}: elbow → thigh surface (m)`).toBeLessThanOrEqual(0.02);
        // Temas dirseğin arka yüzünde (ön yüz: üst kolun büküm yönü).
        const front = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat[`upperarm_${s}`]);
        expect(a.clone().sub(E).dot(front), `phase ${i}: contact on the back of the elbow (m)`).toBeLessThan(0);
        // Uyluğun iç yüzü: temas noktası uyluk ekseninin orta hat tarafında; diz yakınında (uyluğun distal yarısı).
        const H = F.pos[`thigh_${s}`], K = F.pos[`shin_${s}`], ax = K.clone().sub(H);
        const k = THREE.MathUtils.clamp(b.clone().sub(H).dot(ax) / ax.lengthSq(), 0, 1);
        const onAxis = H.clone().addScaledVector(ax, k);
        expect(b.clone().sub(onAxis).dot(medialOf(F)), `phase ${i}: contact on the inner side of the thigh (m)`).toBeGreaterThan(0.02);
        expect(k, `phase ${i}: contact along the thigh (0 hip, 1 knee)`).toBeGreaterThanOrEqual(0.55);
        // Dirsek uyluğa gömülmez: eklem merkezi uyluk ekseninden uzakta (uyluk kapsülü 7,2 cm + dirsek ~2,5 cm, ≤ 1,5 cm ezilme).
        expect(pointSeg(E, H, K), `phase ${i}: elbow joint → thigh axis (m)`).toBeGreaterThanOrEqual(0.08);
      }
    });

    it(`${id}: the elbow stays put on the thigh (≤ 1 cm drift over the rep)`, () => {
      const loc = (F) => F.pos[`forearm_${s}`].clone().sub(F.pos[`shin_${s}`]);
      for (const [i, F] of frames.entries()) expect(loc(F).distanceTo(loc(frames[0])), `phase ${i}: elbow drift (m)`).toBeLessThanOrEqual(0.01);
    });

    it(`${id}: the dumbbell hangs between the knees and never sinks into a leg`, () => {
      const R = dumbbellRadius(12);
      for (const [i, F] of frames.entries()) {
        const c = gripPoint(F, s, new THREE.Vector3());
        const x = (v) => v.clone().sub(F.pos.pelvis).dot(new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.pelvis));
        const [lo, hi] = [x(F.pos.shin_R), x(F.pos.shin_L)];
        expect(x(c), `phase ${i}: dumbbell centre right of the left knee`).toBeLessThan(hi);
        expect(x(c), `phase ${i}: dumbbell centre left of the right knee`).toBeGreaterThan(lo);
        // Başlar sapın iki ucunda (merkezden 8–15 cm): uyluk / kaval kapsülüne girmez.
        const ax = thumbAxis(F, s, new THREE.Vector3());
        const a = c.clone().addScaledVector(ax, 0.15), b = c.clone().addScaledVector(ax, -0.15);
        for (const side of ['L', 'R']) {
          expect(segSeg(a, b, F.pos[`thigh_${side}`], F.pos[`shin_${side}`]), `phase ${i}: dumbbell in thigh ${side}`).toBeGreaterThan(0.072 + R - 0.01);
          expect(segSeg(a, b, F.pos[`shin_${side}`], F.pos[`foot_${side}`]), `phase ${i}: dumbbell in shin ${side}`).toBeGreaterThan(0.045 + R - 0.01);
        }
      }
    });

    it(`${id}: the free hand rests on its own knee / thigh`, () => {
      const f = other(s);
      for (const [i, F] of frames.entries()) {
        // Avuç içinin ortası: bilek ekleminden parmaklara doğru 4 cm, avuç yüzüne 1,5 cm.
        const palm = F.pos[`hand_${f}`].clone().addScaledVector(fingerDir(F, f, new THREE.Vector3()), 0.04).addScaledVector(palmNormal(F, f, new THREE.Vector3()), 0.015);
        const thigh = surface(F, [`thigh_${f}`, `shin_${f}`]);
        const { d } = closest([palm], thigh);
        expect(d, `phase ${i}: free palm → thigh/knee surface (m)`).toBeLessThanOrEqual(0.03);
        expect(palmNormal(F, f, new THREE.Vector3()).y, `phase ${i}: free palm faces down`).toBeLessThan(-0.3);
      }
    });
  }
});
