// Movement patterns: catalog pattern + params → loop key poses, effort curve, camera, equipment.
// One rep lasts REP_SECONDS; phase 0..1. Keys are equally spaced (see samplePose).
import * as THREE from 'three';
import { buildPose, legs, bothArms, pair, reach, ARMS, RACK, bell, lift, CAM } from './kit.js';
import { LEGS, hackSquat } from './patterns/legs.js';
import { PUSH } from './patterns/push.js';
import { PULL } from './patterns/pull.js';
import { ARMS_PATTERNS } from './patterns/arms.js';
import { CORE } from './patterns/core.js';
import { fitHands, handFitter, cableAligner, gripPoint } from './hands.js';
import { CRATE_RUBBER } from './props.js';
import { samplePose } from './pose.js';
import { addEquipment, MACHINE_OF, seatMachinePads, seatFixedPads } from './equipment.js';
import { rigidify } from './rigid.js';
import { plantFeet, FEET_MOVE, clearFloor, keepKnees, holdFeet, liftSwing } from './plant.js';
import { clearBody } from './clear-body.js';
import { fk } from './fk.js';

export { dir, reach, BACK_BAR, SHOULDER_L, UPPER_ARM, FOREARM } from './kit.js';

/**
 * Equipment: type barbell|ez_bar|dumbbell|kettlebell|plate|bench|pad|box|pullup_bar|dip_bars|roller|platform|cable|band;
 * attach: back|hands|hand_L|hand_R|seat|under|fixed|dip|ankles|knees|feet|head|foot_R (+ anchor: cable/band end, world).
 * @typedef {{ type: string, attach: string, side?: 'back'|'front', anchor?: number[], pos?: number[], size?: number[] }} PropSpec
 * @typedef {{ keys: import('./pose.js').Pose[], effort: (phase: number) => number,
 *             camera: { azimuth: number, elevation: number, distance: number, height: number }, props: PropSpec[] }} Motion
 */

/** Each pattern (params, exercise id) → loop. The id tells apart exercises with the same params (e.g. RDL / deadlift). */
/** @type {Record<string, (params: Record<string, any>, id?: string) => Motion>} */
const RAW = {
  squat(params = {}, id = '') {
    const stance = params.stance ?? 'shoulder';
    const full = params.depth !== 'partial';
    const load = params.load ?? 'bodyweight';
    const camera = { azimuth: 55, elevation: 6, distance: 3.6, height: 0.8 };
    if (id === 'sissy_squat') {
      // Sissy squat: the knees travel far forward and the heels lift; the torso leans back in line with the thighs.
      const arms = bothArms(ARMS.reach);
      const top = buildPose({ axial: { pelvis: [2, 0, 0] }, legs: legs(0, 0, 'narrow'), arms });
      const footUp = (l) => ({ ...l, L: { ...l.L, foot: [45, 5, 0] }, R: { ...l.R, foot: [45, -5, 0] } });
      const bottom = buildPose({ axial: { pelvis: [-40, 0, 0], neck: [10, 0, 0] }, legs: footUp(legs(48, -72, 'narrow')), arms });
      return { keys: [top, bottom], effort: (p) => Math.max(0.15 + 0.3 * Math.sin(Math.PI * p), 0.15 + 0.85 * bell(p, 0.56, 0.15)), camera, props: [] };
    }
    // Hack squat machine: torso on the back pad at a fixed angle, pelvis travels down along the sled (legs.js hackSquat).
    if (load === 'machine') return hackSquat();
    const front = id === 'front_squat';
    const lean = front ? 0.45 : load === 'barbell' ? 1 : 0.7; // a bar on the back tips the torso further forward; front squat stays upright
    const arms = front ? ARMS.frontRack : load === 'machine' ? ARMS.padGrip : load === 'barbell' ? ARMS.backRack
      : load === 'dumbbell' || load === 'kettlebell' ? ARMS.hang : ARMS.reach;
    const head = { neck: [-12, 0, 0], head: [-8, 0, 0] };
    const shrug = front ? { clavicle_L: [0, -RACK.clav[0], RACK.clav[1]], clavicle_R: [0, RACK.clav[0], -RACK.clav[1]] } : {};
    // In the front rack the wrist bends back (RACK.wrist); the hand pose for a back bar is in hands.js onBackBar (sits on the bar from above).
    const grip = front ? { hand_L: [RACK.wrist, 0, 0], hand_R: [RACK.wrist, 0, 0] } : {};
    const top = buildPose({ axial: { pelvis: [4, 0, 0], ...head, ...shrug }, legs: legs(0, 0, stance), arms: bothArms(arms), joints: grip });
    const bottom = buildPose({
      axial: { pelvis: [30 * lean, 0, 0], spine: [8 * lean, 0, 0], chest: [6 * lean, 0, 0], neck: [-22, 0, 0], head: [-14, 0, 0], ...shrug },
      legs: full ? legs(front ? 105 : 98, front ? -32 : -28, stance, 4) : legs(62, -18, stance, 2),
      arms: bothArms(arms),
      joints: grip,
    });
    const props = front ? [{ type: 'barbell', attach: 'hands' }]
      : load === 'barbell' ? [{ type: 'barbell', attach: 'back' }]
      : load === 'dumbbell' || load === 'kettlebell' ? [{ type: 'dumbbell', attach: 'hands' }] : [];
    return {
      keys: [top, bottom],
      // Moderate on the way down, highest in the first half of the ascent, low at the top.
      effort: (p) => Math.max(0.15 + 0.3 * Math.sin(Math.PI * p), 0.15 + 0.85 * bell(p, 0.56, 0.15)),
      camera,
      props,
    };
  },

  overhead_press(params = {}, id = '') {
    const seated = params.body === 'seated';
    const load = params.load ?? 'barbell';
    const dumbbell = load === 'dumbbell' || load === 'kettlebell';
    const lower = seated ? legs(88, 0, 'seat') : legs(0, 0, 'shoulder');
    const axial = { pelvis: seated ? [-4, 0, 0] : [2, 0, 0], chest: [-4, 0, 0] };
    if (params.unilateral) {
      // Landmine press: the right hand pushes the bar end from in front of the shoulder diagonally up and forward; left hand on the hip.
      const pose = (a) => buildPose({ axial: { pelvis: [8, 0, 0], chest: [0, 8, 0] }, legs: legs(6, -3, 'shoulder'), arms: pair(ARMS.hip, a) });
      return {
        keys: [pose(reach([0.2, 0.26, 0.16], [1, -1, -0.2])), pose(reach([0.12, 0.6, 0.5], [1, -0.5, 0]))],
        effort: lift(0.22), camera: CAM.side, props: [{ type: 'landmine', attach: 'hand_R', anchor: [0.1, 0.03, 1.5] }],
      };
    }
    const pose = (a, head = {}) => buildPose({ axial: { ...axial, ...head }, legs: lower, arms: bothArms(a) });
    const arnold = id === 'arnold_press';
    const bottom = pose(dumbbell ? (arnold ? ARMS.arnoldBottom : ARMS.dbBottom) : ARMS.pressRack);
    // The bar passes in front of the face: mid-way the palms are in front of the chin and the head pulls back slightly (before, the bar went through the face).
    const mid = dumbbell ? pose(ARMS.pressMid) : pose(reach([0.25, 0.4, 0.27], [0.5, -1, 0.3]), { neck: [-10, 0, 0], head: [-8, 0, 0] });
    const top = pose(dumbbell ? ARMS.dbTop : ARMS.pressTop);
    // Palm direction (chest frame, x lateral): forward throughout the press; in the Arnold it rotates from facing the face to forward.
    // Arnold: palms face the face (backward) at the bottom and rotate inward to forward on the way up (before, they faced inward at the bottom and the turn stopped at 90°).
    const palmDir = !dumbbell ? undefined : arnold ? [[-0.15, 0, -1], [-1, 0, 0.3], [0, 0, 1], [-1, 0, 0.3]] : [[0, 0, 1]];
    const props = [];
    if (load === 'barbell' && !params.unilateral) props.push({ type: 'barbell', attach: 'hands' });
    if (dumbbell) props.push({ type: 'dumbbell', attach: 'hand_L' }, { type: 'dumbbell', attach: 'hand_R' });
    // Seated dumbbell press on an upright incline bench: back pad + seat under the thighs (before, a stool with no back; 2026-12-18 shoulder review D4).
    if (seated) props.push(dumbbell ? { type: 'pad', attach: 'under', side: 'back', hipSeat: true } : { type: 'bench', attach: 'seat' });
    return {
      keys: [bottom, mid, top, mid],
      palmDir,
      // Hardest at the start of the press (0→0.5), easing at lockout; moderate on the way down.
      effort: (p) => Math.max(0.2 + 0.35 * Math.sin(Math.PI * p), 0.2 + 0.8 * bell(p, 0.18, 0.12)),
      camera: { azimuth: 35, elevation: 4, distance: 3.7, height: seated ? 0.95 : 1.1 },
      props,
    };
  },
  ...LEGS,
  ...PUSH,
  ...PULL,
  ...ARMS_PATTERNS,
  ...CORE,
};

/** Patterns + equipment (tower, machine) + hand poses (gripping, pressing on the floor). */
/** A mat is laid under exercises done on the floor (chest near the floor or knees down in every key; no bench / pad under them). */
const SUPPORTS = new Set(['pad', 'bench', 'box', 'ball', 'machine', 'seat', 'mat']);
function withMat(m) {
  if ((m.props ?? []).some((p) => SUPPORTS.has(p.type) || p.variant === 'nordic')) return m;
  const low = m.keys.every((k) => { const F = fk(k); return F.pos.chest.y < 0.75 || (F.pos.shin_L.y < 0.12 && F.pos.shin_R.y < 0.12); });
  return low ? { ...m, props: [...(m.props ?? []), matUnder(m.keys)] } : m;
}

/**
 * The mat's position and direction come from the exercise's own poses: long edge along pelvis→neck in the first pose, centre in the
 * middle of the range the body covers along this axis and the lateral one. When the player transitions from the previous exercise,
 * the first placement happens in another pose; the mat used to lock to that pose (in side-lying it ended up diagonal or off the body).
 */
function matUnder(keys) {
  const F0 = fk(keys[0]);
  const d = F0.pos.neck.clone().sub(F0.pos.pelvis).setY(0);
  const yaw = d.lengthSq() > 0.01 ? Math.atan2(d.x, d.z) : 0;
  const along = { x: Math.sin(yaw), z: Math.cos(yaw) }, across = { x: Math.cos(yaw), z: -Math.sin(yaw) };
  const span = (u) => { let lo = Infinity, hi = -Infinity; for (const k of keys) for (const j of ['pelvis', 'neck', 'head', 'shin_L', 'shin_R', 'foot_L', 'foot_R', 'chest']) { const p = fk(k).pos[j]; const t = p.x * u.x + p.z * u.z; lo = Math.min(lo, t); hi = Math.max(hi, t); } return (lo + hi) / 2; };
  const a = span(along), c = span(across);
  const r = (v) => Math.round(v * 1e3) / 1e3;
  return { type: 'mat', attach: 'floor', pos: [r(a * along.x + c * across.x), r(a * along.z + c * across.z)], yaw: r((yaw * 180) / Math.PI) };
}

/**
 * The working limb in a unilateral exercise (muscle colouring dims the resting side: strain-profile.js). If the pattern sets `work`, that wins
 * (e.g. single-leg RDL: standing left leg, dumbbell in the right hand); otherwise, if the load is in one hand or on one foot, that limb.
 * @param {Motion & { work?: { arms?: 'L'|'R', legs?: 'L'|'R' } }} m
 */
function workingLimbs(m) {
  const at = new Set((m.props ?? []).map((p) => p.attach));
  const one = (L, R, both) => (both.some((b) => at.has(b)) ? undefined : at.has(R) && !at.has(L) ? 'R' : at.has(L) && !at.has(R) ? 'L' : undefined);
  const work = { arms: one('hand_L', 'hand_R', ['hands']), legs: one('foot_L', 'foot_R', ['feet', 'ankles']), ...m.work };
  for (const k of Object.keys(work)) if (!work[k]) delete work[k];
  return Object.keys(work).length ? work : undefined;
}

export const PATTERNS = Object.fromEntries(Object.entries(RAW).map(([name, fn]) => [name, (params, id) => {
  const made = fn(params, id);
  const work = workingLimbs(made);
  const raw = addEquipment(withMat(work ? { ...made, work } : made), id);
  // Feet standing on the floor stay put (plant.js holdFeet); before the arms are solved, since the body may shift for it.
  const m = holdFeet(fitHands(raw, id));
  // Rigid equipment (bar width, machine arm) is corrected to the grip points after the hand poses settle.
  const rigid = rigidify(m, raw, MACHINE_OF[id], handFitter(raw, id));
  // Planted feet do not slide (except exercises where foot movement is part of the pattern).
  const out = FEET_MOVE.has(id) ? rigid : plantFeet(rigid);
  // Cable handle perpendicular to the cable: applied to the keys and to dense samples (in-between poses).
  const align = cableAligner(out);
  if (!align) return finish(out, id);
  const dense = align(Array.from({ length: 24 }, (_, i) => samplePose(out.keys, i / 24)));
  const n = out.keys.length;
  // Keys: each takes the pose of the dense sample closest to its own phase (same solution branch → no jumps).
  const keys = out.keys.map((k, i) => ({ ...k, joints: { ...dense[Math.round((i / n) * 24) % 24].joints } }));
  keys.dense = dense;
  return finish({ ...out, keys }, id);
}]));
/**
 * Last step: on the knees the knees stay on the mat, the feet above the floor, a limb leaving the floor is lifted off it (plant.js); arms and hand-held load stay outside the body
 * (clear-body.js; machines excluded); the machine's back / chest pad rests against the body (equipment.js).
 */
const finish = (m, id) => { const f = seatFixedPads(barBlocks(liftSwing(clearFloor(keepKnees(m))))); return clearBody(MACHINE_OF[id] ? seatMachinePads(f) : f); };

/** Large plate of the Olympic bar: radius and distance from the bar centre (m; props.js barbell). */
const PLATE_R = 0.225, PLATE_X = 0.723;
/**
 * `blocks: true` barbell (rack pull): in the first pose the bar rests on two blocks; the plates sit on the rubber face of the blocks. The blocks
 * follow the final hand position (the hands are placed in rigidify; the pose in the pattern showed the bar 6 cm elsewhere). Rule test: form.test.js rack pull.
 */
function barBlocks(m) {
  if (!(m.props ?? []).some((p) => p.type === 'barbell' && p.blocks)) return m;
  const F = fk(m.keys[0]);
  const bar = gripPoint(F, 'L', new THREE.Vector3()).add(gripPoint(F, 'R', new THREE.Vector3())).multiplyScalar(0.5);
  const h = bar.y - PLATE_R - CRATE_RUBBER;
  const blocks = [-1, 1].map((k) => ({ type: 'box', attach: 'fixed', pos: [bar.x + k * PLATE_X, 0, bar.z], size: [0.2, h, 0.36] }));
  return { ...m, props: [...m.props, ...blocks] };
}
