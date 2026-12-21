// Ek aletler: atlama ipi, nordic istasyonu, yer minderi.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { createProp, placeProp, ropeAngle } from '../motion/props.js';
import { gripPoint } from '../motion/hands.js';
import { FOOT_HULL, hullLow, hullPoints } from '../motion/hulls.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const J = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const V = () => new THREE.Vector3();
const ends = (mesh) => {
  const h = V().set(0, mesh.scale.y / 2, 0).applyQuaternion(mesh.quaternion);
  return [mesh.position.clone().sub(h), mesh.position.clone().add(h)];
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

describe('jump rope', () => {
  const m = motionOf('jump_rope');
  const spec = m.props.find((p) => p.type === 'rope');

  it('is a real rope prop (not the bench fallback) and places without errors in every phase', () => {
    expect(spec).toBeTruthy();
    const obj = createProp(spec);
    expect(obj.getObjectByName('handle_L')).toBeTruthy();
    expect(obj.getObjectByName('top'), 'no bench parts').toBeFalsy();
    for (let i = 0; i < 48; i++) {
      const F = fk(samplePose(m.keys, i / 48));
      expect(() => placeProp(obj, J(F))).not.toThrow();
      obj.traverse((o) => {
        for (const v of [o.position.x, o.position.y, o.position.z, o.scale.y]) expect(Number.isFinite(v)).toBe(true);
      });
      // İp yerin altına inmez; iki uç sapların ucunda.
      for (let k = 0; k < 28; k++) for (const p of ends(obj.getObjectByName(`seg_${k}`))) expect(p.y).toBeGreaterThan(-0.005);
    }
  });

  // Dirsekler gövde yanında bükük, eller kalça hizasında; eskiden kollar neredeyse düz ve yana açıktı (dirsek 32°, el omzun 18 cm
  // dışında: denetim jump_rope #1).
  it('elbows bent at the sides of the trunk, hands about hip height', async () => {
    const { measure } = await import('../motion/anatomy.js');
    for (let i = 0; i < 16; i++) {
      const p = samplePose(m.keys, i / 16), F = fk(p), M = measure(p);
      for (const s of ['L', 'R']) {
        expect(M[`elbow_flex_${s}`], `phase ${i} ${s} elbow (°)`).toBeGreaterThan(45);
        expect(M[`elbow_flex_${s}`], `phase ${i} ${s} elbow (°)`).toBeLessThan(95);
        // Dirsek gövdenin yanında, biraz yana açık (yeniden denetim: "biraz öne/yana gelsin"; omuz eklemi orta hattan 16,5 cm).
        expect(Math.abs(F.pos[`forearm_${s}`].x - F.pos.pelvis.x), `phase ${i} ${s} elbow near the trunk (m)`).toBeLessThan(0.3);
        // Bilek eklemi kalça–bel hizasında: nötr tutuşta tutuş (avuç) bileğin ~4 cm altında; tutuşun kendi yüksekliği aşağıdaki testte.
        expect(F.pos[`hand_${s}`].y - F.pos.pelvis.y, `phase ${i} ${s} hand about hip height (m)`).toBeLessThan(0.2);
        expect(F.pos[`hand_${s}`].y - F.pos.pelvis.y).toBeGreaterThan(-0.1);
      }
    }
  });

  // Yeniden denetim (jump_rope.md, 2026-12-19) ve 8a04755 notunun açık kalanı: dirsek pelvisin 12–15 cm gerisindeydi (üst kol ~20°
  // geride). Gerçekte dirsek gövdenin yanında, omzun altına yakın: dirsek eklemi pelvis ekleminin en çok 7,5 cm gerisinde, en çok 3 cm
  // önünde (bağlama duruşunda, kol yanda sarkarken 3 cm geride).
  it('elbows beside the trunk, not behind it', () => {
    for (let i = 0; i < 16; i++) {
      const F = fk(samplePose(m.keys, i / 16));
      const fwd = V().set(0, 0, 1).applyQuaternion(F.quat.pelvis).setY(0).normalize();
      for (const s of ['L', 'R']) {
        const dz = F.pos[`forearm_${s}`].clone().sub(F.pos.pelvis).dot(fwd);
        expect(dz, `phase ${i}/16 ${s} elbow ahead of the pelvis joint (m)`).toBeGreaterThan(-0.075);
        expect(dz, `phase ${i}/16 ${s} elbow ahead of the pelvis joint (m)`).toBeLessThan(0.03);
      }
    }
  });

  // Denetim #2: eller sabitti, ip yalnız sapın ekseninde dönüyordu. İpi bilekler çevirir: tutuş, göğüs çerçevesinde yan düzlemde
  // ~5 cm'lik bir daire çizer ve dairedeki yeri ipin halka açısıyla aynı evrede (0 yukarı, 90° önde, 180° aşağıda, 270° arkada).
  it('wrists turn the rope: each grip circles ~5 cm in step with the rope', () => {
    const N = 16;
    for (const s of ['L', 'R']) {
      const pts = [], ang = [];
      for (let i = 0; i < N; i++) {
        const F = fk(samplePose(m.keys, i / N));
        pts.push(gripPoint(F, s, V()).sub(F.pos[`upperarm_${s}`]).applyQuaternion(F.quat.chest.clone().invert()));
        ang.push(ropeAngle(J(F)));
      }
      const c = pts.reduce((a, p) => a.add(p), V()).multiplyScalar(1 / N);
      for (let i = 0; i < N; i++) {
        const dy = pts[i].y - c.y, dz = pts[i].z - c.z;
        const r = Math.hypot(dy, dz);
        expect(r, `${s} phase ${i}/${N}: grip circle radius (m)`).toBeGreaterThan(0.035);
        expect(r, `${s} phase ${i}/${N}: grip circle radius (m)`).toBeLessThan(0.065);
        const lag = (wrap(Math.atan2(dz, dy) - ang[i]) * 180) / Math.PI;
        expect(Math.abs(lag), `${s} phase ${i}/${N}: grip on its circle vs rope angle (°)`).toBeLessThan(45);
      }
    }
  });

  // Denetim #3: sıçrama 8 cm idi; sonra ayak uçları hiç yerden kalkmıyordu (yalnız topuklar 3 → 10 cm kalkıyordu, ip ayak uçlarının
  // altından geçemezdi). Gerçekte ip aşacak kadar alçak sıçranır: havadayken tabanın en alçak noktası yerden 1,5–4 cm, leğen 3–5 cm
  // iner kalkar.
  it('hops just high enough for the rope: soles 1.5–4 cm off the floor in the air, pelvis travels 3–5 cm', () => {
    const pel = [];
    for (let i = 0; i < 16; i++) pel.push(fk(samplePose(m.keys, i / 16)).pos.pelvis.y);
    expect(Math.max(...pel) - Math.min(...pel), 'pelvis travel (m)').toBeGreaterThan(0.03);
    expect(Math.max(...pel) - Math.min(...pel), 'pelvis travel (m)').toBeLessThan(0.05);
    const air = fk(samplePose(m.keys, 0.5));
    const sole = Math.min(hullLow(air, 'foot_L', FOOT_HULL), hullLow(air, 'foot_R', FOOT_HULL));
    expect(sole, 'in the air: lowest sole point above the floor (m)').toBeGreaterThan(0.015);
    expect(sole, 'in the air: lowest sole point above the floor (m)').toBeLessThan(0.04);
    // İp tabanların altından geçer (ip yarıçapı 4,5 mm).
    const obj = createProp(spec);
    placeProp(obj, J(air));
    const low = Math.min(...Array.from({ length: 28 }, (_, k) => obj.getObjectByName(`seg_${k}`).position.y));
    expect(low + 0.0045, 'rope top below the soles (m)').toBeLessThan(sole);
  });

  // Denetim #4: ayaklar 30–36 cm açık, topuk yerde. Gerçekte ayaklar bitişiğe yakın (ayak bilekleri en çok kalça eklemleri aralığının
  // 1,15 katı), ayak topuna inilir: iniş anında ayak ucu yerde, topuk 0,8–4 cm yukarıda; hiçbir evrede topuk yere basmaz.
  it('feet close together, landing on the balls of the feet', () => {
    for (let i = 0; i < 16; i++) {
      const F = fk(samplePose(m.keys, i / 16));
      const gap = F.pos.foot_L.distanceTo(F.pos.foot_R), hips = F.pos.thigh_L.distanceTo(F.pos.thigh_R);
      expect(gap / hips, `phase ${i}/16: ankle gap / hip joint gap`).toBeLessThan(1.15);
      expect(gap, `phase ${i}/16: ankle gap (m), feet do not overlap`).toBeGreaterThan(0.1);
      for (const s of ['L', 'R']) {
        const heel = Math.min(...hullPoints(F, `foot_${s}`, FOOT_HULL).filter((p, k) => FOOT_HULL[k][2] < 0).map((p) => p.y));
        expect(heel, `phase ${i}/16 ${s}: heel off the floor (m)`).toBeGreaterThan(0.008);
      }
    }
    const land = fk(m.keys[0]);
    for (const s of ['L', 'R']) {
      const P = hullPoints(land, `foot_${s}`, FOOT_HULL);
      const heel = Math.min(...P.filter((p, k) => FOOT_HULL[k][2] < 0).map((p) => p.y));
      expect(Math.min(...P.map((p) => p.y)), `landing ${s}: ball of the foot on the floor (m)`).toBeLessThan(0.006);
      expect(heel, `landing ${s}: heel slightly up (m)`).toBeLessThan(0.04);
    }
  });

  // Yeniden denetim (jump_rope.md 2026-12-19, d1994cf): önden kollar V gibi yana açık, eller omuz genişliğinin ~2 katı aralıkta. Eski
  // test yalnız bükülmeyi (measure elbow_flex: ön kol kemiğinin üst kola göre dönmesi, düz kol = 0) sınıyordu; bükülme 52° iken eklem
  // çizgisindeki iç açı (omuz–dirsek–bilek, düz kol = 180°) 114°'ydi ama ön kol öne değil dışa uzandığı için önden düz görünüyordu.
  // Burada eklem çizgisi iç açısı, iki tutuş noktası arası ve tutuşun kalça eklemine göre yüksekliği ölçülür.
  // İç açı en çok 120° (8a04755 notu: dirsek gövdenin yanına gelince bu ölçüt 120°'ye gevşetilecekti): bilek dairesi ön kolu ±12°
  // oynatır; bükülme (measure) yukarıdaki testte her evrede ≥ 45°.
  it('elbow inner angle 80–120°, hands at most 1.3 × shoulder width apart, at hip to waist height', () => {
    for (let i = 0; i < 24; i++) {
      const F = fk(samplePose(m.keys, i / 24));
      for (const s of ['L', 'R']) {
        const up = F.pos[`upperarm_${s}`].clone().sub(F.pos[`forearm_${s}`]);
        const lo = F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]);
        const inner = (up.angleTo(lo) * 180) / Math.PI;
        expect(inner, `phase ${i}/24 ${s} elbow inner angle (°)`).toBeGreaterThan(80);
        expect(inner, `phase ${i}/24 ${s} elbow inner angle (°)`).toBeLessThan(120);
      }
      const gL = gripPoint(F, 'L', V()), gR = gripPoint(F, 'R', V());
      const shoulders = F.pos.upperarm_L.distanceTo(F.pos.upperarm_R);
      expect(gL.distanceTo(gR) / shoulders, `phase ${i}/24 hands apart / shoulder width`).toBeLessThan(1.3);
      for (const [s, g] of [['L', gL], ['R', gR]]) {
        // Kalça–bel hizası: kalça ekleminin 5 cm altı ile 17 cm üstü (eskiden ±10 cm; dirsek gövdenin yanına gelince, iç açı ≤ 120° iken
        // tutuş kalça ekleminin 8–16 cm üstünde).
        expect(g.y - F.pos[`thigh_${s}`].y, `phase ${i}/24 ${s} hand vs hip height (m)`).toBeLessThan(0.17);
        expect(g.y - F.pos[`thigh_${s}`].y, `phase ${i}/24 ${s} hand vs hip height (m)`).toBeGreaterThan(-0.05);
      }
    }
  });

  // İp sabit hızla döner: anahtarlarda durup kalkmaz. Eskiden 4 anahtarın her aralığı ayrı yumuşatılıyordu (ip her çeyrek turda
  // duruyordu) ve bilek dairesi dört noktanın kirişlerinden geçiyordu (köşegenlerde yarıçap ~%70).
  it('the rope turns at a steady speed (no stop at the keys)', () => {
    const N = 64, steps = [];
    let prev = ropeAngle(J(fk(samplePose(m.keys, 0))));
    for (let i = 1; i <= N; i++) {
      const a = ropeAngle(J(fk(samplePose(m.keys, i / N))));
      steps.push(wrap(a - prev));
      prev = a;
    }
    for (const d of steps) expect(d, 'rope turns forward').toBeGreaterThan(0);
    expect(Math.min(...steps) / Math.max(...steps), 'slowest / fastest rope step').toBeGreaterThan(0.6);
  });

  it('turns once per jump: overhead → front → under the feet (in the air) → behind', () => {
    const n = m.keys.length;
    m.keys.forEach((k, i) => {
      const a = ropeAngle(J(fk(k)));
      expect(Math.abs(wrap(a - (2 * Math.PI * i) / n)), `key ${i} loop angle ${(a * 180 / Math.PI).toFixed(0)}°`).toBeLessThan(0.35);
    });
    // Havadayken (yarım turda) ip ayakların altından geçer.
    const F = fk(samplePose(m.keys, 0.5));
    const obj = createProp(spec);
    placeProp(obj, J(F));
    const low = Math.min(...Array.from({ length: 28 }, (_, k) => obj.getObjectByName(`seg_${k}`).position.y));
    expect(low).toBeLessThan(Math.min(F.pos.foot_L.y, F.pos.foot_R.y) - 0.04);
  });
});

// İki elle tutulan tek dambıl (pullover, baş üstü triceps, sumo squat): avuçlar üst plakayı kavrar, sap ön kolların doğrultusunda
// durur ve kolla döner. Eskiden dünyada hep dikti: pullover'da kollar baş arkasında yatayken dambıl dik kalıyordu
// (duzeltme/2026-12-19-carpisma-duzeltme-4.md açık kalanlar).
describe('two-hand dumbbell turns with the forearms', () => {
  const ids = Object.keys(catalog).filter((id) => PATTERNS[catalog[id].pattern]
    && motionOf(id).props?.some((p) => p.type === 'dumbbell' && p.attach === 'hands'));
  it('is used by pullover, overhead triceps extension and the sumo squat', () => {
    expect(ids).toEqual(expect.arrayContaining(['dumbbell_pullover', 'overhead_triceps_extension']));
  });
  it.each(ids)('%s: the handle stays within 20° of the forearms at every phase', (id) => {
    const m = motionOf(id);
    const obj = createProp(m.props.find((p) => p.type === 'dumbbell' && p.attach === 'hands'));
    for (let i = 0; i < 24; i++) {
      const F = fk(samplePose(m.keys, i / 24));
      placeProp(obj, J(F));
      const ax = V().set(1, 0, 0).applyQuaternion(obj.quaternion);
      const f = V();
      for (const s of ['L', 'R']) f.add(F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]).normalize());
      f.normalize();
      const deg = (Math.acos(Math.min(1, Math.abs(ax.dot(f)))) * 180) / Math.PI;
      expect(deg, `phase ${i}/24 handle vs forearms (°)`).toBeLessThan(20);
    }
  });
});

describe('nordic hamstring station', () => {
  const m = motionOf('nordic_hamstring_curl');
  const roller = { type: 'roller', attach: 'ankles', side: 'back', variant: 'nordic' };

  it('the heel roller stands on two uprights from a floor base; knees on a low pad', () => {
    const obj = createProp(roller);
    for (let i = 0; i < 24; i++) {
      const F = fk(samplePose(m.keys, i / 24));
      placeProp(obj, J(F));
      obj.updateMatrixWorld(true);
      for (const s of ['L', 'R']) {
        const [a, b] = ends(obj.getObjectByName(`post_${s}`)).map((p) => p.applyMatrix4(obj.matrixWorld));
        expect(Math.min(a.y, b.y), 'upright reaches the floor base').toBeLessThan(0.04);
        expect(Math.max(a.y, b.y), 'upright reaches the roller axle').toBeCloseTo(obj.position.y, 2);
      }
      const pad = V().setFromMatrixPosition(obj.getObjectByName('kneePad').matrixWorld);
      expect(pad.y).toBeCloseTo(0, 3);
      const knee = F.pos.shin_L.clone().add(F.pos.shin_R).multiplyScalar(0.5);
      expect(Math.hypot(pad.x - knee.x, pad.z - knee.z), 'pad under the knees').toBeLessThan(0.01);
    }
  });

  it('plain ankle rollers keep their old shape', () => {
    const obj = createProp({ type: 'roller', attach: 'ankles' });
    expect(obj.getObjectByName('post_L')).toBeFalsy();
  });
});

describe('floor mat', () => {
  it('lies flat on the floor under the body of the first placement and stays there', () => {
    const m = motionOf('crunch');
    const obj = createProp({ type: 'mat', attach: 'floor' });
    const F0 = fk(m.keys[0]);
    placeProp(obj, J(F0));
    const p0 = obj.position.clone();
    expect(p0.y).toBe(0);
    expect(Math.hypot(p0.x - F0.pos.pelvis.x, p0.z - F0.pos.pelvis.z)).toBeLessThan(0.01);
    // Uzun kenar vücut boyunca.
    const long = V().set(0, 0, 1).applyQuaternion(obj.quaternion);
    const body = F0.pos.neck.clone().sub(F0.pos.pelvis).setY(0).normalize();
    expect(Math.abs(long.dot(body))).toBeGreaterThan(0.95);
    placeProp(obj, J(fk(m.keys[1])));
    expect(obj.position.distanceTo(p0)).toBeLessThan(1e-9);
    const box = new THREE.Box3().setFromObject(obj);
    expect(box.max.y).toBeLessThan(0.012);
    expect(box.getSize(V()).z + box.getSize(V()).x).toBeGreaterThan(2.3);
  });
});

describe('floor mat of a catalogue exercise', () => {
  // Minder, oynatıcı önceki hareketten geçiş yaparken (ilk yerleştirme başka bir pozda) bile hareketin kendi vücudunun altında.
  for (const id of ['side_lying_external_rotation', 'crunch', 'bird_dog']) {
    it(`${id}: the mat is under the body whatever the first placement pose is`, () => {
      const m = motionOf(id);
      const spec = m.props.find((p) => p.type === 'mat');
      expect(spec, id).toBeTruthy();
      const obj = createProp(spec);
      placeProp(obj, J(fk({ root: { pos: [0, 0, 0] }, joints: {} }))); // ayakta duran (geçiş) poz
      const long = V().set(0, 0, 1).applyQuaternion(obj.quaternion);
      const side = V().set(1, 0, 0).applyQuaternion(obj.quaternion);
      for (let i = 0; i < 8; i++) {
        const F = fk(samplePose(m.keys, i / 8));
        for (const j of ['pelvis', 'chest', 'neck', 'shin_L', 'shin_R']) {
          const d = F.pos[j].clone().sub(obj.position).setY(0);
          expect(Math.abs(d.dot(long)), `${id} ${j} along`).toBeLessThan(0.9);
          expect(Math.abs(d.dot(side)), `${id} ${j} across`).toBeLessThan(0.3);
        }
      }
    });
  }
});
