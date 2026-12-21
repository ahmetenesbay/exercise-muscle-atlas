import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { rankExercises } from '../../src/catalog.js';
import { siteMuscles } from '../../src/split-abs.js';

const raw = JSON.parse(readFileSync('public/model/manifest.json', 'utf8'));
// Rectus abdominis is split into upper and lower in the scene (src/split-abs.js).
const manifest = { ...raw, muscles: siteMuscles(raw.muscles) };
const content = existsSync('src/data/muscles.json') ? JSON.parse(readFileSync('src/data/muscles.json', 'utf8')) : {};
const catalog = JSON.parse(readFileSync('src/data/exercises.json', 'utf8'));
const REGIONS = ['Head', 'Neck', 'Shoulders', 'Chest', 'Back', 'Core', 'Upper arm', 'Forearm', 'Hand', 'Hips', 'Thigh', 'Lower leg', 'Foot'];

describe('muscles.json', () => {
  it('has an entry for every muscle in the model', () => {
    const missing = manifest.muscles.map((m) => m.key).filter((k) => !content[k]);
    expect(missing).toEqual([]);
  });

  it('has no entry for a muscle that is not in the model', () => {
    const keys = new Set(manifest.muscles.map((m) => m.key));
    expect(Object.keys(content).filter((k) => !keys.has(k))).toEqual([]);
  });

  it('every muscle has an English (anatomical) display name', () => {
    for (const [key, e] of Object.entries(content)) {
      expect(typeof e.en, key).toBe('string');
      expect(e.en, key).toMatch(/^[A-Z][A-Za-z ()'-]+$/); // no Turkish letters, starts with a capital
    }
    const names = Object.values(content).map((e) => e.en);
    expect(new Set(names).size).toBe(names.length);
  });

  it('every entry is complete', () => {
    for (const [key, e] of Object.entries(content)) {
      const where = `${key}: `;
      expect(where + typeof e.tr).toBe(where + 'string');
      expect(e.tr.length, where + 'tr').toBeGreaterThan(0);
      expect(e.latin.length, where + 'latin').toBeGreaterThan(0);
      expect(e.function.length, where + 'function').toBeGreaterThan(0);
      expect(REGIONS, where + 'region').toContain(e.region);
      expect(e.primary, where + 'primary').toBeUndefined();
      expect(e.secondary, where + 'secondary').toBeUndefined();
      // The panel of a muscle without ranked movements must not be empty: there must be a description note.
      if (rankExercises(key, catalog).length === 0) expect(e.note?.length ?? 0, where + 'note').toBeGreaterThan(0);
    }
  });

  it('lists every model region in the muscle list, in head-to-toe order', async () => {
    const { REGION_ORDER } = await import('../../src/ui/regions.js');
    expect(REGION_ORDER).toEqual(REGIONS);
    for (const m of manifest.muscles) expect(REGION_ORDER, m.key).toContain(m.region);
  });

  it('includes the trainable muscles added on 15 Dec, each with a ranked exercise or a note on how to train it', () => {
    const added = ['abductor_pollicis_brevis', 'flexor_pollicis_brevis', 'opponens_pollicis', 'adductor_pollicis', 'abductor_digiti_minimi_hand',
      'flexor_digiti_minimi_hand', 'opponens_digiti_minimi', 'dorsal_interossei_hand', 'palmar_interossei', 'lumbricals_hand', 'pronator_quadratus',
      'abductor_hallucis', 'flexor_digitorum_brevis', 'abductor_digiti_minimi_foot', 'quadratus_plantae', 'flexor_hallucis_brevis', 'adductor_hallucis',
      'flexor_digiti_minimi_foot', 'dorsal_interossei_foot', 'plantar_interossei', 'lumbricals_foot', 'extensor_digitorum_brevis', 'extensor_hallucis_brevis',
      'longus_colli', 'longus_capitis', 'suboccipitals', 'masseter', 'temporalis', 'diaphragm', 'levator_ani', 'pyramidalis'];
    const keys = manifest.muscles.map((m) => m.key);
    expect(added.filter((k) => !keys.includes(k))).toEqual([]);
    for (const k of added) expect(rankExercises(k, catalog).length > 0 || (content[k]?.note?.length ?? 0) > 0, k).toBe(true);
  });

  it('region matches the model manifest', () => {
    for (const m of manifest.muscles) if (content[m.key]) expect(content[m.key].region, m.key).toBe(m.region);
  });

  it('never gives two different muscles the same Turkish name (parts of one muscle may share it)', () => {
    const parent = (key) => key.replace(/_(long|short|lateral|medial|upper|middle|lower|clavicular|sternal|anterior|posterior|adductor|hamstring)$/, '');
    const seen = new Map();
    const dupes = [];
    for (const [key, e] of Object.entries(content)) {
      const base = e.tr.replace(/\s*\(.*\)\s*$/, '').toLocaleLowerCase('tr');
      const other = seen.get(base);
      if (other && parent(other) !== parent(key)) dupes.push(`${other} / ${key}: ${base}`);
      if (!other) seen.set(base, key);
    }
    expect(dupes).toEqual([]);
  });

  it('does not call an upper-arm muscle a forearm muscle', () => {
    const wrong = Object.entries(content).filter(([, e]) => e.region === 'Upper arm' && /^ön kol/i.test(e.tr)).map(([k]) => k);
    expect(wrong).toEqual([]);
  });
});
