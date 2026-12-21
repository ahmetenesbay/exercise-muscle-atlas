// Representative gym equipment: a tower + pulley + weight stack for cable movements, the machine body for machine
// movements. The positions of the fixed parts are computed once from the movement's first pose (written into the spec);
// the moving parts (arms, pads) are placed from the joints every frame in machines.js.
import * as THREE from 'three';
import { fk } from './fk.js';
import { samplePose } from './pose.js';
import { ANKLE_Y } from './kit.js';
import { LEG_PRESS_RAIL, HACK, CALF_STEP, DIP_BAR_HALF } from './machine-geom.js';
import { gripFrom } from './hands.js';
import { boxSurface, padShift, padClear, envelopeDeepest, PAD_BONES, PAD_SINK } from './envelope.js';
import { legPadCenter, legLeverEnd, hipPadLeverEnd, kneePadPose, LYING_PAD_DROP } from './machines.js';
import { preacherBox, hyperBox } from './props.js';

/** Movement → machine kind. */
export const MACHINE_OF = {
  leg_press: 'leg_press', leg_press_calf_raise: 'leg_press',
  hack_squat: 'hack_squat', standing_calf_raise: 'calf_frame',
  machine_chest_press: 'chest_press', machine_shoulder_press: 'shoulder_press',
  pec_deck_fly: 'pec_deck', reverse_pec_deck: 'rear_delt',
  hip_abduction_machine: 'hip_ab', hip_adduction_machine: 'hip_ab',
  leg_extension: 'leg_ext', seated_leg_curl: 'leg_curl_seated', lying_leg_curl: 'leg_curl_lying',
  seated_calf_raise: 'calf_seated', seated_tibialis_raise: 'tib', glute_ham_raise: 'ghd',
  lat_pulldown: 'pulldown', reverse_grip_lat_pulldown: 'pulldown',
  t_bar_row: 't_bar', machine_torso_rotation: 'torso_rot',
};
/** Machines whose arms are hand-held (the hands wrap the handles). */
const HANDLED = new Set(['chest_press', 'shoulder_press', 'pec_deck', 'rear_delt', 't_bar', 'torso_rot']);
/** Machines with free hands: side handles where the palms are (rigid.js fixes the palms there). */
export const IDLE_HANDS = new Set(['leg_ext', 'leg_curl_seated', 'calf_seated', 'tib', 'hip_ab', 'leg_curl_lying']);

const arr = (v) => v.toArray().map((x) => Math.round(x * 1e4) / 1e4);

/** The tower stands behind the cable's attachment point; if close to the body it is pushed back and the pulley reaches forward on an arm. */
function stationSpec(p, keys, camera) {
  const P = new THREE.Vector3();
  for (const k of keys) P.add(fk(k).pos.pelvis);
  P.divideScalar(keys.length);
  const [ax, ay, az] = p.anchor;
  let hx = ax - P.x, hz = az - P.z;
  const dist = Math.hypot(hx, hz);
  if (dist < 1e-3) { hx = 0; hz = 1; } else { hx /= dist; hz /= dist; }
  // The tower must not come within 25 cm of any joint at any moment of the movement (including between keys).
  const joints = Array.from({ length: 16 }, (_, f) => Object.values(fk(samplePose(keys, f / 16)).pos)).flat();
  const clear = (x, z) => joints.every((j) => Math.hypot(j.x - x, j.z - z) >= 0.25);
  let cx, cz;
  if (p.tower) {
    // The movement pattern gives the tower direction (pulley to tower): the pulley is on the tower's front face and the person stands relative to it (e.g. in a lateral raise
    // the tower is beside the person and the pulley faces them).
    const n = Math.hypot(p.tower[0], p.tower[1]);
    hx = p.tower[0] / n; hz = p.tower[1] / n;
    let off = 0.07;
    while (!clear(ax + hx * off, az + hz * off) && off < 2) off += 0.05;
    cx = ax + hx * off; cz = az + hz * off;
  } else if (dist < 0.6) {
    // Attachment right above the body: the tower can go on any side of the body, a horizontal arm reaches to the pulley.
    // The side facing the camera is not chosen (it would hide the body).
    const az = ((camera?.azimuth ?? 0) * Math.PI) / 180, kx = Math.sin(az), kz = Math.cos(az);
    // If the attachment is in front of the person (pushdown) the tower stands in front and the person faces it: that is how the real station is (the camera rule used to push the tower
    // 0.55 m to the person's side, with the pulley at the end of a diagonal arm passing over the head; visual review, machine comparison C).
    const options = [[hx, hz], [-hz, hx], [hz, -hx], [-hx, -hz]];
    if (hz > 0.7) {
      // The pulley is on the tower's front face (just past the attachment); the cable comes down in front of the tower to the hands.
      let off = 0.07;
      while (!clear(ax + hx * off, az + hz * off) && off < 2) off += 0.05;
      cx = ax + hx * off; cz = az + hz * off;
    } else {
      [hx, hz] = options.find(([x, z]) => x * kx + z * kz <= 0.3) ?? [-kx, -kz];
      let r = 0.35;
      while (!clear(P.x + hx * r, P.z + hz * r) && r < 2) r += 0.05;
      cx = P.x + hx * r; cz = P.z + hz * r;
    }
  } else {
    let off = 0.07;
    while (!clear(ax + hx * off, az + hz * off) && off < 2) off += 0.05;
    cx = ax + hx * off; cz = az + hz * off;
  }
  return {
    type: 'station', attach: 'fixed', anchor: p.anchor, stack: p.type === 'cable',
    column: [cx, cz], dir: [hx, hz], height: Math.max(p.type === 'cable' ? 2.25 : 1.6, ay + 0.15),
  };
}

/** Center (x, z) of the circle through points in the horizontal plane (Kasa method); null if the points are nearly collinear or coincide. */
function arcCenterXZ(pts) {
  let sxx = 0, sxz = 0, szz = 0, sx = 0, sz = 0, sxr = 0, szr = 0, sr = 0;
  const n = pts.length;
  for (const p of pts) {
    const r = p.x * p.x + p.z * p.z;
    sxx += p.x * p.x; sxz += p.x * p.z; szz += p.z * p.z; sx += p.x; sz += p.z; sxr += p.x * r; szr += p.z * r; sr += r;
  }
  // [sxx sxz sx; sxz szz sz; sx sz n] [a b c]' = [sxr szr sr]'  →  center (a/2, b/2)
  const M = [[sxx, sxz, sx], [sxz, szz, sz], [sx, sz, n]], v = [sxr, szr, sr];
  const det = (A) => A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
  const D = det(M);
  if (Math.abs(D) < 1e-12) return null;
  const col = (i) => M.map((row, r) => row.map((x, c) => (c === i ? v[r] : x)));
  const a = det(col(0)) / D, b = det(col(1)) / D;
  const c = [a / 2, b / 2];
  const r = Math.hypot(pts[0].x - c[0], pts[0].z - c[1]);
  return Number.isFinite(r) && r < 1.5 ? c : null;
}

/** Whether both palms are at least 14 cm from both thighs (hip–knee line) in every key. */
function palmsClearOfThighs(keys) {
  const seg = (p, a, b) => {
    const ab = b.clone().sub(a), t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / (ab.lengthSq() || 1)));
    return a.clone().addScaledVector(ab, t).distanceTo(p);
  };
  return keys.every((k) => {
    const F = fk(k);
    const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
    return ['L', 'R'].every((s) => {
      const g = gripFrom(J, s, new THREE.Vector3());
      return ['L', 'R'].every((t) => seg(g, F.pos[`thigh_${t}`], F.pos[`shin_${t}`]) > 0.14);
    });
  });
}

/** Lateral distance (m) from the knee joint to the center of the hip abduction / adduction knee pad (machines.js kneepad: 7 × 22 × 16 cm): the pad does not
 *  go deeper than PAD_SINK into the thigh / shin hull in any phase. */
export const KNEE_PAD = [0.07, 0.22, 0.16];
function kneePadOut(keys, inside, pivots) {
  const phases = Array.from({ length: 16 }, (_, f) => fk(samplePose(keys, f / 16)));
  const c = new THREE.Vector3(), q = new THREE.Quaternion(), M = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  const sink = (o) => phases.some((F) => ['L', 'R'].some((s) => {
    kneePadPose(F.pos[`shin_${s}`], new THREE.Vector3(...pivots[s]), inside, s === 'L' ? 1 : -1, o, c, q);
    return envelopeDeepest(F, boxSurface({ size: KNEE_PAD, center: [0, 0, 0] }, M.compose(c, q, one), 0.02), [`thigh_${s}`, `shin_${s}`]) > PAD_SINK;
  }));
  let o = 0.08;
  while (o < 0.2 && sink(o)) o += 0.005;
  return Math.round(o * 1e3) / 1e3;
}

function machineSpec(kind, keys, id) {
  const F = fk(keys[0]);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.chest);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat.chest);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.chest); // left side of the body (+x)
  if (kind === 'torso_rot') {
    // In torso rotation the chest faces sideways in the first pose: the machine direction is taken from the pelvis (seat and base do not rotate with the torso).
    fwd.set(0, 0, 1).applyQuaternion(F.quat.pelvis);
    up.set(0, 1, 0).applyQuaternion(F.quat.pelvis);
    right.set(1, 0, 0).applyQuaternion(F.quat.pelvis);
  }
  const spec = { type: 'machine', kind, attach: HANDLED.has(kind) ? 'hands' : 'machine', fwd: arr(fwd), up: arr(up), side: arr(right) };
  // The frame (seat, base, posts) is built from these reference points.
  spec.pelvis = arr(F.pos.pelvis);
  const mid = F.pos.pelvis.clone().lerp(F.pos.neck, 0.45);
  // Back pad: the back skin is ~10 cm behind the spine joints; the pad is 7 cm thick. Chest pad (reverse pec deck) in front of the chest. Final positions
  // in seatMachinePads using the movement's final keys (rests on the outermost part of the body).
  spec.backrest = arr(mid.clone().addScaledVector(fwd, -0.13));
  spec.chestPad = arr(mid.clone().addScaledVector(fwd, 0.16).addScaledVector(up, 0.08));
  const sh = (s) => F.pos[`upperarm_${s}`];
  const sgn = { L: 1, R: -1 };
  const pivot = (s, o, u, f) => arr(sh(s).clone().addScaledVector(right, sgn[s] * o).addScaledVector(up, u).addScaledVector(fwd, f));
  if (kind === 'chest_press') spec.pivots = { L: pivot('L', 0.14, 0.38, -0.2), R: pivot('R', 0.14, 0.38, -0.2) };
  if (kind === 'shoulder_press') spec.pivots = { L: pivot('L', 0.16, 0.05, -0.32), R: pivot('R', 0.16, 0.05, -0.32) };
  if (kind === 'pec_deck') spec.pivots = { L: pivot('L', 0, 0.7, -0.02), R: pivot('R', 0, 0.7, -0.02) };
  if (kind === 'rear_delt') spec.pivots = { L: pivot('L', 0, 0.7, 0.12), R: pivot('R', 0, 0.7, 0.12) };
  if (kind === 'torso_rot') {
    // Rotation axis is vertical through the pelvis; its bearing is above the head. The yoke reaches from behind and above the shoulders to the handles.
    spec.axisTop = arr(new THREE.Vector3(F.pos.pelvis.x, F.pos.head.y + 0.36, F.pos.pelvis.z));
    spec.shoulderY = Math.round(((sh('L').y + sh('R').y) / 2) * 1e4) / 1e4;
  }
  const knees = F.pos.shin_L.clone().add(F.pos.shin_R).multiplyScalar(0.5);
  const hips = F.pos.thigh_L.clone().add(F.pos.thigh_R).multiplyScalar(0.5);
  spec.knees = arr(knees);
  // For the seat's front edge: the rearmost position of the knee (both knees, all phases) along the machine's forward direction (the seat extends to the knee).
  const yaw = fwd.clone().setY(0).normalize();
  spec.kneeReach = Math.round(Math.min(...Array.from({ length: 17 }, (_, f) => fk(samplePose(keys, f / 16)))
    .flatMap((P) => ['L', 'R'].map((s) => P.pos[`shin_${s}`].dot(yaw)))) * 1e4) / 1e4;
  spec.feet = arr(F.pos.foot_L.clone().add(F.pos.foot_R).multiplyScalar(0.5));
  if (kind === 'hip_ab') {
    spec.pads = id === 'hip_adduction_machine' ? 'inside' : 'outside';
    // Pivots are under the seat (the arms pass under the seat, not under the thigh); on the inner pad (adduction) the right arm runs 4 cm
    // lower: the arms cross over and under, so when the knees meet the pads touch but the arms do not collide.
    const inside = spec.pads === 'inside';
    const py = { L: F.pos.pelvis.y - 0.24, R: F.pos.pelvis.y - (inside ? 0.28 : 0.24) };
    // The pivot's horizontal position is the center of the arc the knee traces (over the rep; least-squares circle fit): the arm stays rigid and
    // its end stays beside the knee in every phase.
    spec.pivots = {};
    for (const s of ['L', 'R']) {
      const c = arcCenterXZ(Array.from({ length: 16 }, (_, f) => fk(samplePose(keys, f / 16)).pos[`shin_${s}`])) ?? [F.pos[`thigh_${s}`].x, F.pos[`thigh_${s}`].z];
      spec.pivots[s] = [Math.round(c[0] * 1e4) / 1e4, Math.round(py[s] * 1e4) / 1e4, Math.round(c[1] * 1e4) / 1e4];
    }
    // Rigid arm: rotates about the pivot's vertical axis; runs horizontally under the seat and rises to the knee pad (on the outer pad beside the
    // outer side of the knee, on the inner pad from under the pad).
    // The knee pad touches the side of the knee without going into it: the pad center is padOut to the side of the knee joint (envelope.js; used to be a fixed 8 cm with the pad
    // 5–7 cm inside the thigh; collision scan 2026-12-18).
    spec.padOut = kneePadOut(keys, inside, spec.pivots);
    const end = (s) => {
      const sg = s === 'L' ? 1 : -1, p = new THREE.Vector3(...spec.pivots[s]), c = new THREE.Vector3();
      const side = kneePadPose(F.pos[`shin_${s}`], p, inside, sg, spec.padOut, c, new THREE.Quaternion());
      return arr(hipPadLeverEnd(c, inside, sg, side).sub(p));
    };
    spec.lever = { axis: [0, 1, 0], style: 'drop', handle: false, end: { L: end('L'), R: end('R') } };
    // Foot plate: the soles slide on it over the rep (there was none before, the feet were ~9 cm in the air; visual review, machine comparison M1). Its top face
    // is at the sole in the phase where the sole is lowest; it covers the whole area the feet open and close over (17 cm to the side of the ankle, 22 cm front, 10 cm back).
    const ft = Array.from({ length: 17 }, (_, f) => fk(samplePose(keys, f / 16))).flatMap((P) => [P.pos.foot_L, P.pos.foot_R]);
    const r4 = (v) => Math.round(v * 1e4) / 1e4;
    spec.footPlate = {
      top: r4(Math.min(...ft.map((p) => p.y)) - ANKLE_Y), halfX: r4(Math.max(...ft.map((p) => Math.abs(p.x))) + 0.17),
      z0: r4(Math.min(...ft.map((p) => p.z)) - 0.1), z1: r4(Math.max(...ft.map((p) => p.z)) + 0.22),
    };
  }
  // The arm of the leg machines is rigid and short; the pivot is on the axis of the working joint, beside the seat / bench (x = ±0.24):
  // at the knee for leg extension / curl, at the ankle for tibialis. In seated calf the knee pad arm runs from a pivot in front of the seat along the
  // thigh (the pad rises on a small arc as the heel lifts).
  const J0 = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
  if (['leg_ext', 'leg_curl_seated', 'leg_curl_lying'].includes(kind)) spec.leverPivot = arr(knees.clone().add(new THREE.Vector3(0.24, 0, 0)));
  if (kind === 'tib') spec.leverPivot = arr(F.pos.foot_L.clone().add(F.pos.foot_R).multiplyScalar(0.5).add(new THREE.Vector3(0.24, 0, 0)));
  if (kind === 'calf_seated') spec.leverPivot = arr(legPadCenter(kind, J0, new THREE.Vector3()).add(new THREE.Vector3(0.24, 0, -0.36)));
  if (kind === 'calf_seated') {
    // Step (machine-geom.js CALF_STEP): top face at a fixed height, back edge just behind the ball of the foot; heel free.
    const edge = (s) => new THREE.Vector3(0, -ANKLE_Y, CALF_STEP.edge).applyQuaternion(F.quat[`foot_${s}`]).add(F.pos[`foot_${s}`]).z;
    spec.footStep = { top: CALF_STEP.top, z0: Math.round((Math.min(edge('L'), edge('R')) - 0.01) * 1e4) / 1e4 };
  }
  if (spec.leverPivot) {
    const lp = new THREE.Vector3(...spec.leverPivot);
    const end = (s) => arr(legLeverEnd(kind, J0, lp.clone().setX(lp.x * (s === 'L' ? 1 : -1)), s));
    spec.lever = { axis: [1, 0, 0], style: 'axle', handle: false, end: { L: end('L'), R: end('R') } };
  }
  if (kind === 'leg_curl_lying') {
    spec.neck = arr(F.pos.neck); spec.chest = arr(F.pos.chest);
    // Handles in front of the bench's front end, on both sides, below the pad surface (along x, overhand grip): the hands reach forward beside the head.
    const top = F.pos.chest.y - LYING_PAD_DROP;
    const at = (sg) => arr(new THREE.Vector3(0.22 * sg, top - 0.1, F.pos.neck.z + 0.25));
    spec.handleAt = { L: at(1), R: at(-1) };
  }
  // Side handles on machines where the hands are free (seated leg machines, lying leg curl): the palms hold them.
  // If the palm rests on / beside the thigh (hands on legs), no handle is built: the handle and its post would go into the leg.
  if (IDLE_HANDS.has(kind) && (kind === 'leg_curl_lying' || palmsClearOfThighs(keys))) spec.sideHandles = true;
  // Leg press: handles reaching forward on both sides of the seat at hip level (they used to be drawn but the hands were on the knees / in the air).
  if (kind === 'leg_press') {
    const at = (sg) => arr(F.pos.pelvis.clone().add(new THREE.Vector3(0.32 * sg, 0.11, -0.11)));
    spec.handleAt = { L: at(1), R: at(-1) };
    spec.handleAxis = [0, 0, 1];
    spec.sideHandles = true;
  }
  // Hack squat / standing calf: handles reaching forward outside the shoulder pads; they slide with the pads (fixed in the chest frame).
  if (kind === 'hack_squat' || kind === 'calf_frame') { spec.sideHandles = true; spec.handleFrame = 'chest'; }
  if (kind === 'leg_curl_seated' || kind === 'pulldown' || kind === 'ghd') {
    // Roller holding the thigh: just behind the knees, on top of the thigh (under it on the GHD).
    const along = knees.clone().sub(hips).normalize();
    const n = new THREE.Vector3(0, 1, 0).addScaledVector(along, -along.y).normalize();
    // The pad touches the top of the thigh without going into it: thigh radius (~7 cm) + pad radius (5 cm).
    spec.thighPad = arr(knees.clone().addScaledVector(along, -0.1).addScaledVector(n, kind === 'ghd' ? -0.09 : 0.125));
  }
  // Axis of the GHD ankle roller (same point as props.js rollerAt 'ankles' / 'back': the feet are fixed): the frame reaches to it.
  if (kind === 'ghd') spec.ankleRoller = arr(F.pos.foot_L.clone().add(F.pos.foot_R).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.08, -0.07).applyQuaternion(F.quat.shin_L)));
  if (kind === 'leg_press') {
    const feet = (P) => P.foot_L.clone().add(P.foot_R).multiplyScalar(0.5);
    // The sled is fixed at 45° (machine-geom.js; the movement pose pushes the feet in this direction). It used to be derived from the foot path: the same machine was built at
    // 53° in the leg press and 40° in the calf raise (visual review, machine comparison B M1).
    spec.rail = [...LEG_PRESS_RAIL];
    spec.railAt = arr(feet(F.pos).addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat.foot_L), -0.11));
  }
  if (kind === 'hack_squat' || kind === 'calf_frame') {
    // Shoulder pads slide on rails: the rails are behind the shoulders, along the movement direction.
    // In the hack squat the sled is fixed: it rises at 45° toward the back of the person (machine-geom.js HACK; it used to be derived from the hip path and rose
    // toward the front, visual review, machine comparison B M1). In the standing calf it is vertical (from the neck path).
    const tops = keys.map((k) => fk(k).pos[kind === 'hack_squat' ? 'pelvis' : 'neck']);
    const lo = tops.reduce((a, b) => (b.y < a.y ? b : a)), hi = tops.reduce((a, b) => (b.y > a.y ? b : a));
    const t = hi.clone().sub(lo);
    spec.rail = kind === 'hack_squat' ? [...HACK.rail] : arr(t.lengthSq() > 1e-4 ? t.normalize() : new THREE.Vector3(0, 1, 0));
    // Rails are behind the shoulders: in the hack squat behind the back pad (pad front face on the back, rear face ~18 cm behind the pelvis–neck line),
    // 24 cm perpendicular to the sled; in the standing calf 20 cm behind the shoulders.
    const back = kind === 'hack_squat' ? new THREE.Vector3(0, -HACK.rail[2], HACK.rail[1]).negate() : fwd.clone().negate();
    const off = kind === 'hack_squat' ? 0.24 : 0.2;
    spec.railAt = { L: arr(sh('L').clone().addScaledVector(back, off)), R: arr(sh('R').clone().addScaledVector(back, off)) };

    if (kind === 'hack_squat') {
      // Angled foot platform: under the soles (ANKLE_Y below the ankle, along the sole normal), toe side up.
      const n = new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat.foot_L);
      const c = F.pos.foot_L.clone().add(F.pos.foot_R).multiplyScalar(0.5).addScaledVector(n, -ANKLE_Y);
      spec.footPlate = { point: arr(c), normal: arr(n) };
    }
  }
  return spec;
}

/**
 * The machine's back / chest pad rests on the outermost part of the body over the rep (envelope.js padShift; last step of the pipeline: after the arms
 * sit on the side handles and the feet on the plate). At a fixed distance from the joint the shoulder blades were 2 cm inside the back pad, and in the reverse
 * pec deck the chest was 2.3 and the arms 4.8 cm inside the pad (collision scan 2026-12-18). The pelvis hull is ignored when seated (the buttock flesh turns with the thigh, a
 * hull turning with the pelvis hangs down into the seat).
 * @param {import('./patterns.js').Motion} motion
 */
export function seatMachinePads(motion) {
  const i = (motion.props ?? []).findIndex((p) => p.type === 'machine');
  if (i < 0) return motion;
  const spec = motion.props[i];
  if (spec.kind === 'leg_curl_lying') return seatLyingPads(motion, i);
  if (spec.kind === 'ghd') return seatGhd(motion, i);
  const back = BACK_PAD[spec.kind], chest = spec.kind === 'rear_delt';
  if (!back && !chest && spec.kind !== 'hack_squat') return motion;
  const fwd = new THREE.Vector3(...spec.fwd), up = new THREE.Vector3(...spec.up);
  const phases = Array.from({ length: 16 }, (_, f) => fk(samplePose(motion.keys, f / 16)));
  const bones = PAD_BONES.filter((b) => b !== 'pelvis');
  // face: the pad's contact face; n: outward from the body (into the pad); the pad box is t thick from the contact face along n, its center that much up.
  const box = (face, n, [w, h, t, o]) => {
    const c = face.clone().addScaledVector(n, t / 2).addScaledVector(up, o), yAx = up.clone().addScaledVector(n, -up.dot(n)).normalize();
    const M = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(yAx, n), yAx, n).setPosition(c);
    return boxSurface({ size: [w, h, t], center: [0, 0, 0] }, M);
  };
  const seat = (face, n, dims, b = bones) => face.addScaledVector(n, padShift(phases, box(face, n, dims), n, b));
  const padDepth = (Fs, face, dims, b) => Math.max(...Fs.map((F) => envelopeDeepest(F, box(face, fwd, dims), b)));
  const out = { ...spec };
  // Pad face: for the back pad spec.backrest + 3 cm forward, for the chest pad spec.chestPad − 3 cm (machines.js drawing).
  if (spec.kind === 'hack_squat' && spec.footPlate) {
    // The rubber face of the angled foot platform rests against the soles (envelope.js padClear): at a fixed ANKLE_Y below the ankle the outer edge of the sole
    // was 3.9 cm inside the rubber (2026-12-19).
    const n = new THREE.Vector3(...spec.footPlate.normal), c0 = new THREE.Vector3(...spec.footPlate.point);
    const al = new THREE.Vector3(0, n.z, -n.y).multiplyScalar(n.y > 0 ? -1 : 1), x = new THREE.Vector3().crossVectors(al, n).normalize();
    const pts = [];
    for (let i = 0; i <= 31; i++) for (let k = 0; k <= 24; k++) pts.push(c0.clone().addScaledVector(al, 0.05 - 0.24 + k * 0.02).addScaledVector(x, -0.31 + i * 0.02));
    const down = n.clone().negate();
    out.footPlate = { ...spec.footPlate, point: arr(c0.addScaledVector(down, padClear(phases, pts, down, ['foot_L', 'foot_R']))) };
  }
  if (spec.kind === 'leg_press') {
    // Seat (horizontal, 0.4 × 0.44 m, 9 cm thick; top face 9 cm below the pelvis) rests against the hips: in the 45° leaning calf raise pose the pelvis
    // hull was 3.4 cm inside the seat (2026-12-19).
    const P = new THREE.Vector3(...spec.pelvis), top = P.clone().add(new THREE.Vector3(0, -0.09, -0.08));
    const slab = boxSurface({ size: [0.4, 0.09, 0.44], center: [0, 0, 0] }, new THREE.Matrix4().makeTranslation(top.x, top.y - 0.045, top.z), 0.02);
    out.seatY = Math.round((top.y - padShift(phases, slab, new THREE.Vector3(0, -1, 0), ['pelvis', 'thigh_L', 'thigh_R'], { out: true })) * 1e4) / 1e4;
  }
  if (back) out.backrest = arr(seat(new THREE.Vector3(...spec.backrest).addScaledVector(fwd, 0.03), fwd.clone().negate(), back).addScaledVector(fwd, -0.03));
  if (chest) {
    // The chest pad rests against the chest; the arms pass over it: its top edge is low enough not to touch the arms (it used to be at neck height,
    // and the forward-reaching arms were 4.8 cm inside the pad).
    // Its bottom edge does not touch the thighs (seated, the thighs extend forward under the pad). Its height is shortened from 46 cm to as little as 26 cm.
    const face = seat(new THREE.Vector3(...spec.chestPad).addScaledVector(fwd, -0.03), fwd.clone(), [0.34, 0.46, 0.07, 0], TRUNK);
    const arms = ['upperarm_L', 'upperarm_R', 'forearm_L', 'forearm_R'], legs = ['thigh_L', 'thigh_R'];
    let top = 0.23, bot = -0.23;
    const at = (a, b) => [face.clone().addScaledVector(up, (a + b) / 2), [0.34, a - b, 0.07, 0]];
    while (top - bot > 0.26 && padDepth(phases, ...at(top, bot), arms) > PAD_SINK) top -= 0.01;
    while (top - bot > 0.26 && padDepth(phases, ...at(top, bot), legs) > PAD_SINK) bot += 0.01;
    const [c] = at(top, bot);
    out.chestPad = arr(c.addScaledVector(fwd, 0.03));
    out.chestPadH = Math.round((top - bot) * 1e3) / 1e3;
  }
  const props = motion.props.slice();
  props[i] = out;
  return { ...motion, props };
}
/**
 * The pad of fixed equipment (preacher, hyperextension bench) rests on the body over the rep without going into it (envelope.js; last step of the pipeline).
 * The pattern placed the pad at a fixed distance from the joints: the armpit end of the preacher pad was 16 cm inside the chest, and in the bottom phase of the
 * back extension the belly and groin were 11 cm inside the hyper pad (collision scan 2026-12-19).
 * - Preacher: the upper arms rest on the pad face (both directions); the armpit end is shortened until it touches the chest (the chest rests on the
 *   pad's top edge).
 * - Hyper: the pad moves away from the hip along the thigh (the torso folds forward off its edge, belly and groin pass over the pad), then
 *   the thighs rest on its face.
 * @param {import('./patterns.js').Motion} motion
 */
export function seatFixedPads(motion) {
  if (!(motion.props ?? []).some((p) => p.type === 'preacher' || p.type === 'hyper' || p.type === 'foot_plate')) return motion;
  const Fs = Array.from({ length: 16 }, (_, f) => fk(samplePose(motion.keys, f / 16)));
  const surf = (bx) => boxSurface({ size: bx.size, center: [0, 0, 0] }, bx.M, 0.02);
  const deepest = (pts, bones) => Math.max(...Fs.map((F) => envelopeDeepest(F, pts, bones)));
  const props = motion.props.map((p) => {
    if (p.type === 'preacher') {
      const ARMS = ['upperarm_L', 'upperarm_R'];
      const trunk = PAD_BONES.filter((b) => !/^(upperarm|forearm)_/.test(b));
      const a0 = new THREE.Vector3(...p.a), b = new THREE.Vector3(...p.b), a = a0.clone();
      const box = () => preacherBox({ a: a.toArray(), b: b.toArray() });
      const { dir } = box(), span = a0.distanceTo(b) - 0.05;
      // The armpit end is shortened toward the elbow (bisection; only shortens): the chest touches the end of the pad.
      const shorten = () => {
        const from = a0.distanceTo(a);
        if (deepest(surf(box()), trunk) <= PAD_SINK) return;
        let lo = from, hi = span;
        for (let i = 0; i < 14; i++) {
          const m = (lo + hi) / 2;
          a.copy(a0).addScaledVector(dir, m);
          if (deepest(surf(box()), trunk) <= PAD_SINK) hi = m; else lo = m;
        }
        a.copy(a0).addScaledVector(dir, hi);
      };
      for (let it = 0; it < 3; it++) {
        shorten();
        const { n } = box(), k = padShift(Fs, surf(box()), n.clone().negate(), ARMS);
        a0.addScaledVector(n, -k); a.addScaledVector(n, -k); b.addScaledVector(n, -k);
      }
      shorten();
      // The base tube on the floor (x ±0.3, radius 2.4 cm) is in front of the feet: it used to be under the elbow, and the feet stepped on it when the torso
      // leaned forward.
      const LEGS = ['foot_L', 'foot_R', 'shin_L', 'shin_R'];
      const tube = (z) => Array.from({ length: 31 }, (_, i) => new THREE.Vector3(-0.3 + i * 0.02, 0.025, z));
      let baseZ = b.z - 0.05;
      while (baseZ < b.z + 0.5 && deepest(tube(baseZ), LEGS) > -0.03) baseZ += 0.01;
      return { ...p, a: arr(a), b: arr(b), baseZ: Math.round(baseZ * 1e4) / 1e4 };
    }
    if (p.type === 'foot_plate') {
      // Cable row foot plate: its rubber face (spec.pos, normal spec.normal) rests against the soles. Placed using the fixed SOLE point of the sole, the edge of the
      // turned-out sole was 2.8 cm inside the rubber (2026-12-19).
      const n = new THREE.Vector3(...p.normal).normalize(), along = new THREE.Vector3(1, 0, 0).cross(n).normalize(), c = new THREE.Vector3(...p.pos);
      const [w, h] = p.size ?? [0.6, 0.4], pts = [];
      for (let i = 0; i <= 28; i++) for (let k = 0; k <= 18; k++) pts.push(c.clone().addScaledVector(new THREE.Vector3(1, 0, 0), (w - 0.04) * (i / 28 - 0.5)).addScaledVector(along, (h - 0.04) * (k / 18 - 0.5)));
      const down = n.clone().negate();
      // Sink allowance 1.3 cm (rubber + sole): at 0.5 cm the heel of the turned-out sole stayed 2.2 cm off the plate (back-pull.test.js).
      return { ...p, pos: arr(c.addScaledVector(down, padClear(Fs, pts, down, ['foot_L', 'foot_R'], 0.013))) };
    }
    if (p.type === 'hyper') {
      const trunk = ['pelvis', 'spine', 'chest'], thighs = ['thigh_L', 'thigh_R'];
      let q = { ...p, pos: [...p.pos] };
      const moved = (v) => ({ ...q, pos: [q.pos[0], q.pos[1], q.pos[2] + v.z], padY: (q.padY ?? 0.82) + v.y });
      for (let it = 0; it < 3; it++) {
        const { up, fw } = hyperBox(q);
        // Make the torso pass the pad's top edge: move the pad down along the thigh (bisection, at most 25 cm).
        if (deepest(surf(hyperBox(q)), trunk) > PAD_SINK) {
          let lo = 0, hi = 0.25;
          for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (deepest(surf(hyperBox(moved(fw.clone().multiplyScalar(-m)))), trunk) <= PAD_SINK) hi = m; else lo = m; }
          q = moved(fw.clone().multiplyScalar(-hi));
        }
        const k = padShift(Fs, surf(hyperBox(q)), up.clone().negate(), thighs);
        q = moved(up.clone().multiplyScalar(-k));
      }
      const r = (v) => Math.round(v * 1e4) / 1e4;
      return { ...q, pos: q.pos.map(r), padY: r(q.padY) };
    }
    return p;
  });
  return { ...motion, props };
}

/**
 * Lying leg curl: torso pad and thigh pad (horizontal) under the body, resting against it. The top of the torso pad used to be a fixed
 * 11 cm below the chest joint: the front of the chest (~15 cm from the joint) was 6.8 cm inside the pad, belly and pelvis 3.5 cm (collision scan 2026-12-19).
 * Heights are set so the deepest sink over all phases of the rep is PAD_SINK (envelope.js padShift, downward).
 */
function seatLyingPads(motion, i) {
  const spec = motion.props[i];
  const Fs = Array.from({ length: 16 }, (_, f) => fk(samplePose(motion.keys, f / 16)));
  const F0 = Fs[0], down = new THREE.Vector3(0, -1, 0);
  const knee = (F0.pos.shin_L.z + F0.pos.shin_R.z) / 2, pel = F0.pos.pelvis.z, neck = F0.pos.neck.z;
  // Horizontal pad: from z0 to z1, width w, top face at y, 7 cm thick.
  const slab = (z0, z1, y, w) => boxSurface({ size: [w, 0.07, Math.abs(z1 - z0)], center: [0, 0, 0] }, new THREE.Matrix4().makeTranslation(0, y - 0.035, (z0 + z1) / 2), 0.02);
  const fit = (z0, z1, y0, w, bones) => y0 - padShift(Fs, slab(z0, z1, y0, w), down, bones);
  const out = { ...spec };
  const padTop = fit(pel + 0.04, neck - 0.02, F0.pos.chest.y - LYING_PAD_DROP, 0.34, ['pelvis', 'spine', 'chest', 'neck', 'head', 'clavicle_L', 'clavicle_R']);
  const thighTop = fit(knee + 0.07, pel + 0.04, (F0.pos.pelvis.y + (F0.pos.shin_L.y + F0.pos.shin_R.y) / 2) / 2 - 0.08, 0.3, ['thigh_L', 'thigh_R']);
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  out.padTop = r4(padTop);
  out.thighTop = r4(thighTop);
  // Handles stay in place (the hands are seated on them: hands.js).
  const props = motion.props.slice();
  props[i] = out;
  return { ...motion, props };
}
/**
 * GHD: the knee pad rests under the thighs, the foot plate against the soles (envelope.js padShift; all phases). The pad used to be a fixed 9 cm
 * below the knee joint and the plate 6 cm below the ankle: at the bottom the thighs were 4.7 cm inside the pad and the soles 4 cm inside the rubber (collision scan
 * 2026-12-19). spec.thighPad is the new center, spec.plateShift is the plate's shift along the knee→foot direction (m; machines.js).
 */
function seatGhd(motion, i) {
  const spec = motion.props[i];
  const Fs = Array.from({ length: 16 }, (_, f) => fk(samplePose(motion.keys, f / 16)));
  const t = new THREE.Vector3(...spec.thighPad), f = new THREE.Vector3(...spec.feet);
  const along = f.clone().sub(t).setY(0).normalize();
  const boxAt = (c, size, up, fwd, step = 0.02) => {
    const z = fwd.clone().addScaledVector(up, -fwd.dot(up)).normalize(), x = new THREE.Vector3().crossVectors(up, z);
    return boxSurface({ size, center: [0, 0, 0] }, new THREE.Matrix4().makeBasis(x, up, z).setPosition(c), step);
  };
  const Y = new THREE.Vector3(0, 1, 0);
  const k = padShift(Fs, boxAt(t, [0.44, 0.1, 0.26], Y, along), Y.clone().negate(), ['thigh_L', 'thigh_R', 'shin_L', 'shin_R']);
  const pad = t.clone().addScaledVector(Y, -k);
  // Rubber face (machines.js): plate point (foot, 6 cm down) + along × 0.06, 1.2 cm thick.
  const rubber = new THREE.Vector3(f.x, f.y - 0.06, f.z).addScaledVector(along, 0.06);
  const face = boxAt(rubber, [0.42, 0.32, 0.012], Y, along, 0.01), FEET = ['foot_L', 'foot_R'];
  const shift = padClear(Fs, face, along, FEET);
  const props = motion.props.slice();
  props[i] = { ...spec, thighPad: arr(pad), plateShift: Math.round(shift * 1e4) / 1e4 };
  return { ...motion, props };
}

/** Machines with a back pad: pad width, length, thickness, upward offset of its center from spec.backrest (m; machines.js drawing). */
const TRUNK = ['spine', 'chest', 'neck', 'head', 'clavicle_L', 'clavicle_R'];
const BACK_PAD = Object.fromEntries([
  ...['chest_press', 'shoulder_press', 'pec_deck', 'hip_ab', 'leg_ext', 'leg_curl_seated', 'calf_seated'].map((k) => [k, [0.36, 0.62, 0.07, 0]]),
  ['leg_press', [0.4, 0.72, 0.075, -0.02]],
]);

/**
 * Adds tower / machine equipment to the movement.
 * @param {import('./patterns.js').Motion} motion
 * @param {string} exerciseId
 */
export function addEquipment(motion, exerciseId) {
  const extra = [];
  let props = motion.props;
  const kind = MACHINE_OF[exerciseId];
  // The machine has its own seat / back pad: the generic one-legged seat is not drawn.
  if (kind && !['leg_press', 'hack_squat', 'calf_frame', 'leg_curl_lying', 'ghd'].includes(kind)) props = props.filter((p) => !(p.type === 'bench' && p.attach === 'seat'));
  // Lying leg curl: the bench is part of the machine (torso and thigh pad, frame); the generic pad is not drawn.
  // Leg press: the seat and 45° back pad belong to the machine (machines.js); the generic back pad + hip seat overlapped them (visual review, machine comparison B M2).
  if (kind === 'leg_curl_lying' || kind === 'leg_press') props = props.filter((p) => !(p.type === 'pad' && p.attach === 'under'));
  // Distinguish the cable bar (lat pulldown) from the pull-up bar: a cable eye instead of a wall flange.
  if (props.some((p) => p.type === 'cable' && p.attach === 'hands' && p.anchor)) props = props.map((p) => (p.type === 'pullup_bar' ? { ...p, variant: 'lat' } : p));
  for (const p of props) {
    // The lat pulldown pulley is on the machine's own tower (machines.js): no separate cable tower is built.
    if ((p.type === 'cable' || p.type === 'band') && p.anchor && kind !== 'pulldown') extra.push(stationSpec(p, motion.keys, motion.camera));
    if (p.type === 'landmine') extra.push({ type: 'station', attach: 'fixed', anchor: p.anchor, landmine: true, column: [p.anchor[0], p.anchor[2]], dir: [0, 1], height: 0.12 });
    if ((p.type === 'pullup_bar' && p.variant !== 'lat') || p.type === 'dip_bars') extra.push(rigSpec(p, motion.keys));
  }
  // Back extension bench: foot plate under the soles, in the sole plane (its face toward the feet); the ankle roller holds from above.
  // There was no plate before and the feet only hung on the roller (visual review, machine comparison C M1).
  props = props.map((p) => {
    if (p.type !== 'hyper' || p.footPlate) return p;
    const F = fk(motion.keys[0]), c = new THREE.Vector3(), n = new THREE.Vector3();
    for (const s of ['L', 'R']) {
      c.add(new THREE.Vector3(0, -ANKLE_Y, 0.045).applyQuaternion(F.quat[`foot_${s}`]).add(F.pos[`foot_${s}`]));
      n.add(new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat[`foot_${s}`]));
    }
    const r = (v) => Math.round(v * 1e4) / 1e4;
    return { ...p, footPlate: { point: c.multiplyScalar(0.5).toArray().map(r), normal: n.setX(0).normalize().toArray().map(r) } };
  });
  // Cable row: seat, foot plate and tower are one machine. A lengthwise floor beam from the tower base to behind the seat (machines.js
  // createStation spec.base); the three used to be separate pieces on the floor not connected to each other (visual review, machine comparison C M1).
  if (props.some((p) => p.type === 'foot_plate') && props.some((p) => p.type === 'bench' && p.attach === 'seat')) {
    const st = extra.find((e) => e.type === 'station' && e.stack);
    if (st) {
      const P = fk(motion.keys[0]).pos.pelvis, d = new THREE.Vector3(st.column[0] - P.x, 0, st.column[1] - P.z).normalize();
      st.base = [P.x - d.x * 0.35, P.z - d.z * 0.35].map((v) => Math.round(v * 1e4) / 1e4);
    }
  }
  // A pull-up bar with a frame is fixed in the world (rigid.js pulls the grips to the same place in every phase): if `fixed` was forgotten in the pattern,
  // the bar slid with the hands and separated from the beam (hanging leg raise).
  if (props.some((p) => p.type === 'pullup_bar' && p.variant !== 'lat' && !p.fixed)) props = props.map((p) => (p.type === 'pullup_bar' && p.variant !== 'lat' ? { ...p, fixed: true } : p));
  if (kind) {
    const spec = machineSpec(kind, motion.keys, exerciseId);
    // Rigid arm: rigid.js chooses the pivots to fit the palm arc (fixed pivot-to-handle distance).
    if (motion.leverPivots && spec.pivots) spec.pivots = motion.leverPivots;
    extra.push(spec);
  }
  return extra.length || props !== motion.props ? { ...motion, props: [...props, ...extra] } : motion;
}

/** Pull-up / dip frame: the bar at the height and width the hand holds it, from the first pose. */
function rigSpec(p, keys) {
  const F = fk(keys[0]);
  const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
  const L = gripFrom(J, 'L', new THREE.Vector3()), R = gripFrom(J, 'R', new THREE.Vector3());
  if (p.type === 'dip_bars') {
    // Bars at fixed spacing (machine-geom.js DIP_BAR_HALF), relative to the middle of the grips; the pose puts the hands on these axes (push.js dip).
    const r = (v) => Math.round(v * 1e4) / 1e4, c = L.clone().add(R).multiplyScalar(0.5), y = r(c.y - 0.03);
    return { type: 'rig', kind: 'dip', attach: 'fixed', bars: [[r(c.x + DIP_BAR_HALF), y, r(L.z)], [r(c.x - DIP_BAR_HALF), y, r(R.z)]], len: 0.6 };
  }
  const c = L.clone().add(R).multiplyScalar(0.5);
  return { type: 'rig', kind: 'pullup', attach: 'fixed', center: arr(c), width: 1.3 };
}
