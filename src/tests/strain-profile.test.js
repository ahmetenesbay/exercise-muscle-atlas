import { describe, it, expect } from 'vitest';
import { PATTERNS } from '../motion/patterns.js';
import catalog from '../data/exercises.json';
import { muscleAnchors, strainProfile, loadAt, loadCurve, FLOOR, ECC } from '../strain-profile.js';
import { fk } from '../motion/fk.js';
import { samplePose } from '../motion/pose.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const mirror = (a) => a.map(({ joint, point }) => ({ joint: joint.replace(/_L$/, '_R'), point: [-point[0], point[1], point[2]] }));

// Elle konmuş uç noktalar (bağlama duruşu, metre): kasın iki ucu hangi kemiğe bağlı.
const BICEPS_L = [{ joint: 'upperarm_L', point: [0.18, 1.25, 0.04] }, { joint: 'forearm_L', point: [0.215, 1.03, 0.03] }];
const TRICEPS_L = [{ joint: 'upperarm_L', point: [0.18, 1.25, -0.08] }, { joint: 'forearm_L', point: [0.21, 1.1, -0.075] }];
const RECTUS_L = [{ joint: 'pelvis', point: [0.04, 0.92, 0.1] }, { joint: 'chest', point: [0.04, 1.2, 0.12] }];
const meshes = new Map([
  ['biceps_brachii_long__L', { key: 'biceps_brachii_long', anchors: BICEPS_L }],
  ['biceps_brachii_long__R', { key: 'biceps_brachii_long', anchors: mirror(BICEPS_L) }],
  ['triceps_brachii_long__L', { key: 'triceps_brachii_long', anchors: TRICEPS_L }],
  ['triceps_brachii_long__R', { key: 'triceps_brachii_long', anchors: mirror(TRICEPS_L) }],
  ['rectus_abdominis__L', { key: 'rectus_abdominis', anchors: RECTUS_L }],
  ['rectus_abdominis__R', { key: 'rectus_abdominis', anchors: mirror(RECTUS_L) }],
]);
const profileOf = (id, activation) => { const m = motionOf(id); return strainProfile(activation, meshes, m.keys, m.effort); };
/** Hareketin yük profili (48 evre örneği), strainProfile'ın kullandığı gibi. */
const curveOf = (id) => { const m = motionOf(id); return loadCurve(Array.from({ length: 48 }, (_, i) => fk(samplePose(m.keys, i / 48))), m.effort); };

describe('muscleAnchors', () => {
  it('puts one anchor per bone that carries a real share of the skin weight, at the weighted centre', () => {
    const pos = new Float32Array([0, 0, 0, 0, 2, 0, 1, 0, 0, 5, 5, 5]);
    const idx = new Uint16Array([0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0]);
    const w = new Float32Array([0.5, 0.5, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0.04, 0, 0, 0]);
    const a = muscleAnchors(pos, idx, w, ['pelvis', 'spine', 'chest']);
    expect(a.map((x) => x.joint)).toEqual(['pelvis', 'spine']);
    expect(a[0].point[1]).toBeCloseTo(2 / 1.5, 6);
    expect(a[1].point[0]).toBeCloseTo(1 / 1.5, 6);
  });
});

describe('strainProfile', () => {
  it('a measured muscle skinned to a single bone (like the vastus lateralis) still works: its length cannot be read, so it follows the effort curve', () => {
    const one = new Map([...meshes, ['triceps_brachii_lateral__L', { key: 'triceps_brachii_lateral', anchors: [{ joint: 'upperarm_L', point: [0.19, 1.2, -0.08] }] }]]);
    const m = motionOf('barbell_curl');
    const p = strainProfile({ biceps_brachii_long: 0.6, triceps_brachii_lateral: 0.7 }, one, m.keys, m.effort);
    expect(p.get('triceps_brachii_lateral__L')?.kind).toBe('sync');
    expect(Math.max(...p.get('triceps_brachii_lateral__L').load)).toBeGreaterThan(0.3);
  });

  // Yük tabanlı boyama (2026-12-18): sabitleyici artık sabit düşük parıltı (aktivasyon × 0,3) almıyor; kendi EMG değeri zaten düşük.
  it('a stabiliser whose two ends never move apart (abs in a chest dip) follows the exercise load curve, scaled by its own EMG', () => {
    const p = profileOf('chest_dip', { rectus_abdominis: 0.5, triceps_brachii_long: 0.8 });
    const r = p.get('rectus_abdominis__L'), c = curveOf('chest_dip');
    expect(r.kind).toBe('static');
    r.load.forEach((v, i) => expect(v).toBeCloseTo(0.5 * c[i], 5));
    expect(Math.max(...r.load)).toBeCloseTo(0.5, 5);
    expect(Math.min(...r.load)).toBeGreaterThanOrEqual(0.5 * FLOOR - 1e-6);
  });

  // Eskiden indirme (uzayan kas) en çok 0,5 parlıyordu; şimdi aynı duruşun kaldırmadaki değerinin ECC (0,8) katı.
  it('barbell curl: the biceps peaks on the way up; lowering through the same pose it carries ECC of that, never less', () => {
    const b = profileOf('barbell_curl', { biceps_brachii_long: 1 }).get('biceps_brachii_long__L');
    expect(b.kind).toBe('move');
    const n = b.load.length, up = Math.max(...b.load.slice(0, n / 2)), down = Math.max(...b.load.slice(n / 2 + 1));
    expect(up).toBeCloseTo(1, 5);
    expect(down).toBeGreaterThanOrEqual(0.75);
    expect(down).toBeLessThanOrEqual(ECC + 1e-6);
    // İki anahtarlı döngü: evre i ile n − i aynı duruş (kaldırırken / indirirken).
    for (let i = n / 2 + 1; i < n; i++) expect(b.load[i]).toBeGreaterThanOrEqual(ECC * b.load[n - i] - 1e-6);
  });

  // Eskiden kısalan ve uzayan kas ayrı yarılarda parlıyordu (hız). Yük tabanlı: hepsi hareketin yükünü aynı anda taşır, fark EMG'den.
  it('every working muscle shares the exercise timing; only its EMG scales it (biceps 100 %, triceps 30 % in a curl)', () => {
    const p = profileOf('barbell_curl', { biceps_brachii_long: 1, triceps_brachii_long: 0.3 });
    const b = p.get('biceps_brachii_long__L'), t = p.get('triceps_brachii_long__L');
    b.load.forEach((v, i) => expect(t.load[i]).toBeCloseTo(0.3 * v, 5));
  });

  it('two-sided exercise: a side whose length change falls just under the threshold still works like its twin (both lats in a dip)', () => {
    // Sağ biceps'in iki ucu da aynı kemikte: boyu hiç değişmez (modelde bir yanın uç noktaları eşiğin altında kalması gibi).
    const lopsided = new Map(meshes);
    lopsided.set('biceps_brachii_long__R', { key: 'biceps_brachii_long', anchors: [{ joint: 'upperarm_R', point: [-0.18, 1.25, 0.04] }, { joint: 'upperarm_R', point: [-0.2, 1.1, 0.03] }] });
    const m = motionOf('barbell_curl');
    const p = strainProfile({ biceps_brachii_long: 1, triceps_brachii_long: 0.5 }, lopsided, m.keys, m.effort);
    expect(p.get('biceps_brachii_long__L').kind).toBe('move');
    expect(p.get('biceps_brachii_long__R').kind).toBe('move');
    expect(Array.from(p.get('biceps_brachii_long__R').load)).toEqual(Array.from(p.get('biceps_brachii_long__L').load));
  });

  it('mirror-symmetric exercise: both sides light identically even when most right-side meshes miss an anchor (both lats in a barbell row)', () => {
    // Modelde sağ kasların bir kısmının kola bağlı ucu eksik: eskiden sağ taraf "dinlenen kol" sayılıp kararıyordu.
    const lopsided = new Map(meshes);
    lopsided.set('biceps_brachii_long__R', { key: 'biceps_brachii_long', anchors: [mirror(BICEPS_L)[0]] });
    lopsided.set('triceps_brachii_long__R', { key: 'triceps_brachii_long', anchors: [mirror(TRICEPS_L)[0]] });
    const m = motionOf('barbell_bent_over_row');
    const p = strainProfile({ biceps_brachii_long: 1, triceps_brachii_long: 0.6 }, lopsided, m.keys, m.effort);
    for (const k of ['biceps_brachii_long', 'triceps_brachii_long']) {
      expect(p.get(`${k}__R`).kind).toBe(p.get(`${k}__L`).kind);
      expect(Array.from(p.get(`${k}__R`).load)).toEqual(Array.from(p.get(`${k}__L`).load));
    }
  });

  it('mirror-symmetric exercise: slightly different anchors on the two sides give the same timing (no one-sided flicker in an Arnold press)', () => {
    const shifted = new Map(meshes);
    shifted.set('biceps_brachii_long__R', { key: 'biceps_brachii_long', anchors: mirror(BICEPS_L).map((a, i) => ({ ...a, point: [a.point[0] - 0.02 * i, a.point[1] + 0.03 * i, a.point[2]] })) });
    const m = motionOf('arnold_press');
    const p = strainProfile({ biceps_brachii_long: 1 }, shifted, m.keys, m.effort);
    expect(Array.from(p.get('biceps_brachii_long__R').load)).toEqual(Array.from(p.get('biceps_brachii_long__L').load));
  });

  // Eskiden iki yan sırayla yanıyordu (boy değişim hızı). Bird dog'da kalkan bacağın kalçası da öbür yanın sabitleyen
  // kasları da tekrar boyunca yük altında; katalogdaki EMG hareketin tamamı için. İki yan aynı, iki kaldırışta iki tepe.
  it('alternating exercises (bird dog): both sides keep working the whole time and peak at each lift', () => {
    const GLUTE_L = [{ joint: 'pelvis', point: [0.08, 0.92, -0.12] }, { joint: 'thigh_L', point: [0.12, 0.7, -0.05] }];
    const withGlute = new Map(meshes);
    withGlute.set('gluteus_maximus__L', { key: 'gluteus_maximus', anchors: GLUTE_L });
    withGlute.set('gluteus_maximus__R', { key: 'gluteus_maximus', anchors: mirror(GLUTE_L) });
    const m = motionOf('bird_dog');
    const p = strainProfile({ gluteus_maximus: 1 }, withGlute, m.keys, m.effort);
    const L = Array.from(p.get('gluteus_maximus__L').load), R = Array.from(p.get('gluteus_maximus__R').load);
    expect(L).toEqual(R);
    expect(Math.min(...L)).toBeGreaterThanOrEqual(FLOOR);
    expect(loadAt(p.get('gluteus_maximus__L'), 0.25)).toBeCloseTo(1, 5);
    expect(loadAt(p.get('gluteus_maximus__L'), 0.75)).toBeCloseTo(1, 5);
  });

  it('one-arm exercises: the resting arm stays dark instead of counting as a stabiliser', () => {
    const p = profileOf('concentration_curl', { biceps_brachii_long: 1 });
    const kinds = [p.get('biceps_brachii_long__L').kind, p.get('biceps_brachii_long__R').kind].sort();
    expect(kinds).toEqual(['move', 'rest']);
    const rest = p.get('biceps_brachii_long__L').kind === 'rest' ? p.get('biceps_brachii_long__L') : p.get('biceps_brachii_long__R');
    for (const v of rest.load) expect(v).toBe(0);
  });

  // Eskiden zorlanma eğrisini (0,55–0,75) izliyordu; durarak tutmada yük baştan sona aynı: kas tepe değerinde parlar.
  it('an isometric hold (plank) keeps its target muscles at their full EMG value the whole time', () => {
    const m = motionOf('plank');
    const p = strainProfile({ rectus_abdominis: 0.4 }, meshes, m.keys, m.effort);
    const r = p.get('rectus_abdominis__L');
    expect(r.kind).toBe('hold');
    for (const v of r.load) expect(v).toBeCloseTo(0.4, 5);
  });

  it('a prime mover whose ends the model cannot move (scapular muscles in a row) follows the load curve', () => {
    const RHOMBOID_L = [{ joint: 'clavicle_L', point: [0.062, 1.307, -0.118] }, { joint: 'chest', point: [0.022, 1.363, -0.111] }];
    const m = motionOf('seated_cable_row');
    const p = strainProfile({ rhomboid_major: 0.8, biceps_brachii_long: 0.5, rectus_abdominis: 0.2 },
      new Map([...meshes, ['rhomboid_major__L', { key: 'rhomboid_major', anchors: RHOMBOID_L }]]), m.keys, m.effort);
    const r = p.get('rhomboid_major__L');
    expect(r.kind).toBe('sync');
    const c = curveOf('seated_cable_row');
    r.load.forEach((v, i) => expect(v).toBeCloseTo(0.8 * c[i], 5));
    expect(p.get('rectus_abdominis__L').kind).toBe('static');
  });

  it('one-arm exercises: an unmeasurable prime mover pulses only on the working arm', () => {
    const SHORT_L = [{ joint: 'upperarm_L', point: [0.189, 1.231, -0.024] }, { joint: 'chest', point: [0.175, 1.249, -0.019] }];
    const m = motionOf('concentration_curl');
    const p = strainProfile({ biceps_brachii_long: 0.9, biceps_brachii_short: 1 }, new Map([...meshes,
      ['biceps_brachii_short__L', { key: 'biceps_brachii_short', anchors: SHORT_L }],
      ['biceps_brachii_short__R', { key: 'biceps_brachii_short', anchors: mirror(SHORT_L) }]]), m.keys, m.effort);
    const working = p.get('biceps_brachii_long__R').kind === 'move' ? 'R' : 'L';
    const idle = working === 'R' ? 'L' : 'R';
    expect(p.get(`biceps_brachii_short__${working}`).kind).toBe('sync');
    expect(p.get(`biceps_brachii_short__${idle}`).kind).toBe('rest');
  });

  it('muscles the exercise does not use get no entry', () => {
    expect(profileOf('barbell_curl', { biceps_brachii_long: 1 }).has('rectus_abdominis__L')).toBe(false);
  });
});
