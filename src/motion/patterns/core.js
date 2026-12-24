// Core patterns: abs, obliques, lower back, carries, neck.
import * as THREE from 'three';
import { fk } from '../fk.js';
import { HEAD_GEAR, HEAD_PLATE, STRAP } from '../head-gear.js';
import { gripFrom, ropeHold, gripPoint } from '../hands.js';
import { handPoints, hullPoints } from '../hulls.js';
import { limbTo } from '../plant.js';
import { quat } from '../pose.js';
import { envelopeWorst } from '../envelope.js';
import {
  buildPose, place, dir, legDir, legs, leg, straightLeg, bothArms, pair, W, reach, straight, ARMS, lift, hold, CAM,
  stand, hinge, seated, supineBench, supineFloor, prone, sideLying, SIDE_Y, solve, hangFrom, toeTip, TOE_Y, kneePad, HAND_Y, hullLow, onKnees, FOOT_HULL,
  restOn, CROSSED_ARMS,
} from '../kit.js';

const SEAT = { type: 'bench', attach: 'seat' };
/** Part of the Pallof handle extending sideways from the palm pocket (m): D-handle frame and the short ropes to the cable. */
const PALLOF_HANDLE = 0.06;
/** World point → chest joint frame (the arm IK reach() expects this). */
const worldToChest = (F, w) => w.clone().sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert()).toArray();
/** World position of a point in the head frame. */
const headWorld = (F, local) => new THREE.Vector3(...local).applyQuaternion(F.quat.head).add(F.pos.head);
const headPoint = (F, local) => headWorld(F, local).toArray();
/** Point in the head frame → chest frame. */
const toChest = (F, local) => worldToChest(F, headWorld(F, local));
const jointsOf = (F) => ({ pos: (j, o) => o.copy(F.pos[j]), quat: (j, o) => o.copy(F.quat[j]) });
const flipX = (v) => [-v[0], v[1], v[2]];
/**
 * Arms that bring the palms to world targets. reach() turns the forearm to the target, but the palm (grip point) sits offset
 * sideways from the wrist: the target is corrected in a few steps by how far off the palm actually lands.
 * @param {(arms: object) => object} body arms → pose
 * @param {(F: ReturnType<typeof fk>) => { L?: THREE.Vector3, R?: THREE.Vector3 }} want palm targets (world)
 * @param {{ L?: number[], R?: number[] }} poles elbow direction (written as for the left arm) @param {object} rest arm without a target
 */
function handsOn(body, want, poles, rest = ARMS.rest) {
  const sides = Object.keys(want(fk(body(bothArms(rest)))));
  const own = (s, v) => (s === 'R' ? flipX(v) : v); // the right arm is written like the left (pair mirrors it)
  let F = fk(body(bothArms(rest)));
  const t = Object.fromEntries(sides.map((s) => [s, own(s, worldToChest(F, want(F)[s]))]));
  const armsOf = () => pair(t.L ? reach(t.L, poles.L) : rest, t.R ? reach(t.R, poles.R) : rest);
  for (let it = 0; it < 4; it++) {
    F = fk(body(armsOf()));
    const w = want(F);
    for (const s of sides) {
      const got = own(s, worldToChest(F, gripFrom(jointsOf(F), s, new THREE.Vector3())));
      const goal = own(s, worldToChest(F, w[s]));
      t[s] = t[s].map((v, i) => v + goal[i] - got[i]);
    }
  }
  return armsOf();
}
/**
 * Both hands side by side on one cable handle (woodchopper): handle centre `mid` (chest frame), grip points 9.4 cm apart along the handle
 * (two palm widths). The handle is perpendicular to the arms, along the shoulder line.
 */
function clasp(body, mid, poles) {
  return handsOn(body, (F) => {
    const m = new THREE.Vector3(...mid).applyQuaternion(F.quat.chest).add(F.pos.chest);
    const arm = m.clone().sub(F.pos.upperarm_L.clone().add(F.pos.upperarm_R).multiplyScalar(0.5)).normalize();
    const e = F.pos.upperarm_L.clone().sub(F.pos.upperarm_R);
    e.addScaledVector(arm, -e.dot(arm)).normalize();
    return { L: m.clone().addScaledVector(e, 0.047), R: m.clone().addScaledVector(e, -0.047) };
  }, poles);
}
const NECK_CAM = { azimuth: 70, elevation: 10, distance: 2.6, height: 0.9 };
const bodyLegs = (foot = [15, 0, 0]) => ({ L: { thigh: dir(0, 3, 'L'), shin: dir(0, 3, 'L'), frame: 'body', footLocal: foot }, R: { thigh: dir(0, 3, 'R'), shin: dir(0, 3, 'R'), frame: 'body', footLocal: foot } });
/** Kneeling legs (legDir: the knees stay the same distance apart as the thighs lean); the instep / toes are laid onto the mat after the pattern is built (plant.js clearFloor). */
const kneeling = (thighFwd = 0) => ({ L: { thigh: legDir(thighFwd, 6, 'L'), shin: dir(-90, 3, 'L'), footLocal: [40, 0, 0] }, R: { thigh: legDir(thighFwd, 6, 'R'), shin: dir(-90, 3, 'R'), footLocal: [40, 0, 0] } });
/** Quadruped (hands and knees on the floor). */
/**
 * Quadruped: hands (wrist joint 6 cm) and knees (KNEE_PAD) on the mat. The torso's forward tilt is solved so both touch the floor: with a
 * fixed tilt, rounding the back (stomach vacuum) pushed the hands down and lifted the knees 10 cm. Hands and knees on the floor: the low ones
 * (the raised arm / leg in bird dog does not count).
 */
const quadruped = (spec) => {
  const at = (r) => buildPose({ legs: kneeling(0), arms: bothArms(W([0.1, -1, 0.03], [0.08, -1, 0.03])), ...spec, root: { rot: [r, 0, 0] } });
  const gap = (r) => {
    const F = fk(at(r));
    return (Math.min(F.pos.hand_L.y, F.pos.hand_R.y) - HAND_Y) - (Math.min(kneePad(F, 'L').y, kneePad(F, 'R').y) - TOE_Y);
  };
  const p = at(solve(gap, 60, 100));
  const F = fk(p);
  // Seated from the knee(s) on the mat: with the midpoint of both the raised knee pushed the body 21 cm over the supporting hand and knee (bird dog).
  const y = { L: kneePad(F, 'L').y, R: kneePad(F, 'R').y }, low = Math.min(y.L, y.R);
  const down = ['L', 'R'].filter((s) => y[s] < low + 0.02).map((s) => `shin_${s}`);
  return place(p, { at: down, y: Math.min(...down.map((j) => F.pos[j].y)) - low + TOE_Y, z: 0 });
};

const D2R = Math.PI / 180;
/** Shifts a pose by its root: `joint` lands on world point `to` (place() sets only y and z). */
function pin(pose, joint, to) {
  const p = fk({ ...pose, plant: null }).pos[joint];
  return { ...pose, root: { ...pose.root, pos: [pose.root.pos[0] + to.x - p.x, pose.root.pos[1] + to.y - p.y, pose.root.pos[2] + to.z - p.z] } };
}

/**
 * Side-lying lateral crunch (Konrad et al. 2001, figure 1F): lying on the right side, legs straight on the floor; the top (left) foot
 * crosses in front of the bottom leg and is planted (fixed). Arms crossed on the chest: they do not pull the bend. The torso flexes sideways at the waist,
 * upper body rises ~30° off the floor; hips and legs stay on the floor, still.
 */
function sideCrunch() {
  const bottom = { ...straightLeg([1, -0.02, 0.03]), footLocal: [10, 0, 0] };
  // b > 0: the torso flexes left (up) (lying on the right side, the axial z angle is negative).
  const body = (b, top, tilt) => sideLying('R', {
    arms: CROSSED_ARMS, legs: { L: top, R: bottom },
    axial: { spine: [0, 0, -b * 0.45], chest: [0, 0, -b * 0.55], neck: [0, 0, -b * 0.15] },
  }, tilt);
  // The top foot crosses in front of the bottom leg: ankle ~26 cm ahead of the bottom ankle, ~8 cm off the floor (foot on its side edge);
  // knees 15 cm apart (the top thigh passes in front of the bottom one without penetrating it).
  const topLeg = (y) => ({ ...straightLeg([0.96, y, 0.38]), footLocal: [10, 0, 0] });
  const lie = (top, tilt) => place(body(0, top, tilt), { at: ['pelvis'], y: SIDE_Y, z: 0 });
  // Shoulders are wider than hips: the torso lies with the head end slightly raised, bottom elbow on the mat (before, the shoulder was inside the mat).
  const tilt = solve((t) => fk(lie(topLeg(-0.2), t)).pos.forearm_R.y - 0.05, -10, 30);
  const top = topLeg(solve((y) => fk(lie(topLeg(y), tilt)).pos.foot_L.y - 0.08, -0.4, 0.1));
  const k0 = lie(top, tilt);
  const k1 = { ...body(SIDE_CRUNCH, top, tilt), root: k0.root, plant: null };
  return { keys: [k0, k1], effort: lift(0.25), camera: { azimuth: 5, elevation: 15, distance: 3.4, height: 0.45 }, props: [], crossedArms: true };
}
/** Sideways flexion of the torso in the lateral crunch (degrees; + up, to the left). */
const SIDE_CRUNCH = 30;

/**
 * Lateral hip lift in side bridge (Konrad et al. 2001, figure 1G): right forearm and feet on the floor, hips rise from below (torso at ~25–30°
 * to the legs, hips just above the mat) to a straight line from shoulder to heel. Elbow and feet stay in place: at the bottom the shoulder shifts
 * slightly toward the feet (upper arm tilts), torso flexes sideways at the waist. Top hand on the hip.
 */
function hipLift() {
  const hands = { L: { shape: 'on_hips', palm: [-1, 0, 0] }, R: { shape: 'flat', palm: [0, -1, 0], frame: 'world' } };
  const bridge = (tilt, bend, lean) => {
    const a = (90 - tilt) * D2R, d = [Math.sin(a), -Math.cos(a)];
    const arms = pair(reach([0.17, -0.14, -0.01], [1, 0, -0.5]), { upper: [Math.sin(lean * D2R), -Math.cos(lean * D2R), 0], fore: SIDE_FORE, frame: 'world' });
    const legsB = { L: { ...straightLeg([d[0], d[1], 0.04]), footLocal: [10, 0, 0] }, R: { ...straightLeg([d[0], d[1], 0.02]), footLocal: [10, 0, 0] } };
    return place(sideLying('R', { arms, legs: legsB, axial: { spine: [0, 0, bend * 0.5], chest: [0, 0, bend * 0.5] } }, tilt), { at: ['forearm_R'], y: PLANK_ELBOW_Y, z: 0 });
  };
  // Top point: side plank (edge of the bottom foot on the mat, from its lowest point).
  const tilt0 = solve((t) => hullLow(fk(bridge(t, 0, 0)), 'foot_R', FOOT_HULL) - TOE_Y, 0, 30);
  const top = bridge(tilt0, 0, 0);
  // Elbow and foot stay put. The stiff foot rolls on its edge with the leg: halfway between the ankle and the edge on the mat is held, so neither
  // the contact slides nor the upper foot swings (holding the ankle alone slid the edge 1.5 cm).
  const Ft = fk(top), elbow = Ft.pos.forearm_R, sole = hullPoints(Ft, 'foot_R', FOOT_HULL);
  const edge = sole.reduce((m, p, i) => (p.y < sole[m].y ? i : m), 0);
  const midX = (F) => (hullPoints(F, 'foot_R', FOOT_HULL)[edge].x + F.pos.foot_R.x) / 2;
  // Bottom / in-between point: leg angle `tilt`; the waist bend brings the ankle down to the floor, the upper arm angle keeps the foot in place.
  const at = (tilt) => {
    const fit = (lean) => {
      const bend = solve((b) => hullLow(fk(pin(bridge(tilt, b, lean), 'forearm_R', elbow)), 'foot_R', FOOT_HULL) - TOE_Y, -45, 15);
      return pin(bridge(tilt, bend, lean), 'forearm_R', elbow);
    };
    return fit(solve((l) => midX(fk(fit(l))) - midX(Ft), -30, 30));
  };
  const low = at(HIP_LIFT_LOW), mid = at((HIP_LIFT_LOW + tilt0) / 2);
  return { keys: [low, mid, top, mid], effort: lift(0.25), camera: { azimuth: 5, elevation: 15, distance: 3.4, height: 0.45 }, props: [], hands };
}
/** Walking on the spot: stride (m, way of the foot on the floor), share of the cycle on the floor, foot lift, heel rise at toe-off (°), foot out from the midline. */
const GAIT = { stride: 0.4, stance: 0.6, lift: 0.07, heel: 28, out: 0.11, samples: 24 };
/**
 * One walking cycle as on a treadmill (constant speed, spin keys): left foot lands in front at phase 0, right half a cycle later. On the floor a foot goes
 * back with the belt, the heel rises at the end; then it swings forward above the floor. The hips are highest over the standing leg. There used
 * to be two poses with both feet always on the floor: the front foot was dragged forward 49 cm (test: foot-slip.test.js).
 */
function gait(body) {
  const { stride, stance, lift: up, heel, out, samples } = GAIT, smooth = (t) => t * t * (3 - 2 * t);
  const F = fk({ ...body, plant: null }), hip = (F.pos.thigh_L.y + F.pos.thigh_R.y) / 2, hipZ = F.pos.thigh_L.z;
  // Contact point: the one that is lowest with the heel raised (ball of the foot).
  const sole = (q) => hullPoints({ pos: { foot_L: new THREE.Vector3() }, quat: { foot_L: q } }, 'foot_L', FOOT_HULL);
  const raised = sole(quat([heel, 0, 0])), ball = raised.reduce((m, p, i) => (p.y < raised[m].y ? i : m), 0), flat = sole(quat([0, 0, 0]))[ball].z;
  return Array.from({ length: samples }, (_, i) => {
    const p = i / samples;
    const y = 0.845 - 0.01 * Math.cos(4 * Math.PI * (p - 0.03));
    let pose = { ...body, plant: null, root: { ...body.root, pos: [0, y - hip, -hipZ] } };
    for (const [s, side, at] of [['L', 1, p], ['R', -1, (p + 0.5) % 1]]) {
      const u = at / stance, w = (at - stance) / (1 - stance), down = u < 1;
      const pitch = down ? heel * smooth(Math.max(0, (u - 0.7) / 0.3)) : heel * (1 - smooth(Math.min(1, w / 0.8)));
      const z = down ? stride * (0.5 - u) : stride * (smooth(w) - 0.5);
      const q = quat([pitch, side * 8, 0]), pts = sole(q);
      const rise = 0.002 + (down ? 0 : up * Math.sin(Math.PI * w)) - Math.min(...pts.map((v) => v.y));
      pose = limbTo(pose, 'foot', s, new THREE.Vector3(side * out, rise, z + flat - pts[ball].z), q);
    }
    return { ...pose, spin: true };
  });
}

/** Torso rotation to each side (degrees, lumbar + thoracic): left +38°, right -38°. */
const TORSO_TURN = 38;
/**
 * Side plank forearm (world direction, written as for the left arm; pair mirrors it): forward and out, elbow and wrist joint at the same height (forearm flat
 * on the mat, flat palm at wrist height). The forearm bone is canted by the carrying angle: the vertical component is solved by measuring in the laid pose.
 * Previously fixed [0.22, -0.3, 1]: wrist 2–2.5 cm below the elbow, flat palm 2–4 cm inside the mat.
 */
const SIDE_FORE = (() => {
  const drop = (k) => { const F = fk(sideLying('R', { arms: { R: { upper: [0, -1, 0], fore: [-0.22, k, 1], frame: 'world' } } })); return F.pos.hand_R.y - F.pos.forearm_R.y; };
  return [0.22, solve(drop, -0.5, 0.4), 1];
})();
/** Angle of the legs with the floor at the bottom of the side bridge (degrees). */
const HIP_LIFT_LOW = 4;

/**
 * Mountain climber legs (degrees, forward in the body frame; [thigh, shin, foot flexion]): hip flexion of the support leg (hips
 * ~8 cm higher), driven leg (hip flexion 120°: knee under the chest, bent ~145°, foot off the floor) and middle key (hip 50°,
 * shin up: on the returning leg knee ≥ 9 cm and foot ≥ 5 cm off the floor); wrist joint `wrist` (m) outside the shoulder joint.
 */
/** Elbow joint height in the forearm plank: underside of the forearm on the mat (was 6 cm: the forearm was 2 cm above the mat). */
const PLANK_ELBOW_Y = 0.045;
const CLIMB = { hip: 20, drive: [120, -25, 30], swing: [50, -60, 30], wrist: 0.05 };

export const CORE = {
  crunch(params = {}, id = '') {
    if (params.body === 'kneeling') {
      // Cable crunch: kneeling facing the tower (pulley in front, above); the two ends of the triceps rope are held beside the head at temple
      // height, the knot in front of and above the forehead. Hips fixed, the torso flexes at the spine; arms come down with the head, elbows forward-down.
      // The pulley used to be right above the head (tower to the side), hands below the ears: the rope knot was at the nape and the cable went
      // through the skull.
      const anchor = [0, 2.05, 0.85];
      const body = (axial, arms) => ropeHold(onKnees(buildPose({ legs: kneeling(0), axial, arms })), anchor);
      const fists = (F) => ({ L: headWorld(F, [0.12, 0.05, 0.05]), R: headWorld(F, [-0.12, 0.05, 0.05]) });
      const mk = (axial) => body(axial, handsOn((a) => body(axial, a), fists, { L: [0.6, -1, 0.5], R: [0.6, -1, 0.5] }));
      return {
        keys: [mk({ pelvis: [15, 0, 0] }), mk({ pelvis: [30, 0, 0], spine: [25, 0, 0], chest: [22, 0, 0], neck: [15, 0, 0] })],
        effort: lift(0.25), camera: CAM.side, wristExtension: 0, props: [{ type: 'cable', attach: 'hands', grip: 'rope', anchor }],
      };
    }
    if (id === 'bicycle_crunch') {
      const tuck = (side) => ({ thigh: dir(-150, 6, side), shin: dir(90, 3, side), footLocal: [20, 0, 0] });
      const ext = (side) => ({ thigh: dir(110, 6, side), shin: dir(105, 3, side), footLocal: [20, 0, 0] });
      // Pedalling: the extending leg passes low, the tucking leg high (middle keys). Before, interpolating 2 keys put both legs in the same
      // pose at phase 0.25 and 0.75.
      const out = (side) => ({ thigh: dir(150, 6, side), shin: dir(115, 3, side), footLocal: [20, 0, 0] });
      const back = (side) => ({ thigh: dir(190, 6, side), shin: dir(75, 3, side), footLocal: [20, 0, 0] });
      const pose = (twist, legs) => supineFloor({ axial: { spine: [15, twist / 2, 0], chest: [15, twist, 0], neck: [22, 0, 0] }, arms: bothArms(ARMS.ears), legs });
      const mk = (twist, a, b) => pose(twist, { [a]: tuck(a), [b]: ext(b) });
      const mid = (a, b) => pose(0, { [a]: out(a), [b]: back(b) });
      return { keys: [mk(-25, 'L', 'R'), mid('L', 'R'), mk(25, 'R', 'L'), mid('R', 'L')], effort: (p) => 0.5 + 0.35 * Math.abs(Math.sin(2 * Math.PI * p)), camera: CAM.floor, props: [] };
    }
    if (params.depth === 'full') {
      // Sit-up: the torso comes fully up from the hips.
      const mk = (axial) => supineFloor({ axial, arms: CROSSED_ARMS });
      return { keys: [mk({}), mk({ pelvis: [68, 0, 0], spine: [12, 0, 0], chest: [6, 0, 0] })], effort: lift(0.25), camera: CAM.floor, props: [], crossedArms: true };
    }
    const mk = (axial) => supineFloor({ axial, arms: bothArms(ARMS.ears) });
    // Neck curls with the torso, chin tucked (was 12°: with the torso rising 34° the head looked thrown back).
    return { keys: [mk({}), mk({ spine: [18, 0, 0], chest: [16, 0, 0], neck: [24, 0, 0] })], effort: lift(0.25), camera: CAM.floor, props: [] };
  },

  leg_raise(params = {}, id = '') {
    if (params.body === 'hanging') {
      const arms = bothArms(reach([0.28, 0.9, 0.03], [1, 0, 0]));
      // At the top the pelvis curls back (posterior tilt), torso slightly behind the bar: the abs pull the pelvis up (before, only the hips
      // flexed, pelvis and torso vertical). The chest takes back part of the pelvis rotation.
      const mk = (t, s, curl) => hangFrom(buildPose({
        arms, axial: { pelvis: [-curl, 0, 0], spine: [curl * 0.35, 0, 0], chest: [curl * 0.25, 0, 0] },
        legs: { L: { thigh: dir(t, 4, 'L'), shin: dir(s, 2, 'L'), footLocal: [20, 0, 0] }, R: { thigh: dir(t, 4, 'R'), shin: dir(s, 2, 'R'), footLocal: [20, 0, 0] } },
      }));
      return { keys: [mk(4, 0, 0), mk(95, 88, 18)], effort: lift(0.45), camera: CAM.hang, props: [{ type: 'pullup_bar', attach: 'hands', fixed: true }] };
    }
    if (params.unilateral) {
      // Cable knee drive: right knee forward and up.
      // Arms swing opposite to the legs as in running, fists closed: as the right knee comes forward the left arm goes forward, right arm back.
      const fwd = { upper: [0.06, -0.9, 0.42], fore: [0.03, 0.3, 0.95] };
      const back = { upper: [0.07, -0.82, -0.57], fore: [0.04, -0.45, 0.89] };
      const fist = { fingers_L: [-100, 0, 0], fingers_R: [-100, 0, 0] };
      const mk = (t, s, arms) => place(stand({ arms, joints: fist, legs: { L: leg(4, -2, 'L'), R: leg(t, s, 'R', { footLocal: [15, 0, 0] }) } }), { at: ['foot_L'], y: 0.057, z: -0.047 });
      return { keys: [mk(-25, -40, pair(back, fwd)), mk(85, -10, pair(fwd, back))], effort: lift(0.22), camera: CAM.side, props: [{ type: 'cable', attach: 'foot_R', anchor: [-0.1, 0.15, -1.2] }] };
    }
    const floorArms = bothArms(ARMS.floor);
    if (id === 'dead_bug') {
      const table = (side) => ({ thigh: dir(180, 6, side), shin: dir(90, 3, side), footLocal: [10, 0, 0] });
      const long = (side) => ({ thigh: dir(100, 6, side), shin: dir(97, 3, side), footLocal: [10, 0, 0] });
      const up = ARMS.ceiling, over = W([0.1, 0.25, -1]);
      const neutral = supineFloor({ arms: bothArms(up), legs: { L: table('L'), R: table('R') } });
      const a = supineFloor({ arms: pair(up, over), legs: { L: long('L'), R: table('R') } });
      const b = supineFloor({ arms: pair(over, up), legs: { L: table('L'), R: long('R') } });
      return {
        keys: [neutral, a, neutral, b], effort: (p) => 0.35 + 0.35 * Math.abs(Math.sin(2 * Math.PI * p)), camera: CAM.floor, props: [],
        // First half: left leg + right arm lift; second half: right leg + left arm (muscle colouring dims the other side in that half).
        work: { phases: [{ from: 0, to: 0.5, legs: 'L', arms: 'R' }, { from: 0.5, to: 1, legs: 'R', arms: 'L' }] },
      };
    }
    // Straight legs together: feet ~11 cm, knees ~12.5 cm apart (joint centres; closer makes the knees intersect). They used to be
    // 4° apart: at the top the gap between the feet was twice hip width, a "V".
    const mk = (d) => supineFloor({ arms: floorArms, legs: { L: { ...straightLeg(legDir(d, -1.2, 'L')), footLocal: [15, 0, 0] }, R: { ...straightLeg(legDir(d, -1.2, 'R')), footLocal: [15, 0, 0] } } });
    return { keys: [mk(86), mk(172)], effort: lift(0.25), camera: CAM.floor, props: [] };
  },

  plank(params = {}, id = '') {
    if (id === 'ab_wheel_rollout') {
      const mk = (lean, thigh, arms) => onKnees(buildPose({ axial: { pelvis: [lean, 0, 0] }, legs: kneeling(thigh), arms }));
      return {
        // Fully reached: arms straight overhead, hands on the wheel handles. The target is where the old closed form actually put the palm (test-verified): the old target was written to allow for its miss.
        keys: [mk(70, 8, bothArms(W([-0.04, -1, 0.1]))), mk(82, -55, bothArms(reach([0.26, 0.875, 0.08], [0, -1, 0])))],
        effort: lift(0.35), camera: CAM.floor, props: [{ type: 'roller', attach: 'hands' }],
      };
    }
    if (id === 'mountain_climber') {
      // High plank: arms straight and vertical in the world (palms under the shoulders). Support leg straight, hip flexed CLIMB.hip (hips
      // slightly up: the passing knee does not drag), toes on the mat; torso tilt is solved so the support toe touches the mat and is the same in
      // all keys: only the driven leg moves, the support foot stays put. The driven knee comes to the chest (hip CLIMB.drive, shin
      // back-up). The leg passes through a middle key (hip half flexed, shin up): with a straight joint-space transition the foot went 10 cm
      // through the mat. Eight keys: left knee in → left middle → both feet down → right middle → right knee in → right middle → both feet down →
      // left middle; at least one foot on the floor in every phase, legs half a cycle apart. There used to be two keys and a fixed 15° torso tilt:
      // feet 6–42 cm above the mat in every phase, hip flexion 29° at most (like swimming; 2026-12-18 user feedback). Test: floor-support.test.js.
      // In the bind pose the arm bones angle outward (hand hangs 10 cm outside the shoulder): the lateral direction of the arm is corrected until the
      // wrist is CLIMB.wrist outside the shoulder.
      const armsOf = (dx) => bothArms(W([dx, -1, 0]));
      let dx = 0;
      for (let i = 0; i < 4; i++) { const F = fk(prone({ arms: armsOf(dx) })); dx += (F.pos.upperarm_L.x + CLIMB.wrist - F.pos.hand_L.x) / 0.55; }
      const arms = armsOf(dx);
      const leg = (side, [t, s, f]) => ({ thigh: dir(t, 6, side), shin: dir(s, 3, side), frame: 'body', footLocal: [f, 0, 0] });
      const support = [CLIMB.hip, CLIMB.hip, 15];
      const body = (L, R, tilt) => place(prone({ arms, legs: { L: leg('L', L), R: leg('R', R) } }, tilt), { at: ['hand_L', 'hand_R'], y: HAND_Y, z: 0.35 });
      const tilt = solve((t) => toeTip(fk(body(support, support, t)), 'L').y - TOE_Y, 0, 40);
      const k = (L, R) => body(L, R, tilt);
      const { drive, swing } = CLIMB;
      return {
        keys: [k(drive, support), k(swing, support), k(support, support), k(support, swing), k(support, drive), k(support, swing), k(support, support), k(swing, support)],
        effort: hold(0.7), camera: CAM.floor, props: [],
      };
    }
    if (params.body === 'quadruped') {
      // Stomach vacuum: on all fours, exhale and draw the belly in: rib cage lifts, back rounds slightly. The abdominal wall itself
      // cannot be moved (no bones in the belly: model limit); what shows is the torso pose (review stomach_vacuum #1, 2026-12-19: the three phases
      // looked the same). Neck slightly extended: head in line with the spine, eyes on the floor (before, the head drooped below the shoulder line, #2).
      const head = { neck: [-20, 0, 0], head: [-6, 0, 0] };
      return { keys: [quadruped({ axial: head }), quadruped({ axial: { spine: [14, 0, 0], chest: [10, 0, 0], ...head } })], effort: hold(0.5), camera: CAM.floor, props: [], plantHands: true };
    }
    // Forearm plank: static hold. Elbows under the shoulders, forearms parallel on the mat (slightly inward), palms down;
    // body straight from shoulder to heel, toes on the floor. Torso tilt is solved so the toe tip (lowest point of the foot, FOOT_HULL) is on the mat;
    // before, the ankle was placed 8 cm off the floor and the downward-pointing toes were 7 cm inside the mat.
    // The forearm bone axis is canted ~12° out from wrist to elbow and toward the palm (carrying angle): the direction is corrected for it.
    const arms = bothArms(W([0.03, -1, 0], [-0.3, -0.22, 1]));
    // Foot flexed 40°: the model's foot is one piece (toes do not bend), toes on the mat, ankle ~13.5 cm (in reality toes bent, heel
    // up; at 25° the ankle rose to 16 cm).
    const mk = (tilt) => place(prone({ arms, legs: bodyLegs([40, 0, 0]) }, tilt), { at: ['forearm_L', 'forearm_R'], y: PLANK_ELBOW_Y, z: 0.35 });
    const hold0 = mk(solve((t) => hullLow(fk(mk(t)), 'foot_L', FOOT_HULL) - TOE_Y, 0, 30));
    return { keys: [hold0, hold0], effort: hold(0.65), camera: CAM.floor, props: [], plantHands: true };
  },

  side_plank(params = {}, id = '') {
    if (id === 'side_lying_lateral_crunch') return sideCrunch();
    if (id === 'lateral_hip_lift') return hipLift();
    // Side plank on the right forearm, static hold: elbow under the shoulder, forearm forward on the mat, palm down; top (left) hand
    // on the hip. Body straight from shoulder to heel. Copenhagen: top (left) leg on the bench at the inner ankle, bottom (right) leg under the
    // bench, off the floor; the bottom leg lifts toward the bench and lowers (adduction), torso stays put.
    const cop = id === 'copenhagen_plank';
    // The forearm bone axis is canted by the carrying angle: the world direction is corrected for it (see plank).
    const arms = pair(reach([0.17, -0.14, -0.01], [1, 0, -0.5]), { upper: [0, -1, 0], fore: SIDE_FORE, frame: 'world' });
    const body = (tilt, bottom) => {
      const a = (90 - tilt) * Math.PI / 180;
      const d = [Math.sin(a), -Math.cos(a), 0.03];
      const top = { ...straightLeg([d[0], d[1], 0.04]), footLocal: [10, 0, 0] };
      const low = cop ? { ...straightLeg(bottom), footLocal: [10, 0, 0] } : { ...straightLeg([d[0], d[1], 0.02]), footLocal: [10, 0, 0] };
      return place(sideLying('R', { arms, legs: { L: top, R: low } }, tilt), { at: ['forearm_R'], y: PLANK_ELBOW_Y, z: 0 });
    };
    const hands = { L: { shape: 'on_hips', palm: [-1, 0, 0] }, R: { shape: 'flat', palm: [0, -1, 0], frame: 'world' } };
    if (!cop) {
      // Tilt: edge of the bottom foot on the mat (lowest point of the foot; before, ankle at 6 cm: foot edge 4 cm inside the mat).
      const tilt = solve((t) => hullLow(fk(body(t)), 'foot_R', FOOT_HULL) - TOE_Y, 0, 30);
      const k = body(tilt);
      return { keys: [k, k], effort: hold(0.65), camera: { azimuth: 5, elevation: 15, distance: 3.4, height: 0.45 }, props: [], hands };
    }
    // Copenhagen: torso horizontal (bench slightly above shoulder level), bottom leg under the bench.
    const tilt = -3;
    const up = body(tilt, [1, -0.12, 0.02]);
    const down = body(tilt, [0.94, -0.36, 0.02]);
    const f = fk(up).pos.foot_L;
    // Flat bench, open underneath (props.js open_bench): the bottom leg passes under the pad.
    const props = [{ type: 'box', variant: 'open_bench', attach: 'fixed', pos: [f.x + 0.05, 0, f.z], size: [0.3, f.y - 0.06, 1.1] }];
    return { keys: [up, down], effort: hold(0.65), camera: { azimuth: 5, elevation: 15, distance: 3.4, height: 0.45 }, props, hands };
  },

  rotation(params = {}, id = '') {
    if (id === 'russian_twist') {
      // Plate held at its two side edges (hands.js RIM_PLATE), in front of the belly; at the end of the turn the torso leans slightly that way and the plate
      // comes down beside the hip. The hands used to be at chest height in the middle of the plate's front face (review russian_twist #1–#2).
      const arms = bothArms(reach([0.16, 0.04, 0.22], [1, -1, 0]));
      const l = (side) => ({ thigh: dir(120, 8, side), shin: dir(52, 3, side), footLocal: [20, 0, 0] });
      // Buttocks on the mat (kit.js restOn; before, the hip joint was at 10 cm and the flesh 1.9 cm inside the mat).
      const mk = (t) => restOn(place(buildPose({ root: { rot: [-40, 0, 0] }, axial: { spine: [10, t / 2, t * -0.25], chest: [6, t, t * -0.25] }, arms, legs: { L: l('L'), R: l('R') } }), { at: ['thigh_L', 'thigh_R'], y: 0.1, z: 0 }));
      return { keys: [mk(-30), mk(30)], effort: (p) => 0.45 + 0.3 * Math.abs(Math.sin(2 * Math.PI * p)), camera: CAM.front, props: [{ type: 'plate', attach: 'hands' }] };
    }
    if (id === 'dumbbell_side_bend') {
      // The free left arm hangs straight down (world vertical: stays pointing down as the torso bends, does not swing out with it).
      // The hand used to be behind the ear.
      const mk = (b) => stand({ arms: pair(W([0.08, -1, 0.02]), W([0.06, -1, 0.02])), axial: { spine: [0, 0, b], chest: [0, 0, b * 0.8] } });
      // The free hand also has its palm to the thigh (neutral).
      return { keys: [mk(-10), mk(14)], effort: lift(0.25), camera: CAM.front, props: [{ type: 'dumbbell', attach: 'hand_R' }], hands: { L: { palm: [-1, 0, 0] } } };
    }
    if (id === 'band_torso_rotation' || id === 'machine_torso_rotation') {
      // Torso rotation (Vinstrup et al. 2015: 'left to right', hips fixed, arms do not bend): torso starts turned left,
      // turns right (lumbar and thoracic together, ~76° total); pelvis and feet stay. With the band: standing, post on the left at shoulder height,
      // arms straight and horizontal, both hands holding the band together in front of the chest. On the machine: seated, hands on the vertical handles
      // in front of the shoulders (elbows bent, down); the yoke carrying the handles rotates with the torso about the axis above the head.
      const band = id === 'band_torso_rotation';
      const arms = band ? bothArms(reach([0.04, 0.26, 0.65], [1, -1, 0])) : bothArms(reach([0.19, 0.27, 0.34], [1, -1, -0.2]));
      const turn = (t) => ({ spine: [0, t * 0.45, 0], chest: [0, t * 0.55, 0] });
      const mk = (t) => (band ? stand({ legs: legs(4, -2, 'shoulder'), arms, axial: turn(t) }) : seated({ arms, axial: turn(t) }));
      const keys = [mk(TORSO_TURN), mk(-TORSO_TURN)];
      if (!band) return { keys, effort: lift(0.25), camera: CAM.front, props: [SEAT] };
      const F = fk(mk(0));
      const sh = F.pos.upperarm_L.clone().add(F.pos.upperarm_R).multiplyScalar(0.5);
      // Post on the left at shoulder height, 0.95 m in front of the shoulders (the torso starts turned left, facing the band). It used to be 0.35 m ahead: when
      // turning right the band pulled left-back and went 2.8 cm through the left forearm (collision scan 2026-12-19).
      const anchor = [sh.x + 1.1, sh.y, sh.z + 0.95].map((v) => Math.round(v * 1e3) / 1e3);
      return { keys, effort: lift(0.25), camera: CAM.front, props: [{ type: 'band', attach: 'hands', anchor }] };
    }
    if (id === 'pallof_press') {
      const mk = (a) => stand({ legs: legs(8, -4, 'wide'), arms: bothArms(a) });
      // At the start the handle is in front of the chest; palms and handle (palm pocket; the D-handle frame and the ropes to the cable extend
      // PALLOF_HANDLE beyond the palm) only touch the chest: the forward distance of the target is solved from the body
      // hull (envelope.js). It used to be a fixed 17 cm: the handle was 8 cm and the hands 5 cm inside the chest (collision scan 2026-12-18).
      const near = (z) => reach([0.05, 0.17, z], [1, -1, -0.2]);
      const inChest = (z) => {
        const F = fk(mk(near(z))), pts = [];
        for (const s of ['L', 'R']) {
          for (const p of handPoints(F, s)) pts.push({ p });
          pts.push({ p: gripPoint(F, s, new THREE.Vector3()), r: PALLOF_HANDLE });
        }
        return envelopeWorst(F, pts, ['chest', 'spine']).d - 0.005;
      };
      return {
        // Palms on both sides of the handle (5 cm): the old targets (x 0.03–0.04) stacked the palms and the hands crossed in in-between poses.
        keys: [mk(near(inChest(0.17) > 0 ? solve(inChest, 0.17, 0.45) : 0.17)), mk(reach([0.05, 0.2, 0.6], [1, -1, 0]))],
        // Pulley at chest height, between the outstretched hands and the chest (z 0.5): it used to be level with the chest joint (z 0.15), and the cable
        // passed through the chest and right forearm on its way sideways.
        effort: lift(0.3, 0.35), camera: CAM.front, props: [{ type: 'cable', attach: 'hands', anchor: [-1.2, 1.25, 0.5] }],
      };
    }
    // Woodchopper: one handle in both hands, arms long throughout (elbows slightly bent); with the hands reaching up right toward the pulley, the torso rotates
    // and they come diagonally down in front of the left hip. It used to start with elbows bent 90°, hands above the head (like a lat pulldown).
    // High pulley outside the right shoulder, 55 cm ahead: at the bottom the cable goes from the left hip past the front of the right forearm (with the pulley 20 cm ahead it went
    // 1.3 cm through the right forearm; collision scan 2026-12-19).
    const body = (t, a) => stand({ legs: legs(10, -4, 'wide'), axial: { spine: [0, t * 0.6, 0], chest: [0, t, 0] }, arms: a });
    const mk = (t, mid, pole) => body(t, clasp((a) => body(t, a), mid, { L: pole, R: pole }));
    return {
      keys: [mk(-30, [-0.15, 0.62, 0.45], [1, -1, 0.3]), mk(25, [0.1, -0.18, 0.36], [1, -0.5, -0.5])],
      effort: lift(0.25), camera: CAM.front, props: [{ type: 'cable', attach: 'hands', grip: 'single', anchor: [-1.05, 2.1, 0.55] }],
    };
  },

  back_extension(params = {}, id = '') {
    if (id === 'bird_dog') {
      const armFwd = W([0.08, 0.05, 1]);
      const armDown = W([0.1, -1, 0.03], [0.08, -1, 0.03]);
      const back = (side) => ({ thigh: dir(-90, 4, side), shin: dir(-90, 2, side), footLocal: [20, 0, 0] });
      const down = (side) => kneeling(0)[side];
      const neutral = quadruped({});
      const a = quadruped({ arms: pair(armDown, armFwd), legs: { L: back('L'), R: down('R') } });
      const b = quadruped({ arms: pair(armFwd, armDown), legs: { L: down('L'), R: back('R') } });
      return {
        keys: [neutral, a, neutral, b], effort: (p) => 0.35 + 0.35 * Math.abs(Math.sin(2 * Math.PI * p)), camera: CAM.floor, props: [],
        // First half: left leg + right arm lift; second half: right leg + left arm (muscle colouring dims the other side in that half).
        work: { phases: [{ from: 0, to: 0.5, legs: 'L', arms: 'R' }, { from: 0.5, to: 1, legs: 'R', arms: 'L' }] },
      };
    }
    // 45° bench: pad on the front of the thighs, top edge just below the hip joint (torso folds forward over the pad edge);
    // the torso rises from below into line with the legs. Pad parallel to the thigh (42°), its face 7.5 cm from the thigh axis.
    // The pad used to be tilted 25° and 16 cm in front of the hips: at the bottom the belly went into the pad, at the top the thighs were in the air.
    const l = (side) => ({ ...straightLeg(dir(-45, 5, side)), footLocal: [-10, 0, 0] });
    // Hands behind the head, elbows out (arm position in the Wu et al. EMG measurement). With arms crossed on the chest the upper arm rotated
    // ~90° internally about its own axis (the palm only reaches the opposite shoulder that way; at least 86° with any elbow direction): linear skinning piled that twist in the deltoid,
    // and the shoulder looked "wrung" (review back_extension #3). In this position the upper arm rises with almost no rotation (≤ 5°).
    const arms = bothArms(reach([0.06, 0.42, -0.05], [1, 0, 0]));
    const mk = (flex) => place(buildPose({ root: { rot: [45, 0, 0] }, axial: { pelvis: [flex, 0, 0], neck: [-10, 0, 0] }, arms, legs: { L: l('L'), R: l('R') } }), { at: ['thigh_L', 'thigh_R'], y: 0.95, z: 0 });
    return {
      // At the bottom the torso hangs down past the pad edge: hip flexed ~92° from the leg line (was 67°: torso only 24° from horizontal).
      keys: [mk(97), mk(0)], effort: lift(0.45), camera: CAM.side,
      props: [{ type: 'hyper', attach: 'fixed', pos: [0, 0, -0.099], padY: 0.74, tilt: 42, ankle: [-0.62, 0.34] }, { type: 'roller', attach: 'ankles', side: 'back' }],
    };
  },

  carry(params = {}, id = '') {
    // Walking: steps in turn; arms carry the load at the sides.
    const arms = bothArms(ARMS.side);
    if (id === 'plate_pinch') {
      const mk = (p) => stand({ arms, axial: { pelvis: [p, 0, 0] } });
      return { keys: [mk(2), mk(3)], effort: hold(0.6), camera: CAM.front, props: [{ type: 'plate', attach: 'hand_L' }, { type: 'plate', attach: 'hand_R' }] };
    }
    const lean = params.unilateral ? { pelvis: [2, 0, 4], chest: [0, 0, 3] } : { pelvis: [2, 0, 0] };
    const body = buildPose({ axial: lean, arms, legs: { L: leg(20, -10, 'L'), R: leg(20, -10, 'R') } });
    const props = params.unilateral ? [{ type: 'dumbbell', attach: 'hand_R' }] : [{ type: 'dumbbell', attach: 'hand_L' }, { type: 'dumbbell', attach: 'hand_R' }];
    // Neutral grip: palms face the torso, dumbbell handle points forward (not sideways).
    return { keys: gait(body), effort: hold(0.7), camera: CAM.side, props, palmDir: [[-1, 0, 0]] };
  },

  neck(params = {}, id = '') {
    // Neck exercises as in real life: lying on a bench the pad ends at the shoulders, head and neck are free; a 5 kg plate wrapped in a
    // towel rests on the forehead (flexion), back of the head (extension) or temple (lateral flexion) and is held by hand.
    // In the standing harness the plate hangs by a chain from a strap around the head; hands on the knees, back flat.
    const neckBend = (x, z = 0) => ({ neck: [x * 0.6, 0, z * 0.6], head: [x * 0.4, 0, z * 0.4] });
    if (id === 'band_neck_rotation') {
      const handsOnThighs = bothArms(reach([0.2, -0.28, 0.3], [1, 0, 0]));
      const mk = (t) => seated({ arms: handsOnThighs, axial: { neck: [0, t * 0.6, 0], head: [0, t * 0.4, 0] } });
      // Band tied to a post at the side, forehead height; the head turns away from the side the band pulls toward.
      const F = fk(mk(0));
      const strap = headPoint(F, STRAP.center);
      const anchor = [strap[0] + 0.85, strap[1], strap[2] + 0.1].map((v) => Math.round(v * 1e3) / 1e3);
      return { keys: [mk(30), mk(-40)], effort: lift(0.25), camera: { ...NECK_CAM, azimuth: 20, height: 1.0 }, props: [SEAT, { type: 'band', attach: 'head', anchor }] };
    }
    if (id === 'lateral_neck_flexion') {
      // Lying on the right side: left hand holds the plate on the left temple, right arm hangs down in front of the bench.
      const legsSide = { L: { ...straightLeg([1, 0.02, 0.05]), footLocal: [10, 0, 0] }, R: { ...straightLeg([1, -0.02, 0.05]), footLocal: [10, 0, 0] } };
      const body = (z, arms) => place(sideLying('R', { arms, legs: legsSide, axial: neckBend(0, z), rhythm: false }), { at: ['pelvis', 'chest'], y: 0.62, z: 0 });
      const lower = reach([0.12, 0.05, 0.55], [1, -1, 0]);
      // Left palm on the outer face of the plate, upper half (near the crown): the elbow does not close too much.
      const g = HEAD_GEAR.side.pos;
      const onPlate = [g[0] + HEAD_PLATE.t / 2 + 0.012, g[1] + 0.06, g[2]];
      const mk = (z) => {
        const arms = handsOn((a) => body(z, a), (F) => ({ L: headWorld(F, onPlate) }), { L: [1, 0.3, 0.6] }, lower);
        return body(z, arms);
      };
      return {
        keys: [mk(15), mk(-35)], effort: lift(0.25), camera: { azimuth: 10, elevation: 16, distance: 2.8, height: 0.6 },
        props: [{ type: 'plate', attach: 'head', at: 'side' }, { type: 'pad', attach: 'under', side: 'right', end: 'shoulders' }],
        // Left palm faces the head (plate) and turns with it as the head tilts (orientPalm 'head'). The hand used to be only positioned (reach), palm
        // direction stayed at the arm's own rotation and the fingers went 3.1 cm into the plate (collision scan 2026-12-19).
        hands: { L: { palm: [-1, 0, 0], frame: 'head' } },
      };
    }
    // Holding the plate with both hands: palms on both sides of the plate, on its outer face; elbows flared. Shoulder girdle rhythm off
    // (rhythm: false): the rhythm raised the shoulder and slid the palm 10 cm off the plate.
    const holdPlate = (body, at) => {
      const g = HEAD_GEAR[at].pos, out = at === 'front' ? 1 : -1, x = HEAD_PLATE.r - 0.025, z = g[2] + out * (HEAD_PLATE.t / 2 + 0.012);
      const pole = at === 'front' ? [1, 0, 0] : [1, 0.5, 0.5];
      return handsOn(body, (F) => ({ L: headWorld(F, [g[0] + x, g[1], z]), R: headWorld(F, [g[0] - x, g[1], z]) }), { L: pole, R: pole });
    };
    if (params.body === 'prone') {
      // Prone, pad ends at the shoulders: head hangs down (flexed) and lifts from the nape.
      const body = (f, arms) => place(prone({ legs: bodyLegs([20, 0, 0]), arms, axial: neckBend(f), rhythm: false }), { at: ['pelvis', 'chest'], y: 0.6, z: 0 });
      const mk = (f) => body(f, holdPlate((a) => body(f, a), 'back'));
      return {
        keys: [mk(40), mk(-30)], effort: lift(0.25), camera: { ...CAM.lying, azimuth: 70 },
        props: [{ type: 'plate', attach: 'head', at: 'back' }, { type: 'pad', attach: 'under', side: 'front', end: 'shoulders' }],
      };
    }
    if (params.body === 'supine') {
      // Supine, pad ends at the shoulders, feet on the bench: head drops back and the chin comes to the chest.
      const feetUp = legs(130, -15, 'narrow');
      const body = (f, arms) => supineBench({ legs: feetUp, arms, axial: neckBend(f), rhythm: false });
      const mk = (f) => body(f, holdPlate((a) => body(f, a), 'front'));
      return {
        keys: [mk(-35), mk(40)], effort: lift(0.25), camera: { ...CAM.lying, azimuth: 70 },
        props: [{ type: 'plate', attach: 'head', at: 'front' }, { type: 'pad', attach: 'under', side: 'back', end: 'shoulders' }],
      };
    }
    // Standing, neck harness: knees slightly bent, hinged 45° forward at the hips, back flat; hands on the knees.
    const body = (f, arms) => buildPose({ legs: legs(22, -10, 'shoulder'), arms, axial: { pelvis: [45, 0, 0], ...neckBend(f) } });
    // Palms just above the kneecap, on the front of the thigh.
    const onKnee = (F, s) => F.pos[`shin_${s}`].clone().lerp(F.pos[`thigh_${s}`], 0.15).add(new THREE.Vector3(0, 0.04, 0.07));
    const mk = (f) => body(f, handsOn((a) => body(f, a), (F) => ({ L: onKnee(F, 'L'), R: onKnee(F, 'R') }), { L: [1, 0, -0.4], R: [1, 0, -0.4] }));
    return { keys: [mk(30), mk(-40)], effort: lift(0.25), camera: NECK_CAM, props: [{ type: 'harness', attach: 'head' }] };
  },
};
