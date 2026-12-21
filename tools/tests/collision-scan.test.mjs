// Collision rule (tools/collision-scan.mjs): in no phase does any movement pass through itself (limb into limb > 2 cm), through equipment / machine
// (hard equipment > 1.5 cm, cable > 1 cm) or below the floor (> 1.5 cm). Movements that collide today are in the KNOWN list and it.todo:
// once a movement is fixed it is removed from the list, and from then on the rule tests it too (the list only shrinks).
import { describe, it, expect } from 'vitest';
import { scanMotion, catalog, LIMITS } from '../collision-scan.mjs';
import { BIND } from '../../src/motion/pose.js';

/** Colliding movements (2026-12-19 scan: 52 → 28 → 13 → 0): worst pair (bone / equipment or bone) and penetration. Empty: the rule tests all of them. */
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
      expect(r.events.map(fmt), `${id}: node tools/collision-scan.mjs ${id}`).toEqual([]);
    }, 60000);
  }
});
