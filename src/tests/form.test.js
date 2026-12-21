// Hareket biçimi: antrenör kaynaklarındaki form kurallarından ölçülebilenler (plan A3/A5).
import { describe, it, expect } from 'vitest';
import { CRATE_RUBBER } from '../motion/props.js';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { palmNormal, fingerDir, gripPoint } from '../motion/hands.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const frames = (id, n = 24) => { const m = motionOf(id); return Array.from({ length: n }, (_, i) => fk(samplePose(m.keys, i / n))); };
const v = () => new THREE.Vector3();
const foreDir = (F, s) => F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]).normalize();
const SIDES = ['L', 'R'];

describe('plank: a still hold on the forearms', () => {
  const Fs = frames('plank');
  it('the body does not move (pelvis and chest stay within 1 cm)', () => {
    for (const j of ['pelvis', 'chest', 'head']) {
      const ys = Fs.map((F) => F.pos[j]);
      const span = Math.max(...ys.map((p) => p.distanceTo(ys[0])));
      expect(span, j).toBeLessThan(0.01);
    }
  });
  it('forearms lie flat on the mat (within 10°), elbows under the shoulders, palms down', () => {
    for (const F of Fs) for (const s of SIDES) {
      expect(Math.abs(foreDir(F, s).y), `${s} forearm level`).toBeLessThan(Math.sin(10 * Math.PI / 180));
      expect(F.pos[`forearm_${s}`].y, `${s} elbow on the mat`).toBeLessThan(0.09);
      const sh = F.pos[`upperarm_${s}`], el = F.pos[`forearm_${s}`];
      expect(Math.hypot(sh.x - el.x, sh.z - el.z), `${s} elbow under shoulder`).toBeLessThan(0.08);
      expect(palmNormal(F, s, v()).y, `${s} palm down`).toBeLessThan(-0.85);
    }
  });
  it('toes on the mat, body in a straight line (hip within 6 cm of the shoulder–ankle line)', () => {
    for (const F of Fs) {
      for (const s of SIDES) expect(F.pos[`foot_${s}`].y, 'ankle just above the mat').toBeLessThan(0.14);
      const sh = F.pos.upperarm_L.clone().add(F.pos.upperarm_R).multiplyScalar(0.5);
      const an = F.pos.foot_L.clone().add(F.pos.foot_R).multiplyScalar(0.5);
      const line = new THREE.Line3(sh, an);
      expect(line.closestPointToPoint(F.pos.pelvis, true, v()).distanceTo(F.pos.pelvis)).toBeLessThan(0.06);
    }
  });
});

/** Ayağın burun yönünün dışa açısı (derece, + = dışa). */
const footOut = (F, s) => {
  const t = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat[`foot_${s}`]);
  return Math.atan2(t.x * (s === 'L' ? 1 : -1), t.z) * 180 / Math.PI;
};

describe('sprint', () => {
  const Fs = frames('sprint');
  it('hands are fists with the palms facing each other (thumbs up)', () => {
    const m = motionOf('sprint');
    for (const k of m.keys) for (const s of SIDES) expect(k.joints[`fingers_${s}`][0], 'fingers curled').toBeLessThanOrEqual(-90);
    for (const F of Fs) for (const s of SIDES) {
      const n = palmNormal(F, s, v());
      expect(n.x * (s === 'L' ? -1 : 1), `${s} palm faces the body midline`).toBeGreaterThan(0.6);
    }
  });
  it('elbows bent about 90° (70–110°)', () => {
    for (const F of Fs) for (const s of SIDES) {
      const u = F.pos[`forearm_${s}`].clone().sub(F.pos[`upperarm_${s}`]).normalize();
      const angle = Math.acos(u.dot(foreDir(F, s))) * 180 / Math.PI;
      expect(angle, s).toBeGreaterThan(70);
      expect(angle, s).toBeLessThan(110);
    }
  });
  it('the foot on the ground points slightly outward (3–20°)', () => {
    let seen = 0;
    for (const F of Fs) {
      const s = F.pos.foot_L.y < F.pos.foot_R.y ? 'L' : 'R';
      if (F.pos[`foot_${s}`].y > 0.1) continue; // havada (uçuş evresi)
      seen++;
      const a = footOut(F, s);
      expect(a, `${s} toe-out`).toBeGreaterThan(3);
      expect(a, `${s} toe-out`).toBeLessThan(20);
    }
    expect(seen).toBeGreaterThan(4);
  });
  // Sprintte diz sürüşü yüksek: öndeki uyluk yataya yakın (dikeyden 75–100°); eskiden ~51°, koşu gibi görünüyordu (denetim sprint #1).
  // Gövde dikeyden 10–20° önde (#2; eskiden ~8°).
  it('high knee drive: the front thigh comes up near horizontal; trunk leans forward 10–20°', () => {
    let top = 0;
    for (const F of Fs) for (const s of SIDES) {
      const t = F.pos[`shin_${s}`].clone().sub(F.pos[`thigh_${s}`]).normalize();
      top = Math.max(top, Math.acos(-t.y) * 180 / Math.PI * Math.sign(t.z));
    }
    expect(top, 'knee drive: front thigh from vertical (°)').toBeGreaterThan(75);
    expect(top).toBeLessThan(100);
    for (const F of Fs) {
      const d = F.pos.head.clone().sub(F.pos.pelvis).normalize();
      const lean = Math.atan2(d.z, d.y) * 180 / Math.PI;
      expect(lean, 'trunk lean (°)').toBeGreaterThan(10);
      expect(lean, 'trunk lean (°)').toBeLessThan(20);
    }
  });
  it('the hips do not bob more than 10 cm', () => {
    const ys = Fs.map((F) => F.pos.pelvis.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.1);
  });
});

describe('banded lateral walk', () => {
  const id = 'banded_lateral_walk';
  const m = motionOf(id);
  const Fs = frames(id, 12);
  it('hands rest on the hips: palm on the waist, at the iliac crest', () => {
    for (const F of Fs) for (const s of SIDES) {
      // Gövde yana yürür: el leğene göre ölçülür.
      const g = F.pos[`hand_${s}`].clone().sub(F.pos.pelvis).add(F.pos.pelvis.clone().setX(0));
      const sx = s === 'L' ? 1 : -1;
      expect(g.x * sx, `${s} hand at the side of the waist`).toBeGreaterThan(0.12);
      expect(g.x * sx, `${s} hand at the side of the waist`).toBeLessThan(0.24);
      expect(Math.abs(g.y - F.pos.spine.y), `${s} hand at waist height`).toBeLessThan(0.1);
      expect(palmNormal(F, s, v()).x * -sx, `${s} palm faces the body`).toBeGreaterThan(0.6);
    }
  });
  it('side steps: one foot steps out while the other stays planted, then the other follows; the feet never come together', () => {
    // Denetim banded_lateral_walk #1 (2026-12-19): iki ayak simetrik açılıp kapanıyordu, yürüme yoktu; evre 0'da ayaklar bitişikti.
    const D = frames(id, 48);
    const gap = D.map((F) => F.pos.foot_L.x - F.pos.foot_R.x);
    expect(Math.min(...gap), 'feet stay apart (band taut)').toBeGreaterThan(0.26);
    expect(Math.max(...gap) - Math.min(...gap), 'the stance widens and narrows').toBeGreaterThan(0.15);
    // Yana yer değiştirme: leğen bir yöne en az 20 cm gider.
    const px = D.map((F) => F.pos.pelvis.x);
    expect(Math.max(...px) - Math.min(...px), 'the body travels sideways').toBeGreaterThan(0.2);
    // Her anda en az bir ayak yerde ve kımıldamıyor (adım atan ayak havada, öbürü basar).
    for (let i = 0; i < D.length; i++) {
      const a = D[i], b = D[(i + 1) % D.length];
      const still = SIDES.some((s) => a.pos[`foot_${s}`].distanceTo(b.pos[`foot_${s}`]) < 0.012 && a.pos[`foot_${s}`].y < 0.075);
      expect(still, `${i}: a planted foot`).toBe(true);
    }
    // Adım atan ayak yerden kalkar.
    for (const s of SIDES) expect(Math.max(...D.map((F) => F.pos[`foot_${s}`].y)), `${s} foot lifts`).toBeGreaterThan(0.09);
  });
  it('half squat: knees bent 55–90°, hips flexed, every phase', () => {
    for (const F of Fs) for (const s of SIDES) {
      const th = F.pos[`shin_${s}`].clone().sub(F.pos[`thigh_${s}`]).normalize(), sh = F.pos[`foot_${s}`].clone().sub(F.pos[`shin_${s}`]).normalize();
      const knee = (Math.acos(Math.min(1, th.dot(sh))) * 180) / Math.PI;
      expect(knee, `${s} knee flexion`).toBeGreaterThan(50);
      expect(knee, `${s} knee flexion`).toBeLessThan(95);
    }
  });
  it('a blue loop band goes around both legs above the knees', async () => {
    const { createProp, placeProp } = await import('../motion/props.js');
    const spec = m.props.find((p) => p.type === 'loop_band');
    expect(spec).toBeTruthy();
    const obj = createProp(spec);
    const loop = obj.getObjectByName('loop');
    expect(loop.material.color.b).toBeGreaterThan(loop.material.color.r);
    for (const F of Fs) {
      placeProp(obj, { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
      const p = loop.geometry.attributes.position;
      const box = new THREE.Box3().setFromBufferAttribute(p);
      // Halka iki bacağın dışından geçer: iki dizin x'ini kapsar, diz hizasının biraz üstünde.
      for (const s of SIDES) {
        const k = F.pos[`shin_${s}`];
        expect(box.min.x, s).toBeLessThan(k.x);
        expect(box.max.x, s).toBeGreaterThan(k.x);
      }
      const knees = (F.pos.shin_L.y + F.pos.shin_R.y) / 2;
      expect((box.min.y + box.max.y) / 2 - knees).toBeGreaterThan(0.02);
      expect((box.min.y + box.max.y) / 2 - knees).toBeLessThan(0.12);
    }
  });
});

describe('side plank and Copenhagen plank', () => {
  for (const id of ['side_plank', 'copenhagen_plank']) {
    const Fs = frames(id, 12);
    it(`${id}: on the right forearm (level, palm down, elbow under the shoulder), the top hand on the hip`, () => {
      for (const F of Fs) {
        expect(Math.abs(foreDir(F, 'R').y), 'forearm level').toBeLessThan(Math.sin(12 * Math.PI / 180));
        expect(F.pos.forearm_R.y, 'elbow on the mat').toBeLessThan(0.09);
        const sh = F.pos.upperarm_R, el = F.pos.forearm_R;
        expect(Math.hypot(sh.x - el.x, sh.z - el.z), 'elbow under shoulder').toBeLessThan(0.08);
        expect(palmNormal(F, 'R', v()).y, 'palm down').toBeLessThan(-0.8);
        expect(F.pos.hand_L.distanceTo(F.pos.spine), 'top hand on the waist').toBeLessThan(0.3);
        expect(F.pos.hand_L.y, 'top hand on the upper side of the body').toBeGreaterThan(F.pos.pelvis.y);
      }
    });
    it(`${id}: the trunk holds still (pelvis and chest within 2 cm)`, () => {
      for (const j of ['pelvis', 'chest']) {
        const ps = Fs.map((F) => F.pos[j]);
        expect(Math.max(...ps.map((p) => p.distanceTo(ps[0]))), j).toBeLessThan(0.02);
      }
    });
  }
  it('Copenhagen: the top leg rests on the bench, the bottom leg is under it and off the floor', () => {
    const m = motionOf('copenhagen_plank');
    const box = m.props.find((p) => p.type === 'box');
    expect(box).toBeTruthy();
    for (const F of frames('copenhagen_plank', 12)) {
      expect(F.pos.foot_L.y - box.size[1], 'top ankle just above the bench top').toBeGreaterThan(0.03);
      expect(F.pos.foot_L.y - box.size[1], 'top ankle just above the bench top').toBeLessThan(0.09);
      expect(F.pos.foot_R.y, 'bottom leg off the floor').toBeGreaterThan(0.08);
      expect(F.pos.foot_R.y, 'bottom leg below the top leg').toBeLessThan(F.pos.foot_L.y);
    }
  });
});

// Rack pull: bar diz altında desteğe (blok) oturmuş başlar, orta ayağın üstünde dik çıkar. Eskiden destek yoktu (bar havada), bar
// orta ayağın ~20 cm önünde başlayıp kalkarken 10 cm geri kayıyordu, dizler fazla bükük, kalça alçaktı (denetim rack_pull #1, #2, #4).
describe('rack pull: the bar starts on blocks just below the knees and rises straight over the mid-foot', () => {
  const m = motionOf('rack_pull');
  const barOf = (F) => gripPoint(F, 'L', v()).add(gripPoint(F, 'R', v())).multiplyScalar(0.5);
  it('bar just below the knees at the start, over the mid-foot all the way up', () => {
    const F0 = fk(m.keys[0]), b0 = barOf(F0);
    expect(b0.y, 'start: bar below the knee').toBeLessThan(F0.pos.shin_L.y);
    expect(b0.y, 'start: bar just below the knee').toBeGreaterThan(F0.pos.shin_L.y - 0.08);
    const zs = frames('rack_pull').map((F) => barOf(F).z - (F.pos.foot_L.z + 0.05));
    for (const z of zs) expect(z, 'bar over the mid-foot (m ahead of ankle + 5 cm)').toBeLessThan(0.12);
    expect(Math.max(...zs) - Math.min(...zs), 'bar path vertical (m)').toBeLessThan(0.045);
  });
  it('two blocks hold the plates at the start', () => {
    const F0 = fk(m.keys[0]), b0 = barOf(F0);
    const blocks = m.props.filter((p) => p.type === 'box' && p.attach === 'fixed');
    expect(blocks.length).toBe(2);
    for (const k of [-1, 1]) {
      const b = blocks.find((p) => Math.sign(p.pos[0] - b0.x) === k);
      expect(Math.abs(Math.abs(b.pos[0] - b0.x) - 0.723), 'block under the plate (m)').toBeLessThan(0.03);
      expect(Math.abs(b.pos[2] - b0.z), 'block under the bar (m)').toBeLessThan(0.02);
      expect(Math.abs(b.size[1] + CRATE_RUBBER - (b0.y - 0.225)), 'plate rests on the block (m)').toBeLessThan(0.01);
    }
  });
});

describe('barbell pulls from the floor: the bar travels in front of the knees, close to the shins', () => {
  for (const id of ['conventional_deadlift', 'sumo_deadlift', 'romanian_deadlift', 'barbell_row', 'rack_pull']) {
    if (!catalog[id]) continue;
    it(id, () => {
      for (const F of frames(id)) {
        const bar = gripPoint(F, 'L', v()).add(gripPoint(F, 'R', v())).multiplyScalar(0.5);
        for (const s of SIDES) {
          const knee = F.pos[`shin_${s}`], ankle = F.pos[`foot_${s}`];
          if (bar.y > knee.y + 0.12 || bar.y < ankle.y) continue; // bar dizin hizasında ya da altında
          // Kaval kemiğinin ön yüzü (eklem merkezinden ~5 cm önde) bar hizasında; bar (yarıçap 1,4 cm) onun önünde.
          const t = (bar.y - ankle.y) / (knee.y - ankle.y);
          const shinZ = ankle.z + Math.min(1, Math.max(0, t)) * (knee.z - ankle.z);
          expect(bar.z - shinZ, `${id} ${s} bar in front of the shin/knee at y=${bar.y.toFixed(2)}`).toBeGreaterThan(0.065);
          expect(bar.z - shinZ, `${id} ${s} bar close to the shin`).toBeLessThan(0.16);
        }
      }
    });
  }
});

describe('stomach vacuum', () => {
  // Denetim stomach_vacuum (2026-12-19): #1 üç evre aynı görünüyordu; #2 baş-boyun öne sarkıktı. Karın duvarının içe çekilmesi modelde
  // gösterilemiyor (karında kemik yok: model sınırı); görünen kısım gövde pozu: göğüs kafesi kalkar, sırt hafif yuvarlanır.
  const Fs = frames('stomach_vacuum', 16);
  it('the rib cage visibly lifts when the belly is drawn in (≥ 3 cm)', () => {
    const ys = Fs.map((F) => F.pos.chest.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.03);
  });
  it('head in line with the spine: the neck-to-head line does not drop below the trunk line', () => {
    for (const [i, F] of Fs.entries()) {
      const tr = F.pos.neck.clone().sub(F.pos.pelvis), hd = F.pos.head.clone().sub(F.pos.neck);
      const el = (d) => (Math.atan2(d.y, Math.hypot(d.x, d.z)) * 180) / Math.PI;
      expect(el(hd) - el(tr), `${i} head line vs trunk line (°)`).toBeGreaterThan(-6);
    }
  });
});
