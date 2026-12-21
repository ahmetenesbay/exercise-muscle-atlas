// Çarpışma kuralı (tools/carpisma.mjs): hiçbir hareket hiçbir evrede kendi içinden (uzuv uzva > 2 cm), aletin / makinenin içinden
// (sert alet > 1,5 cm, kablo > 1 cm) ya da zeminin altından (> 1,5 cm) geçmez. Bugün çarpışan hareketler KNOWN listesinde ve it.todo:
// bir hareket düzeltilince listeden çıkarılır, o andan sonra kural onu da sınar (liste yalnız küçülür). Rapor: raporlar/carpisma.md.
import { describe, it, expect } from 'vitest';
import { scanMotion, catalog, LIMITS } from '../carpisma.mjs';
import { BIND } from '../../src/motion/pose.js';

/** Çarpışan hareketler (2026-12-19 taraması: 52 → 28 → 13 → 0): en kötü çift (kemik / alet ya da kemik) ve gömülme. Boş: kural hepsini sınar. */
const KNOWN = {};

const fmt = (e) => `${e.kind} ${e.a} / ${e.b} ${(e.depth * 100).toFixed(1)} cm @${e.phase}`;

describe('the collision scanner measures what it claims', () => {
  it('the bind pose (arms at the sides) has no collision', async () => {
    const r = await scanMotion('bind', { phases: 1, motion: { keys: [BIND], props: [] } });
    expect(r.events.map(fmt)).toEqual([]);
  }, 120000);
  it('feet sunk 5 cm into the floor are found 5 cm deep', async () => {
    const r = await scanMotion('sunk', { phases: 1, motion: { keys: [{ ...BIND, root: { pos: [0, -0.05, 0], rot: [0, 0, 0] } }], props: [] } });
    const floor = r.events.filter((e) => e.kind === 'floor');
    expect(floor.map((e) => e.a).sort()).toEqual(['foot_L', 'foot_R']);
    for (const e of floor) expect(e.depth).toBeCloseTo(0.052, 2);
  }, 60000);
  it('a dumbbell held between both hands at the sides passes through the groin and is found', async () => {
    const r = await scanMotion('between', { phases: 1, motion: { keys: [BIND], props: [{ type: 'dumbbell', attach: 'hands' }] } });
    const hit = r.events.filter((e) => e.kind === 'gear' && e.b.startsWith('dumbbell'));
    expect(hit.length).toBeGreaterThan(0);
    expect(Math.max(...hit.map((e) => e.depth))).toBeGreaterThan(LIMITS.gear + 0.02);
  }, 60000);
});

describe('no exercise passes through itself, its gear or the floor', () => {
  it('the known list names only catalogue exercises', () => expect(Object.keys(KNOWN).filter((id) => !catalog[id])).toEqual([]));
  for (const id of Object.keys(catalog)) {
    if (KNOWN[id]) { it.todo(`${id}: ${KNOWN[id]}`); continue; }
    it(id, async () => {
      const r = await scanMotion(id);
      expect(r.error).toBeUndefined();
      expect(r.events.map(fmt), `${id}: node tools/carpisma.mjs ${id}`).toEqual([]);
    }, 60000);
  }
});
