// The bar touches the chest / belly but does not go into it (collision scan 2026-12-19: the chest was 2.8 cm into the bar in the inverted row, 2.0 in the bent over row,
// 1.5 cm in the decline press). Rule: the bar surface (radius 1.4 cm) goes at most 1 cm into the torso hull (envelope.js) (skin contact).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { envelopeDepth } from '../motion/envelope.js';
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
          for (const b of ['pelvis', 'spine', 'chest', 'neck']) { const d = envelopeDepth(F, b, p); if (d !== null) worst = Math.max(worst, d + BAR_R); }
        }
        expect(worst, `${i}/16 bar into the trunk (m)`).toBeLessThan(TOUCH);
      }
    });
  }
});
