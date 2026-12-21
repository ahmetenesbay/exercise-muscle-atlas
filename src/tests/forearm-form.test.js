// Form of the forearm movements (visual review 2026-12-19: band_finger_extension, dumbbell_radial_deviation, hand_gripper, wrist_curl).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { palmNormal, fingerDir } from '../motion/hands.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const frames = (id, n = 16) => { const m = motionOf(id); return Array.from({ length: n }, (_, i) => fk(samplePose(m.keys, i / n))); };
const v = () => new THREE.Vector3();
const deg = (a, b) => (Math.acos(Math.min(1, Math.max(-1, a.dot(b)))) * 180) / Math.PI;
/** Rotation of the hand relative to the forearm (wrist angle). */
const wrist = (F, s) => F.quat[`forearm_${s}`].clone().invert().multiply(F.quat[`hand_${s}`]);

describe('band finger extension', () => {
  const id = 'band_finger_extension';
  const m = motionOf(id), Fs = frames(id);
  it('the wrist stays still (only the fingers move) and the palms face down', () => {
    // #2: the visible motion was the wrist swinging 20°; #3: the palm faced up.
    for (const s of ['L', 'R']) {
      const w0 = wrist(Fs[0], s);
      for (const [i, F] of Fs.entries()) {
        expect((wrist(F, s).angleTo(w0) * 180) / Math.PI, `${i} ${s} wrist still`).toBeLessThan(2);
        expect(palmNormal(F, s, v()).y, `${i} ${s} palm down`).toBeLessThan(-0.7);
      }
    }
  });
  it('a small rubber band is looped round the fingers of each hand', () => {
    // #1: there was no band.
    expect(m.props.some((p) => p.type === 'finger_band')).toBe(true);
  });
});

describe('dumbbell radial deviation', () => {
  const id = 'dumbbell_radial_deviation';
  const m = motionOf(id), Fs = frames(id);
  it('the forearm does not turn: the palm keeps facing inward while the hand tilts toward the thumb', () => {
    // #1: the forearm rotated 45–60° (not pure radial deviation).
    const n0 = palmNormal(Fs[0], 'R', v());
    const f = Fs.map((F) => fingerDir(F, 'R', v()));
    for (const [i, F] of Fs.entries()) {
      const n = palmNormal(F, 'R', v());
      expect(deg(n, n0), `${i} palm normal still`).toBeLessThan(5);
      expect(n.x, `${i} palm faces the body (medial)`).toBeGreaterThan(0.7);
      expect(Math.abs(f[i].dot(n)), `${i} fingers in the deviation plane`).toBeLessThan(0.1);
    }
    let range = 0;
    for (const a of f) for (const b of f) range = Math.max(range, deg(a, b));
    expect(range, 'deviation range (°)').toBeGreaterThan(30);
  });
  it('the dumbbell is held at one end: the weight is ahead of the thumb', () => {
    // #2: the dumbbell was held in the middle.
    expect(m.props.find((p) => p.type === 'dumbbell').end).toBe(true);
  });
});

describe('hand gripper', () => {
  const id = 'hand_gripper';
  const m = motionOf(id), Fs = frames(id);
  it('a two-handled spring gripper in the hand, not a dumbbell', () => {
    // #1: there was a 1 kg dumbbell in the hand.
    expect(m.props.some((p) => p.type === 'gripper')).toBe(true);
    expect(m.props.some((p) => p.type === 'dumbbell')).toBe(false);
  });
  it('neutral palm (facing in), the forearm points forward, not out to the side', () => {
    // #2: palm up; #3: the forearm was splayed out 30–35°.
    for (const [i, F] of Fs.entries()) {
      expect(palmNormal(F, 'R', v()).x, `${i} palm faces in`).toBeGreaterThan(0.6);
      const fa = F.pos.hand_R.clone().sub(F.pos.forearm_R).setY(0).normalize();
      expect(Math.abs(fa.x), `${i} forearm forward`).toBeLessThan(0.3);
    }
  });
});

describe('forearms on the thighs (wrist curls, finger extension, pronation / supination)', () => {
  for (const id of ['wrist_curl', 'band_finger_extension', 'dumbbell_pronation', 'dumbbell_supination']) {
    it(`${id}: knees about shoulder width, forearms nearly parallel`, () => {
      // wrist_curl #1: feet ~1.7 shoulder widths apart, forearms splayed out 30–40°.
      const F = frames(id, 4)[0];
      const sh = F.pos.upperarm_L.x - F.pos.upperarm_R.x, knees = F.pos.shin_L.x - F.pos.shin_R.x;
      expect(knees / sh, 'knee spacing / shoulder width').toBeLessThan(1.35);
      const a = F.pos.hand_L.clone().sub(F.pos.forearm_L).setY(0).normalize(), b = F.pos.hand_R.clone().sub(F.pos.forearm_R).setY(0).normalize();
      expect(deg(a, b), 'forearms apart (°)').toBeLessThan(22);
    });
  }
});

describe('the forearm and the hand point forward (no outward splay)', () => {
  // Re-review 2026-12-19 (hand_gripper #3, band_finger_extension #4): forearm + hand looked splayed out 25–30° from above. At the joint
  // line the forearm was 7–12° and the hand (wrist to finger base) 14–24° outward: the ~10° ulnar deviation of the bind pose remained as
  // outward splay when the palm turned down / in. Rule: forearm and hand point forward (outward angle in the pelvis frame ≤ 10°).
  const yawOut = (F, s, a, b) => {
    const fw = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.pelvis).setY(0).normalize();
    const h = F.pos[b].clone().sub(F.pos[a]).setY(0);
    return (Math.atan2((s === 'L' ? 1 : -1) * h.x, h.dot(fw)) * 180) / Math.PI;
  };
  for (const [id, sides] of [['hand_gripper', ['R']], ['band_finger_extension', ['L', 'R']]]) {
    it(`${id}: forearm and hand within 10° of straight ahead`, () => {
      for (const [i, F] of frames(id).entries()) for (const s of sides) {
        expect(yawOut(F, s, `forearm_${s}`, `hand_${s}`), `${i} ${s} forearm out (°)`).toBeLessThan(10);
        expect(yawOut(F, s, `hand_${s}`, `fingers_${s}`), `${i} ${s} hand out (°)`).toBeLessThan(10);
      }
    });
  }
});
