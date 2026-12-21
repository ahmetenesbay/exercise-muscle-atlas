// Superficial muscle covering a deep one: while a movement plays, the resting muscle on top of a working deep muscle turns semi-transparent.
// Visual review (back_extension #1, conventional_deadlift, sumo_deadlift, kettlebell_swing): the erector spinae (53–77%) did not show
// as coloured from behind; iliocostalis/longissimus lie under latissimus. The same holds for supraspinatus (under trapezius),
// soleus (under gastrocnemius) and gluteus medius (under maximus).
import { describe, it, expect, beforeAll } from 'vitest';
import catalog from '../data/exercises.json';
import shipped from '../data/cover.json';
import { PATTERNS } from '../motion/patterns.js';
import { activationOf } from '../catalog.js';
import { strainProfile, muscleAnchors } from '../strain-profile.js';
import { fixMuscleWeights } from '../skin-weights.js';
import { baseJoint } from '../twist-bones.js';
import { coverShares, coverTable, coverBacking, coverFades, withSplitAbs, COVER } from '../cover.js';
import { loadBody } from './helpers/body-model.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);

let body, shares, table, anchors, ids;
beforeAll(async () => {
  body = await loadBody();
  const parts = body.meshes.filter((m) => m.kind !== 'bone');
  shares = coverShares(parts);
  table = coverTable(shares, { backing: coverBacking(parts) });
  // As the scene does: corrected skin weights, end points per mesh (strain-profile); upper arm helper bones count as humerus.
  anchors = new Map();
  for (const m of parts.filter((x) => x.kind === 'muscle')) {
    const si = m.skinIndex.slice(), sw = m.skinWeight.slice();
    fixMuscleWeights(m.name, m.positions, si, sw, body.jointOf);
    anchors.set(`${m.key}__${m.side}`, { key: m.key, anchors: muscleAnchors(m.positions, si, sw, body.jointOf.map(baseJoint)) });
  }
  ids = parts.map((m) => ({ id: `${m.key}__${m.side}`, key: m.key, side: m.side }));
}, 120000);

const profileOf = (id) => { const m = motionOf(id); return strainProfile(activationOf(catalog[id]), anchors, m.keys, m.effort, m.work); };
const covers = (deep, ...keys) => keys.reduce((s, k) => Math.max(s, table[deep]?.[k] ?? 0), 0);

describe('cover table (built once from the model geometry, bind pose)', () => {
  it('finds the textbook deep–superficial pairs', () => {
    expect(covers('longissimus', 'latissimus_dorsi'), 'latissimus over longissimus').toBeGreaterThanOrEqual(COVER.share);
    expect(covers('iliocostalis', 'latissimus_dorsi'), 'latissimus over iliocostalis').toBeGreaterThanOrEqual(COVER.share);
    expect(covers('soleus', 'gastrocnemius_medial', 'gastrocnemius_lateral'), 'gastrocnemius over soleus').toBeGreaterThanOrEqual(COVER.share);
    expect(covers('gluteus_medius', 'gluteus_maximus'), 'gluteus maximus over medius').toBeGreaterThanOrEqual(COVER.share);
    expect(covers('supraspinatus', 'trapezius_upper', 'trapezius_middle'), 'trapezius over supraspinatus').toBeGreaterThanOrEqual(COVER.share);
  });

  it('never says a superficial muscle is covered by the deep one under it', () => {
    expect(covers('latissimus_dorsi', 'longissimus', 'iliocostalis')).toBe(0);
    expect(covers('gastrocnemius_medial', 'soleus')).toBe(0);
    expect(covers('gluteus_maximus', 'gluteus_medius')).toBe(0);
  });

  it('is the same on both sides: every pair is found on the left and on the right', () => {
    const per = (side, deep, cov) => shares.get(`${deep}__${side}`)?.get(cov) ?? 0;
    for (const [deep, row] of Object.entries(table)) {
      if (!shares.has(`${deep}__L`)) continue; // midline muscle (e.g. diaphragm)
      for (const cov of Object.keys(row)) {
        const l = per('L', deep, cov), r = per('R', deep, cov);
        expect(Math.min(l, r), `${cov} over ${deep}: L ${l.toFixed(2)} R ${r.toFixed(2)}`).toBeGreaterThanOrEqual(COVER.share / 2);
        expect(Math.abs(l - r), `${cov} over ${deep}: L ${l.toFixed(2)} R ${r.toFixed(2)}`).toBeLessThan(0.15);
      }
    }
  });

  it('is deterministic: the same model gives the same table', () => {
    const parts = body.meshes.filter((m) => m.kind !== 'bone' && /^(longissimus|iliocostalis|latissimus_dorsi|soleus|gastrocnemius_\w+)$/.test(m.key));
    expect(coverTable(coverShares(parts))).toEqual(coverTable(coverShares(parts)));
  });

  it('the shipped table (src/data/cover.json, node tools/cover-table.mjs) matches the current model', () => {
    expect(shipped).toEqual(withSplitAbs(table));
  });
});

describe('cover fades while an exercise plays ("Show deep muscles" on; off by default: deep-toggle.test.js)', () => {
  it('deadlift: the latissimus over the working erector spinae is see-through on both sides', () => {
    const fades = coverFades(shipped, ids, activationOf(catalog.conventional_deadlift), profileOf('conventional_deadlift'), { deep: true });
    expect(fades.has('latissimus_dorsi__L')).toBe(true);
    expect(fades.has('latissimus_dorsi__R')).toBe(true);
  });

  it('outside playback (muscle selection) nothing is see-through', () => {
    expect(coverFades(shipped, ids, activationOf(catalog.conventional_deadlift), null, { deep: true }).size).toBe(0);
  });

  it('never fades a muscle that itself works noticeably (activation ≥ the cover limit), in any measured exercise', () => {
    for (const id of Object.keys(catalog).filter((x) => catalog[x].emg && PATTERNS[catalog[x].pattern])) {
      const act = activationOf(catalog[id]);
      const fades = coverFades(shipped, ids, act, profileOf(id), { deep: true });
      for (const f of fades) expect(act[f.replace(/__[LRC]$/, '')] ?? 0, `${id}: ${f}`).toBeLessThan(COVER.low);
    }
  });

  it('a cover that works at least half as hard as the deep muscle stays solid (deadlift: rectus femoris 19% over vastus medialis 36%)', () => {
    const fades = coverFades(shipped, ids, activationOf(catalog.conventional_deadlift), profileOf('conventional_deadlift'), { deep: true });
    expect(fades.has('rectus_femoris__L')).toBe(false);
  });

  it('hip thrust: the working gluteus maximus over the gluteus medius stays solid', () => {
    const fades = coverFades(shipped, ids, activationOf(catalog.barbell_hip_thrust), profileOf('barbell_hip_thrust'), { deep: true });
    expect(fades.has('gluteus_maximus__L')).toBe(false);
  });

  it('a one-sided exercise fades the cover only over the working side', () => {
    const profile = new Map([['longissimus__L', { kind: 'move' }], ['longissimus__R', { kind: 'rest' }]]);
    const fades = coverFades(shipped, ids, { longissimus: 0.7 }, profile, { deep: true });
    expect(fades.has('latissimus_dorsi__L')).toBe(true);
    expect(fades.has('latissimus_dorsi__R')).toBe(false);
  });
});
