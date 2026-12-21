// Pressing pattern poses fixed after user reports: decline bench, dip grip, push-up, lateral / front raises,
// full can, Y raise on the incline bench. Each check is run at 24 phases of the rep (or at the top / bottom key).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripPoint, palmNormal, thumbAxis, fingerDir, GRIP_CURL } from '../motion/hands.js';
import { createProp, placeProp } from '../motion/props.js';
import { measure } from '../motion/anatomy.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const J = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const N = 24;
const frames = (m) => Array.from({ length: N }, (_, i) => fk(samplePose(m.keys, i / N)));
const V = () => new THREE.Vector3();
const D = 180 / Math.PI;

function segDist(p, a, b) {
  const ab = V().subVectors(b, a);
  const t = THREE.MathUtils.clamp(V().subVectors(p, a).dot(ab) / ab.lengthSq(), 0, 1);
  return a.clone().addScaledVector(ab, t).distanceTo(p);
}
/** Shortest distance between two line segments (by sampling; a few mm accuracy is enough). */
function segSegDist(a, b, c, d) {
  let best = Infinity;
  for (let i = 0; i <= 60; i++) best = Math.min(best, segDist(a.clone().lerp(b, i / 60), c, d));
  return best;
}
/** The two ends in the world of a unit-length (y) cylinder (props.js stretch). */
function ends(mesh) {
  mesh.updateWorldMatrix(true, false);
  const p = V().setFromMatrixPosition(mesh.matrixWorld);
  const q = mesh.getWorldQuaternion(new THREE.Quaternion());
  const h = V().set(0, mesh.scale.y / 2, 0).applyQuaternion(q);
  return [p.clone().sub(h), p.clone().add(h)];
}
/** Middle of the palm: between the wrist joint and the finger base. */
const palmMid = (F, s) => F.pos[`hand_${s}`].clone().add(F.pos[`fingers_${s}`]).multiplyScalar(0.5);

describe('decline bench press: declined bench, legs locked under a roller on the frame', () => {
  const m = motionOf('decline_bench_press');
  const F = frames(m);
  const pad = m.props.find((p) => p.type === 'pad');
  const roller = m.props.find((p) => p.type === 'roller');

  it('the body lies head-down at the catalogue incline (hips higher than the chest)', () => {
    const incline = -catalog.decline_bench_press.params.incline;
    for (const f of F) {
      const d = V().subVectors(f.pos.pelvis, f.pos.neck);
      expect(d.y, 'pelvis above neck').toBeGreaterThan(0.1);
      const slope = Math.atan2(d.y, Math.hypot(d.x, d.z)) * D;
      expect(Math.abs(slope - incline), `torso slope ${slope.toFixed(1)}°`).toBeLessThan(5);
      expect(f.pos.pelvis.y - f.pos.chest.y).toBeGreaterThan(0.05);
    }
  });

  it('the back pad follows the decline and the torso lies on it', () => {
    const obj = createProp(pad);
    for (const f of [F[0], F[N / 2]]) {
      placeProp(obj, J(f));
      obj.updateMatrixWorld(true);
      const top = obj.getObjectByName('pad');
      const along = V().set(0, 0, 1).applyQuaternion(top.quaternion);
      const tilt = Math.asin(-along.y) * D; // + = head end down
      expect(tilt, 'pad declined like the body').toBeGreaterThan(12);
      expect(tilt).toBeLessThan(22);
      // The contact face (local +y 0.03) is 8–16 cm below the chest joint (back thickness).
      const n = V().set(0, 1, 0).applyQuaternion(top.quaternion);
      const surface = top.position.clone().addScaledVector(n, 0.03);
      const gap = V().subVectors(f.pos.chest, surface).dot(n);
      // The pad rests on the front of the chest (props.js padShift): the front of the chest is ~16–17 cm from the joint (hull, collision scan).
      expect(gap, 'chest joint above the pad surface (m)').toBeGreaterThan(0.06);
      expect(gap).toBeLessThan(0.18);
    }
  });

  it('knees bend over the raised end; the ankle roller sits on the shins and is bolted to the bench frame', () => {
    const benchObj = createProp(pad), rollObj = createProp(roller);
    for (const f of F) {
      placeProp(benchObj, J(f));
      placeProp(rollObj, J(f));
      benchObj.updateMatrixWorld(true);
      for (const s of ['L', 'R']) {
        expect(f.pos[`shin_${s}`].y, 'knee higher than the hip (raised end)').toBeGreaterThan(f.pos[`thigh_${s}`].y + 0.08);
        expect(f.pos[`foot_${s}`].y, 'shin hangs down from the knee').toBeLessThan(f.pos[`shin_${s}`].y - 0.25);
        expect(measure({ ...samplePose(m.keys, 0) })[`knee_flex_${s}`]).toBeGreaterThan(70);
        // The roller touches the front of the shin bone (axis one roller + shin radius from the bone), just above the ankle.
        // The roller runs along x: distance in the side plane (x ignored).
        const yz = (v) => v.clone().setX(0);
        const d = segDist(yz(rollObj.position), yz(f.pos[`shin_${s}`]), yz(f.pos[`foot_${s}`]));
        // Roller radius 4.2 cm + front skin of the shin above the ankle ~1 cm, upholstery sunk 0.5 cm (envelope.js rollerOffset): ≥ 4.5 cm.
        expect(d, `${s} roller axis to shin (m)`).toBeGreaterThan(0.045);
        expect(d).toBeLessThan(0.1);
        expect(yz(rollObj.position).distanceTo(yz(f.pos[`foot_${s}`])), `${s} roller near the ankle`).toBeLessThan(0.12);
        expect(Math.abs(rollObj.position.x - f.pos[`foot_${s}`].x), `${s} ankle on the roller pad`).toBeLessThan(0.14);
      }
      // Link: the arm ends in the middle of the roller, the other end on the front leg; the front leg rises from the floor to the end of the thigh pad.
      const [a0, a1] = ends(benchObj.getObjectByName('arm'));
      const [l0, l1] = ends(benchObj.getObjectByName('leg'));
      expect(Math.min(a0.distanceTo(rollObj.position), a1.distanceTo(rollObj.position)), 'arm reaches the roller').toBeLessThan(0.01);
      const armBase = a0.distanceTo(rollObj.position) < 0.01 ? a1 : a0;
      expect(segDist(armBase, l0, l1), 'arm starts on the front leg').toBeLessThan(0.01);
      expect(Math.min(l0.y, l1.y), 'front leg stands on the floor').toBeLessThan(0.04);
      const seat = benchObj.getObjectByName('seat');
      const u = V().set(0, 0, 1).applyQuaternion(seat.quaternion);
      const seatEnd = seat.position.clone().addScaledVector(u, seat.scale.z);
      expect(seatEnd.distanceTo(l0.y > l1.y ? l0 : l1), 'front leg under the end of the thigh pad').toBeLessThan(0.12);
      expect(u.y, 'thigh pad rises toward the knees').toBeGreaterThan(0.2);
      // Strut from the back pad upright to the front leg: the frame is one piece.
      const [b0, b1] = ends(benchObj.getObjectByName('brace'));
      expect(segDist(b0, l0, l1) < 0.01 || segDist(b1, l0, l1) < 0.01, 'brace meets the front leg').toBe(true);
    }
  });

  it('the bar comes down over the lower chest and locks out over the shoulders', () => {
    const bottom = fk(m.keys[0]), top = fk(m.keys[1]);
    const bar = (f) => gripPoint(f, 'L', V()).add(gripPoint(f, 'R', V())).multiplyScalar(0.5);
    const b = bar(bottom), t = bar(top);
    // On the way down the bar is above the chest, between the chest joint and the shoulder (along the torso).
    const sh = bottom.pos.upperarm_L.clone().add(bottom.pos.upperarm_R).multiplyScalar(0.5);
    const axis = V().subVectors(sh, bottom.pos.chest);
    const k = V().subVectors(b, bottom.pos.chest).dot(axis) / axis.lengthSq();
    expect(k, 'bar touches between the lower chest and the shoulders').toBeGreaterThan(0.25);
    expect(k).toBeLessThan(0.8);
    expect(b.y).toBeGreaterThan(bottom.pos.chest.y);
    // At lockout the arms are perpendicular to the floor: the bar is vertically aligned with the shoulders (±8 cm).
    expect(Math.abs(t.z - sh.z), 'lockout over the shoulders').toBeLessThan(0.08);
    expect(t.y - sh.y).toBeGreaterThan(0.5);
  });
});

describe('dips: palms on top of fixed parallel bars, fingers wrapped', () => {
  for (const id of ['chest_dip', 'parallel_bar_dip']) {
    it(id, () => {
      const m = motionOf(id);
      const rig = m.props.find((p) => p.type === 'rig');
      const bars = createProp(m.props.find((p) => p.type === 'dip_bars'));
      // Skeleton bars (equipment.js): bar axis at rig y + 3 cm; two bars at the same height, parallel along z.
      const [bL, bR] = rig.bars;
      expect(bL[1]).toBeCloseTo(bR[1], 3);
      expect(bL[2]).toBeCloseTo(bR[2], 3);
      const axis = { L: V().set(bL[0], bL[1] + 0.03, bL[2]), R: V().set(bR[0], bR[1] + 0.03, bR[2]) };
      for (const f of frames(m)) {
        placeProp(bars, J(f));
        for (const s of ['L', 'R']) {
          const g = gripPoint(f, s, V());
          // Palm on top of the bar: the grip point is on the bar axis (the bar runs along z; only x and y count).
          expect(Math.hypot(g.x - axis[s].x, g.y - axis[s].y), `${id} ${s} grip on the bar axis (m)`).toBeLessThan(0.015);
          expect(Math.abs(g.z - axis[s].z)).toBeLessThan(0.2);
          // The top of the bar (radius 2.15 cm) is at most 3 cm below the middle of the palm.
          const top = axis[s].y + 0.0215;
          const pm = palmMid(f, s);
          expect(pm.y - top, `${id} ${s} palm over the bar top (m)`).toBeGreaterThan(-0.005);
          expect(Math.hypot(pm.x - axis[s].x, pm.y - top), `${id} ${s} palm near the bar top (m)`).toBeLessThan(0.06);
          expect(palmNormal(f, s, V()).y, `${id} ${s} palm faces down onto the bar`).toBeLessThan(-0.6);
          expect(Math.abs(thumbAxis(f, s, V()).z), `${id} ${s} bar runs across the palm (thumb forward)`).toBeGreaterThan(0.75);
          // The equipment bar is at the same place as the skeleton bar.
          const pb = bars.getObjectByName(s).position;
          expect(Math.hypot(pb.x - axis[s].x, pb.y - axis[s].y), `${id} ${s} bar prop on the rig`).toBeLessThan(0.015);
        }
      }
      for (const k of m.keys) for (const s of ['L', 'R']) expect(k.joints[`fingers_${s}`][0]).toBeCloseTo(GRIP_CURL, 0);
    });
  }
});

describe('push-up: hands under the shoulders, elbows tucked, palms flat', () => {
  /** Elbow flare from the torso: angle between the upper arm projected on the back plane and the foot direction (90° = T). */
  const flare = (f, s) => {
    const qc = f.quat.chest;
    const head = V().set(0, 1, 0).applyQuaternion(qc), front = V().set(0, 0, 1).applyQuaternion(qc);
    const ua = V().subVectors(f.pos[`forearm_${s}`], f.pos[`upperarm_${s}`]);
    ua.addScaledVector(front, -ua.dot(front));
    return ua.angleTo(head.negate()) * D;
  };
  for (const id of ['push_up', 'close_grip_push_up', 'scapular_push_up']) {
    it(id, () => {
      const m = motionOf(id);
      const F = frames(m);
      const y0 = palmMid(F[0], 'L').y;
      for (const f of F) {
        for (const s of ['L', 'R']) {
          const pm = palmMid(f, s);
          expect(pm.y, `${id} ${s} palm on the floor`).toBeGreaterThan(-0.005);
          expect(pm.y).toBeLessThan(0.05);
          expect(Math.abs(pm.y - y0), `${id} ${s} palm height steady`).toBeLessThan(0.02);
          expect(palmNormal(f, s, V()).y, `${id} ${s} palm flat`).toBeLessThan(-0.9);
          // Fingers forward (towards the head, horizontal).
          const fwd = V().set(0, 1, 0).applyQuaternion(f.quat.chest).setY(0).normalize();
          expect(fingerDir(f, s, V()).dot(fwd), `${id} ${s} fingers point forward`).toBeGreaterThan(0.8);
        }
        // Hand spacing relative to shoulder width.
        const hands = Math.abs(palmMid(f, 'L').x - palmMid(f, 'R').x);
        const shoulders = Math.abs(f.pos.upperarm_L.x - f.pos.upperarm_R.x);
        if (id === 'close_grip_push_up') expect(hands / shoulders, 'close grip').toBeLessThan(1.05);
        else {
          expect(hands / shoulders, `${id} hand spacing / shoulders`).toBeGreaterThan(1.15);
          expect(hands / shoulders).toBeLessThan(1.6);
        }
        // Hands below the shoulders (±12 cm along the torso); below the chest in the narrow grip (±20 cm).
        for (const s of ['L', 'R']) expect(Math.abs(palmMid(f, s).z - f.pos[`upperarm_${s}`].z), `${id} ${s} hand under the shoulder`).toBeLessThan(id === 'close_grip_push_up' ? 0.2 : 0.12);
      }
      if (id === 'scapular_push_up') return;
      const bottom = fk(m.keys[0]), top = fk(m.keys[1]);
      for (const s of ['L', 'R']) {
        const a = flare(bottom, s);
        expect(a, `${id} ${s} elbow flare at the bottom ${a.toFixed(0)}°`).toBeGreaterThan(id === 'close_grip_push_up' ? 5 : 25);
        expect(a).toBeLessThan(id === 'close_grip_push_up' ? 35 : 55);
        expect(measure(m.keys[1])[`elbow_flex_${s}`], `${id} ${s} arms straight at the top`).toBeLessThan(20);
        expect(measure(m.keys[0])[`elbow_flex_${s}`], `${id} ${s} elbows bent at the bottom`).toBeGreaterThan(70);
      }
      expect(top.pos.chest.y - bottom.pos.chest.y, 'chest rises').toBeGreaterThan(0.2);
    });
  }
  // What sets the close-grip push-up apart: at the bottom the elbows are close to the ribs (upper arm ≤ 25° from the torso), clearly narrower than the normal push-up
  // (visual review close_grip_push_up #1: the elbows were as wide as in the normal push-up).
  it('close-grip push-up: elbows tucked at the bottom (≤ 25°), at least 15° tighter than the standard push-up', () => {
    const close = fk(motionOf('close_grip_push_up').keys[0]), std = fk(motionOf('push_up').keys[0]);
    for (const s of ['L', 'R']) {
      const a = flare(close, s), b = flare(std, s);
      expect(a, `${s} close-grip flare ${a.toFixed(0)}°`).toBeLessThanOrEqual(25);
      expect(b - a, `${s} standard ${b.toFixed(0)}° vs close ${a.toFixed(0)}°`).toBeGreaterThanOrEqual(15);
    }
  });
});

describe('lateral and front raises', () => {
  const side = (s) => (s === 'L' ? 1 : -1);
  /** Thumb direction of the hand (local +x in the left hand, -x in the right). */
  const thumb = (f, s) => thumbAxis(f, s, V()).multiplyScalar(side(s));

  it('dumbbell lateral raise: palms down and handle pointing forward at the top, palms to the thighs at the bottom', () => {
    const m = motionOf('dumbbell_lateral_raise');
    const bottom = fk(m.keys[0]), top = fk(m.keys[1]);
    for (const s of ['L', 'R']) {
      const arm = V().subVectors(top.pos[`hand_${s}`], top.pos[`upperarm_${s}`]).normalize();
      expect(arm.x * side(s), `${s} arm out to the side`).toBeGreaterThan(0.85);
      expect(Math.abs(arm.y), `${s} arm about level`).toBeLessThan(0.35);
      expect(palmNormal(top, s, V()).y, `${s} palm faces the floor at the top`).toBeLessThan(-0.8);
      expect(Math.abs(thumbAxis(top, s, V()).z), `${s} handle along the body's forward axis`).toBeGreaterThan(0.8);
      expect(palmNormal(bottom, s, V()).x * -side(s), `${s} palm faces the thigh at the bottom`).toBeGreaterThan(0.7);
    }
  });

  it('dumbbell front raise: palms face the floor at the top, handles across', () => {
    const m = motionOf('dumbbell_front_raise');
    const bottom = fk(m.keys[0]), top = fk(m.keys[1]);
    for (const s of ['L', 'R']) {
      const arm = V().subVectors(top.pos[`hand_${s}`], top.pos[`upperarm_${s}`]).normalize();
      expect(arm.z, `${s} arm forward`).toBeGreaterThan(0.85);
      expect(palmNormal(top, s, V()).y, `${s} palm faces the floor at the top`).toBeLessThan(-0.8);
      expect(Math.abs(thumbAxis(top, s, V()).x), `${s} handle side to side at the top`).toBeGreaterThan(0.8);
      expect(palmNormal(bottom, s, V()).z, `${s} palm faces the thigh at the bottom`).toBeLessThan(-0.7);
      expect(Math.abs(thumbAxis(bottom, s, V()).x), `${s} handle across at the bottom`).toBeGreaterThan(0.8);
    }
  });

  it('full can raise: arms in the scapular plane, level, thumbs up, no forearm twist', () => {
    const m = motionOf('full_can_raise');
    const top = fk(m.keys[1]);
    for (const s of ['L', 'R']) {
      const arm = V().subVectors(top.pos[`hand_${s}`], top.pos[`upperarm_${s}`]).normalize();
      const fwd = Math.atan2(arm.z, arm.x * side(s)) * D;
      expect(fwd, `${s} arm ${fwd.toFixed(0)}° forward of the frontal plane`).toBeGreaterThan(25);
      expect(fwd).toBeLessThan(45);
      expect(Math.abs(Math.asin(arm.y) * D), `${s} arm about shoulder height`).toBeLessThan(15);
      expect(thumb(top, s).y, `${s} thumb up`).toBeGreaterThan(0.8);
      expect(measure(m.keys[1])[`elbow_flex_${s}`], `${s} elbow straight`).toBeLessThan(15);
    }
  });

  it('cable lateral raise: cable clears both legs, resting hand still, working palm down at the top', () => {
    const m = motionOf('cable_lateral_raise');
    const spec = m.props.find((p) => p.type === 'cable');
    const work = spec.attach.slice(-1), rest = work === 'L' ? 'R' : 'L';
    const anchor = V().fromArray(spec.anchor);
    // The pulley is beside the foot of the non-working side, in front of the legs.
    expect(Math.sign(anchor.x), 'pulley on the non-working side').toBe(side(rest));
    const F = frames(m);
    const rest0 = F[0].pos[`hand_${rest}`];
    for (const f of F) {
      const g = gripPoint(f, work, V());
      for (const s of ['L', 'R']) {
        expect(segSegDist(g, anchor, f.pos[`thigh_${s}`], f.pos[`shin_${s}`]), `cable to ${s} thigh (m)`).toBeGreaterThan(0.06);
        expect(segSegDist(g, anchor, f.pos[`shin_${s}`], f.pos[`foot_${s}`]), `cable to ${s} shin (m)`).toBeGreaterThan(0.06);
      }
      expect(f.pos[`hand_${rest}`].distanceTo(rest0), 'resting hand stays put').toBeLessThan(0.01);
    }
    const top = fk(m.keys[1]);
    const arm = V().subVectors(top.pos[`hand_${work}`], top.pos[`upperarm_${work}`]).normalize();
    expect(arm.x * side(work), 'working arm out to the side').toBeGreaterThan(0.8);
    expect(Math.abs(arm.y)).toBeLessThan(0.35);
    expect(palmNormal(top, work, V()).y, 'working palm faces down at the top').toBeLessThan(-0.7);
  });
});

describe('incline prone Y-raise: chest-supported on an incline bench', () => {
  const m = motionOf('incline_prone_y_raise');
  const F = frames(m);
  const benchSpec = m.props.find((p) => p.type === 'pad' || p.type === 'bench');
  const thumb = (f, s) => thumbAxis(f, s, V()).multiplyScalar(s === 'L' ? 1 : -1);

  it('feet stay on the floor, hips and knees slightly bent', () => {
    for (const f of F) for (const s of ['L', 'R']) {
      expect(Math.abs(f.pos[`foot_${s}`].y - 0.057), `${s} foot on the floor`).toBeLessThan(0.03);
    }
    const a = measure(m.keys[0]);
    for (const s of ['L', 'R']) {
      expect(a[`knee_flex_${s}`], `${s} knee slightly bent`).toBeGreaterThan(5);
      expect(a[`knee_flex_${s}`]).toBeLessThan(60);
    }
  });

  it('the torso lies on the inclined pad, which stands on the floor with a seat', () => {
    const obj = createProp(benchSpec);
    for (const f of [F[0], F[N / 2]]) {
      placeProp(obj, J(f));
      obj.updateMatrixWorld(true);
      const top = obj.getObjectByName('pad');
      const along = V().set(0, 0, 1).applyQuaternion(top.quaternion);
      const tilt = Math.abs(Math.asin(along.y) * D);
      expect(tilt, 'pad inclined 30–60° from the floor').toBeGreaterThan(25);
      expect(tilt).toBeLessThan(60);
      const n = V().set(0, 1, 0).applyQuaternion(top.quaternion);
      const surface = top.position.clone().addScaledVector(n, 0.03);
      const gap = V().subVectors(f.pos.chest, surface).dot(n);
      // The pad rests on the front of the chest (props.js padShift): the front of the chest is ~16–17 cm from the joint (hull, collision scan).
      expect(gap, 'chest joint above the pad surface (m)').toBeGreaterThan(0.06);
      expect(gap).toBeLessThan(0.18);
      expect(obj.getObjectByName('seat'), 'bench has a seat').toBeTruthy();
      const post = obj.getObjectByName('post');
      expect(post.position.y).toBeLessThan(0.05);
    }
  });

  it('arms hang toward the floor, then rise into a Y with thumbs up', () => {
    const bottom = fk(m.keys[0]), top = fk(m.keys[1]);
    for (const s of ['L', 'R']) {
      const down = V().subVectors(bottom.pos[`hand_${s}`], bottom.pos[`upperarm_${s}`]).normalize();
      expect(down.y, `${s} arm hangs down`).toBeLessThan(-0.85);
      const head = V().subVectors(top.pos.head, top.pos.chest).normalize();
      const arm = V().subVectors(top.pos[`hand_${s}`], top.pos[`upperarm_${s}`]).normalize();
      const ang = arm.angleTo(head) * D;
      expect(ang, `${s} Y angle from the head line ${ang.toFixed(0)}°`).toBeGreaterThan(18);
      expect(ang).toBeLessThan(45);
      // Thumb up: towards the back of the chest (away from the pad, to the ceiling).
      const back = V().set(0, 0, -1).applyQuaternion(top.quat.chest);
      expect(thumb(top, s).dot(back), `${s} thumb up (away from the pad)`).toBeGreaterThan(0.5);
    }
  });
});
