// Leg and hip patterns. Keys are [stretched, contracted]: first half lifts, second half lowers.
import * as THREE from 'three';
import { fk, unplant } from '../fk.js';
import { euler, quat, samplePose } from '../pose.js';
import {
  buildPose, place, dir, legDir, legs, leg, straightLeg, bothArms, pair, W, reach, ARMS, BACK_BAR, lift, hold, CAM, solve, ANKLE_Y, SIDE_Y,
  stand, hinge as hingePose, seated, supineFloor, sideLying, KNEES_UP, flatSoles, bell, onKnees, NORDIC_PAD,
  restOn, CROSSED_ARMS, footOn,
} from '../kit.js';
import { LEG_PRESS_RAIL, HACK, CALF_STEP, TIB_HEEL_Y } from '../machine-geom.js';
import { FOOT_HULL, hullLow, hullPoints } from '../hulls.js';
import { CRATE_RUBBER } from '../props.js';

const D2R = Math.PI / 180;

const SEAT = { type: 'bench', attach: 'seat' };
/** Free hands on seated machines: beside the hips, on the side handles of the seat (arms down, slightly bent). */
const SEAT_GRIP = reach([0.27, -0.32, 0.06], [1, 0, -0.6]);
const dumbbells = () => [{ type: 'dumbbell', attach: 'hand_L' }, { type: 'dumbbell', attach: 'hand_R' }];
/** Dumbbells carried at the sides in neutral grip: palms face the torso, handle points forward. */
const NEUTRAL = [[-1, 0, 0]];
/** Fixed box placed relative to the ankle (under the foot; width, depth). */
function boxUnder(pose, joint, w = 0.45, d = 0.42) {
  const a = fk(pose).pos[joint];
  return { type: 'box', variant: 'bench', attach: 'fixed', pos: [a.x, 0, a.z + 0.05], size: [w, Math.max(0.05, a.y - 0.06), d] };
}
/** Leg directions (soles in the foot's own pose: lying / seated poses). */
const freeLeg = (thighFwd, shinFwd, side, out = 6, foot = [5, 0, 0]) =>
  ({ thigh: dir(thighFwd, out, side), shin: dir(shinFwd, out * 0.4, side), footLocal: foot });
const freeLegs = (t, s, out, foot) => ({ L: freeLeg(t, s, 'L', out, foot), R: freeLeg(t, s, 'R', out, foot) });

/**
 * Solves the right leg so the ankle stays at `goal` (two-bone IK in the sagittal plane, knee forward/down).
 * The hip position must not depend on the leg (e.g. a pose placed relative to the other foot). Corrected a few times with fk.
 * @returns {[number, number]} [thigh, shin] forward angles (degrees)
 */
function rearLegTo(probe, poseOf, goal) {
  const hip = fk(probe).pos.thigh_R;
  const LT = 0.4386, LS = 0.368;
  let aim = { y: goal.y, z: goal.z }, t = 0, s = 0;
  for (let k = 0; k < 4; k++) {
    const dy = aim.y - hip.y, dz = aim.z - hip.z;
    const D = Math.min(Math.hypot(dy, dz), LT + LS - 1e-4);
    const phi = Math.atan2(dz, -dy);
    const a = Math.acos(Math.max(-1, Math.min(1, (LT * LT + D * D - LS * LS) / (2 * LT * D))));
    t = phi + a;
    const kz = hip.z + LT * Math.sin(t), ky = hip.y - LT * Math.cos(t);
    s = Math.atan2(aim.z - kz, -(aim.y - ky));
    t *= 180 / Math.PI; s *= 180 / Math.PI;
    const got = fk(poseOf(t, s)).pos.foot_R;
    aim = { y: aim.y + goal.y - got.y, z: aim.z + goal.z - got.z };
  }
  return [t, s];
}

/**
 * Thigh / shin angles that bring the left ankle to target (y, z) (numerical Newton with fk): poseOf(t, s) builds the pose from the two angles.
 * @param {(t: number, s: number) => any} poseOf @param {[number, number]} start @returns {[number, number]}
 */
function legTo(poseOf, start, y, z) {
  return solve2((t, s) => { const p = fk(poseOf(t, s)).pos.foot_L; return [p.y, p.z]; }, start, [y, z]);
}

/** (t, s) that brings the measure f(t, s) → [y, z] to the target (numerical Newton, angles in degrees). */
function solve2(f, start, [y, z]) {
  let [t, s] = start;
  for (let k = 0; k < 14; k++) {
    const p = f(t, s), ey = y - p[0], ez = z - p[1];
    if (Math.hypot(ey, ez) < 2e-4) break;
    const h = 0.5, pt = f(t + h, s), ps = f(t, s + h);
    const a = (pt[0] - p[0]) / h, b = (ps[0] - p[0]) / h, c = (pt[1] - p[1]) / h, d = (ps[1] - p[1]) / h, det = a * d - b * c;
    t += (d * ey - b * ez) / det;
    s += (-c * ey + a * ez) / det;
  }
  return [t, s];
}

/**
 * Path keys: forward (k0 … kN) and back (kN-1 … k1) play as one smooth transition (pose.js samplePose glide); in-between keys only
 * correct the joint-space path, the motion does not stop on them.
 */
function glide(up) {
  return [...up, ...up.slice(1, -1).reverse()].map((k) => ({ ...k, glide: true }));
}

/** Front sole (metatarsal heads and toes) and heel of the foot: outer hull points (foot local z forward from the ankle, m). */
const FORE_SOLE = FOOT_HULL.filter((p) => p[2] >= CALF_STEP.edge), HEEL_SOLE = FOOT_HULL.filter((p) => p[2] <= -0.03);
/** Lowest of the `pts` points of both feet (world). */
function footLowest(F, pts) {
  let best = null;
  for (const s of ['L', 'R']) for (const p of pts) {
    // The hull is the left foot's; x is mirrored on the right (hulls.js hullLow).
    const q = s === 'R' ? [-p[0], p[1], p[2]] : p;
    const w = new THREE.Vector3(...q).applyQuaternion(F.quat[`foot_${s}`]).add(F.pos[`foot_${s}`]);
    if (!best || w.y < best.y) { best = w; best.s = s; best.p = q; }
  }
  return best;
}
/**
 * Shifts the pose: the lowest point of the foot's `pts` end goes to y, point `pin` ({ s: side, p: foot-local point }) to z: the foot rotates
 * about that end. Front sole in calf raise, heel in tibialis. The foot is rigid (no toe bones): as it rotates the support point rolls on the sole
 * (ball of foot → toe tip); z is held by the support point at the top, otherwise the ankle slid back and forth on every key. Previously foot
 * planting put the lowest point on the floor and the root was raised by a fixed amount: at the top the whole foot was 6–7 cm in the air (review
 * standing_calf_raise #1). Rule test: calf-pivot.test.js.
 */
function pivotOn(pose, pts, y, pin, z) {
  const p = unplant(pose), F = fk(p), w = footLowest(F, pts), r = p.root.pos;
  const pz = new THREE.Vector3(...pin.p).applyQuaternion(F.quat[`foot_${pin.s}`]).add(F.pos[`foot_${pin.s}`]).z;
  return { ...p, root: { ...p.root, pos: [r[0], r[1] + y - w.y, r[2] + z - pz] } };
}

/** Local rotation that gives the foot the world orientation `world` (relative to the shin). */
function footTo(pose, world) {
  const F = fk(pose), joints = { ...pose.joints };
  for (const s of ['L', 'R']) joints[`foot_${s}`] = euler(F.quat[`shin_${s}`].clone().invert().multiply(world[s]));
  return { ...pose, joints };
}

/**
 * Hack squat on the machine (machine-geom.js HACK): torso rests on the back pad, 45° back from vertical and at the same angle through the rep; pelvis
 * travels down along the sled (down-forward), feet fixed on the 8° inclined platform in front, knees come forward. At the top the legs are ~15° bent, ankle
 * 35° in front of the hip; at the bottom knee ~105° bent. It used to be a free squat pose (torso leaning forward, hips going back), the sled was
 * derived from it and rose toward the front of the person (review machine comparison B M1–M2).
 */
/** Hip-to-ankle distance at the top of the hack squat (m; leg length 0.807): knee ~20° bent. */
const HACK_TOP = 0.79;
/** Lateral walk: leg abduction (°) in the narrow (hip width, band taut) and wide stance, lift of the stepping thigh (°). */
const LATERAL_WALK = { NARROW: 7, WIDE: 18, LIFT: 14 };

export function hackSquat() {
  const R = new THREE.Vector3(...HACK.rail), down = R.clone().negate();
  const arms = bothArms(ARMS.padGrip);
  const P0 = new THREE.Vector3(0, HACK.plateY + ANKLE_Y + HACK_TOP * Math.cos(35 * D2R), 0);
  const ankle = { y: HACK.plateY + ANKLE_Y, z: HACK_TOP * Math.sin(35 * D2R) };
  // Foot: toes 8° up (platform), turned 8° out.
  const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -HACK.plate * D2R);
  const yaw = (s) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (s === 'L' ? 8 : -8) * D2R);
  const footWorld = { L: tilt.clone().multiply(yaw('L')), R: tilt.clone().multiply(yaw('R')) };
  const mk = (u, t, s) => {
    const p = P0.clone().addScaledVector(down, u);
    const pose = place(buildPose({
      root: { rot: [-HACK.lean, 0, 0] }, axial: { neck: [24, 0, 0], head: [8, 0, 0] }, arms, plant: null,
      legs: { L: { thigh: legDir(t, 5, 'L'), shin: legDir(s, 0, 'L'), footLocal: [0, 0, 0] }, R: { thigh: legDir(t, 5, 'R'), shin: legDir(s, 0, 'R'), footLocal: [0, 0, 0] } },
    }), { at: ['pelvis'], y: p.y, z: p.z });
    return footTo(pose, footWorld);
  };
  // Descent along the sled: from top (u = 0) to bottom (u = TRAVEL); on each key the leg angles keep the ankle at its place on the platform.
  const STEPS = 4, TRAVEL = HACK.travel;
  const keys = [];
  let ts = [41, 26]; // forward angles in the world: thigh ahead of shin (knee bent forward)
  for (let i = 0; i <= STEPS; i++) {
    const u = (TRAVEL * i) / STEPS;
    ts = legTo((t, s) => mk(u, t, s), ts, ankle.y, ankle.z);
    keys.push(mk(u, ...ts));
  }
  return {
    keys: glide(keys),
    // Moderate on the way down, highest in the first half of the ascent, low at the top (same as squat).
    effort: (p) => Math.max(0.15 + 0.3 * Math.sin(Math.PI * p), 0.15 + 0.85 * bell(p, 0.56, 0.15)),
    camera: { azimuth: 70, elevation: 8, distance: 3.6, height: 0.8 },
    props: [],
  };
}

/** Seated with knees apart: thigh horizontal forward, abduction `o` degrees (legDir: opens even with the thigh horizontal), shin vertical. */
function seatedSpread(o) {
  const lg = (side) => ({ thigh: legDir(88, o, side), shin: dir(2, o * 0.3, side), footLocal: [0, 0, 0] });
  return place(buildPose({ arms: bothArms(SEAT_GRIP), legs: { L: lg('L'), R: lg('R') } }), { at: ['pelvis'], y: 0.55, z: 0 });
}

export const LEGS = {
  hinge(params = {}, id = '') {
    const load = params.load ?? 'barbell';
    if (params.unilateral) {
      // Single-leg RDL: stands on the left leg, right leg back in line with the torso; dumbbell in the right hand.
      const arms = pair(ARMS.rest, W([0.08, -1, 0.04], [0.05, -1, 0.04]));
      const top = buildPose({ axial: { pelvis: [6, 0, 0] }, legs: { L: leg(6, -2, 'L'), R: leg(-6, -8, 'R', { footLocal: [10, 0, 0] }) }, arms });
      const bottom = buildPose({
        axial: { pelvis: [72, 0, 0], spine: [4, 0, 0], neck: [-12, 0, 0] },
        legs: { L: leg(18, -8, 'L'), R: { ...straightLeg(dir(-74, 4, 'R')), footLocal: [20, 0, 0] } },
        arms,
      });
      const plant = (p) => place(p, { at: ['foot_L'], y: 0.057, z: -0.047 });
      // The free left arm hangs loose, palm to the thigh (neutral; the dumbbell hand also has a neutral grip: hands.js).
      // Working: the standing left leg (dumbbell in the opposite hand, right: arm muscles on the right).
      return { keys: [plant(bottom), plant(top)], effort: lift(0.08), camera: CAM.side, props: [{ type: 'dumbbell', attach: 'hand_R' }], hands: { L: { palm: [-1, 0, 0] } }, work: { legs: 'L' } };
    }
    const sumo = params.stance === 'sumo';
    const stance = sumo ? 'sumo' : 'shoulder';
    const goodMorning = id === 'good_morning';
    const romanian = id.includes('romanian');
    // At lockout the bar rests against the front of the thighs (does not go into them).
    // Good morning: bar on the back, grip wider than the shoulders, elbows down-back (before, the squat's narrow grip on the inclined torso
    // made the hands look pulled toward the neck).
    const arms = goodMorning ? bothArms(ARMS.backRackWide) : bothArms(W(sumo ? [0.02, -1, 0.1] : [0.1, -1, 0.1], sumo ? [0, -1, 0.09] : [0.07, -1, 0.1]));
    const joints = {}; // the hand pose for a back bar is in hands.js onBackBar
    const top = stand({ legs: legs(0, 0, stance), arms, joints });
    const head = { neck: [-22, 0, 0], head: [-12, 0, 0] };
    const bottom = goodMorning || romanian
      ? buildPose({ legs: legs(romanian ? 34 : 16, romanian ? -4 : -8, stance), axial: { pelvis: [72, 0, 0], spine: [8, 0, 0], ...head }, arms: romanian ? bothArms(W([0.1, -1, -0.42], [0.07, -1, -0.42])) : arms, joints })
      : params.depth === 'partial'
        // Rack pull: bar below the knee, over mid-foot; shin vertical, hips high, torso ~50° inclined, arms hanging straight. The knees used to be
        // too bent, torso upright, bar ~20 cm ahead of mid-foot and sliding 10 cm back while lifting (review rack_pull #2, #4).
        ? buildPose({ legs: legs(55, -2, stance), axial: { pelvis: [52, 0, 0], spine: [4, 0, 0], ...head }, arms: bothArms(W([0.08, -0.99, 0])) })
        // Pull from the floor: bar over mid-foot, touching the shins; hips above the knees, shoulders slightly ahead of the bar,
        // arms straight and angled slightly back (angles solved with fk: palm at plate-radius height, shin bone touching the bar).
        : buildPose({
          legs: sumo ? legs(73, -10, 'sumo', 4) : legs(73.5, -12, 'shoulder'),
          axial: { pelvis: [sumo ? 52.5 : 54.6, 0, 0], spine: [6, 0, 0], ...head },
          arms: bothArms(sumo ? W([0.03, -0.99, -0.06]) : W([0.08, -0.99, 0])),
        });
    const props = goodMorning ? [{ type: 'barbell', attach: 'back' }]
      : load === 'barbell' ? [{ type: 'barbell', attach: 'hands' }] : dumbbells();
    // Pulling from the floor the bar rises straight up past the front of the knees: the knees extend first (shin vertical, hips high), once the bar passes
    // the knee the hips come forward. With only two keys the joint-space transition pushed the knees ahead of the bar (the bar passed through them).
    if (!goodMorning && !romanian && params.depth !== 'partial' && load === 'barbell') {
      const knees = buildPose({
        legs: sumo ? legs(40, -2, 'sumo', 4) : legs(38, 0, 'shoulder'),
        axial: { pelvis: [sumo ? 40 : 44, 0, 0], spine: [4, 0, 0], ...head },
        arms: bothArms(sumo ? W([0.03, -0.99, -0.03]) : W([0.08, -0.99, 0.02])),
      });
      return { keys: [bottom, knees, top, knees], effort: lift(0.08), camera: CAM.side, props };
    }
    if (params.depth === 'partial' && load === 'barbell' && !goodMorning && !romanian) {
      // At the start the bar rests on two blocks (barbell.blocks: patterns.js barBlocks, from the final hand position). Before there was no support,
      // the bar hung in the air below the knee (review rack_pull #1).
      return { keys: [bottom, top], effort: lift(0.08), camera: CAM.side, props: [{ ...props[0], blocks: true }] };
    }
    return { keys: [bottom, top], effort: lift(0.08), camera: CAM.side, props };
  },

  lunge(params = {}, id = '') {
    if (id === 'sprint') {
      // Running: arms swing opposite to the legs; no foot is fixed, the lowest one touches the floor.
      // Arms bent ~90° at the elbow, swinging from the shoulder in the sagittal plane (no hint: bend direction is sagittal; the old reach targets
      // flipped the elbow direction on the back arm and rotated the upper arm 165°). The legs also pass through a transition pose: between two keys
      // the joint-space transition pushed the foot 6 cm into the floor.
      // Front arm: upper arm ~25° forward, forearm forward and slightly up (hand at chest height, not in front of the face); back arm: upper arm ~35° back, hand beside the hip.
      const fwdArm = { upper: [0.06, -0.9, 0.42], fore: [0.03, 0.3, 0.95] };
      const backArm = { upper: [0.07, -0.82, -0.57], fore: [0.04, -0.45, 0.89] };
      const sideArm = { upper: [0.07, -0.99, 0.05], fore: [0.03, -0.05, 1] };
      const fist = { fingers_L: [-100, 0, 0], fingers_R: [-100, 0, 0] }; // fists
      // Foot lands toed slightly out (~10°).
      const toe = (side, flex) => [flex, side === 'L' ? 4 : -4, 0];
      // The stride moment is peak knee drive: front thigh near horizontal, shin hanging down; back leg pushes off the toes. Torso ~15° forward.
      // The front thigh used to be ~51° from vertical and the torso ~8° forward: it looked like jogging (review sprint #1, #2).
      const stride = (a, b) => buildPose({
        axial: { pelvis: [16, 0, 0], neck: [-12, 0, 0] },
        legs: { [a]: leg(86, -4, a, { footYaw: 10, footLocal: [15, 0, 0] }), [b]: leg(-22, -40, b, { footLocal: toe(b, 35) }) },
        arms: a === 'L' ? pair(backArm, fwdArm) : pair(fwdArm, backArm),
        joints: fist,
      });
      // Transition: support leg vertical, swing leg comes forward with the knee bent.
      const pass = (st, sw) => buildPose({
        axial: { pelvis: [16, 0, 0], neck: [-12, 0, 0] },
        legs: { [st]: leg(8, -4, st, { footYaw: 10 }), [sw]: leg(40, -115, sw, { footLocal: toe(sw, 20) }) },
        arms: pair(sideArm, sideArm),
        joints: fist,
      });
      const ground = (p) => place(p, { at: ['foot_L', 'foot_R'], y: 0.06 });
      // At the stride the body is airborne (flight phase): the pelvis stays slightly above its height in the stance phase; the foot does not
      // sink into the floor. Before, the front foot was seated on the floor and the hips dropped ~28 cm on every step.
      const passL = ground(pass('L', 'R')), passR = ground(pass('R', 'L'));
      const hipY = fk(passL).pos.pelvis.y + 0.02;
      const fly = (p) => { const q = ground(p); const dy = hipY - fk(q).pos.pelvis.y; return dy > 0 ? { ...q, root: { ...q.root, pos: [q.root.pos[0], q.root.pos[1] + dy, q.root.pos[2]] } } : q; };
      return {
        keys: [fly(stride('L', 'R')), passL, fly(stride('R', 'L')), passR], effort: (p) => 0.55 + 0.35 * Math.abs(Math.sin(2 * Math.PI * p)), camera: CAM.side, props: [], treadmill: true,
        hands: { shape: 'fist', palm: [-1, 0, 0] },
      };
    }
    // Lunge: left foot forward and flat, right knee approaches the floor. The body is placed from the front foot and the rear leg is solved to the
    // toes, which stay on the same spot. With plant: 'feet' (lowest foot on the floor) the rear toes carried the body and the front foot
    // hung 13 cm in the air at the bottom (test: foot-slip.test.js).
    const arms = bothArms(ARMS.side);
    const STRIDE = 0.7; // front ankle to rear toes (m)
    const pose = (tilt, front, t, s, heel) => place(buildPose({ axial: { pelvis: [tilt, 0, 0] }, legs: { L: front, R: leg(t, s, 'R', { foot: [heel, 0, 0] }) }, arms }), { at: ['foot_L'], y: ANKLE_Y, z: 0.3 });
    const mk = (tilt, front, heel) => {
      const poseOf = (t, s) => pose(tilt, front, t, s, heel), F = fk(poseOf(0, -60));
      const sole = hullPoints(F, 'foot_R', FOOT_HULL), toe = sole.reduce((a, b) => (b.y < a.y ? b : a)), ankle = F.pos.foot_R;
      const goal = ankle.clone().set(ankle.x, 0.002 + ankle.y - toe.y, 0.3 - STRIDE + ankle.z - toe.z);
      return poseOf(...rearLegTo(poseOf(0, -60), poseOf, goal));
    };
    const top = mk(4, leg(30, 22, 'L'), 45);
    const bottom = mk(6, leg(78, -6, 'L'), 62);
    return { keys: [bottom, top], effort: lift(0.08), camera: CAM.side, props: params.load === 'dumbbell' ? dumbbells() : [], palmDir: NEUTRAL };
  },

  split_squat() {
    // Bulgarian split squat: left foot forward, right foot back on the bench.
    const arms = bothArms(ARMS.side);
    const axial = { pelvis: [10, 0, 0] };
    const plant = (p) => place(p, { at: ['foot_L'], y: 0.057, z: 0.3 });
    const pose = (front, t, s, f = 40) => plant(buildPose({ axial, arms, legs: { L: front, R: leg(t, s, 'R', { footLocal: [f, 0, 0] }) } }));
    // At the bottom the back knee is near the floor; the back foot's position (ankle and toe tip) is taken from here and stays the same through the rep:
    // foot fixed on the bench, and the bench is built under this foot. In-between poses are also written: a joint-space transition between two poses
    // slid the feet (front foot into the floor, back foot into the bench).
    const toe = (F) => F.pos.foot_R.clone().add(F.pos.foot_R.clone().set(0, -0.05, 0.14).applyQuaternion(F.quat.foot_R));
    // Instep on the bench: toe tip points back, slightly below the ankle.
    const lay = (front, t, s2) => solve((f) => { const F = fk(pose(front, t, s2, f)); return toe(F).y - (F.pos.foot_R.y - 0.03); }, 0, 45);
    const bottom = pose(leg(70, -14, 'L'), -10, -165, lay(leg(70, -14, 'L'), -10, -165));
    const B = fk(bottom);
    const toeB = toe(B);
    const STEPS = 4;
    const keys = [bottom];
    for (let i = 1; i <= STEPS; i++) {
      const u = i / STEPS;
      const front = leg(70 + (8 - 70) * u, -14 + (-2 + 14) * u, 'L');
      const [t, sh] = rearLegTo(pose(front, -10, -165), (t, s2) => pose(front, t, s2), B.pos.foot_R);
      const f = solve((f) => toe(fk(pose(front, t, sh, f))).y - toeB.y, 0, 45); // within the ankle limit: the foot rolls a little on the bench if needed
      keys.push(pose(front, t, sh, f));
    }
    const top = keys[STEPS];
    // Loop: bottom → middle → top → middle → bottom (keys equally spaced, top still at mid-phase).
    for (let i = STEPS - 1; i >= 1; i--) keys.push(keys[i]);
    // Bench behind the foot: front edge just behind the ankle (the shin hangs past the front), top under the instep.
    const D = 0.4, a = B.pos.foot_R;
    const bench = { type: 'box', variant: 'bench', attach: 'fixed', pos: [a.x, 0, a.z - 0.03 - D / 2], size: [0.4, Math.min(a.y, toeB.y) - 0.05, D] };
    // Working: the front left leg (measurements are from the front leg).
    return { keys, effort: lift(0.08), camera: CAM.side, props: [...dumbbells(), bench], palmDir: NEUTRAL, work: { legs: 'L' } };
  },

  step_up() {
    // Left foot on the box; right foot leaves the floor, first rises above box height, then lands on the box beside the left foot
    // (a direct transition between two poses took the foot through the box). The right leg is solved to an ankle target on every key.
    const arms = bothArms(ARMS.side);
    const H = 0.3, BOX_Z = 0.36, BOX_D = 0.42;
    // Left foot flat on the box, sole on the box's rubber face (kit.js footOn).
    const plant = (p) => footOn(p, 'L', H + CRATE_RUBBER + 0.002, 0.3);
    const pose = (front, t, s, f = 0) => plant(buildPose({ arms, legs: { L: front, R: leg(t, s, 'R', { footLocal: [f, 0, 0] }) } }));
    const toe = (F) => F.pos.foot_R.clone().add(F.pos.foot_R.clone().set(0, -0.05, 0.14).applyQuaternion(F.quat.foot_R));
    const key = (front, goal, toeDrop) => {
      const probe = pose(front, 0, 0);
      const g = fk(probe).pos.foot_R.clone().set(fk(probe).pos.thigh_R.x, goal[0], goal[1]);
      const [t, sh] = rearLegTo(probe, (t, s2) => pose(front, t, s2), g);
      const f = solve((f) => toe(fk(pose(front, t, sh, f))).y - (g.y - toeDrop), -40, 80);
      return pose(front, t, sh, f);
    };
    const edge = BOX_Z - BOX_D / 2; // face of the box toward the person
    const bottom = key(leg(78, -14, 'L'), [ANKLE_Y, edge - 0.22], 0.05);
    const lift1 = key(leg(40, -5, 'L'), [H + 0.17, edge - 0.2], 0.1);
    const over = key(leg(16, -2, 'L'), [H + 0.15, edge + 0.05], 0.06);
    const top = key(leg(2, 0, 'L'), [ANKLE_Y + H, 0.3], 0.05);
    // Working: the left leg on the box (the right leg only steps).
    // In-between poses also seat the foot on the box face (with interpolated joint angles the sole tilted into the box).
    const coarse = [bottom, lift1, over, top, over, lift1], SUB = 3;
    const keys = Array.from({ length: coarse.length * SUB }, (_, i) => (i % SUB ? plant(samplePose(coarse, i / (coarse.length * SUB))) : coarse[i / SUB]));
    return { keys, effort: lift(0.08), camera: CAM.side, props: [...dumbbells(), { type: 'box', attach: 'fixed', pos: [0.05, 0, BOX_Z], size: [0.5, H, BOX_D] }], palmDir: NEUTRAL, work: { legs: 'L' } };
  },

  hip_thrust() {
    // Upper back on the edge of the bench; hips are thrust from low to high, bar on the hips. Torso angle is solved so the feet touch the floor.
    const mk = (rot, l, arms = bothArms(ARMS.hip)) => place(buildPose({ root: { rot: [rot, 0, 0] }, axial: { neck: [rot < -70 ? 30 : 20, 0, 0] }, legs: l, arms }), { at: ['neck'], y: 0.5, z: -0.3 });
    const feetAt = (l) => (rot) => fk(mk(rot, l)).pos.foot_L.y - ANKLE_Y;
    // Bar in the hip crease, against the front of the pelvis: in every pose the palm is HIP_BAR in front of the hip joint (perpendicular to the torso), converted to the chest frame and given to the arm.
    const HIP_BAR = 0.159;
    const onHips = (rot, l) => {
      const F = fk(mk(rot, l));
      const front = F.pos.pelvis.clone().set(0, 0, 1).applyQuaternion(F.quat.pelvis);
      const palm = F.pos.pelvis.clone().addScaledVector(front, HIP_BAR).sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert());
      return mk(rot, l, bothArms(reach([0.24, palm.y, palm.z], [1, 0, -0.3])));
    };
    // Feet hip width, knees over the feet, toes ~5° out (same as the bridge). It used to be 'wide': thighs 16° apart, toes
    // 25° out; feet 48 cm (3.3x hip width), a "frog" stance (review barbell_hip_thrust #1).
    const lowLegs = legs(112, -20, 'narrow'), highLegs = legs(76, -2, 'narrow');
    const top = onHips(solve(feetAt(highLegs), -100, -80), highLegs);
    // The feet are where they are at the top (shins upright); at the bottom the legs are solved to the same spot. The two poses used to place them
    // 17 cm apart and the feet slid under the lifter (user report 2026-12-24).
    const low = solve(feetAt(lowLegs), -75, -25), ankle = fk(top).pos.foot_L;
    const [t, s] = legTo((t, s) => mk(low, legs(t, s, 'narrow')), [112, -20], ankle.y, ankle.z);
    const bottom = onHips(low, legs(t, s, 'narrow'));
    return {
      keys: [bottom, top], effort: lift(0.45), camera: CAM.lying,
      props: [{ type: 'barbell', attach: 'hands' }, { type: 'box', variant: 'bench', attach: 'fixed', pos: [0, 0, -0.52], size: [1.0, 0.42, 0.42] }],
    };
  },

  glute_bridge() {
    const arms = bothArms(ARMS.floor);
    const plant = (p) => place(p, { at: ['neck'], y: 0.09, z: -0.45 });
    // At the bottom the buttocks are on the mat, not inside it (kit.js restOn).
    const bottom = restOn(plant(buildPose({ root: { rot: [-90, 0, 0] }, legs: KNEES_UP, arms })), { lift: true });
    const top = plant(buildPose({ root: { rot: [-118, 0, 0] }, axial: { neck: [25, 0, 0] }, legs: legs(100, -5, 'narrow'), arms }));
    return { keys: [bottom, top], effort: lift(0.45), camera: CAM.floor, props: [] };
  },

  leg_press() {
    // 45° leg press: back on the inclined pad, feet push the platform diagonally up.
    // Hands on the side handles of the seat, beside and in front of the hips. The target is where the old closed form actually put the palm (test-verified): the old target was written to allow for its miss.
    const arms = bothArms(reach([0.3, -0.08, 0.04], [0, -0.5, -1]));
    const feet = (side) => ({ footLocal: [-16, 0, 0] }); // ankle slightly dorsiflexed; the platform is placed from the sole
    const mk = (t, s) => place(flatSoles(buildPose({
      root: { rot: [-45, 0, 0] }, arms,
      legs: { L: { thigh: legDir(t, 10, 'L'), shin: legDir(s, 2, 'L'), ...feet('L') }, R: { thigh: legDir(t, 10, 'R'), shin: legDir(s, 2, 'R'), ...feet('R') } },
    })), { at: ['pelvis'], y: 0.5, z: 0 });
    // Feet push along the sled direction (machine-geom.js, fixed 45°): at the bottom hip ~135° / knee ~110° bent (thigh near vertical); on each
    // key the ankle is TRAVEL·i/STEPS further along the sled from the bottom point. There used to be only two keys, the foot path was 53°
    // and the sled was derived from it (review machine comparison B M1).
    const STEPS = 4, TRAVEL = 0.29;
    const bottom = mk(170, 62);
    const f0 = fk(bottom).pos.foot_L, r = LEG_PRESS_RAIL;
    const up = [bottom];
    let ts = [170, 62];
    for (let i = 1; i <= STEPS; i++) {
      const d = (TRAVEL * i) / STEPS;
      ts = legTo((t, s) => mk(t, s), ts, f0.y + r[1] * d, f0.z + r[2] * d);
      up.push(mk(...ts));
    }
    return {
      keys: glide(up), effort: lift(0.08), camera: CAM.lying,
      props: [{ type: 'pad', attach: 'under', side: 'back' }, { type: 'platform', attach: 'feet' }],
    };
  },

  leg_extension() {
    const arms = bothArms(SEAT_GRIP);
    const mk = (s) => place(buildPose({ axial: { pelvis: [-6, 0, 0] }, arms, legs: freeLegs(90, s, 6, [0, 0, 0]) }), { at: ['pelvis'], y: 0.55, z: 0 });
    return { keys: [mk(-8), mk(84)], effort: lift(0.25), camera: CAM.side, props: [SEAT, { type: 'roller', attach: 'ankles' }] };
  },

  leg_curl(params = {}, id = '') {
    if (params.body === 'seated') {
      const arms = bothArms(SEAT_GRIP);
      const mk = (s) => place(buildPose({ axial: { pelvis: [-6, 0, 0] }, arms, legs: freeLegs(90, s, 6, [0, 0, 0]) }), { at: ['pelvis'], y: 0.55, z: 0 });
      return { keys: [mk(82), mk(-28)], effort: lift(0.25), camera: CAM.side, props: [SEAT, { type: 'roller', attach: 'ankles', side: 'back' }] };
    }
    if (id === 'glute_ham_raise') {
      // Standard GHR on a glute-ham developer (GHD): soles on the vertical plate behind, ankles under the roller, knees
      // on top of the pad. Shins rise 8° toward the feet. Torso and thigh stay in a straight line (hips do not bend); the body rotates about the knee
      // joint: at the bottom (phase 0) 4° below parallel to the floor, knee nearly straight; the hamstrings bend the knee and pull the body up to
      // upright (torso 15° forward of vertical at the top, knee ~81° bent). It used to be only a hip hinge, knees straight (like back
      // extension; review glute_ham_raise #1). In-between keys follow the arc about the knee: between two keys the root moves linearly
      // so knees and feet slid (≤ 3 mm at 20° steps).
      const arms = CROSSED_ARMS;
      const SHIN = -98, KNEE = { y: 0.86, z: -0.2 };
      // Thigh and shin at the same lateral angle (3°): when the knee is nearly straight (2° at the bottom) the bend plane is taken from the hint; with different
      // angles the shin drifted sideways on the bottom key and moved the foot 14 mm.
      const lg = (a, side) => ({ thigh: legDir(-a, 3, side), shin: legDir(SHIN, 3, side), footLocal: [0, 0, 0] });
      const mk = (a) => place(buildPose({
        root: { rot: [a, 0, 0] }, axial: { neck: [-6, 0, 0] }, arms, legs: { L: lg(a, 'L'), R: lg(a, 'R') },
      }), { at: ['shin_L', 'shin_R'], ...KNEE });
      const BOTTOM = 94, TOP = 15, STEPS = 5;
      const up = Array.from({ length: STEPS + 1 }, (_, i) => mk(BOTTOM + ((TOP - BOTTOM) * i) / STEPS));
      // Loop: bottom → … → top (phase 0.5) → … → bottom. Hardest at the start of the ascent: with the body horizontal the weight's lever arm about the knee is longest.
      return {
        keys: glide(up), effort: lift(0.1), camera: CAM.side, crossedArms: true,
        props: [{ type: 'roller', attach: 'ankles', side: 'back' }],
      };
    }
    if (params.body === 'kneeling') {
      // Nordic: knees on the floor, feet fixed; torso lowers slowly forward from the knees (the real work is on the way down).
      // Hands ready to catch the fall: in front of the chest at shoulder width, wrists bent back (palms forward-down), elbows slightly bent.
      const arms = bothArms(reach([0.25, 0.12, 0.4], [1, -1, -0.2]));
      // Knees on the floor (kit.js onKnees; before, the knee joint was at 7 cm and the bottom of the kneecap 3 cm above the floor).
      // Knees on the station's knee pad (NORDIC_PAD + 0.5 cm).
      const mk = (lean) => onKnees(buildPose({
        root: { rot: [lean, 0, 0] }, arms, joints: { hand_L: [-55, 0, 0], hand_R: [-55, 0, 0] },
        legs: { L: { thigh: legDir(-lean, 6, 'L'), shin: dir(-90, 3, 'L'), footLocal: [40, 0, 0] }, R: { thigh: legDir(-lean, 6, 'R'), shin: dir(-90, 3, 'R'), footLocal: [40, 0, 0] } },
      }), NORDIC_PAD + 0.005);
      return { keys: [mk(0), mk(62)], effort: lift(0.4), camera: CAM.floor, props: [{ type: 'roller', attach: 'ankles', side: 'back', variant: 'nordic' }] };
    }
    // Prone leg curl: knees bend, heels to the buttocks.
    // Hands on the handles at the front of the bench; elbows down (toward the floor), beside the torso. The elbow pole used to point sideways:
    // arms were out 62° "like wings" (review lying_leg_curl #1).
    const arms = bothArms(reach([0.2, 0.5, 0.22], [0.3, 0, 1]));
    const mk = (s) => place(buildPose({
      root: { rot: [90, 0, 0] }, arms,
      legs: { L: freeLeg(-90, s, 'L', 5, [25, 0, 0]), R: freeLeg(-90, s, 'R', 5, [25, 0, 0]) },
    }), { at: ['pelvis', 'chest'], y: 0.6, z: 0 });
    return {
      keys: [mk(-92), mk(160)], effort: lift(0.25), camera: CAM.lying,
      props: [{ type: 'pad', attach: 'under', side: 'front' }, { type: 'roller', attach: 'ankles', side: 'back' }],
    };
  },

  calf_raise(params = {}, id = '') {
    const tib = id.includes('tibialis');
    const side = id.includes('eversion') ? 'ev' : id.includes('inversion') ? 'in' : null;
    if (side) {
      // One foot turns in / out against a band (seated, right foot).
      const arms = bothArms(reach([0.2, -0.28, 0.3], [1, 0, 0]));
      const z = side === 'ev' ? -25 : 25;
      const mk = (a) => seated({ arms, legs: { L: { ...leg(88, 0, 'L') }, R: { ...leg(88, 0, 'R'), foot: [0, -12, a] } } });
      return {
        keys: [mk(0), mk(z)], effort: lift(0.25), camera: { azimuth: 30, elevation: 25, distance: 2.4, height: 0.3 },
        props: [SEAT, { type: 'band', attach: 'foot_R', anchor: side === 'ev' ? [0.45, 0.06, 0.25] : [-0.6, 0.06, 0.25] }],
      };
    }
    // At full depth the heel drops 3–5 cm below the step (review standing_calf_raise #2); in tibialis the toes rise clearly toward the shin
    // (before, only 5° above horizontal at the top: review seated_tibialis_raise #3).
    const lo = tib ? 0 : params.body === 'seated' ? -18 : params.depth === 'full' ? -22 : -8, hi = tib ? -30 : 30;
    const feet = (a) => (l) => ({ ...l, L: { ...l.L, foot: [a, 12, 0] }, R: { ...l.R, foot: [a, -12, 0] } });
    if (params.incline) {
      // Calf raise on the leg press: legs straight, the ankle pushes.
      const arms = bothArms(reach([0.3, -0.08, 0.04], [0, -0.5, -1])); // same handle as the leg press
      const mk = (a) => place(flatSoles(buildPose({
        root: { rot: [-45, 0, 0] }, arms,
        legs: { L: { ...straightLeg(legDir(132, 9, 'L')), footLocal: [a, 0, 0] }, R: { ...straightLeg(legDir(132, 9, 'R')), footLocal: [a, 0, 0] } },
      })), { at: ['pelvis'], y: 0.5, z: 0 });
      return { keys: [mk(-10), mk(28)], effort: lift(0.25), camera: CAM.lying, props: [{ type: 'pad', attach: 'under', side: 'back' }, { type: 'platform', attach: 'feet' }] };
    }
    if (params.body === 'seated' && !tib) {
      // Seated calf machine (machine-geom.js CALF_STEP): front sole on the step, heel hanging free behind it. Pelvis fixed
      // on the seat; on every key the thigh / shin angles keep the lowest point of the front sole on the step and the metatarsal head in the same place:
      // as the heel lowers and rises the knee (and the pad on it) moves down and up. The feet used to be on a flat plate on the floor; as the ankle rotated the toes
      // went under the plate (review machine comparison B M3).
      // Palms at the middle of the thighs: the knee roller sits above the kneecap (envelope.js KNEE_ROLLER_UP), hands behind it.
      const arms = bothArms(reach([0.145, -0.2, 0.29], [1, 0, 0]));
      const fore = FOOT_HULL.filter((p) => p[2] >= CALF_STEP.edge);
      const ball = new THREE.Vector3(0, -ANKLE_Y, 0.11);
      const ref = fk(seated({ arms, legs: feet(lo)(legs(88, 0, 'seat')) }));
      const pelvisY = ref.pos.pelvis.y + CALF_STEP.top;
      const mk = (a, t, s) => place(seated({ arms, legs: feet(a)(legs(t, s, 'seat')) }), { at: ['pelvis'], y: pelvisY, z: ref.pos.pelvis.z });
      const ballZ = ball.clone().applyQuaternion(ref.quat.foot_L).add(ref.pos.foot_L).z;
      const at = (a) => (t, s) => {
        const F = fk(mk(a, t, s));
        return [hullLow(F, 'foot_L', fore), ball.clone().applyQuaternion(F.quat.foot_L).add(F.pos.foot_L).z];
      };
      const STEPS = 4, up = [];
      let ts = [88, 0];
      for (let i = 0; i <= STEPS; i++) {
        const a = lo + ((hi - lo) * i) / STEPS;
        ts = solve2(at(a), ts, [CALF_STEP.top + 0.009, ballZ]);
        up.push(mk(a, ...ts));
      }
      return {
        keys: glide(up), effort: lift(0.25), camera: { azimuth: 50, elevation: 10, distance: 2.6, height: 0.45 },
        props: [SEAT, { type: 'roller', attach: 'knees' }],
      };
    }
    // The foot rotates on one end (pivotOn): in calf raise the front sole stays supported and the heel lifts; in tibialis the heel stays and the forefoot
    // lifts. In-between keys follow the rotation arc (between two keys the root moves linearly and the end would leave its support).
    const STEPS = 4;
    const pivotKeys = (base, pts, top) => {
      // Support point from the top pose (left foot); its position from the ankle position of the bottom pose.
      const { s, p } = footLowest(fk(unplant(base(hi))), pts), pin = { s, p };
      const F0 = fk(unplant(base(lo))), z = new THREE.Vector3(...p).applyQuaternion(F0.quat[`foot_${s}`]).add(F0.pos[`foot_${s}`]).z;
      return glide(Array.from({ length: STEPS + 1 }, (_, i) => pivotOn(base(lo + ((hi - lo) * i) / STEPS), pts, top + 0.002, pin, z)));
    };
    if (params.body === 'seated') {
      // Hands on the knees. The target is where the old closed form actually put the palm (test-verified): the old target was written to allow for its miss.
      // Heels on the machine's heel plate (machine-geom.js TIB_HEEL_Y).
      const arms = bothArms(reach([0.145, -0.205, 0.39], [1, 0, 0]));
      const base = (a) => seated({ arms, legs: feet(a)(legs(88, 0, 'seat')) });
      return {
        keys: pivotKeys(base, HEEL_SOLE, params.load === 'machine' ? TIB_HEEL_Y : 0), effort: lift(0.25),
        camera: { azimuth: 50, elevation: 10, distance: 2.6, height: 0.45 }, props: [SEAT],
      };
    }
    const arms = bothArms(params.load === 'machine' ? ARMS.padGrip : ARMS.side); // on the machine, the handles of the shoulder pads
    // For the heel drop the front of the foot is on a 7 cm step; the heel hangs off it (on the machine / weighted raise).
    const STEP = !tib && params.load === 'machine' ? 0.07 : 0;
    const base = (a) => stand({ arms, legs: feet(a)(legs(0, 0, 'shoulder')) });
    const keys = pivotKeys(base, tib ? HEEL_SOLE : FORE_SOLE, STEP ? STEP + CRATE_RUBBER : 0);
    // The rear edge of the step is 1 cm behind the front sole (like CALF_STEP in seated calf): at the bottom heel and midfoot hang free.
    // The step used to be at a fixed place; at the deep bottom the midfoot went 2.6 cm into the step edge.
    const F0 = fk(keys[0]);
    const edge = Math.min(...['L', 'R'].flatMap((s) => hullPoints(F0, `foot_${s}`, FORE_SOLE).map((w) => w.z))) - 0.01;
    return {
      keys, effort: lift(0.25),
      camera: { azimuth: 60, elevation: 8, distance: 3.0, height: 0.55 },
      props: STEP ? [{ type: 'box', attach: 'fixed', pos: [0, 0, edge + 0.1], size: [0.55, STEP, 0.2] }] : [],
    };
  },

  hip_abduction(params = {}, id = '') {
    if (id === 'side_lying_hip_abduction') {
      // Lying on the right side; the top (left) leg abducts upward.
      const arms = pair(reach([0.2, 0.1, 0.35], [1, 0.5, 0]), reach([0.15, 0.85, 0.05], [0, 0, -1]));
      const mk = (up) => place(sideLying('R', {
        arms,
        legs: { L: { ...straightLeg([0.97, up, 0.05]), footLocal: [10, 0, 0] }, R: { ...straightLeg([1, -0.02, 0.05]), footLocal: [10, 0, 0] } },
      }), { at: ['pelvis', 'chest'], y: SIDE_Y, z: 0 });
      // Working: the top left leg (muscle colouring dims the bottom leg; review 2026-12-19: both glutes glowed equally).
      return { keys: [mk(0.02), mk(0.6)], effort: lift(0.25), camera: { azimuth: 8, elevation: 22, distance: 3.3, height: 0.35 }, props: [], work: { legs: 'L' } };
    }
    if (id === 'banded_lateral_walk') {
      // Lateral walk (half squat, hips back): left foot steps sideways (right foot planted), right foot follows (left planted); two steps
      // left, two steps right (the loop closes). The feet never meet: the narrow stance is also hip width, the band is always taut. Both feet used to
      // open and close symmetrically, the torso stayed put and the feet were together at phase 0 (review banded_lateral_walk #1, 2026-12-19).
      // Hands on the waist: palm on top of the pelvic bone beside the waist, elbows out. A blue mini band wraps both thighs just above the knees.
      const arms = bothArms(reach([0.17, -0.14, -0.01], [1, 0, -0.5]));
      const { NARROW, WIDE, LIFT } = LATERAL_WALK;
      const legOf = (side, out, up) => ({ thigh: legDir(42 + up, out, side), shin: legDir(-26 + up * 0.2, out * 0.4, side), footYaw: 8 });
      // out: { L, R } abduction (°); up: lift of the stepping leg (thigh forward, °); at: the planted foot and the x of its ankle.
      const mk = (out, up, at) => {
        let p = buildPose({ axial: { pelvis: [30, 0, 0] }, arms, legs: { L: legOf('L', out.L, up.L ?? 0), R: legOf('R', out.R, up.R ?? 0) } });
        p = place(p, { at: [`foot_${at.side}`], y: ANKLE_Y, z: 0 });
        const dx = at.x - fk(p).pos[`foot_${at.side}`].x;
        return { ...p, root: { ...p.root, pos: [p.root.pos[0] + dx, p.root.pos[1], p.root.pos[2]] } };
      };
      const F0 = fk(mk({ L: NARROW, R: NARROW }, {}, { side: 'R', x: 0 }));
      const half0 = (F0.pos.foot_L.x - F0.pos.foot_R.x) / 2;
      const F1 = fk(mk({ L: WIDE, R: WIDE }, {}, { side: 'R', x: 0 }));
      const step = F1.pos.foot_L.x - F1.pos.foot_R.x - 2 * half0;
      const mid = (NARROW + WIDE) / 2;
      const keys = [
        mk({ L: NARROW, R: NARROW }, {}, { side: 'R', x: -half0 }),
        mk({ L: mid, R: mid }, { L: LIFT }, { side: 'R', x: -half0 }),
        mk({ L: WIDE, R: WIDE }, {}, { side: 'R', x: -half0 }),
        mk({ L: mid, R: mid }, { R: LIFT }, { side: 'L', x: half0 + step }),
        mk({ L: NARROW, R: NARROW }, {}, { side: 'L', x: half0 + step }),
        mk({ L: mid, R: mid }, { R: LIFT }, { side: 'L', x: half0 + step }),
        mk({ L: WIDE, R: WIDE }, {}, { side: 'L', x: half0 + step }),
        mk({ L: mid, R: mid }, { L: LIFT }, { side: 'R', x: -half0 }),
      ];
      return {
        keys, effort: hold(0.55), camera: CAM.front, props: [{ type: 'loop_band', attach: 'knees' }],
        hands: { shape: 'on_hips', palm: [-1, 0, 0] },
      };
    }
    if (id === 'cable_glute_kickback') {
      const arms = bothArms(reach([0.16, 0.1, 0.45], [1, -1, 0]));
      const mk = (t, s) => place(buildPose({ axial: { pelvis: [28, 0, 0] }, arms, legs: { L: leg(10, -4, 'L'), R: leg(t, s, 'R', { footLocal: [10, 0, 0] }) } }), { at: ['foot_L'], y: 0.057, z: -0.047 });
      return { keys: [mk(14, -10), mk(-38, -48)], effort: lift(0.25), camera: CAM.side, props: [{ type: 'cable', attach: 'foot_R', anchor: [-0.1, 0.15, 1.0] }] };
    }
    if (id === 'cable_hip_external_rotation') {
      // Seated, the right shin swings inward (hip rotates externally).
      // The cable pulls from outside (right side, at ankle height): bringing the foot in is external rotation, resistance is outward.
      const arms = bothArms(SEAT_GRIP);
      const mk = (o) => place(buildPose({ arms, legs: { L: { thigh: legDir(88, 10, 'L'), shin: dir(0, 0, 'L'), footLocal: [0, 0, 0] }, R: { thigh: legDir(88, 10, 'R'), shin: dir(0, o, 'R'), footLocal: [0, 0, 0] } } }), { at: ['pelvis'], y: 0.55, z: 0 });
      return { keys: [mk(10), mk(-30)], effort: lift(0.25), camera: CAM.front, props: [SEAT, { type: 'cable', attach: 'foot_R', anchor: [-0.8, 0.12, 0.42] }] };
    }
    // Machine: seated, knees open outward.
    return { keys: [seatedSpread(6), seatedSpread(36)], effort: lift(0.25), camera: CAM.front, props: [SEAT] };
  },

  hip_adduction() {
    return { keys: [seatedSpread(36), seatedSpread(6)], effort: lift(0.25), camera: CAM.front, props: [SEAT] };
  },

  swing() {
    // Kettlebell swing: explosive extension from the hip hinge; bell from between the legs to chest height.
    // Hands side by side on the handle: the targets compensate for the grip points drifting sideways as the arms extend forward; the in-between key keeps them from separating in the transition
    // (retuned when the grip pocket changed: hands ~10 cm apart midway, ~12 cm at the top, never overlapping in any phase).
    // The target is where the old closed form actually put the palm (test-verified): the old target was written to allow for its miss.
    const bottom = buildPose({ axial: { pelvis: [62, 0, 0], neck: [-25, 0, 0] }, legs: legs(40, -20, 'wide'), arms: bothArms(reach([0.013, -0.29, 0.2], [1, -1, 0.3])) });
    const mid = buildPose({ axial: { pelvis: [30, 0, 0], neck: [-12, 0, 0] }, legs: legs(20, -10, 'wide'), arms: bothArms(reach([0.023, -0.11, 0.49], [1, -1, 0])) });
    const top = stand({ legs: legs(0, 0, 'wide'), arms: bothArms(reach([0.013, 0.34, 0.57], [1, -1, 0])) });
    return { keys: [bottom, mid, top, mid], effort: lift(0.15), camera: CAM.side, props: [{ type: 'kettlebell', attach: 'hands' }] };
  },

  jump() {
    // Jump rope: low hops on the balls of the feet, feet nearly together; elbows bent beside the torso, hands at hip–waist height
    // on both sides of the hips; the wrists turn the rope. One turn = one hop; JUMP.keys equally spaced keys with linear transitions between them
    // (pose.js spin): rope and wrists rotate at constant speed. Before, each of the 4 key intervals was eased separately: the rope stopped every quarter turn
    // and the hand circle passed through the chords of four points.
    // θ: rope loop angle (0 overhead, 90° in front, 180° under the feet, 270° behind); h = (1 − cos θ) / 2 is the hop phase (0 landing, 1 airborne).
    // - Arms: palm target in the chest frame (JUMP.hand); elbow pushed down and slightly out (JUMP.pole): upper arm ~10–18° out, elbow
    //   beside the torso. Before (8a04755), the upper arm was ~20° back, elbow 12–15 cm behind the pelvis.
    // - Wrists: the palm target draws a circle of radius JUMP.circle in the sagittal plane, its position on the circle in phase with θ; the wrist turns
    //   tilting JUMP.wrist degrees (ropeAngle from the direction of this tilt). Before, a 2 cm circle, the grip was nearly still (review #2). Neutral grip
    //   (JUMP_TWIST: palms in, thumb forward-up, handle down); the rotation is applied about the hand's own axis after the wrist tilt.
    // - Feet: thighs do not spread, toes 4° out (was 8° + 12°: ankles 30–36 cm apart, review #4). The body is placed from the lowest point
    //   of the soles (atSole): at landing the ball of the foot is on the floor, heel ~3 cm up; as the rope passes under, the sole is JUMP.air off the floor.
    //   Before, the ankle was raised but the bent toes stayed on the floor: heel rose 3 → 10 cm, the sole never left the ground (review #3).
    const arm = (t) => {
      const [x, y, z] = JUMP.hand, [ry, rz] = JUMP.circle;
      return bothArms(reach([x - JUMP.sway * Math.sin(t), y + ry * Math.cos(t), z + rz * Math.sin(t)], JUMP.pole));
    };
    const wq = (a, b) => euler(quat([a, 0, b]).multiply(quat([0, JUMP_TWIST, 0])));
    const wrist = (a, b) => ({ hand_L: wq(a, b), hand_R: (([x, y, z]) => [x, -y, -z])(wq(a, b)), fingers_L: [-100, 0, 0], fingers_R: [-100, 0, 0] });
    const side = (t, s, toe, k) => ({ thigh: legDir(t, 0, k), shin: legDir(s, 0, k), footYaw: 4, foot: [toe, 0, 0] });
    const atSole = (p, y) => {
      const F = fk({ ...p, plant: null });
      const low = Math.min(hullLow(F, 'foot_L', FOOT_HULL), hullLow(F, 'foot_R', FOOT_HULL));
      return { ...p, root: { ...p.root, pos: [p.root.pos[0], p.root.pos[1] + y - low, p.root.pos[2]] }, plant: null };
    };
    const lerp = (a, b, h) => a + (b - a) * h;
    const key = (k) => {
      const t = (2 * Math.PI * k) / JUMP.keys, h = (1 - Math.cos(t)) / 2;
      const [l, a] = JUMP.legs;
      const legs = { L: side(lerp(l[0], a[0], h), lerp(l[1], a[1], h), lerp(l[2], a[2], h), 'L'), R: side(lerp(l[0], a[0], h), lerp(l[1], a[1], h), lerp(l[2], a[2], h), 'R') };
      const pose = buildPose({ legs, arms: arm(t), joints: wrist(JUMP.wrist * Math.cos(t), JUMP.wrist * Math.sin(t)) });
      // All keys at the same horizontal spot (ankle midpoint z = 0); the sole is airborne only in the half where the rope passes under.
      return { ...atSole(place(pose, { at: ['foot_L', 'foot_R'], y: 0, z: 0 }), JUMP.air * Math.max(0, 2 * h - 1)), spin: true };
    };
    return { keys: Array.from({ length: JUMP.keys }, (_, k) => key(k)), effort: hold(0.5), camera: CAM.side, props: [{ type: 'rope', attach: 'hands' }] };
  },
};

/**
 * Jump rope dimensions. hand: mean position of the palm centre in the chest frame (m; x lateral, y up, z forward); circle: [up, forward] radius of the
 * wrist circle (wrist tilt also shifts the grip, the measured circle is ~4–5 cm); wrist: wrist tilt (degrees); sway: sideways shift of the palm as the wrist
 * deviates; pole: direction the elbow is pushed; legs: [thigh, shin, toe] angles (degrees) at landing / airborne; air: height of the
 * sole above the floor when airborne (m); keys: keys per turn.
 */
const JUMP = { hand: [0.19, -0.125, 0.3], circle: [0.055, 0.045], wrist: 15, sway: 0.01, pole: [0.04, -1, 0.15], legs: [[8, -7, 8], [3, -3, 15]], air: 0.025, keys: 8 };
/** Forearm rotation of the grip in jump rope (degrees; -90: neutral, palms in). */
const JUMP_TWIST = -90;

export { BACK_BAR };
