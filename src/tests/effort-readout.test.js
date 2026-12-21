import { describe, it, expect } from 'vitest';
import { readoutRows, formatPct, unmeasuredRows } from '../effort-readout.js';

const flat = (kind, v) => ({ kind, load: new Float32Array(48).fill(v), shortening: new Uint8Array(48) });
const profile = new Map([
  ['gluteus_maximus__L', flat('move', 0.8)],
  ['gluteus_maximus__R', flat('move', 0.6)],
  ['biceps_femoris_long__L', flat('move', 0.5)],
  ['longissimus__L', flat('static', 0.15)],
  ['deltoid_anterior__L', flat('rest', 0)],
]);
const ex = {
  sources: [{ short: 'Contreras ve ark. 2015', cite: 'Contreras B et al. (2015).', url: 'https://example.org/c' }],
  emg: {
    gluteus_maximus: { pct: 69.5, sd: 22.1, src: 0, what: 'upper gluteus maximus — hip thrust' },
    biceps_femoris_long: { pct: 40.8, src: 0, what: 'biceps femoris', approx: true },
    longissimus: { pct: 18, src: 0, what: 'erector spinae' },
    deltoid_anterior: { pct: 5, src: 0, what: 'x' },
  },
};
const nameOf = (k) => k.toUpperCase();

describe('readoutRows', () => {
  it('lists the measured working muscles once each (both sides together), highest %MVIC first', () => {
    const rows = readoutRows(profile, ex, nameOf);
    expect(rows.map((r) => r.key)).toEqual(['gluteus_maximus', 'biceps_femoris_long', 'longissimus']);
    expect(rows[0].ids).toEqual(['gluteus_maximus__L', 'gluteus_maximus__R']);
    expect(rows[0].name).toBe('GLUTEUS_MAXIMUS');
  });

  it('each row carries the published value, its spread and its source', () => {
    expect(readoutRows(profile, ex, nameOf)[0]).toMatchObject({ pct: 69.5, sd: 22.1, approx: false, what: 'upper gluteus maximus — hip thrust', source: 'Contreras ve ark. 2015' });
    expect(readoutRows(profile, ex, nameOf)[1]).toMatchObject({ approx: true, sd: null });
  });

  it('a resting limb is not listed', () => {
    expect(readoutRows(profile, ex, nameOf).some((r) => r.key === 'deltoid_anterior')).toBe(false);
  });

  it('keeps to the limit, but the selected muscle is always listed', () => {
    const rows = readoutRows(profile, ex, nameOf, { limit: 1, selected: 'longissimus' });
    expect(rows.map((r) => r.key)).toEqual(['gluteus_maximus', 'longissimus']);
    expect(rows[1].selected).toBe(true);
  });

  it('is empty for an exercise without a published measurement', () => {
    expect(readoutRows(new Map(), { targets: ['gluteus_maximus'] }, nameOf)).toEqual([]);
  });
});

describe('formatPct', () => {
  it('writes a Turkish percent, one decimal only when the paper gave one', () => {
    expect(formatPct({ pct: 94.9 })).toBe('%94,9');
    expect(formatPct({ pct: 40 })).toBe('%40');
  });
  it('marks a value the authors gave as approximate', () => {
    expect(formatPct({ pct: 55, approx: true })).toBe('≈%55');
  });
});

describe('unmeasuredRows', () => {
  it('lists the main working muscles that no study measured, in the catalogue order, without the measured ones', () => {
    const e = { targets: ['gluteus_maximus', 'vastus_lateralis', 'longissimus', 'soleus'], emg: { gluteus_maximus: { pct: 70, src: 0, what: 'x' } } };
    expect(unmeasuredRows(e, nameOf).map((r) => r.key)).toEqual(['vastus_lateralis', 'longissimus', 'soleus']);
    expect(unmeasuredRows(e, nameOf)[0].name).toBe('VASTUS_LATERALIS');
  });
  it('looks only at the main movers (first six targets)', () => {
    const e = { targets: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] };
    expect(unmeasuredRows(e, nameOf).map((r) => r.key)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });
  it('is empty for an exercise with no targets', () => expect(unmeasuredRows({}, nameOf)).toEqual([]));
});
