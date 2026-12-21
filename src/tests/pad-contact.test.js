// Minder teması kuralı: vücudun yaslandığı minder (sehpa minderi, kalça oturağı, decline uyluk minderi, makinenin sırt / göğüs pedi)
// vücuda değer, içine girmez. Eskiden minderler eklemlerden sabit uzaklıkla konuyordu: omuz kuşağı sırt pedinin 2 cm, kalça oturağın
// 2 cm, decline sehpasında kaval uyluk minderinin 4 cm, yan yatışta alttaki omuz minderin 5 cm içindeydi (çarpışma taraması
// 2026-12-18, raporlar/carpisma.md). Ölçü: tarayıcının kemik zarfı (src/motion/zarf.js); el ve parmaklar sayılmaz (tutuş).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { createProp, placeProp, fixedPadBoxes } from '../motion/props.js';
import { zarfDeepest, PAD_BONES } from '../motion/zarf.js';

const PHASES = 16;
/** Kabul edilen gömülme (m): zarf ~0,5 cm fazla ölçer, deri ~1 cm ezilir; tarayıcının sert alet eşiği 1,5 cm. */
const LIMIT = 0.012;
/**
 * Oturak ve uyluk minderlerinde (kalça bükük) leğen zarfı sayılmaz: kalça eti deride uylukla döner, leğenle katı dönen zarf oturağa
 * sarkar (omuz press'te zarf oturağın 4,9 cm içinde, deri değmiyor). Leğenin oturağa gerçek gömülmesini tarayıcı deriyle ölçer
 * (tools/tests/carpisma.test.mjs).
 */
const SEAT_BONES = PAD_BONES.filter((b) => b !== 'pelvis');
const J = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);

/** Kutunun yüzeyinde ~2 cm aralıklı dünya noktaları: yerel ölçü (size, center) ve yereli dünyaya taşıyan matris. */
function boxSurface({ size, center }, M) {
  const out = [];
  const n = size.map((s) => Math.max(1, Math.ceil(s / 0.02)));
  for (let a = 0; a < 3; a++) for (const side of [-1, 1]) {
    const b = (a + 1) % 3, c = (a + 2) % 3;
    for (let i = 0; i <= n[b]; i++) for (let j = 0; j <= n[c]; j++) {
      const l = [0, 0, 0];
      l[a] = center[a] + (side * size[a]) / 2;
      l[b] = center[b] + size[b] * (i / n[b] - 0.5);
      l[c] = center[c] + size[c] * (j / n[c] - 0.5);
      out.push(new THREE.Vector3(...l).applyMatrix4(M));
    }
  }
  return out;
}
/** Makinenin düz pedi (sırt / göğüs): temas yüzü noktası, normal (vücuda doğru), yukarı yön; en × boy × 7 cm kalınlık. */
function padBox(point, normal, up, w, h) {
  const u = up.clone().addScaledVector(normal, -up.dot(normal)).normalize(), x = new THREE.Vector3().crossVectors(u, normal);
  const M = new THREE.Matrix4().makeBasis(x, u, normal).setPosition(point.clone().addScaledVector(normal, -0.035));
  return boxSurface({ size: [w, h, 0.07], center: [0, 0, 0] }, M);
}

const underCases = Object.keys(catalog).flatMap((id) => {
  const m = motionOf(id);
  return m.props.filter((p) => p.type === 'pad' && p.attach === 'under').map((p) => [id, m, p]);
});
const machineCases = Object.keys(catalog).flatMap((id) => {
  const m = motionOf(id);
  return m.props.filter((p) => p.type === 'machine').map((p) => [id, m, p]);
});

describe('a bench pad touches the body and does not sink into it', () => {
  it('finds the pad exercises', () => expect(underCases.length).toBeGreaterThan(10));
  for (const [id, m, spec] of underCases) {
    it(id, () => {
      const obj = createProp(spec);
      for (let i = 0; i < PHASES; i++) {
        const F = fk(samplePose(m.keys, i / PHASES));
        placeProp(obj, J(F));
        obj.updateMatrixWorld(true);
        obj.traverse((o) => {
          if (!o.userData.box) return;
          for (let x = o; x; x = x.parent) if (x.visible === false) return;
          const d = zarfDeepest(F, boxSurface(o.userData.box, o.matrixWorld), o.name === 'pad' ? PAD_BONES : SEAT_BONES);
          expect(d, `${id} phase ${i}/${PHASES} ${o.name} sinks into the body (m)`).toBeLessThanOrEqual(LIMIT);
        });
        const top = obj.getObjectByName('pad');
        // Vücut her evrede minderde (eskiden eğimli sehpada sırt 3 cm havadaydı).
        expect(zarfDeepest(F, boxSurface(top.userData.box, top.matrixWorld), PAD_BONES), `${id} phase ${i}/${PHASES} the body is off the pad (m)`).toBeGreaterThan(-0.01);
      }
    });
  }
});

describe('a machine back / chest pad touches the body and does not sink into it', () => {
  const padded = machineCases.filter(([, , spec]) => { const o = createProp(spec); return o.userData.backrest || o.userData.chestpad; });
  it('finds the padded machines', () => expect(padded.length).toBeGreaterThan(6));
  for (const [id, m, spec] of padded) {
    it(id, () => {
      const obj = createProp(spec);
      const pads = [obj.userData.backrest && { ...obj.userData.backrest, w: 0.36, h: 0.62 }, obj.userData.chestpad && { ...obj.userData.chestpad, w: 0.34, h: obj.userData.chestpad.height }].filter(Boolean);
      for (const p of pads) {
        const pts = padBox(p.point, p.normal, new THREE.Vector3(...spec.up), p.w, p.h);
        let touch = -Infinity;
        for (let i = 0; i < PHASES; i++) {
          const F = fk(samplePose(m.keys, i / PHASES));
          const d = zarfDeepest(F, pts, SEAT_BONES);
          expect(d, `${id} phase ${i}/${PHASES} pad sinks into the body (m)`).toBeLessThanOrEqual(LIMIT);
          touch = Math.max(touch, d);
        }
        expect(touch, `${id} the body never touches the pad (m)`).toBeGreaterThan(-0.03);
      }
    });
  }
});

// Sabit aletin minderi (preacher, hiperekstansiyon sehpası) hareket boyunca yerinde durur; vücut ona yaslanır. Eskiden kalıp minderi
// eklemlerden sabit uzaklıkla koyuyordu: preacher minderinin koltuk altı ucu göğsün 16 cm, back extension'da alt evrede karın ve kasık
// hiper minderinin 11 cm içindeydi (çarpışma taraması 2026-12-19).
describe('a fixed pad (preacher, hyperextension bench) touches the body and does not sink into it', () => {
  const fixedCases = Object.keys(catalog).flatMap((id) => {
    const m = motionOf(id);
    return m.props.filter((p) => fixedPadBoxes(p).length).map((p) => [id, m, p]);
  });
  it('finds the fixed pads', () => expect(fixedCases.length).toBeGreaterThanOrEqual(2));
  for (const [id, m, spec] of fixedCases) {
    it(`${id} ${spec.type}`, () => {
      for (const box of fixedPadBoxes(spec)) {
        const pts = boxSurface({ size: box.size, center: [0, 0, 0] }, box.M);
        let touch = -Infinity;
        for (let i = 0; i < PHASES; i++) {
          const F = fk(samplePose(m.keys, i / PHASES));
          const d = zarfDeepest(F, pts, PAD_BONES);
          expect(d, `${id} phase ${i}/${PHASES} the ${spec.type} pad sinks into the body (m)`).toBeLessThanOrEqual(LIMIT);
          touch = Math.max(touch, d);
        }
        expect(touch, `${id} the body never touches the ${spec.type} pad (m)`).toBeGreaterThan(-0.01);
      }
    });
  }
});

// Bacak silindiri (ayak bileği / diz silindiri: leg curl, leg extension, GHD, nordic, back extension, decline sehpası) bacağa değer,
// içine girmez. Eskiden merkezi eklemden sabit 7 cm uzaktaydı; silindirin 4,2 cm yarıçapı kavalın 1,5–1,8, oturarak calf'ın diz
// silindiri uyluğun 5,3 cm içindeydi (çarpışma taraması 2026-12-19).
describe('a leg roller touches the legs and does not sink into them', () => {
  const LEGS = ['thigh_L', 'thigh_R', 'shin_L', 'shin_R', 'foot_L', 'foot_R'];
  /** Silindir minderinin yüzeyi (yerel x ekseni, yarıçap 4,2 cm, ±14,2 cm). */
  const rollerPts = (M) => {
    const out = [];
    for (let i = 0; i <= 14; i++) for (let k = 0; k < 16; k++) {
      const t = (k / 16) * Math.PI * 2;
      out.push(new THREE.Vector3(-0.142 + (0.284 * i) / 14, 0.042 * Math.cos(t), 0.042 * Math.sin(t)).applyMatrix4(M));
    }
    return out;
  };
  const rollerCases = Object.keys(catalog).flatMap((id) => {
    const m = motionOf(id);
    return m.props.filter((p) => p.type === 'roller' && (p.attach === 'ankles' || p.attach === 'knees')).map((p) => [id, m, p]);
  });
  it('finds the roller exercises', () => expect(rollerCases.length).toBeGreaterThanOrEqual(6));
  for (const [id, m, spec] of rollerCases) {
    it(id, () => {
      const obj = createProp(spec);
      let touch = -Infinity;
      for (let i = 0; i < PHASES; i++) {
        const F = fk(samplePose(m.keys, i / PHASES));
        placeProp(obj, J(F));
        obj.updateMatrixWorld(true);
        const d = zarfDeepest(F, rollerPts(obj.matrixWorld), LEGS);
        expect(d, `${id} phase ${i}/${PHASES} the roller sinks into the legs (m)`).toBeLessThanOrEqual(LIMIT);
        touch = Math.max(touch, d);
      }
      expect(touch, `${id} the roller never touches the legs (m)`).toBeGreaterThan(-0.01);
    });
  }
});
