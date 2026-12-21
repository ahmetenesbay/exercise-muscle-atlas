// A muscle without measurement must not look brighter than the measured prime mover (user report 2026-12-19: it should look equal to it or less bright,
// and in the 3 examples given 15% less bright than them). Measured prime mover: the first muscle with EMG in the targets list.
// Limit at every phase: brightness of the unmeasured muscle ≤ the prime mover's brightness at that moment × k (per-movement data, default 1).
import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { TIMING_RATIO } from '../data/timing-ratio.js';
import { PATTERNS } from '../motion/patterns.js';
import { activationOf } from '../catalog.js';
import { unmeasuredRows } from '../effort-readout.js';
import { strainProfile, muscleAnchors } from '../strain-profile.js';
import { muscleLook, TIMING_LEVEL, timingLevel, timingRatio, measuredMain, levelOf } from '../strain-view.js';
import { fixMuscleWeights } from '../skin-weights.js';
import { baseJoint } from '../twist-bones.js';
import { SPLIT_KEYS } from '../split-abs.js';
import { loadBody } from './helpers/body-model.js';

let anchors;
beforeAll(async () => {
  const body = await loadBody();
  anchors = new Map();
  for (const m of body.meshes.filter((x) => x.kind === 'muscle')) {
    const si = m.skinIndex.slice(), sw = m.skinWeight.slice();
    fixMuscleWeights(m.name, m.positions, si, sw, body.jointOf);
    const a = muscleAnchors(m.positions, si, sw, body.jointOf.map(baseJoint));
    for (const key of SPLIT_KEYS[m.key] ?? [m.key]) anchors.set(`${key}__${m.side}`, { key, anchors: a });
  }
}, 120000);

const playable = (id) => Boolean(PATTERNS[catalog[id].pattern]);
const timingOf = (id) => unmeasuredRows(catalog[id], (k) => k).map((r) => r.key);
/** As in the app (main.js): prime movers without measurement, with the movement's level for unmeasured muscles. */
const profileOf = (id) => {
  const m = PATTERNS[catalog[id].pattern](catalog[id].params, id);
  return strainProfile(activationOf(catalog[id]), anchors, m.keys, m.effort, m.work, { timing: timingOf(id), level: timingLevel(catalog[id], id) });
};
const base = new THREE.Color('#c0392b');
const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
/** The glow of the muscle as seen on screen (muscleLook's emissive; linear in load). */
const glow = (prof, i) => lum(muscleLook({ playing: true, participating: prof.kind !== 'rest', selected: false, hovered: false, base,
  load: prof.load[i], timing: Boolean(prof.timing), level: levelOf(prof) }).emissive);

/** At every phase, ratio of the brightest unmeasured muscle to the prime mover's (brighter of its two sides) brightness at that moment; the worst phase. */
function worstRatio(id) {
  const main = measuredMain(catalog[id]);
  const p = profileOf(id);
  const mains = [...p].filter(([k, x]) => anchors.get(k).key === main && !x.timing).map(([, x]) => x);
  const timed = [...p].filter(([, x]) => x.timing && x.kind !== 'rest').map(([k, x]) => [k, x]);
  let worst = { ratio: 0 }, least = Infinity;
  for (let i = 0; i < p.values().next().value.load.length; i++) {
    const m = Math.max(0, ...mains.map((x) => glow(x, i)));
    for (const [k, x] of timed) {
      const t = glow(x, i);
      if (t <= 1e-9) continue;
      const ratio = m > 0 ? t / m : Infinity;
      if (ratio > worst.ratio) worst = { ratio, at: `${k} @${i}` };
      least = Math.min(least, ratio);
    }
  }
  return { ...worst, least, timed: timed.length };
}

const EXAMPLES = ['seated_cable_row', 'machine_chest_press', 'glute_bridge'];

describe('an unmeasured muscle never looks brighter than the measured main muscle', () => {
  it('measured main muscle = the first target with an EMG value (targets[0] if measured)', () => {
    expect(measuredMain(catalog.seated_cable_row)).toBe('latissimus_dorsi');
    expect(measuredMain(catalog.close_grip_push_up)).toBe('pectoralis_major_sternal'); // targets[0] triceps has no measurement
    expect(measuredMain(catalog.chin_up)).toBe(null);
  });

  it('the ratio k is data per exercise: 0.85 in the three examples from the user report, 1 by default', () => {
    for (const id of EXAMPLES) expect(timingRatio(id)).toBe(0.85);
    expect(timingRatio('barbell_back_squat')).toBe(1);
    for (const [id, k] of Object.entries(TIMING_RATIO)) {
      expect(catalog[id], id).toBeTruthy();
      expect(k).toBeGreaterThan(0);
      expect(k).toBeLessThanOrEqual(1);
    }
  });

  it('all exercises with a measured main muscle: at every phase, unmeasured ≤ main × k', () => {
    const bad = [];
    for (const id of Object.keys(catalog).filter((x) => playable(x) && measuredMain(catalog[x]) && timingOf(x).length)) {
      const w = worstRatio(id);
      if (w.ratio > timingRatio(id) + 1e-6) bad.push(`${id}: ${w.ratio.toFixed(3)} > ${timingRatio(id)} (${w.at})`);
    }
    expect(bad).toEqual([]);
  });

  it('three examples from the user report: the unmeasured muscle shows at 80–85% of the main muscle, never dark', () => {
    for (const id of EXAMPLES) {
      const w = worstRatio(id);
      expect(w.timed, id).toBeGreaterThan(0);
      expect(w.ratio, id).toBeLessThanOrEqual(0.85 + 1e-6);
      expect(w.least, id).toBeGreaterThanOrEqual(0.8);
    }
  });

  it('no measured muscle: the unmeasured level stays TIMING_LEVEL (chin-up, band finger extension)', () => {
    expect(timingLevel(catalog.chin_up, 'chin_up')).toBe(TIMING_LEVEL);
    expect(timingLevel(catalog.band_finger_extension, 'band_finger_extension')).toBe(TIMING_LEVEL);
  });

  it('a strong main muscle keeps the unmeasured muscle at TIMING_LEVEL (the cap only lowers it)', () => {
    expect(timingLevel(catalog.barbell_bench_press, 'barbell_bench_press')).toBe(TIMING_LEVEL);
    expect(timingLevel(catalog.seated_cable_row, 'seated_cable_row')).toBeLessThan(TIMING_LEVEL);
  });

  it('measured muscles look exactly as before: the level only touches timing muscles', () => {
    for (const id of Object.keys(catalog).filter((x) => playable(x) && measuredMain(catalog[x]) && timingOf(x).length)) {
      const m = PATTERNS[catalog[id].pattern](catalog[id].params, id);
      const before = strainProfile(activationOf(catalog[id]), anchors, m.keys, m.effort, m.work, { timing: timingOf(id) });
      const after = profileOf(id);
      for (const [k, x] of before) {
        if (x.timing) continue;
        expect(after.get(k).kind, `${id} ${k}`).toBe(x.kind);
        expect([...after.get(k).load], `${id} ${k}`).toEqual([...x.load]);
        expect(levelOf(after.get(k)), `${id} ${k}`).toBe(1);
      }
    }
    const look = (o) => muscleLook({ playing: true, participating: true, selected: false, hovered: false, base, load: 0.4, ...o });
    expect(look({ level: 0.2 }).color.getHexString()).toBe(look({}).color.getHexString());
  });
});
