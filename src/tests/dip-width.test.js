import { describe, it, expect } from 'vitest';
import { PATTERNS } from '../motion/patterns.js';
import { fk } from '../motion/fk.js';
import cat from '../data/exercises.json';

describe('dips: arms stay close to the body', () => {
  for (const id of ['parallel_bar_dip', 'chest_dip']) {
    it(`${id}: hands about shoulder-width apart on ~50 cm bars, elbows go back, not out`, () => {
      const m = PATTERNS[cat[id].pattern](cat[id].params, id);
      for (const k of m.keys) {
        const F = fk(k);
        expect(Math.abs(F.pos.hand_L.x)).toBeLessThan(0.28);
        expect(F.pos.forearm_L.x - F.pos.upperarm_L.x).toBeLessThan(0.08);
      }
    });
  }
});
