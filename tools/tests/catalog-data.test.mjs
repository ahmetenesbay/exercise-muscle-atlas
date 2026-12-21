import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { validateCatalog, rankExercises } from '../../src/catalog.js';
import { siteMuscles, SPLIT_KEYS } from '../../src/split-abs.js';

const manifest = JSON.parse(readFileSync('public/model/manifest.json', 'utf8'));
const keys = siteMuscles(manifest.muscles).map((m) => m.key);
const legacy = JSON.parse(readFileSync('tools/tests/fixtures/legacy-exercises.json', 'utf8'));
const load = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
const catalog = load('src/data/exercises.json');
const legacyMap = load('tools/lib/legacy-exercise-map.json');

describe('exercises.json', () => {
  it('exists and is valid', () => {
    expect(catalog).not.toBeNull();
    expect(validateCatalog(catalog, keys)).toEqual([]);
  });

  it('has between 120 and 150 exercises', () => {
    const n = Object.keys(catalog ?? {}).length;
    expect(n).toBeGreaterThanOrEqual(120);
    expect(n).toBeLessThanOrEqual(150);
  });

  it('maps every exercise name the site used before to a catalogue exercise', () => {
    expect(legacyMap).not.toBeNull();
    const unmapped = legacy.names.filter((n) => !legacyMap?.[n] || !catalog?.[legacyMap[n]]);
    expect(unmapped).toEqual([]);
  });

  it('ranks at least 3 exercises for every muscle that had main exercises before', () => {
    // A muscle split in two later: both parts must have at least 3 movements.
    const SPLIT = { adductor_magnus: ['adductor_magnus_adductor', 'adductor_magnus_hamstring'], ...SPLIT_KEYS };
    const thin = legacy.musclesWithPrimary.flatMap((k) => SPLIT[k] ?? [k]).filter((k) => rankExercises(k, catalog ?? {}).length < 3);
    expect(thin).toEqual([]);
  });
});
