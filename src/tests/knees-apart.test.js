import { it, expect } from 'vitest';
import * as THREE from 'three';
import { PATTERNS } from '../motion/patterns.js';
import { fk } from '../motion/fk.js';
import cat from '../data/exercises.json';

// Dizler gövdenin kendi sağ-sol ekseninde (göğüs x) çaprazlanmaz: sol diz sağ dizin solunda kalır.
// Bacak bacak üstüne çaprazlanan hareketlerde (yan mekik: üstteki ayak alt bacağın önünde yere basar) dizler yan eksende üst
// üste gelir: orada dizlerin birbirinin içine girmediği (merkezleri aynı 12 cm'den uzak) denetlenir.
const CROSSED = new Set(['side_lying_lateral_crunch']);
it('no exercise crosses the knees past each other', () => {
  const bad = [];
  for (const [id, e] of Object.entries(cat)) {
    const f = PATTERNS[e.pattern];
    if (!f) continue;
    for (const k of f(e.params, id).keys) {
      const F = fk(k);
      const x = new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.pelvis);
      const gap = CROSSED.has(id) ? F.pos.shin_L.distanceTo(F.pos.shin_R) : F.pos.shin_L.clone().sub(F.pos.shin_R).dot(x);
      if (gap < 0.12) { bad.push(`${id} ${gap.toFixed(3)}`); break; }
    }
  }
  expect(bad).toEqual([]);
});
