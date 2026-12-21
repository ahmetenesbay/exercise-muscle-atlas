// Movements hanging from a bar (body: hanging): the grip points are fixed in the world, the torso moves below the hands; the bar rests on the
// frame beam / on top of the dip bars. In the hanging leg raise the bar used to slide forward with the hands and leave the beam (17 cm).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripPoint } from '../motion/hands.js';

const N = 32;
const ids = Object.keys(catalog).filter((id) => catalog[id].params?.body === 'hanging');

describe('hanging exercises: the grips stay put and the bar sits on its rig', () => {
  it('covers the hanging exercises', () => expect(ids).toEqual(expect.arrayContaining(['pull_up', 'chin_up', 'dead_hang', 'hanging_leg_raise', 'parallel_bar_dip', 'chest_dip'])));
  for (const id of ids) {
    it(id, () => {
      const m = PATTERNS[catalog[id].pattern](catalog[id].params, id);
      const rig = m.props.find((p) => p.type === 'rig');
      expect(rig, `${id}: rig`).toBeTruthy();
      let g0;
      for (let f = 0; f <= N; f++) {
        const F = fk(samplePose(m.keys, f / N));
        const g = { L: gripPoint(F, 'L', new THREE.Vector3()), R: gripPoint(F, 'R', new THREE.Vector3()) };
        g0 ??= g;
        for (const s of ['L', 'R']) expect(g[s].distanceTo(g0[s]), `${id} t=${f / N} ${s}: grip moved`).toBeLessThanOrEqual(0.01);
        if (rig.kind === 'pullup') {
          const c = g.L.clone().add(g.R).multiplyScalar(0.5);
          expect(c.distanceTo(new THREE.Vector3(...rig.center)), `${id} t=${f / N}: bar off the rig`).toBeLessThanOrEqual(0.01);
        } else {
          rig.bars.forEach((b, i) => {
            const p = g[i === 0 ? 'L' : 'R'];
            expect(Math.hypot(p.x - b[0], p.y - 0.03 - b[1]), `${id} t=${f / N}: hand off dip bar ${i}`).toBeLessThanOrEqual(0.01);
            expect(Math.abs(p.z - b[2]), `${id} t=${f / N}: hand past the dip bar end`).toBeLessThanOrEqual(rig.len / 2);
          });
        }
      }
    });
  }
});
