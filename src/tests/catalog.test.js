import { describe, it, expect } from 'vitest';
import { validateCatalog, rankExercises, PATTERN_IDS, PARAM_VALUES, exerciseRows, activationOf } from '../catalog.js';
import catalog from '../data/exercises.json';
import muscleData from '../data/muscles.json';

const KEYS = ['gluteus_maximus', 'vastus_lateralis', 'biceps_brachii_long'];
const src = [{ short: 'Park et al. 2026', cite: 'Park JH et al. (2026). Back squat.', url: 'https://example.org/p' }];
const ok = () => ({
  back_squat: { en: 'Barbell Back Squat', tr: 'Squat', pattern: 'squat', params: { load: 'barbell', stance: 'shoulder' }, basis: 'emg', sources: structuredClone(src),
    emg: { vastus_lateralis: { pct: 94.9, sd: 47.8, src: 0, what: 'VL' }, gluteus_maximus: { pct: 40, src: 0, what: 'GM' } }, targets: ['vastus_lateralis'] },
  barbell_curl: { en: 'Barbell Curl', tr: 'Barbell curl', pattern: 'curl', params: { load: 'barbell', grip: 'supinated' }, basis: 'none', targets: ['biceps_brachii_long'] },
});

describe('validateCatalog', () => {
  it('accepts a valid catalogue', () => {
    expect(validateCatalog(ok(), KEYS)).toEqual([]);
  });
  const broken = (mut, id = 'back_squat') => { const c = ok(); mut(c[id]); return validateCatalog(c, KEYS); };
  it('reports an unknown measured muscle', () => expect(broken((e) => { e.emg.foo = { pct: 10, src: 0, what: 'x' }; })).toHaveLength(1));
  it('reports an unknown target muscle', () => expect(broken((e) => { e.targets.push('foo'); })).toHaveLength(1));
  it('reports a measurement that is not a positive %MVIC', () => expect(broken((e) => { e.emg.gluteus_maximus.pct = -3; })).toHaveLength(1));
  it('reports a measurement whose source does not exist', () => expect(broken((e) => { e.emg.gluteus_maximus.src = 4; })).toHaveLength(1));
  it('reports an EMG exercise with no measurement', () => expect(broken((e) => { e.emg = {}; })).toHaveLength(1));
  it('reports a source without a link', () => expect(broken((e) => { delete e.sources[0].url; })).toHaveLength(1));
  it('reports an unmeasured exercise that carries numbers', () => expect(broken((e) => { e.emg = { biceps_brachii_long: { pct: 50, src: 0, what: 'x' } }; }, 'barbell_curl')).not.toEqual([]));
  it('reports an exercise with no muscle at all', () => expect(broken((e) => { e.targets = []; }, 'barbell_curl')).toHaveLength(1));
  it('reports an unknown pattern', () => expect(broken((e) => { e.pattern = 'moonwalk'; })).toHaveLength(1));
  it('reports an unknown param', () => expect(broken((e) => { e.params.colour = 'red'; })).toHaveLength(1));
  it('reports an unknown param value', () => expect(broken((e) => { e.params.load = 'car'; })).toHaveLength(1));
  it('reports a non-number incline', () => expect(broken((e) => { e.params.incline = 'steep'; })).toHaveLength(1));
  it('reports missing names', () => expect(broken((e) => { delete e.en; })).toHaveLength(1));
  it('reports an unknown basis', () => expect(broken((e) => { e.basis = 'consensus'; })).toHaveLength(1));
  it('exposes the pattern and param vocabularies', () => {
    expect(PATTERN_IDS).toContain('squat');
    expect(PATTERN_IDS).toContain('overhead_press');
    expect(PARAM_VALUES.body).toContain('supine');
  });
});

describe('the shipped catalogue', () => {
  const muscles = Object.keys(muscleData);
  it('is valid', () => expect(validateCatalog(catalog, muscles)).toEqual([]));
  it('has no estimated activation left: every number comes with a cited source', () => {
    for (const e of Object.values(catalog)) {
      expect(e.activation).toBeUndefined();
      for (const m of Object.values(e.emg ?? {})) expect(e.sources[m.src].url).toMatch(/^https?:\/\//);
    }
  });
  it('the back squat vastus lateralis is Park et al. 2026: 94.9 ± 47.8 %MVIC', () => {
    expect(catalog.barbell_back_squat.emg.vastus_lateralis).toMatchObject({ pct: 94.9, sd: 47.8 });
    expect(catalog.barbell_back_squat.sources[catalog.barbell_back_squat.emg.vastus_lateralis.src].url).toContain('PMC13413768');
  });
  it('the Bayesian curl biceps is Parpa et al. 2025: 93.39 ± 15.65 %MVIC', () => {
    expect(catalog.bayesian_cable_curl.emg.biceps_brachii_long).toMatchObject({ pct: 93.4, sd: 15.7 });
  });
});

describe('activationOf', () => {
  it('is the measured %MVIC as 0..1, capped at 1', () => {
    const e = ok().back_squat;
    e.emg.gluteus_maximus.pct = 111;
    expect(activationOf(e)).toEqual({ vastus_lateralis: 0.949, gluteus_maximus: 1 });
  });
  it('is empty for an exercise without a published measurement', () => {
    expect(activationOf(ok().barbell_curl)).toEqual({});
  });
});

describe('rankExercises', () => {
  const many = () => {
    const c = {};
    for (let i = 0; i < 15; i++) c[`ex${i}`] = { en: `Ex ${String.fromCharCode(65 + i)}`, tr: 'x', pattern: 'squat', params: {}, basis: 'emg', sources: src, emg: { gluteus_maximus: { pct: 20 + i * 5, src: 0, what: 'x' } }, targets: [] };
    c.weak = { en: 'Weak', tr: 'x', pattern: 'squat', params: {}, basis: 'emg', sources: src, emg: { gluteus_maximus: { pct: 19, src: 0, what: 'x' } }, targets: [] };
    return c;
  };
  it('sorts by measured %MVIC descending, drops < 20 % and caps at 12', () => {
    const r = rankExercises('gluteus_maximus', many());
    expect(r).toHaveLength(12);
    expect(r[0].pct).toBe(90);
    for (let i = 1; i < r.length; i++) expect(r[i - 1].pct).toBeGreaterThanOrEqual(r[i].pct);
    expect(r.find((e) => e.id === 'weak')).toBeUndefined();
  });
  it('breaks ties by English name', () => {
    const c = ok();
    c.front_squat = { ...c.back_squat, en: 'Front Squat' };
    expect(rankExercises('vastus_lateralis', c).map((e) => e.en)).toEqual(['Barbell Back Squat', 'Front Squat']);
  });
  it('lists exercises that target the muscle but have no measurement for it after the measured ones, without a number', () => {
    const c = ok();
    c.leg_press = { en: 'Leg Press', tr: 'x', pattern: 'leg_press', params: {}, basis: 'none', targets: ['vastus_lateralis'] };
    const r = rankExercises('vastus_lateralis', c);
    expect(r.map((e) => [e.id, e.pct])).toEqual([['back_squat', 94.9], ['leg_press', null]]);
  });
  it('carries the measurement details for the row', () => {
    expect(rankExercises('vastus_lateralis', ok())[0]).toMatchObject({ pct: 94.9, sd: 47.8, source: 'Park et al. 2026' });
  });
  it('the lateral deltoid list puts a lateral raise near the top, not the upright row first', () => {
    // Order follows measured %MVIC: the Y-raise (Reinold 2007, 63%) can rank above the cable lateral raise (55%).
    const ids = rankExercises('deltoid_lateral', catalog).map((r) => r.id);
    expect(ids.slice(0, 3).some((id) => /lateral_raise/.test(id))).toBe(true);
    expect(ids[0]).not.toMatch(/upright_row/);
  });
  it('returns an empty list for a muscle no exercise works', () => {
    expect(rankExercises('gluteus_maximus', { barbell_curl: ok().barbell_curl })).toEqual([]);
  });
});

describe('exerciseRows', () => {
  it('numbers rows from 1, hides the Turkish name when it equals the English one and keeps the measurement', () => {
    const rows = exerciseRows([
      { id: 'a', en: 'Back Squat', tr: 'Squat', pct: 94.9, sd: 47.8, approx: false, source: 'Park et al. 2026', what: 'VL' },
      { id: 'b', en: 'Leg press', tr: 'leg Press', pct: null },
    ]);
    expect(rows).toEqual([
      { n: 1, id: 'a', en: 'Back Squat', tr: 'Squat', pct: 94.9, sd: 47.8, approx: false, source: 'Park et al. 2026', what: 'VL' },
      { n: 2, id: 'b', en: 'Leg press', tr: null, pct: null },
    ]);
  });
  it('returns an empty list for no ranked exercises', () => {
    expect(exerciseRows([])).toEqual([]);
  });
});
