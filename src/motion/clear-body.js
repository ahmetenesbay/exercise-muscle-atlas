// Arms and hand-held loads do not pass through the body. Patterns build the arms from palm targets and poles and do not know the thickness of the
// load in the hand (dumbbell, kettlebell, plate): a hanging dumbbell was 8–12 cm inside the pelvis / thigh (sumo squat, front raise, single-arm row), in side bend
// the forearm 6.6 cm inside the chest, at the start of the lateral raise the fingers 3.9 cm inside the thigh (collision scan 2026-12-18).
// Here, on every key and dense sample, an embedded arm is rotated about the shoulder, outward from the body surface, by the smallest
// angle (elbow and wrist angles unchanged); hand, forearm and load only touch the torso / thigh hull (envelope.js).
// Rule test: body-clearance.test.js.
import * as THREE from 'three';
import { fk } from './fk.js';
import { samplePose, euler } from './pose.js';
import { handPoints } from './hulls.js';
import { envelopeWorst } from './envelope.js';
import { gripPoint, thumbAxis, dumbbellRadius, pinchedPlate, PINCH_PLATE } from './hands.js';
import { IDLE_HANDS } from './equipment.js';

/** Accepted penetration (m): the hull takes the outermost vertex so it measures ~0.5 cm deeper; skin contact ~1 cm. The scanner's threshold is 2 cm. */
export const BODY_SINK = 0.012;
/** A corrected arm penetrates this much (m) less (so it does not flicker at the limit). */
const MARGIN = 0.003;
const OBSTACLES = ['pelvis', 'spine', 'chest', 'thigh_L', 'thigh_R'];
/** Loads held in the hand that rotate with the arm (rigid bars, cables and machines are placed by their own rules). */
const LOADS = new Set(['dumbbell', 'kettlebell', 'plate']);
/** Thickness around the forearm axis (m; ~2.5 cm at the wrist, ~4 cm at the elbow). */
const FOREARM_R = [0.04, 0.025];
const DENSE = 24;
/** Margin added to the hand hull points (m): hand contact 0.8 cm shallower. The scanner also measures the reverse direction (thigh skin in the finger hull):
 *  with 1.2 cm hand contact, under a palm on the knee the thigh was 3.3 cm inside the finger hull (seated calf, 2026-12-19); 2.0 at 0.6 cm. */
const HAND_PAD = 0.008;
const Y = new THREE.Vector3(0, 1, 0);

/** Outer surface of the dumbbell heads (rings about the handle axis; handle in the palm). */
function dumbbellPts(c, ax, R, out) {
  const u = new THREE.Vector3(1, 0, 0);
  if (Math.abs(u.dot(ax)) > 0.9) u.set(0, 0, 1);
  u.addScaledVector(ax, -u.dot(ax)).normalize();
  const v = new THREE.Vector3().crossVectors(ax, u);
  for (const a of [-0.15, -0.115, -0.08, 0.08, 0.115, 0.15]) {
    for (let k = 0; k < 12; k++) {
      const t = (k / 12) * Math.PI * 2;
      out.push({ p: c.clone().addScaledVector(ax, a).addScaledVector(u, R * Math.cos(t)).addScaledVector(v, R * Math.sin(t)) });
    }
  }
}
/** Surface points of the load in the hand (same place as the props.js placement). */
function loadPts(F, spec, out) {
  const g = (s) => gripPoint(F, s, new THREE.Vector3());
  if (spec.type === 'dumbbell') {
    const R = dumbbellRadius(spec.kg);
    if (spec.attach === 'hands') dumbbellPts(g('L').add(g('R')).multiplyScalar(0.5), Y.clone(), R, out); // vertical in both hands
    else { const s = spec.attach.slice(-1); dumbbellPts(g(s), thumbAxis(F, s, new THREE.Vector3()).normalize(), R, out); }
  } else if (spec.type === 'kettlebell' && spec.attach !== 'hands') {
    // Bell: sphere of 10 cm radius, 19 cm below the handle (props.js kettlebell); handle in the palm, bell hangs down.
    const s = spec.attach.slice(-1), x = thumbAxis(F, s, new THREE.Vector3()).normalize();
    const up = Y.clone().addScaledVector(x, -x.y).normalize(), c = g(s).addScaledVector(up, -0.19);
    for (let i = 0; i < 26; i++) {
      const z = 1 - (2 * i + 1) / 26, r = Math.sqrt(1 - z * z), t = i * 2.39996;
      out.push({ p: c.clone().add(new THREE.Vector3(r * Math.cos(t), z, r * Math.sin(t)).multiplyScalar(0.1)) });
    }
  } else if (spec.type === 'plate' && spec.attach !== 'hands') {
    const s = spec.attach.slice(-1), c = new THREE.Vector3(), q = new THREE.Quaternion();
    pinchedPlate(F.pos[`hand_${s}`], F.quat[`hand_${s}`], c, q);
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(q), u = new THREE.Vector3(1, 0, 0).applyQuaternion(q), v = new THREE.Vector3().crossVectors(n, u);
    for (let k = 0; k < 16; k++) {
      const t = (k / 16) * Math.PI * 2;
      for (const h of [-0.5, 0.5]) out.push({ p: c.clone().addScaledVector(u, PINCH_PLATE.r * Math.cos(t)).addScaledVector(v, PINCH_PLATE.r * Math.sin(t)).addScaledVector(n, h * PINCH_PLATE.t) });
    }
  }
  return out;
}
/** Points of the arm (hand hull + forearm axis) and of the load. */
function armPts(F, sides, loads, pad = HAND_PAD) {
  const out = [];
  for (const s of sides) {
    for (const p of handPoints(F, s)) out.push({ p, r: pad });
    const el = F.pos[`forearm_${s}`], wr = F.pos[`hand_${s}`];
    for (let k = 1; k <= 9; k++) { const t = k / 10; out.push({ p: el.clone().lerp(wr, t), r: FOREARM_R[0] + (FOREARM_R[1] - FOREARM_R[0]) * t }); }
  }
  for (const spec of loads) loadPts(F, spec, out);
  return out;
}
/** Rotates the arm at the shoulder by θ (radians) about world axis `axis`; elbow and hand angles unchanged. */
function turnArm(pose, F, s, axis, th) {
  const up = new THREE.Quaternion().setFromAxisAngle(axis, th).multiply(F.quat[`upperarm_${s}`]);
  return { ...pose, joints: { ...pose.joints, [`upperarm_${s}`]: euler(F.quat[`clavicle_${s}`].clone().invert().multiply(up)) } };
}
/**
 * Rotation axis (world) that takes the arm outward, in the chest frame: 'flex' hand forward (shoulder flexion), 'abd' hand sideways (abduction). The axis
 * kind is the same for the whole movement: an arm rotating about different axes from sample to sample jumped in in-between poses (interpolated joint angles).
 */
function axisOf(F, s, kind) {
  const sg = s === 'L' ? 1 : -1;
  return kind === 'flex' ? new THREE.Vector3(-1, 0, 0).applyQuaternion(F.quat.chest) : new THREE.Vector3(0, 0, sg).applyQuaternion(F.quat.chest);
}
const D2R = Math.PI / 180, MAX_TURN = 45;
const ARM_JOINTS = ['clavicle', 'upperarm', 'forearm', 'hand'];
const sameAngles = (a = [0, 0, 0], b = [0, 0, 0]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
const depthOf = (p, sides, loads, pad) => { const F = fk(p); return envelopeWorst(F, armPts(F, sides, loads, pad), OBSTACLES).d; };
/** Rotates the arms of the group by θ (degrees) about the same kind of axis. */
function turned(pose, sides, kind, th) {
  const F = fk(pose);
  let p = pose;
  for (const s of sides) p = turnArm(p, F, s, axisOf(F, s, kind), th * D2R);
  return p;
}
/** Smallest angle (degrees) that brings penetration down to BODY_SINK − MARGIN; null if none. */
function needed(pose, sides, loads, kind, pad) {
  const goal = BODY_SINK - MARGIN;
  if (depthOf(pose, sides, loads, pad) <= goal) return 0;
  let lo = 0, hi = null;
  for (let a = 3; a <= MAX_TURN; a += 3) { if (depthOf(turned(pose, sides, kind, a), sides, loads, pad) <= goal) { hi = a; break; } lo = a; }
  if (hi === null) return null;
  for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; if (depthOf(turned(pose, sides, kind, m), sides, loads, pad) <= goal) hi = m; else lo = m; }
  return hi;
}

/**
 * Arms the rule applies to: empty-handed or holding a dumbbell / kettlebell / plate. An arm holding a bar, cable, band or machine is placed with the equipment;
 * a hand on the floor (push-up, plank, quadruped) stays put.
 */
function freeArms(motion) {
  const free = { L: true, R: true };
  if (motion.plantHands) return { L: false, R: false };
  // motion.braced: elbow / forearm resting on the thigh (concentration curl): the contact is part of the pattern.
  for (const s of motion.braced ?? []) free[s] = false;
  for (const p of motion.props ?? []) {
    // A tower / band post (station) does not bind the arm: the arm holding the cable is marked by the cable (attach). The tower used to take all arms out of
    // the rule: in seated band exercises hands resting on the thigh were 2–3 cm inside it, in landmine the free hand 4 cm inside the hip.
    // On a leg machine with idle hands (seated calf, tibialis; if no side handles) the palms rest on the knees: the arm enters the rule
    // (all machines used to be outside; when the knee rose the fingers were 6.6 cm inside the thigh, collision scan 2026-12-19).
    // On the GHD the hands do not hold the machine (arms crossed on the chest).
    if (p.type === 'machine' && (IDLE_HANDS.has(p.kind) || p.kind === 'ghd') && !p.sideHandles) continue;
    if (p.type === 'machine' || p.type === 'rig') return { L: false, R: false };
    if (p.type === 'station') continue;
    if (LOADS.has(p.type)) continue;
    if (p.attach === 'hands') free.L = free.R = false;
    else if (p.attach === 'hand_L' || p.attach === 'hand_R') free[p.attach.slice(-1)] = false;
  }
  for (const k of motion.keys) { const F = fk(k); for (const s of ['L', 'R']) if (F.pos[`hand_${s}`].y < 0.15) free[s] = false; }
  return free;
}

/** @param {import('./patterns.js').Motion} motion */
export function clearBody(motion) {
  const free = freeArms(motion);
  // No hand margin with arms crossed on the chest: the hands rest on the chest, the margin pushed the forearms into each other (body-clearance.test.js).
  const pad = motion.crossedArms ? 0 : HAND_PAD;
  const loads = (motion.props ?? []).filter((p) => LOADS.has(p.type));
  const groups = [];
  const both = loads.filter((p) => p.attach === 'hands');
  if (both.length) { if (free.L && free.R) groups.push({ sides: ['L', 'R'], loads: both }); }
  else for (const s of ['L', 'R']) if (free[s]) groups.push({ sides: [s], loads: loads.filter((p) => p.attach === `hand_${s}`) });
  if (!groups.length) return motion;
  const samples = motion.keys.dense ?? Array.from({ length: DENSE }, (_, i) => samplePose(motion.keys, i / DENSE));
  const bad = (p) => groups.some(({ sides, loads: l }) => { const F = fk(p); return envelopeWorst(F, armPts(F, sides, l, pad), OBSTACLES).d > BODY_SINK; });
  if (!motion.keys.some(bad) && !samples.some(bad)) return motion;
  let keys = motion.keys.slice(), dense = samples.slice();
  for (const { sides, loads: l } of groups) {
    // Axis kind: the one that gets all embedded samples out with the smallest angle (two-handed load: forward only, opening sideways separates the hand from the load).
    const all = [...keys, ...dense];
    let best = null;
    for (const kind of sides.length > 1 ? ['flex'] : ['abd', 'flex']) {
      const need = all.map((p) => needed(p, sides, l, kind, pad));
      const fails = need.filter((x) => x === null).length, worst = Math.max(...need.map((x) => x ?? MAX_TURN));
      if (!best || fails < best.fails || (fails === best.fails && worst < best.worst)) best = { kind, fails, worst, need };
    }
    // A resting arm (same joint angles in all keys) does not move during the movement: it is rotated once by the largest angle needed and those angles are written to every
    // pose (rotating per sample moved the arm as the torso turned: free arm in single-arm cable row).
    // A hand on the knee moves with the thigh as it rises and falls: if the arm sinks into the thigh it does not count as resting (rotated per sample; seated calf).
    const onThigh = all.some((p) => { const F = fk(p); return /^thigh_/.test(envelopeWorst(F, armPts(F, sides, l, pad), OBSTACLES).bone ?? ''); });
    // In a single-arm exercise (motion.work.arms) the free arm never moves (motion.test.js).
    const still = (motion.work?.arms || !onThigh) && sides.length === 1 && !l.length && ARM_JOINTS.every((j) => keys.every((k) => sameAngles(k.joints[`${j}_${sides[0]}`], keys[0].joints[`${j}_${sides[0]}`])));
    if (still) {
      const th = Math.max(...best.need.map((x) => x ?? MAX_TURN));
      const j = `upperarm_${sides[0]}`, a = turned(keys[0], sides, best.kind, th).joints[j];
      const set = (p) => ({ ...p, joints: { ...p.joints, [j]: a } });
      keys = keys.map(set);
      dense = dense.map(set);
      continue;
    }
    const fix = (p, k) => { const th = best.need[k] ?? MAX_TURN; return th ? turned(p, sides, best.kind, th) : p; };
    keys = keys.map((p, k) => fix(p, k));
    dense = dense.map((p, k) => fix(p, keys.length + k));
  }
  keys.dense = dense;
  return { ...motion, keys };
}
