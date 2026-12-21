// "Show deep muscles" toggle (2026-12-18, user report, side_plank screenshot: the abdominal muscle is hidden even though muscle hiding is not wanted).
// Fading the covering muscle is now on request: off by default. When on, what is behind the faded muscle should still be mostly muscle: in the side
// plank the internal oblique (107%) works, rectus abdominis (5.6%) faded out entirely because it covers its edge, and behind it an empty abdominal
// cavity and the spine showed (only ~37% of the inner face of rectus abdominis has muscle behind it; ~68% for latissimus).
import { describe, it, expect, beforeAll } from 'vitest';
import catalog from '../data/exercises.json';
import shipped from '../data/cover.json';
import { PATTERNS } from '../motion/patterns.js';
import { activationOf } from '../catalog.js';
import { strainProfile, muscleAnchors } from '../strain-profile.js';
import { fixMuscleWeights } from '../skin-weights.js';
import { baseJoint } from '../twist-bones.js';
import { SPLIT_KEYS } from '../split-abs.js';
import { coverFades, coverBacking, COVER } from '../cover.js';
import { loadDeepSetting, saveDeepSetting, safeStorage } from '../strain-view.js';
import { loadBody } from './helpers/body-model.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);

let anchors, ids, backing;
beforeAll(async () => {
  const body = await loadBody();
  const parts = body.meshes.filter((m) => m.kind !== 'bone');
  anchors = new Map();
  ids = [];
  // As in the scene: rectus abdominis is two meshes, upper and lower (split-abs.js).
  for (const m of parts) {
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
  backing = coverBacking(parts);
}, 120000);

const profileOf = (id) => { const m = motionOf(id); return strainProfile(activationOf(catalog[id]), anchors, m.keys, m.effort, m.work); };
const measured = () => Object.keys(catalog).filter((x) => catalog[x].emg && PATTERNS[catalog[x].pattern]);

describe('deep-muscle setting', () => {
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

  it('is off by default (also without storage) and remembers the last choice', () => {
    const s = store();
    expect(loadDeepSetting(s)).toBe(false);
    expect(loadDeepSetting(null)).toBe(false);
    expect(loadDeepSetting(safeStorage({ get localStorage() { throw new Error('SecurityError'); } }))).toBe(false);
    saveDeepSetting(s, true);
    expect(loadDeepSetting(s)).toBe(true);
    saveDeepSetting(s, false);
    expect(loadDeepSetting(s)).toBe(false);
  });

  it('by default no muscle is see-through in any measured exercise', () => {
    for (const id of measured()) {
      expect(coverFades(shipped, ids, activationOf(catalog[id]), profileOf(id)).size, id).toBe(0);
    }
  });
});

describe('with "Show deep muscles" on', () => {
  it('side plank: the rectus abdominis stays solid (fading it would open the abdominal cavity and spine, not show a muscle)', () => {
    const fades = coverFades(shipped, ids, activationOf(catalog.side_plank), profileOf('side_plank'), { deep: true });
    for (const k of ['rectus_abdominis_upper', 'rectus_abdominis_lower']) for (const s of ['L', 'R', 'C']) expect(fades.has(`${k}__${s}`), `${k}__${s}`).toBe(false);
  });

  it('deadlift: the latissimus over the working erector spinae is still see-through on both sides', () => {
    const fades = coverFades(shipped, ids, activationOf(catalog.conventional_deadlift), profileOf('conventional_deadlift'), { deep: true });
    expect(fades.has('latissimus_dorsi__L')).toBe(true);
    expect(fades.has('latissimus_dorsi__R')).toBe(true);
  });

  it('a muscle fades only if most of what lies behind it is muscle or fascia (not bone, organ or empty space)', () => {
    for (const id of measured()) {
      for (const f of coverFades(shipped, ids, activationOf(catalog[id]), profileOf(id), { deep: true })) {
        const site = f.replace(/__[LRC]$/, '');
        const key = Object.keys(SPLIT_KEYS).find((k) => SPLIT_KEYS[k].includes(site)) ?? site;
        expect(backing.get(key) ?? 0, `${id}: ${f}`).toBeGreaterThanOrEqual(COVER.backing);
      }
    }
  });
});
