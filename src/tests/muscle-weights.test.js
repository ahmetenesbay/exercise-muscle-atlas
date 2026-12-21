// Muscles are bound only to the bones they anatomically lie on (muscle-joints.js).
import { describe, it, expect } from 'vitest';
import manifest from '../../public/model/manifest.json';
import { MUSCLE_JOINTS, TENDON_JOINTS, allowedJoints } from '../muscle-joints.js';
import { restrictWeights, cervicalWeights, trunkWeights, boneSegments, SCAPULA } from '../muscle-weights.js';
import { fixMuscleWeights } from '../skin-weights.js';
import { JOINT_NAMES } from '../motion/pose.js';
import { fk, BIND_POS } from '../motion/fk.js';
import { loadBody, skinMatrices, skin, edges } from './helpers/body-model.js';

describe('anatomical joint table', () => {
  it('lists every muscle and tendon of the model', () => {
    for (const m of manifest.muscles) expect(MUSCLE_JOINTS[m.key], m.key).toBeTruthy();
    for (const t of manifest.tendons) expect(TENDON_JOINTS[t], t).toBeTruthy();
  });
  it('names only real joints, sided for the mesh side', () => {
    for (const k of Object.keys(MUSCLE_JOINTS)) for (const s of ['L', 'R', 'C']) {
      for (const j of allowedJoints(k, s)) expect(JOINT_NAMES, `${k} ${j}`).toContain(j);
    }
    expect(allowedJoints('gluteus_medius', 'L')).toEqual(['pelvis', 'thigh_L']);
    expect(allowedJoints('deltoid_anterior', 'R')).toEqual(['clavicle_R', 'upperarm_R']);
  });
});

describe('restrictWeights', () => {
  const jointOf = ['pelvis', 'thigh_L', 'thigh_R', 'spine'];
  const centers = { pelvis: [0, 0.86, 0], thigh_L: [0.07, 0.86, 0], thigh_R: [-0.07, 0.86, 0], spine: [0, 0.96, 0] };
  const segments = { pelvis: [[0, 0.86, 0], [0, 0.96, 0]], thigh_L: [[0.07, 0.86, 0], [0.07, 0.42, 0]], thigh_R: [[-0.07, 0.86, 0], [-0.07, 0.42, 0]], spine: [[0, 0.96, 0], [0, 1.1, 0]] };
  it('moves weight on a forbidden bone to the nearest allowed bone and keeps the sum at 1', () => {
    // On the inner face of the left thigh, half the weight on the right thigh.
    const pos = new Float32Array([0.04, 0.6, 0]);
    const idx = new Uint16Array([1, 2, 0, 0]), w = new Float32Array([0.5, 0.5, 0, 0]);
    const n = restrictWeights(pos, idx, w, jointOf, ['pelvis', 'thigh_L'], segments);
    expect(n).toBe(1);
    const on = (j) => [0, 1, 2, 3].reduce((s, c) => s + (w[c] && jointOf[idx[c]] === j ? w[c] : 0), 0);
    expect(on('thigh_R')).toBe(0);
    expect(on('thigh_L')).toBeCloseTo(1, 6);
  });
  it('leaves a vertex that is already on its own bones untouched', () => {
    const pos = new Float32Array([0.07, 0.8, 0]);
    const idx = new Uint16Array([1, 0, 0, 0]), w = new Float32Array([0.7, 0.3, 0, 0]);
    expect(restrictWeights(pos, idx, w, jointOf, ['pelvis', 'thigh_L'], segments)).toBe(0);
    expect([...w]).toEqual([0.7, 0.3, 0, 0].map(Math.fround));
  });
});

describe('cervicalWeights', () => {
  // Bones: 0 chest, 1 neck, 2 head, 3 clavicle_L.
  const jointOf = ['chest', 'neck', 'head', 'clavicle_L'];
  const Y = { neck: 1.4374, head: 1.5409 };
  const one = (y, idx = [0, 0, 0, 0], w = [1, 0, 0, 0]) => ({ p: [0, y, -0.08], idx: Uint16Array.from(idx), w: Float32Array.from(w) });
  const share = (v, j) => [0, 1, 2, 3].reduce((s, c) => s + (v.idx[c] === j && v.w[c] ? v.w[c] : 0), 0);

  it('a back-of-neck muscle vertex above C7 follows the neck, and one at the skull follows the head (semispinalis used to stay put)', () => {
    const low = one(1.36), mid = one(1.49), top = one(1.59);
    for (const v of [low, mid, top]) cervicalWeights(v.p, v.idx, v.w, jointOf, Y, true);
    expect(share(low, 0)).toBeCloseTo(1);
    expect(share(mid, 1)).toBeCloseTo(1);
    expect(share(top, 2)).toBeCloseTo(1);
  });

  it('keeps the shoulder-girdle share and the weight sum', () => {
    const v = one(1.49, [0, 3, 0, 0], [0.6, 0.4, 0, 0]);
    cervicalWeights(v.p, v.idx, v.w, jointOf, Y, true);
    expect(share(v, 3)).toBeCloseTo(0.4);
    expect(share(v, 1)).toBeCloseTo(0.6);
    expect(v.w.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });

  it('a muscle that does not reach the skull stops at the neck', () => {
    const v = one(1.59);
    cervicalWeights(v.p, v.idx, v.w, jointOf, Y, false);
    expect(share(v, 1)).toBeCloseTo(1);
  });
});

describe('restrictWeights with the model skeleton (boneSegments)', () => {
  const jointOf = JOINT_NAMES;
  const share = (idx, w, j) => [0, 1, 2, 3].reduce((s, c) => s + (w[c] && jointOf[idx[c]] === j ? w[c] : 0), 0);
  it('gives the rib share of a vertex on the scapula to the shoulder girdle, not the humerus (teres major origin used to fly with the arm)', () => {
    // Above the inferior angle of the shoulder blade, weight on the rib below (chest).
    const pos = new Float32Array([0.096, 1.255, -0.112]);
    const idx = new Uint16Array([jointOf.indexOf('chest'), 0, 0, 0]), w = new Float32Array([1, 0, 0, 0]);
    restrictWeights(pos, idx, w, jointOf, allowedJoints('teres_major', 'L'), boneSegments(BIND_POS));
    expect(share(idx, w, 'clavicle_L')).toBeCloseTo(1);
    expect(share(idx, w, 'upperarm_L')).toBe(0);
  });
  it('moving from the scapula to the humerus, the share changes gradually (no hard seam between neighbours)', () => {
    const run = (x) => {
      const pos = new Float32Array([x, 1.27, -0.09]);
      const idx = new Uint16Array([jointOf.indexOf('chest'), 0, 0, 0]), w = new Float32Array([1, 0, 0, 0]);
      restrictWeights(pos, idx, w, jointOf, allowedJoints('teres_major', 'L'), boneSegments(BIND_POS));
      return share(idx, w, 'upperarm_L');
    };
    // From the shoulder blade to the humerus at teres major level, in 5 mm steps.
    const xs = Array.from({ length: 21 }, (_, i) => 0.09 + i * 0.005);
    expect(run(xs[0])).toBe(0);
    expect(run(xs.at(-1))).toBeCloseTo(1);
    for (let i = 1; i < xs.length; i++) expect(Math.abs(run(xs[i]) - run(xs[i - 1])), `x=${xs[i]}`).toBeLessThan(0.25);
  });
  it('a vertex with its own allowed share keeps the proportions of that share', () => {
    // Raw weight: rib 0.4, shoulder blade 0.45, humerus 0.15 → the chest share goes to shoulder blade and humerus at 3:1.
    const pos = new Float32Array([0.14, 1.28, -0.08]);
    const idx = new Uint16Array(['chest', 'clavicle_L', 'upperarm_L', 'pelvis'].map((j) => jointOf.indexOf(j))), w = new Float32Array([0.4, 0.45, 0.15, 0]);
    restrictWeights(pos, idx, w, jointOf, allowedJoints('teres_major', 'L'), boneSegments(BIND_POS));
    expect(share(idx, w, 'clavicle_L')).toBeCloseTo(0.75);
    expect(share(idx, w, 'upperarm_L')).toBeCloseTo(0.25);
  });
  it('still gives a vertex on the humeral shaft to the humerus', () => {
    const pos = new Float32Array([0.185, 1.25, -0.03]);
    const idx = new Uint16Array([jointOf.indexOf('chest'), 0, 0, 0]), w = new Float32Array([1, 0, 0, 0]);
    restrictWeights(pos, idx, w, jointOf, allowedJoints('coracobrachialis', 'L'), boneSegments(BIND_POS));
    expect(share(idx, w, 'upperarm_L')).toBeCloseTo(1);
  });
});

describe('trunkWeights', () => {
  // Bones: 0 pelvis, 1 spine, 2 chest, 3 thigh_L.
  const jointOf = ['pelvis', 'spine', 'chest', 'thigh_L'];
  const Y = { spine: BIND_POS.spine[1], chest: BIND_POS.chest[1] };
  const one = (y, idx = [2, 0, 0, 0], w = [1, 0, 0, 0]) => ({ p: [0.09, y, 0.06], idx: Uint16Array.from(idx), w: Float32Array.from(w) });
  const share = (v, j) => [0, 1, 2, 3].reduce((s, c) => s + (v.idx[c] === j && v.w[c] ? v.w[c] : 0), 0);
  it('the abdominal wall at the waist bends with the lumbar spine, below it with the pelvis, on the ribs with the chest', () => {
    const low = one(0.9), waist = one(1.03), ribs = one(1.2);
    for (const v of [low, waist, ribs]) trunkWeights(v.p, v.idx, v.w, jointOf, Y);
    expect(share(low, 0)).toBeCloseTo(1);
    expect(share(waist, 1)).toBeGreaterThan(0.5);
    expect(share(ribs, 2)).toBeCloseTo(1);
  });
  it('two neighbours across the old rib/pelvis seam get nearly the same weights', () => {
    const a = one(1.0, [2, 0, 0, 0], [1, 0, 0, 0]), b = one(0.995, [0, 0, 0, 0], [1, 0, 0, 0]);
    for (const v of [a, b]) trunkWeights(v.p, v.idx, v.w, jointOf, Y);
    for (const j of [0, 1, 2]) expect(Math.abs(share(a, j) - share(b, j))).toBeLessThan(0.15);
  });
  it('keeps a non-axial share and the weight sum', () => {
    const v = one(1.03, [2, 3, 0, 0], [0.7, 0.3, 0, 0]);
    trunkWeights(v.p, v.idx, v.w, jointOf, Y);
    expect(share(v, 3)).toBeCloseTo(0.3);
    expect(v.w.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });
});

describe('skin weights of the published model, as the scene fixes them (skin-weights.js)', async () => {
  const { jointOf, meshes } = await loadBody();
  const J = (n) => jointOf.indexOf(n);
  const fixed = meshes.filter((m) => m.kind !== 'bone').map((m) => {
    const c = { ...m, skinIndex: m.skinIndex.slice(), skinWeight: m.skinWeight.slice() };
    fixMuscleWeights(c.name, c.positions, c.skinIndex, c.skinWeight, jointOf);
    return c;
  });
  const shareOf = (m, v, j) => [0, 1, 2, 3].reduce((s, c) => s + (m.skinWeight[v * 4 + c] && m.skinIndex[v * 4 + c] === j ? m.skinWeight[v * 4 + c] : 0), 0);
  /** Short edges that open in the pose: shorter than 1.5 cm in the bind pose, stretched by more than 3 cm in the pose (the muscle is tearing). */
  const tears = (m, mats) => {
    const p1 = skin(m, mats), E = edges(m.index), p0 = m.positions;
    let n = 0;
    for (let i = 0; i < E.length; i += 2) {
      const a = E[i] * 3, b = E[i + 1] * 3;
      const l0 = Math.hypot(p0[a] - p0[b], p0[a + 1] - p0[b + 1], p0[a + 2] - p0[b + 2]);
      const l1 = Math.hypot(p1[a] - p1[b], p1[a + 1] - p1[b + 1], p1[a + 2] - p1[b + 2]);
      if (l0 < 0.015 && l1 - l0 > 0.03) n++;
    }
    return n;
  };
  const posed = (joints) => skinMatrices(fk({ root: { pos: [0, 0, 0], rot: [0, 0, 0] }, joints, plant: null }), jointOf);

  it('no muscle vertex 4 cm above C7/T1 leans on the trunk (chest/spine/pelvis > 40%)', () => {
    const top = BIND_POS.neck[1] + 0.04, bad = [];
    for (const m of fixed) for (let v = 0; v < m.positions.length / 3; v++) {
      if (m.positions[v * 3 + 1] <= top) continue;
      if (shareOf(m, v, J('chest')) + shareOf(m, v, J('spine')) + shareOf(m, v, J('pelvis')) > 0.4) { bad.push(m.name); break; }
    }
    expect(bad).toEqual([]);
  });

  it('the scapula landmarks used for the shoulder girdle sit on the model scapula', () => {
    const bone = meshes.find((m) => m.kind === 'bone');
    for (const S of ['L', 'R']) for (const [name, pt] of Object.entries(SCAPULA[S])) {
      let best = Infinity;
      for (let v = 0; v < bone.positions.length / 3; v++) {
        if (bone.skinIndex[v * 4] !== J(`clavicle_${S}`)) continue;
        best = Math.min(best, Math.hypot(bone.positions[v * 3] - pt[0], bone.positions[v * 3 + 1] - pt[1], bone.positions[v * 3 + 2] - pt[2]));
      }
      expect(best, `${S} ${name}`).toBeLessThan(0.015);
    }
  });

  it('rotator cuff and teres major follow the scapula at their origin, not the humerus', () => {
    for (const m of fixed.filter((x) => /^(teres_major|teres_minor|infraspinatus|subscapularis)$/.test(x.key))) {
      const up = J(`upperarm_${m.side}`);
      let s = 0, n = 0;
      for (let v = 0; v < m.positions.length / 3; v++) {
        if (Math.abs(m.positions[v * 3]) >= 0.12) continue; // body of the shoulder blade (glenoid |x| ≈ 0.156)
        s += shareOf(m, v, up); n++;
      }
      expect(n, m.name).toBeGreaterThan(20);
      expect(s / n, `${m.name}: mean humerus share on the scapula`).toBeLessThan(0.05);
    }
  });

  it('spinalis capitis follows the skull where it reaches the occiput', () => {
    for (const m of fixed.filter((x) => x.key === 'spinalis')) {
      let s = 0, n = 0;
      for (let v = 0; v < m.positions.length / 3; v++) {
        if (m.positions[v * 3 + 1] < BIND_POS.head[1] + 0.01) continue;
        s += shareOf(m, v, J('head')); n++;
      }
      expect(n, m.name).toBeGreaterThan(20);
      expect(s / n, m.name).toBeGreaterThan(0.8);
    }
  });

  const SHOULDER_POSES = { abduction: { upperarm_L: [0, 0, 90], upperarm_R: [0, 0, -90] }, flexion: { upperarm_L: [-120, 0, 0], upperarm_R: [-120, 0, 0] } };
  for (const [name, joints] of Object.entries(SHOULDER_POSES)) {
    // Teres major is not here: a short muscle from the inferior angle of the shoulder blade to the humerus; since the shoulder blade barely turns with
    // the arm in the model (scapularRhythm 7.5° at 120°) it naturally stretches a lot in these poses. That its origin stays on the shoulder blade is
    // covered by the weight test above.
    it(`rotator cuff does not tear between scapula and humerus: ${name}`, () => {
      const mats = posed(joints);
      const torn = fixed.filter((m) => /^(teres_minor|infraspinatus|subscapularis|supraspinatus)$/.test(m.key)).map((m) => [m.name, tears(m, mats)]).filter(([, n]) => n > 0);
      expect(torn).toEqual([]);
    });
  }

  const TRUNK_POSES = {
    crunch: { pelvis: [30, 0, 0], spine: [25, 0, 0], chest: [22, 0, 0] },
    twist: { spine: [0, 20, 0], chest: [0, 30, 0] },
    sideBend: { spine: [0, 0, 20], chest: [0, 0, 15] },
    extension: { spine: [-20, 0, 0], chest: [-15, 0, 0] },
  };
  for (const [name, joints] of Object.entries(TRUNK_POSES)) {
    it(`no muscle tears open when the trunk bends: ${name}`, () => {
      const mats = posed(joints);
      const torn = fixed.map((m) => [m.name, tears(m, mats)]).filter(([, n]) => n > 0);
      expect(torn).toEqual([]);
    });
  }
  const NECK_POSES = { nod: { neck: [35, 0, 0], head: [25, 0, 0] }, lookUp: { neck: [-35, 0, 0], head: [-25, 0, 0] }, turn: { neck: [0, 50, 0], head: [0, 30, 0] }, tilt: { neck: [0, 0, 30], head: [0, 0, 15] } };
  for (const [name, joints] of Object.entries(NECK_POSES)) {
    it(`no muscle tears open when the neck moves: ${name}`, () => {
      const mats = posed(joints);
      expect(fixed.map((m) => [m.name, tears(m, mats)]).filter(([, n]) => n > 0)).toEqual([]);
    });
  }
});
