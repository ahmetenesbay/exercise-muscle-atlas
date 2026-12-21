// Working muscles without measurement (2026-12-18, user report: the grey ones are presumably those without data, show at least how they contract).
// Prime movers of a movement without EMG were a flat grey-blue while playing. Now they glow with the same timing as the load
// profile; the peak brightness is a fixed medium level: magnitude is not shown (no number), only when the muscle contracts.
import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import shipped from '../data/cover.json';
import { PATTERNS } from '../motion/patterns.js';
import { activationOf } from '../catalog.js';
import { unmeasuredRows } from '../effort-readout.js';
import { strainProfile, muscleAnchors, FLOOR } from '../strain-profile.js';
import { muscleLook, PLAY_COLORS, TIMING_LEVEL } from '../strain-view.js';
import { coverFades } from '../cover.js';
import { fixMuscleWeights } from '../skin-weights.js';
import { baseJoint } from '../twist-bones.js';
import { SPLIT_KEYS } from '../split-abs.js';
import { loadBody } from './helpers/body-model.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const timingOf = (id) => unmeasuredRows(catalog[id], (k) => k).map((r) => r.key);

let anchors, ids;
beforeAll(async () => {
  const body = await loadBody();
  anchors = new Map();
  ids = [];
  for (const m of body.meshes.filter((x) => x.kind !== 'bone')) {
    let a = null;
    if (m.kind === 'muscle') {
      const si = m.skinIndex.slice(), sw = m.skinWeight.slice();
      fixMuscleWeights(m.name, m.positions, si, sw, body.jointOf);
      a = muscleAnchors(m.positions, si, sw, body.jointOf.map(baseJoint));
    }
    for (const key of SPLIT_KEYS[m.key] ?? [m.key]) {
      if (a) anchors.set(`${key}__${m.side}`, { key, anchors: a });
      ids.push({ id: `${key}__${m.side}`, key, side: m.side });
    }
  }
}, 120000);

const profileOf = (id, timing = timingOf(id)) => {
  const m = motionOf(id);
  return strainProfile(activationOf(catalog[id]), anchors, m.keys, m.effort, m.work, { timing });
};
const playable = (id) => Boolean(PATTERNS[catalog[id].pattern]);

describe('working muscles without a measurement glow with the exercise timing', () => {
  it('chin-up (no EMG at all): its main movers get a timing profile that rises and falls with the load, peaking at 1', () => {
    const p = profileOf('chin_up');
    const lat = p.get('latissimus_dorsi__L');
    expect(lat?.timing).toBe(true);
    expect(lat.kind).not.toBe('rest');
    expect(Math.max(...lat.load)).toBeCloseTo(1, 5);
    expect(Math.min(...lat.load)).toBeGreaterThanOrEqual(FLOOR - 1e-6);
    expect(Math.max(...lat.load) - Math.min(...lat.load)).toBeGreaterThan(0.2);
    // A muscle that is unmeasured but not a prime mover (outside the first six targets) is not coloured.
    expect(p.has('pectoralis_minor__L')).toBe(false);
  });

  it('same timing as the measured muscles: timing load × the measured EMG = the measured load (side plank, farmer\'s walk, squat)', () => {
    for (const id of ['side_plank', 'farmers_walk', 'barbell_back_squat', 'conventional_deadlift']) {
      if (!playable(id)) continue;
      const p = profileOf(id);
      const act = activationOf(catalog[id]);
      const timed = [...p].filter(([, x]) => x.timing && x.kind !== 'rest');
      expect(timed.length, `${id}: no unmeasured prime mover`).toBeGreaterThan(0);
      const [mid, ref] = [...p].find(([k, x]) => !x.timing && x.kind !== 'rest' && act[anchors.get(k).key] <= 1 && act[anchors.get(k).key] > 0.1);
      const a = act[anchors.get(mid).key];
      for (let i = 0; i < ref.load.length; i++) expect(timed[0][1].load[i] * a, `${id} ${timed[0][0]} @${i}`).toBeCloseTo(ref.load[i], 4);
    }
  });

  it('measured muscles are unchanged by the timing muscles, in every measured exercise', () => {
    for (const id of Object.keys(catalog).filter((x) => catalog[x].emg && playable(x) && timingOf(x).length)) {
      const before = profileOf(id, []);
      const after = profileOf(id);
      for (const [k, x] of before) {
        expect(after.get(k)?.kind, `${id} ${k}`).toBe(x.kind);
        expect([...after.get(k).load], `${id} ${k}`).toEqual([...x.load]);
        expect(after.get(k).timing, `${id} ${k}`).toBeFalsy();
      }
    }
  }, 60000); // scans 100+ movements; exceeds 20 s when the processor is busy

  it('one-sided exercise: the timing muscle of the idle arm stays dark (single-arm dumbbell row, right arm works)', () => {
    const p = profileOf('single_arm_dumbbell_row', ['latissimus_dorsi', 'biceps_brachii_long', 'teres_major']);
    expect(p.get('biceps_brachii_long__R')?.kind).not.toBe('rest');
    expect(p.get('biceps_brachii_long__L')?.kind).toBe('rest');
  });

  it('a working timing muscle never turns see-through as a cover, even with "Show deep muscles" on', () => {
    // Side plank: gluteus minimus (unmeasured prime mover) does not cover gluteus medius (48%), but covers such as TFL / QL can: general rule.
    for (const id of Object.keys(catalog).filter((x) => catalog[x].emg && playable(x) && timingOf(x).length)) {
      const p = profileOf(id);
      const fades = coverFades(shipped, ids, activationOf(catalog[id]), p, { deep: true });
      for (const [k, x] of p) if (x.timing && x.kind !== 'rest') expect(fades.has(k), `${id}: ${k}`).toBe(false);
    }
  });
});

describe('muscleLook for a timing muscle', () => {
  const base = new THREE.Color('#c0392b');
  const look = (o) => muscleLook({ playing: true, participating: true, selected: false, hovered: false, base, load: 0, ...o });
  const hue = (c) => c.getHSL({}).h * 360;
  const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

  it('is orange like a measured muscle (user report, 2026-12-18), at the level a measured muscle has at TIMING_LEVEL', () => {
    const t = look({ timing: true, load: 1 });
    expect(Math.abs(hue(t.color) - hue(new THREE.Color(PLAY_COLORS.hot)))).toBeLessThan(20);
    expect(t.color.getHexString()).toBe(look({ load: TIMING_LEVEL }).color.getHexString());
  });

  it('brightens with the load profile but its peak is a fixed middle level, below the full orange', () => {
    const low = look({ timing: true, load: FLOOR }), high = look({ timing: true, load: 1 });
    expect(lum(high.color)).toBeGreaterThan(lum(low.color) * 1.3);
    expect(lum(high.emissive)).toBeGreaterThan(lum(low.emissive));
    expect(TIMING_LEVEL).toBeGreaterThan(0.3);
    expect(TIMING_LEVEL).toBeLessThan(0.8);
    expect(lum(high.emissive)).toBeLessThan(lum(new THREE.Color(PLAY_COLORS.glow)));
  });

  it('a measured muscle is coloured exactly as before; a timing muscle of the idle side (not participating) is the resting red', () => {
    expect('#' + look({ load: 1 }).color.getHexString()).toBe(PLAY_COLORS.hot);
    expect('#' + look({ participating: false, timing: true, load: 0 }).color.getHexString()).toBe(PLAY_COLORS.rest);
  });
});
