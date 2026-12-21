// Bar göğse / karna değer ama içine girmez (çarpışma taraması 2026-12-19: inverted row'da göğüs barın 2,8, bent over row'da 2,0,
// decline press'te 1,5 cm içindeydi). Kural: barın yüzeyi (yarıçap 1,4 cm) gövde zarfına (zarf.js) en çok 1 cm girer (deri teması).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { zarfDepth } from '../motion/zarf.js';
import { gripPoint } from '../motion/hands.js';

const BARS = new Set(['barbell', 'ez_bar', 'pullup_bar', 'trap_bar', 'handle_bar']);
const BAR_R = 0.014, TOUCH = 0.01;
const ids = Object.keys(catalog).filter((id) => {
  const m = PATTERNS[catalog[id].pattern](catalog[id].params, id);
  return (m.props ?? []).some((p) => BARS.has(p.type) && (p.attach === 'hands' || p.fixed));
});

describe('a bar touches the trunk at most skin deep', () => {
  for (const id of ids) {
    it(id, () => {
      const m = PATTERNS[catalog[id].pattern](catalog[id].params, id);
      for (let i = 0; i < 16; i++) {
        const F = fk(samplePose(m.keys, i / 16));
        const gL = gripPoint(F, 'L', new THREE.Vector3()), gR = gripPoint(F, 'R', new THREE.Vector3());
        let worst = -Infinity;
        for (let k = 0; k <= 20; k++) {
          const p = gL.clone().lerp(gR, k / 20);
          for (const b of ['pelvis', 'spine', 'chest', 'neck']) { const d = zarfDepth(F, b, p); if (d !== null) worst = Math.max(worst, d + BAR_R); }
        }
        expect(worst, `${i}/16 bar into the trunk (m)`).toBeLessThan(TOUCH);
      }
    });
  }
});
