// Load based colouring (2026-12-18): while playing, muscle brightness = EMG peak × the load profile at that moment (0..1). Brightness used to come from the rate of
// change of muscle length: in static holds (farmers_walk, plank) the muscle never lit up, and at the turning point of squat/row
// (the hardest moment) it went out for an instant. Measured with the real model's muscle ends (as the scene does).
import { describe, it, expect, beforeAll } from 'vitest';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { activationOf } from '../catalog.js';
import { strainProfile, muscleAnchors, loadAt, loadCurve } from '../strain-profile.js';
import { fk } from '../motion/fk.js';
import { samplePose } from '../motion/pose.js';
import { fixMuscleWeights } from '../skin-weights.js';
import { baseJoint } from '../twist-bones.js';
import { SPLIT_KEYS } from '../split-abs.js';
import { loadBody } from './helpers/body-model.js';

/** Lowest share (fraction of peak) the working muscle never drops below. */
const FLOOR = 0.35;
/** Lowest share in static holds. */
const HOLD = 0.8;

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);

let anchors;
beforeAll(async () => {
  const body = await loadBody();
  anchors = new Map();
  for (const m of body.meshes.filter((x) => x.kind === 'muscle')) {
    const si = m.skinIndex.slice(), sw = m.skinWeight.slice();
    fixMuscleWeights(m.name, m.positions, si, sw, body.jointOf);
    const a = muscleAnchors(m.positions, si, sw, body.jointOf.map(baseJoint));
    // The scene splits rectus abdominis into two meshes, upper and lower (split-abs.js); the catalog measures it with two keys too.
    for (const key of SPLIT_KEYS[m.key] ?? [m.key]) anchors.set(`${key}__${m.side}`, { key, anchors: a });
  }
}, 120000);

const profileOf = (id) => { const m = motionOf(id); return strainProfile(activationOf(catalog[id]), anchors, m.keys, m.effort, m.work); };
/** Working (not the resting side) meshes of the movement's muscles with EMG: [mesh id, profile, activation]. */
function working(id) {
  const act = activationOf(catalog[id]);
  return [...profileOf(id)].filter(([, p]) => p.kind !== 'rest').map(([mid, p]) => [mid, p, act[mid.replace(/__[LRC]$/, '')]]);
}

describe('load-based glow: brightness = EMG peak × the load the muscle carries at that moment', () => {
  it('static holds and carries (farmers_walk, suitcase_carry, plank, side_plank, copenhagen_plank): every measured muscle glows ≥ 80% of its peak at phases 0, 0.25, 0.5', () => {
    for (const id of ['farmers_walk', 'suitcase_carry', 'plank', 'side_plank', 'copenhagen_plank']) {
      const rows = working(id);
      expect(rows.length, id).toBeGreaterThan(0);
      for (const [mid, p, a] of rows) for (const ph of [0, 0.25, 0.5]) {
        expect(loadAt(p, ph), `${id} ${mid} @${ph}`).toBeGreaterThanOrEqual(HOLD * a - 1e-6);
      }
    }
  });

  it('plank: the rectus abdominis glows ≥ 80% of its peak at every sampled moment', () => {
    const rows = working('plank').filter(([mid]) => mid.startsWith('rectus_abdominis'));
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const [mid, p, a] of rows) expect(Math.min(...p.load), mid).toBeGreaterThanOrEqual(HOLD * a - 1e-6);
  });

  it('back squat: the quadriceps are at least as bright at the bottom (0.5) as halfway down (0.25), and no working muscle drops under 35% of its peak', () => {
    const rows = working('barbell_back_squat');
    const quads = rows.filter(([mid]) => /^(vastus_lateralis|vastus_medialis|rectus_femoris)__/.test(mid));
    expect(quads.length).toBeGreaterThanOrEqual(4);
    for (const [mid, p] of quads) expect(loadAt(p, 0.5), mid).toBeGreaterThanOrEqual(loadAt(p, 0.25));
    for (const [mid, p, a] of rows) expect(Math.min(...p.load), mid).toBeGreaterThanOrEqual(FLOOR * a - 1e-6);
  });

  it('rows: the muscles are brightest around the end of the pull (0.5, the turnaround), not dimmed there', () => {
    for (const id of ['barbell_bent_over_row', 'seated_cable_row', 'inverted_row']) {
      for (const [mid, p] of working(id)) {
        expect(loadAt(p, 0.5), `${id} ${mid}`).toBeGreaterThanOrEqual(0.85 * Math.max(...p.load));
        expect(loadAt(p, 0.5), `${id} ${mid}`).toBeGreaterThanOrEqual(loadAt(p, 0.25));
      }
    }
  });

  // Visual review dumbbell_lateral_raise #1 (2026-12-18, in velocity based colouring): the lateral deltoid lit up on the way up and went out at the top (0.5). The top is
  // the hardest moment of the lift (longest moment arm): the prime mover must be brightest there.
  it('raises (lateral, front, Y, full can): the muscles are brightest at the top of the raise (0.5), not dimmed there', () => {
    for (const id of ['dumbbell_lateral_raise', 'cable_lateral_raise', 'full_can_raise', 'dumbbell_front_raise', 'incline_prone_y_raise']) {
      const rows = working(id);
      expect(rows.length, id).toBeGreaterThan(0);
      for (const [mid, p] of rows) {
        expect(loadAt(p, 0.5), `${id} ${mid}`).toBeGreaterThanOrEqual(0.85 * Math.max(...p.load));
        expect(loadAt(p, 0.5), `${id} ${mid}`).toBeGreaterThanOrEqual(loadAt(p, 0.25));
      }
    }
  });

  it('mid-rep is not dimmed to the floor: halfway through the lift (squat up, row pull, bench press) the prime movers carry ≥ 55% of their peak', () => {
    // Halfway up, the external load's joint moment is more than about half of peak; the narrow bell of the strain curve pulled these moments down to 0.36.
    for (const [id, key, ph] of [['barbell_back_squat', 'vastus_lateralis', 0.75], ['barbell_bent_over_row', 'latissimus_dorsi', 0.25],
      ['seated_cable_row', 'latissimus_dorsi', 0.25], ['close_grip_bench_press', 'triceps_brachii_long', 0.25]]) {
      for (const [mid, p, a] of working(id).filter(([m]) => m.startsWith(`${key}__`))) {
        expect(loadAt(p, ph), `${id} ${mid} @${ph}`).toBeGreaterThanOrEqual(0.55 * a);
      }
    }
  });

  it('all exercises: the load curve is smooth (no flicker between neighbouring samples), even when only a joint rotates (calf raises)', () => {
    const bad = [];
    for (const [id, ex] of Object.entries(catalog)) {
      const m = PATTERNS[ex.pattern](ex.params, id);
      const c = loadCurve(Array.from({ length: 48 }, (_, i) => fk(samplePose(m.keys, i / 48))), m.effort);
      const jump = Math.max(...c.map((v, i) => Math.abs(v - c[(i + 1) % c.length])));
      if (jump > 0.15) bad.push(`${id}: ${jump.toFixed(2)}`);
    }
    expect(bad).toEqual([]);
  });

  it('a joint that only rotates still changes the pose: in a seated / leg-press calf raise the load eases off away from the hardest pose', () => {
    for (const id of ['seated_calf_raise', 'leg_press_calf_raise', 'wrist_curl']) {
      const m = motionOf(id);
      const c = loadCurve(Array.from({ length: 48 }, (_, i) => fk(samplePose(m.keys, i / 48))), m.effort);
      expect(Math.min(...c), id).toBeLessThanOrEqual(0.65);
    }
  });

  it('all exercises: every measured muscle lights on its working side and never drops under 35% of its peak (turnarounds included)', () => {
    const bad = [];
    for (const [id, ex] of Object.entries(catalog)) {
      if (!ex.emg) continue;
      const m = motionOf(id), act = activationOf(ex);
      const prof = strainProfile(act, anchors, m.keys, m.effort, m.work);
      // In movements working the two sides in turn (bird dog, motion.work.phases) a side works only in its own phase range: the floor is looked for there.
      const phases = m.work?.phases;
      for (const key of Object.keys(ex.emg)) {
        const ids = [...prof.keys()].filter((mid) => mid.replace(/__[LRC]$/, '') === key);
        if (!ids.length) continue; // no mesh in the model
        const on = ids.filter((mid) => prof.get(mid).kind !== 'rest');
        if (!on.length) { bad.push(`${id} ${key}: neither side works`); continue; }
        for (const mid of on) {
          const L = prof.get(mid).load;
          const resting = (i) => phases?.some((p) => i / L.length >= p.from && i / L.length < p.to && [p.arms, p.legs].some((sd) => sd && sd !== mid.slice(-1)));
          const own = [...L].filter((x, i) => !(resting(i) && x === 0));
          const low = Math.min(...own);
          if (low < FLOOR * act[key] - 1e-6) bad.push(`${id} ${mid}: lowest ${(low / act[key]).toFixed(2)} × peak`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
