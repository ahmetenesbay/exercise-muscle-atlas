import { describe, it, expect } from 'vitest';
import { exerciseGroups, mainMuscle } from '../exercise-index.js';
import catalog from '../data/exercises.json';
import content from '../data/muscles.json';
import { REGION_ORDER } from '../ui/regions.js';

describe('exerciseGroups', () => {
  const groups = exerciseGroups(catalog, content);
  const all = groups.flatMap((g) => g.items);
  it('lists every exercise exactly once', () => {
    expect(all.length).toBe(Object.keys(catalog).length);
    expect(new Set(all.map((e) => e.id)).size).toBe(all.length);
  });
  it('groups by the region of the main muscle, head to foot', () => {
    const order = groups.map((g) => REGION_ORDER.indexOf(g.region));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const where = (id) => groups.find((g) => g.items.some((e) => e.id === id)).region;
    expect(where('barbell_bench_press')).toBe('Göğüs');
    expect(where('barbell_back_squat')).toBe('Uyluk');
    expect(where('lat_pulldown')).toBe('Sırt');
    expect(where('crunch')).toBe('Karın');
    expect(where('barbell_curl')).toBe('Üst kol');
    // 45° back extension kalçadan katlanarak yapılır (omurga düz): kalça ekstansiyonu; yan eğilme oblik hareketi.
    expect(where('back_extension')).toBe('Kalça');
    expect(where('dumbbell_side_bend')).toBe('Karın');
  });
  it('sorts each group by English name', () => {
    for (const g of groups) {
      const names = g.items.map((e) => e.en);
      expect([...names].sort((a, b) => a.localeCompare(b, 'en'))).toEqual(names);
    }
  });
  it('filters by English or Turkish name, ignoring case and Turkish letters', () => {
    const hit = (q) => exerciseGroups(catalog, content, q).flatMap((g) => g.items).map((e) => e.id);
    expect(hit('squat')).toContain('front_squat');
    expect(hit('SQUAT')).toContain('barbell_back_squat');
    expect(hit(catalog.sit_up.tr.toLocaleUpperCase('tr'))).toContain('sit_up');
    expect(hit('zzzz')).toEqual([]);
  });
});

describe('mainMuscle', () => {
  it('is the first target, else the highest measured muscle', () => {
    expect(mainMuscle({ emg: { a: { pct: 10 }, b: { pct: 50 } }, targets: ['c'] })).toBe('c');
    expect(mainMuscle({ emg: { a: { pct: 10 }, b: { pct: 50 } } })).toBe('b');
  });
});
