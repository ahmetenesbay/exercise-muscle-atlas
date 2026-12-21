// Back extension on the 45° bench (back_extension). Visual review (back_extension #2, #3): at the start the torso was flexed only ~67° from the leg
// line (in the reference the torso hangs down, hips flexed ~85–100°); with the arms crossed on the chest the shoulder muscles twisted "like a corkscrew".
// Cause of the crossed arms: taking the palm to the opposite shoulder rotates the upper arm ~90° internally about its own axis (≥ 86° even with the best elbow direction).
// Linear skinning (no twist bone) piles this rotation up at the end of the deltoid: the fibres wrap like a corkscrew. With the hands behind the head
// (the arm pose of the EMG measurement by Wu et al.) the upper arm rises without twist.
import { describe, it, expect } from 'vitest';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { twistDeg } from '../motion/anatomy.js';

const R2D = 180 / Math.PI;
const m = PATTERNS.back_extension(catalog.back_extension.params, 'back_extension');
/** Angle between the torso (pelvis → neck) and the leg line (midpoint of the ankles → pelvis): hip flexion. */
const hipBend = (F) => {
  const trunk = F.pos.neck.clone().sub(F.pos.pelvis);
  const leg = F.pos.pelvis.clone().sub(F.pos.foot_L.clone().add(F.pos.foot_R).multiplyScalar(0.5));
  return trunk.angleTo(leg) * R2D;
};

describe('back extension on the 45° bench', () => {
  it('starts with the trunk hanging down from the pad: hip bent 85–100° from the leg line', () => {
    const a = hipBend(fk(m.keys[0]));
    expect(a, 'start hip bend (°)').toBeGreaterThanOrEqual(85);
    expect(a, 'start hip bend (°)').toBeLessThanOrEqual(100);
  });
  it('ends with the trunk in line with the legs (≤ 10°), not arched back', () => {
    expect(hipBend(fk(m.keys[1])), 'top hip bend (°)').toBeLessThanOrEqual(10);
  });
  it('the arms are held without wringing the shoulder: upper-arm twist ≤ 45° all the way', () => {
    // Rotation by which the skin turns the upper arm relative to the chest: the share about the bone axis (swing-twist), relative to the bind pose. measure().sh_rot
    // does not measure it once the arm is raised above 130°; here it is read directly from the chest → upper arm rotation.
    for (let f = 0; f < 8; f++) {
      const F = fk(samplePose(m.keys, f / 8));
      for (const s of ['L', 'R']) {
        const q = F.quat.chest.clone().invert().multiply(F.quat[`upperarm_${s}`]);
        expect(Math.abs(twistDeg(q)), `f${f} ${s} upper-arm twist (°)`).toBeLessThanOrEqual(45);
      }
    }
  });
});
