// Göğüs denetimi (2026-12-18): sehpada itişlerde bar köprücük hizasına iniyor, dirsekler "T"; fly'da dirsek 90° (press'e dönüyor);
// sırtüstü sehpada ayaklar omuzun 1,4 katı açık; kablo sapında kablo elin sırtından / parmaklardan geçiyor; pullover'da dambıl
// sehpanın ucuna giriyor. Kök neden (itiş, fly): reach() avuç hedefini modelin eğik kol kemiğinde 10–15 cm ıskalıyordu (bkz. kit.js reach, reach-palm.test.js).
// Ölçüler göğüs ekleminin çerçevesinde (x sol, y başa, z göğsün baktığı yön). Model ölçüleri: omuz eklemi y 0,275; meme ucu hizası
// (büyük göğüs kasının en önde olduğu bant) y ≈ 0,14; büyük göğüs kasının alt kenarı y ≈ 0,05.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripPoint } from '../motion/hands.js';
import { createProp, placeProp } from '../motion/props.js';
import { measure } from '../motion/anatomy.js';
import { reach } from '../motion/kit.js';
import { buildPose } from '../motion/pose.js';

const cache = new Map();
/** Hareket bir kez kurulur (dosya bütün kataloğu birkaç kez tarar). */
const motionOf = (id) => cache.get(id) ?? cache.set(id, PATTERNS[catalog[id].pattern](catalog[id].params, id)).get(id);
const V = () => new THREE.Vector3();
const D = 180 / Math.PI;
const J = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
/** Dünya noktası → göğüs çerçevesi. */
const local = (F, p) => p.clone().sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert());
/** Tekrarın en alt evresi: tutma noktalarının göğse en yakın olduğu evre (24 örnek). */
function bottomFrame(m) {
  let best = null;
  for (let i = 0; i < 24; i++) {
    const F = fk(samplePose(m.keys, i / 24));
    const z = local(F, gripPoint(F, 'L', V())).z;
    if (!best || z < best.z) best = { F, z, i };
  }
  return best;
}
/** Dirseğin gövdeden açılması (üstten bakış): üst kolun göğüs düzlemine izdüşümünün ayak yönüyle açısı; 90° = "T". */
const flare = (F, s) => {
  const ua = local(F, F.pos[`forearm_${s}`]).sub(local(F, F.pos[`upperarm_${s}`]));
  return Math.atan2(Math.abs(ua.x), -ua.y) * D;
};

describe('reach: the palm lands where it is asked (the old closed form missed by 10–15 cm on the slanted arm bones)', () => {
  const palmOf = (arm) => {
    const F = fk(buildPose({ arms: { L: arm } }));
    const f = F.pos.hand_L.clone().sub(F.pos.forearm_L).normalize();
    return local(F, F.pos.hand_L.clone().addScaledVector(f, 0.075));
  };
  for (const [palm, pole] of [[[0.28, 0.11, 0.17], [1, -1, -1]], [[0.33, 0.12, 0.13], [1, -0.4, -1]], [[0.2, 0.5, 0.4], [1, -1, 0]], [[0.25, -0.2, 0.3], [1, 0, -0.3]]]) {
    it(`palm ${palm}`, () => {
      expect(palmOf(reach(palm, pole)).distanceTo(V().fromArray(palm)), 'reach miss (m)').toBeLessThan(0.01);
    });
  }
});

describe('bench presses: the bar / dumbbells come down to the chest, elbows 45–75° from the trunk, forearms vertical', () => {
  // [kimlik, iniş bandı (göğüs çerçevesi y, m)]. Düz: meme ucu hizası ile göğüs kasının alt kenarı arası. Decline: alt göğüs.
  // Incline: üst göğüs (köprücüğün 8–14 cm altı).
  const BAND = {
    barbell_bench_press: [0.05, 0.16], close_grip_bench_press: [0.03, 0.15], dumbbell_bench_press: [0.05, 0.17],
    decline_bench_press: [0.02, 0.11], incline_bench_press: [0.13, 0.23], incline_dumbbell_press: [0.13, 0.23],
  };
  for (const [id, [lo, hi]] of Object.entries(BAND)) {
    it(`${id}: lands at chest-frame y ${lo}–${hi}`, () => {
      const m = motionOf(id);
      const { F } = bottomFrame(m);
      const bar = local(F, gripPoint(F, 'L', V()).add(gripPoint(F, 'R', V())).multiplyScalar(0.5));
      expect(bar.y, `${id} bar / dumbbell height on the chest (m)`).toBeGreaterThan(lo);
      expect(bar.y).toBeLessThan(hi);
    });
    it(`${id}: elbows tucked, not a "T" (flare ≤ 75°), forearm under the bar (≤ 20° from vertical)`, () => {
      const m = motionOf(id);
      const { F } = bottomFrame(m);
      const narrow = id === 'close_grip_bench_press';
      for (const s of ['L', 'R']) {
        const a = flare(F, s);
        expect(a, `${id} ${s} elbow flare ${a.toFixed(0)}°`).toBeLessThan(narrow ? 40 : 75);
        if (!narrow) expect(a).toBeGreaterThan(30);
        const fa = F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]).normalize();
        expect(Math.acos(fa.y) * D, `${id} ${s} forearm from vertical (°)`).toBeLessThan(20);
      }
    });
  }
  it('barbell bench press: the bar touches the chest (bar axis 1–5 cm in front of the chest surface)', () => {
    // Göğüs yüzü meme ucu hizasında göğüs ekleminden ~0,17 m önde (büyük göğüs kasının en ön köşeleri, bağlama duruşu).
    const { F } = bottomFrame(motionOf('barbell_bench_press'));
    const bar = local(F, gripPoint(F, 'L', V()).add(gripPoint(F, 'R', V())).multiplyScalar(0.5));
    expect(bar.z - 0.17, 'bar above the chest surface (m)').toBeGreaterThan(0.01);
    expect(bar.z - 0.17).toBeLessThan(0.05);
  });
});

describe('dumbbell fly: elbows softly bent and fixed, arms sweep an arc', () => {
  const m = motionOf('dumbbell_fly');
  it('elbow bend stays 10–35° through the whole rep', () => {
    for (let i = 0; i < 24; i++) {
      const M = measure(samplePose(m.keys, i / 24));
      for (const s of ['L', 'R']) {
        expect(M[`elbow_flex_${s}`], `phase ${i}/24 ${s} elbow (°)`).toBeGreaterThan(10);
        expect(M[`elbow_flex_${s}`]).toBeLessThan(35);
      }
    }
  });
  it('at the bottom the hands are far out to the side; at the top the dumbbells are over the chest, not the face', () => {
    const lo = fk(m.keys[0]), hi = fk(m.keys[1]);
    for (const s of ['L', 'R']) expect(Math.abs(local(lo, gripPoint(lo, s, V())).x), `${s} hand out wide (m)`).toBeGreaterThan(0.6);
    const top = local(hi, gripPoint(hi, 'L', V()).add(gripPoint(hi, 'R', V())).multiplyScalar(0.5));
    expect(top.y, 'dumbbells over the chest (m)').toBeLessThan(0.25);
    expect(top.y).toBeGreaterThan(0.05);
  });
});

describe('cable crossover: a fly between two high pulleys', () => {
  const m = motionOf('cable_crossover');
  it('elbow bend stays 10–35° (soft and fixed, not a press)', () => {
    for (let i = 0; i < 24; i++) {
      const M = measure(samplePose(m.keys, i / 24));
      for (const s of ['L', 'R']) {
        expect(M[`elbow_flex_${s}`], `phase ${i}/24 ${s} elbow (°)`).toBeGreaterThan(10);
        expect(M[`elbow_flex_${s}`]).toBeLessThan(35);
      }
    }
  });
  it('hands start out to the side about shoulder height and meet in front of the body', () => {
    const lo = fk(m.keys[0]), hi = fk(m.keys[1]);
    for (const s of ['L', 'R']) {
      const g = local(lo, gripPoint(lo, s, V()));
      expect(g.y, `${s} start height vs shoulder (0.275)`).toBeLessThan(0.38);
      expect(g.y).toBeGreaterThan(0.15);
    }
    expect(gripPoint(hi, 'L', V()).distanceTo(gripPoint(hi, 'R', V())), 'hands together at the finish (m)').toBeLessThan(0.18);
  });
});

// Her fly (dambıl, kablo; pec deck makinesi hariç): dirsek sabit hafif bükük, kol omuzdan geniş yay çizer. Eskiden aşağıdan yukarı
// kablo fly'da dirsek 26°'den 85°'e bükülüyordu, el omuzun yalnız 41 cm önündeydi (denetim low_to_high_cable_fly #1).
describe('every fly keeps the elbows softly bent and fixed', () => {
  const ids = Object.keys(catalog).filter((id) => catalog[id].pattern === 'fly' && !motionOf(id).props.some((p) => p.type === 'machine'));
  it('finds the fly exercises', () => expect(ids).toContain('low_to_high_cable_fly'));
  for (const id of ids) {
    it(id, () => {
      const m = motionOf(id);
      for (let i = 0; i < 24; i++) {
        const M = measure(samplePose(m.keys, i / 24));
        for (const s of ['L', 'R']) {
          expect(M[`elbow_flex_${s}`], `${id} phase ${i}/24 ${s} elbow (°)`).toBeGreaterThan(8);
          expect(M[`elbow_flex_${s}`], `${id} phase ${i}/24 ${s} elbow (°)`).toBeLessThan(35);
        }
      }
    });
  }
  it('low to high cable fly: hands rise from beside the thighs and meet in front of the upper chest, arms long', () => {
    const m = motionOf('low_to_high_cable_fly');
    const lo = fk(m.keys[0]), hi = fk(m.keys[1]);
    for (const s of ['L', 'R']) {
      const g = local(lo, gripPoint(lo, s, V()));
      expect(g.y, `${s} start: hand well below the shoulder (0.275, chest frame)`).toBeLessThan(0.075);
      expect(gripPoint(hi, s, V()).distanceTo(hi.pos[`upperarm_${s}`]), `${s} top: hand far from the shoulder (m)`).toBeGreaterThan(0.5);
    }
    const top = gripPoint(hi, 'L', V()).add(gripPoint(hi, 'R', V())).multiplyScalar(0.5);
    expect(gripPoint(hi, 'L', V()).distanceTo(gripPoint(hi, 'R', V())), 'hands together at the top (m)').toBeLessThan(0.2);
    expect(top.y - hi.pos.upperarm_L.y, 'top: hands about shoulder to chin height (m)').toBeGreaterThan(-0.05);
    expect(top.y - hi.pos.upperarm_L.y).toBeLessThan(0.2);
  });
});

// Denetim low_to_high_cable_fly #2: tepede eller omuz hizasında / yüz önünde mi birleşmeli, kaynaklar ayrışıyordu. Seçim: göğüs üstü ile
// çene arası (köprücüğün göğüs ucu ile çenenin alt ucu arasında), yüzün önünde değil. Eskiden tutuşlar çenenin 4,5 cm üstündeydi (ağız
// hizası).
describe('low to high cable fly: the hands meet between the upper chest and the chin', () => {
  it('top: grip midpoint above the sternal end of the collarbones and below the chin', async () => {
    const { eachVertex } = await import('./helpers/body-verts.js');
    const m = motionOf('low_to_high_cable_fly');
    const F = fk(m.keys[1]);
    let chin = Infinity;
    await eachVertex(F, (x, y, z, mesh, j) => { if (j === 'head' && Math.abs(x) < 0.02 && z > F.pos.neck.z + 0.04) chin = Math.min(chin, y); });
    const g = gripPoint(F, 'L', V()).add(gripPoint(F, 'R', V())).multiplyScalar(0.5);
    expect(g.y, 'grips above the top of the sternum (m)').toBeGreaterThan(F.pos.clavicle_L.y + 0.02);
    expect(g.y, 'grips below the chin (m)').toBeLessThan(chin - 0.01);
  }, 60000);
});

describe('lying on a flat / incline bench: feet on the floor a little wider than the shoulders, toes forward', () => {
  const ids = Object.keys(catalog).filter((id) => {
    const m = motionOf(id);
    return m.props.some((p) => p.type === 'pad' && p.attach === 'under' && p.side === 'back' && !p.legHold)
      && m.keys.every((k) => { const F = fk(k); return F.pos.foot_L.y < 0.08 && F.pos.foot_R.y < 0.08; });
  });
  it('finds the bench exercises', () => expect(ids.length).toBeGreaterThan(6));
  for (const id of ids) {
    it(id, () => {
      const m = motionOf(id);
      for (let i = 0; i < 8; i++) {
        const F = fk(samplePose(m.keys, i / 8));
        const sh = F.pos.upperarm_L.distanceTo(F.pos.upperarm_R);
        const gap = F.pos.foot_L.distanceTo(F.pos.foot_R);
        expect(gap / sh, `${id} ankle gap / shoulder width`).toBeLessThan(1.25);
        expect(gap / sh).toBeGreaterThan(0.8);
        for (const s of ['L', 'R']) {
          const fwd = V().set(0, 0, 1).applyQuaternion(F.quat[`foot_${s}`]);
          const out = Math.atan2(Math.abs(fwd.x), Math.hypot(fwd.y, fwd.z)) * D;
          expect(out, `${id} ${s} toes out (°)`).toBeLessThan(20);
          expect(Math.abs(F.pos[`foot_${s}`].y - 0.057), `${id} ${s} foot on the floor`).toBeLessThan(0.02);
        }
      }
    });
  }
});

describe('single cable handles: the cable leaves from the D-handle ring, never through the hand', () => {
  const cases = Object.keys(catalog).flatMap((id) => {
    const m = motionOf(id);
    return m.props.filter((p) => p.type === 'cable' && p.anchor && !p.toBar && (p.attach === 'hand_L' || p.attach === 'hand_R')).map((p) => [id, m, p]);
  });
  it('finds the D-handle exercises', () => expect(cases.length).toBeGreaterThan(5));
  for (const [id, m, spec] of cases) {
    it(`${id} (${spec.attach})`, () => {
      const s = spec.attach.slice(-1);
      const obj = createProp(spec);
      for (let i = 0; i < 16; i++) {
        const F = fk(samplePose(m.keys, i / 16));
        placeProp(obj, J(F));
        obj.updateMatrixWorld(true);
        const line = obj.getObjectByName('line');
        const h = V().set(0, line.scale.y / 2, 0).applyQuaternion(line.quaternion);
        const a = line.position.clone().sub(h), b = line.position.clone().add(h);
        // Elin kemik çizgisi (bilek → parmak kökü) ve sapa sarılı parmaklar (parmak kemiğinin kendi yönünde 5 cm): kablo bunlara
        // 3 cm'den yakın geçmez.
        const wrist = F.pos[`hand_${s}`], knuckle = F.pos[`fingers_${s}`];
        const tip = knuckle.clone().add(V().set(0, -0.05, 0).applyQuaternion(F.quat[`fingers_${s}`]));
        let d = Infinity;
        for (let k = 0; k <= 40; k++) {
          const p = a.clone().lerp(b, k / 40);
          for (const [u, v] of [[wrist, knuckle], [knuckle, tip]]) {
            const uv = v.clone().sub(u);
            const t = THREE.MathUtils.clamp(p.clone().sub(u).dot(uv) / uv.lengthSq(), 0, 1);
            d = Math.min(d, u.clone().addScaledVector(uv, t).distanceTo(p));
          }
        }
        expect(d, `${id} phase ${i}/16: cable to the hand (m)`).toBeGreaterThan(0.03);
      }
    });
  }
});

describe('dumbbell pullover: the dumbbell and hands clear the end of the bench', () => {
  it('elbows softly bent and fixed (10–35°), the arms sweep from over the chest to behind the head, below the bench line', () => {
    const m = motionOf('dumbbell_pullover');
    for (let i = 0; i < 24; i++) {
      const M = measure(samplePose(m.keys, i / 24));
      for (const s of ['L', 'R']) {
        expect(M[`elbow_flex_${s}`], `phase ${i}/24 ${s} elbow (°)`).toBeGreaterThan(10);
        expect(M[`elbow_flex_${s}`]).toBeLessThan(35);
      }
    }
    const lo = fk(m.keys[0]), hi = fk(m.keys[1]);
    const g0 = local(lo, gripPoint(lo, 'L', V()).add(gripPoint(lo, 'R', V())).multiplyScalar(0.5));
    const g1 = local(hi, gripPoint(hi, 'L', V()).add(gripPoint(hi, 'R', V())).multiplyScalar(0.5));
    expect(g0.y, 'behind the head').toBeGreaterThan(0.75);
    expect(g0.z, 'below the shoulder line (stretch)').toBeLessThan(-0.05);
    expect(g1.y, 'over the chest at the top').toBeLessThan(0.3);
  });

  it('the elbows do not bow out ("O"): each elbow stays between its shoulder and the hands, side to side, at every phase', () => {
    // Denetim (dumbbell_pullover #3, yeniden): tepede dirsekler dışa açık, kollar "O" gibi. Dar dambıl sapında dirseği yana iten
    // kutup ([1, 0, 0]) dirseği omuzun 3 cm dışına taşıyordu; dirsek bükülme düzlemi gövdenin boy düzlemine yakın olmalı.
    const m = motionOf('dumbbell_pullover');
    for (let i = 0; i < 24; i++) {
      const F = fk(samplePose(m.keys, i / 24));
      const inv = F.quat.chest.clone().invert();
      const x = (j) => F.pos[j].clone().sub(F.pos.chest).applyQuaternion(inv).x;
      for (const [s, sg] of [['L', 1], ['R', -1]]) {
        expect(sg * x(`forearm_${s}`), `phase ${i}/24 ${s} elbow vs shoulder (m)`).toBeLessThan(sg * x(`upperarm_${s}`));
      }
    }
  });

  it('no overlap with the bench pad at any phase', () => {
    const m = motionOf('dumbbell_pullover');
    const padSpec = m.props.find((p) => p.type === 'pad');
    const dbSpec = m.props.find((p) => p.type === 'dumbbell');
    const pad = createProp(padSpec), db = createProp(dbSpec);
    const top = pad.getObjectByName('pad');
    const { size, center } = top.userData.box;
    /** Noktanın minder kutusuna uzaklığı (içerideyse negatif). */
    const boxDist = (p) => {
      const l = top.worldToLocal(p.clone());
      const q = [0, 1, 2].map((i) => Math.abs(l.getComponent(i) - center[i]) - size[i] / 2);
      const out = Math.hypot(...q.map((v) => Math.max(v, 0)));
      return out > 0 ? out : Math.max(...q);
    };
    for (let i = 0; i < 16; i++) {
      const F = fk(samplePose(m.keys, i / 16));
      placeProp(pad, J(F));
      placeProp(db, J(F));
      pad.updateMatrixWorld(true);
      db.updateMatrixWorld(true);
      const ax = V().set(1, 0, 0).applyQuaternion(db.quaternion);
      // Dambıl: başlar ±(0,08–0,162) m, yarıçap ~0,06; sap yarıçapı ~0,016 (+ eller 0,03).
      for (let k = -20; k <= 20; k++) {
        const t = (k / 20) * 0.162;
        const r = Math.abs(t) >= 0.08 ? 0.06 : 0.045;
        const p = db.position.clone().addScaledVector(ax, t);
        expect(boxDist(p) - r, `phase ${i}/16 dumbbell at ${t.toFixed(2)} to the pad (m)`).toBeGreaterThan(0.01);
      }
      for (const s of ['L', 'R']) expect(boxDist(F.pos[`hand_${s}`]) - 0.03, `phase ${i}/16 ${s} wrist to the pad (m)`).toBeGreaterThan(0);
    }
  });
});
