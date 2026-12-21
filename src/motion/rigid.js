// Rigid equipment: a bar held with two hands does not slide in the hands (fixed hand spacing), a machine arm is rigid (fixed pivot-to-handle distance).
// The movement patterns build the arms with fixed targets; if the targets have different widths in in-between poses or different keys,
// the bar seems to "stretch and shrink". Here the keys' palm targets are fitted to the equipment and the arms are re-solved.
import * as THREE from 'three';
import { fk } from './fk.js';
import { gripPoint, thumbAxis, RIM_PLATE } from './hands.js';
import { samplePose, quat, euler } from './pose.js';
import { wristDeviation } from './anatomy.js';
import { GRIP_SPAN, HAND_HALF, backBarAt } from './props.js';

const HAND_JOINTS = ['hand_L', 'hand_R', 'fingers_L', 'fingers_R'];
const RIGID_BARS = new Set(['barbell', 'ez_bar', 'pullup_bar', 'handle_bar', 'roller']);
const SIDES = ['L', 'R'];
/** The press arm's pivot is this far (m) outside the hand: the arm passes beside the forearm. */
const LEVER_OUTSET = 0.16;

/** Grip points (world). */
const gripsAt = (pose) => { const F = fk(pose); return { L: gripPoint(F, 'L', new THREE.Vector3()), R: gripPoint(F, 'R', new THREE.Vector3()) }; };

const D2R = Math.PI / 180;
const _qa = new THREE.Quaternion();
/** Small rotation about the upper arm's local axes (0,1,2) or elbow flexion (3): parameter k, amount a (radians). */
function nudge(pose, s, k, a) {
  const joints = { ...pose.joints };
  if (k < 3) {
    const e = [0, 0, 0];
    e[k] = a / D2R;
    joints[`upperarm_${s}`] = euler(quat(joints[`upperarm_${s}`]).multiply(quat(e, _qa)));
  } else {
    const f = quat(joints[`forearm_${s}`]).multiply(quat([-a / D2R, 0, 0], _qa)); // elbow flexion: local -x
    joints[`forearm_${s}`] = euler(f);
  }
  return { ...pose, joints };
}

/** n×n linear system A x = b (Gaussian elimination, partial pivoting); A and b are modified. */
function linSolve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let m = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i];
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = b[i];
    for (let c = i + 1; c < n; c++) sum -= A[i][c] * x[c];
    x[i] = sum / A[i][i];
  }
  return x;
}

/**
 * Weight for penalizing wrist deviation (radial/ulnar) as a fourth residual (m/rad). Off (0): tried with 0.02–0.12, it destabilized the
 * solver and broke elbow flexion and forearm rotation; the 35–55° deviation in the bar-holding wrist is therefore on the exemption list (motion-sanity.test.js).
 */
const DEV_WEIGHT = 0;

/**
 * Solves the arms (shoulder: 3 rotations, elbow: 1 flexion) numerically so the grip points
 * reach the target. The model's arm is ~9° off vertical in the bind pose and the elbow-wrist-hand line is bent, so a closed-form
 * solution (reach) misses by 4–5 cm; instead, damped least squares (Levenberg–Marquardt) on the real forward
 * kinematics. The damping keeps the extra freedom (elbow swivel angle) close to the current pose;

 * @param {(pose: any) => any} fit builds the pose's hand posture (the grip point depends on it)
 * @param {(g: {L: THREE.Vector3, R: THREE.Vector3}) => {L: THREE.Vector3, R: THREE.Vector3}} want
 */
export function solveArms(pose, fit, want, iters = 10) {
  // TOL: remaining error per hand (m). With the two hands off in opposite directions the spacing varies by 2×TOL; the limit for rigid equipment is 1 cm (rigid-hold.test.js).
  // At 3 mm, the few-mm grip point shift from the forearm rotation limiter (hands.js limitForearm) made the spacing vary by 1.1 cm.
  const EPS = 0.02, LAMBDA = 0.05, MAXSTEP = 0.35, TOL = 0.0015;
  const state = (p) => {
    const q = fit(p), F = fk(q);
    return { L: gripPoint(F, 'L', new THREE.Vector3()), R: gripPoint(F, 'R', new THREE.Vector3()), dL: wristDeviation(F, 'L') * D2R, dR: wristDeviation(F, 'R') * D2R };
  };
  let p = pose;
  for (let it = 0; it < iters; it++) {
    const g = state(p), t = want(g);
    const res = (s, st, tg) => { const v = tg[s].clone().sub(st[s]); return [v.x, v.y, v.z, -DEV_WEIGHT * st[`d${s}`]]; };
    const e = { L: res('L', g, t), R: res('R', g, t) };
    const worst = Math.max(Math.hypot(e.L[0], e.L[1], e.L[2]), Math.hypot(e.R[0], e.R[1], e.R[2]));
    if (worst < TOL && Math.abs(e.L[3]) + Math.abs(e.R[3]) < 0.01) break;
    let next = p;
    for (const s of SIDES) {
      // J columns: change in residuals per parameter (4 residuals × 4 parameters).
      const cols = [0, 1, 2, 3].map((k) => {
        const g2 = state(nudge(p, s, k, EPS));
        const v = g2[s].clone().sub(g[s]);
        return [v.x / EPS, v.y / EPS, v.z / EPS, (-DEV_WEIGHT * (g2[`d${s}`] - g[`d${s}`])) / EPS];
      });
      // dq = Jt (J Jt + λ² I)^-1 e  (4×4)
      const A = [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => cols.reduce((sum, v) => sum + v[r] * v[c], 0) + (r === c ? LAMBDA * LAMBDA : 0)));
      const y = linSolve(A, e[s].slice());
      for (let k = 0; k < 4; k++) {
        const dq = Math.max(-MAXSTEP, Math.min(MAXSTEP, cols[k].reduce((sum, v, r) => sum + v * y[r], 0)));
        next = nudge(next, s, k, dq);
      }
    }
    p = next;
  }
  return p;
}

/**
 * Applies the constraint (want: grip points → target grip points) to the key poses and to dense keys sampling between them.
 * Dense keys are sampled linearly (pose.js samplePose: keys.dense), so the constraint holds at every moment of the rep
 * with no extra computation at runtime.
 * @param {import('./patterns.js').Motion} raw movement without hand posture (wrist/finger values come from here)
 */
function constrain(motion, raw, fit, want) {
  const handsFromRaw = (pose, phase) => {
    const r = samplePose(raw.keys, phase);
    const joints = { ...pose.joints };
    for (const j of HAND_JOINTS) { if (r.joints[j]) joints[j] = r.joints[j]; else delete joints[j]; }
    return { ...pose, joints };
  };
  const solve = (pose, phase) => {
    const f = (q) => fit(handsFromRaw(q, phase));
    const start = handsFromRaw(pose, phase);
    // want receives the grip points before solving as its second argument (so the target does not drift during solving); the third argument is
    // the pose's body (the solve changes nothing but the arms): for equipment attached to the body (bar on the back).
    const g0 = gripsAt(f(start));
    const F0 = fk(start);
    return f(solveArms(start, f, (g) => want(g, g0, F0)));
  };
  const n = motion.keys.length;
  const keys = motion.keys.map((k, i) => solve(k, i / n));
  keys.dense = Array.from({ length: DENSE }, (_, i) => solve(samplePose(motion.keys, i / DENSE), i / DENSE));
  return { ...motion, keys };
}
/** Number of dense keys: 104 ms spacing in a 2.5 s loop; linear in between. */
const DENSE = 24;

/**
 * Hand spacing (between palm centers, m) for short equipment held with both hands: single dumbbell (palms cup the top plate from below),
 * kettlebell handle (two palms side by side), two handles of a cable (row V-handle: neutral grip, parallel handles ~15 cm apart; pallof: clasped hands ~10 cm). These used not to count as rigid:
 * the hand spacing varied by 6–13 cm over the rep (the dumbbell slid out of the palms, the V-handle changed shape with the phase), and in the overhead
 * triceps extension the hands "held" a single dumbbell 52–58 cm apart.
 */
const HOLD_WIDTH = { dumbbell: [0.05, 0.08], kettlebell: [2 * HAND_HALF, 0.1], plate: [2 * RIM_PLATE.r, 2 * RIM_PLATE.r], v: [0.09, 0.16] };

/**
 * Rigid bar held with two hands: the same hand spacing in all keys (average of the keys). For short-handled equipment (ab wheel) the spacing
 * is limited so the whole hand fits on the grippable part of the handle (props.js GRIP_SPAN).
 */
function fixBarWidth(motion, raw, fit, type) {
  const gs = motion.keys.map(gripsAt);
  const mean = gs.reduce((a, g) => a + g.L.distanceTo(g.R), 0) / gs.length;
  let w = Math.min(1, Math.max(0.2, mean));
  const span = GRIP_SPAN[type], hold = HOLD_WIDTH[type];
  if (span) w = Math.min(2 * (span[1] - HAND_HALF), Math.max(2 * (span[0] + HAND_HALF), w));
  if (hold) w = Math.min(hold[1], Math.max(hold[0], mean));
  // The left hand stays at the left end of the equipment: average of the right→left direction in the keys. With short equipment and hands side by side,
  // in-between poses could cross the hands (pallof); the target then stayed crossed too.
  const side = gs.reduce((a, g) => a.add(g.L.clone().sub(g.R).normalize()), new THREE.Vector3());
  return constrain(motion, raw, fit, (g) => {
    const mid = g.L.clone().add(g.R).multiplyScalar(0.5);
    const a = g.L.clone().sub(g.R).normalize().multiplyScalar(w / 2);
    if (a.dot(side) < 0) a.negate();
    return { L: mid.clone().add(a), R: mid.clone().sub(a) };
  });
}

/**
 * Bar fixed in the world (pull-up / chin-up): the palms are in the same place at every moment of the rep (average of the keys, fixed spacing);
 * the arms are solved for this and the body rises and lowers by root translation between keys.
 */
function fixBarPlace(motion, raw, fit) {
  const gs = motion.keys.map(gripsAt);
  const avg = (s) => gs.reduce((a, g) => a.add(g[s]), new THREE.Vector3()).divideScalar(gs.length);
  const L = avg('L'), R = avg('R');
  const m = constrain(motion, raw, fit, () => ({ L: L.clone(), R: R.clone() }));
  // The frame (uprights, top beam) is at the bar's final position; the top beam never comes close to the head during the rep. The frame used to be
  // built from the first raw pose (7 cm behind the bar) with the beam 8 cm above the bar: the skull entered the beam when the chin reached the bar (chin_up #2).
  const c = L.clone().add(R).multiplyScalar(0.5);
  // Only while the skull is close enough to pass under the beam (within 20 cm front-back) (in the inverted row the head is far behind the bar).
  const head = Math.max(-Infinity, ...[...m.keys, ...(m.keys.dense ?? [])].map((k) => skullTop(fk(k), c.z)));
  const top = Math.round(Math.max(c.y + 0.08, head + BEAM_CLEAR + 0.025) * 1e4) / 1e4;
  const r = (v) => Math.round(v * 1e4) / 1e4;
  return { ...m, props: m.props.map((p) => (p.type === 'rig' && p.kind === 'pullup' ? { ...p, center: [r(c.x), r(c.y), r(c.z)], top } : p)) };
}

/** Skull as an ellipsoid in the head joint's frame (from the model's skeleton: 15.5 cm above the top joint). */
const SKULL = { center: new THREE.Vector3(0, 0.05, 0.012), axes: [0.077, 0.105, 0.1] };
/** Minimum gap (m) between the underside of the pull-up top beam and the top of the skull. */
const BEAM_CLEAR = 0.05;
/** Highest point of the skull (world y); -∞ if the skull center is more than 20 cm from the beam's vertical plane (z) (skull half depth 10 cm + beam + gap). */
function skullTop(F, z) {
  const q = F.quat.head;
  const mid = SKULL.center.clone().applyQuaternion(q).add(F.pos.head);
  if (Math.abs(mid.z - z) > 0.2) return -Infinity;
  const e = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].map((v) => v.applyQuaternion(q).y);
  return mid.y + Math.hypot(...e.map((u, i) => u * SKULL.axes[i]));
}

/**
 * Bar on the back: the grip pockets are on the bar axis (each hand is pulled to its projection, in place, without sliding along the bar). The arms used
 * to be built from the palm target only; when the hand sat on the bar from above (hands.js onBackBar) the pocket stayed 4–6 cm off the bar.
 */
function holdBackBar(motion, raw, fit) {
  return constrain(motion, raw, fit, (g, g0, F) => {
    const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
    const q = new THREE.Quaternion(), c = backBarAt(J, new THREE.Vector3(), q);
    const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const on = (p) => c.clone().addScaledVector(ax, p.clone().sub(c).dot(ax));
    return { L: on(g0.L), R: on(g0.R) };
  });
}

/** Height of the lat pulldown's top pulley (m): machine ~2.25 m (Hammer 2.26, Cybex 2.29 m; used to be 2.45: machine 2.59 m, visual review, machine comparison C D). */
export const PULLEY_Y = 2.15;

/**
 * Lat pulldown: the cable runs vertically from the top pulley to the bar. The bar center stays on the same vertical line over the rep (in the body's mid plane,
 * ~20 cm in front of the chest at the bottom pose: the bar passes in front of the face and comes down onto the chest); fixed hand spacing. The pulley is above this line;
 * the cable's attachment point and the machine's pulley are written accordingly.
 */
function fitPulldown(motion, raw, fit) {
  const gs = motion.keys.map(gripsAt);
  const w = gs.reduce((a, g) => a + g.L.distanceTo(g.R), 0) / gs.length;
  const mids = gs.map((g) => g.L.clone().add(g.R).multiplyScalar(0.5));
  const lo = mids.reduce((a, m, i) => (m.y < mids[a].y ? i : a), 0);
  const F = fk(motion.keys[lo]);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.pelvis).setY(0).normalize();
  const line = F.pos.chest.clone().addScaledVector(fwd, 0.2).setY(0);
  line.x = F.pos.pelvis.x;
  const side = new THREE.Vector3(0, 1, 0).cross(fwd).normalize();
  const m = constrain(motion, raw, fit, (g, g0) => {
    const mid = line.clone().setY((g0.L.y + g0.R.y) / 2);
    return { L: mid.clone().addScaledVector(side, w / 2), R: mid.clone().addScaledVector(side, -w / 2) };
  });
  const pulley = [line.x, PULLEY_Y, line.z];
  return {
    ...m,
    props: m.props.map((p) => (p.type === 'cable' && p.attach === 'hands' && p.anchor ? { ...p, anchor: pulley } : p.type === 'machine' ? { ...p, pulley } : p)),
  };
}

/** T-bar row: pivot height (landmine joint on the floor), hand spacing on the V-handle (m). */
export const TBAR = { pivotY: 0.04, grip: 0.12 };

/**
 * T-bar row: the bar is rigid and its rear end rotates on a pivot on the floor; the midpoint of the palms moves on an arc at a fixed distance from the pivot (bar length),
 * hands side by side on the V-handle (fixed narrow spacing). The pivot is chosen equidistant from the keys' palm midpoints, in the body's mid plane,
 * on the floor (behind the torso).
 */
function fitTBar(motion, raw, fit) {
  const F = fk(motion.keys[0]);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.pelvis).setY(0).normalize();
  const side = new THREE.Vector3(0, 1, 0).cross(fwd).normalize();
  const mids = motion.keys.map(gripsAt).map((g) => g.L.clone().add(g.R).multiplyScalar(0.5));
  let a = mids[0], b = mids[0], best = 0;
  for (const p of mids) for (const q of mids) if (p.distanceTo(q) > best) { best = p.distanceTo(q); a = p; b = q; }
  // Mid plane (x = pelvis) and on the floor: equal distance to a and b → one unknown along fwd.
  const base = F.pos.pelvis.clone().setY(TBAR.pivotY);
  const u = (p) => p.clone().sub(base).dot(fwd), h = (p) => p.y - TBAR.pivotY;
  const ua = u(a), ub = u(b);
  const t = Math.abs(ua - ub) < 1e-3 ? Math.min(ua, ub) - 0.9 : (ua * ua - ub * ub + h(a) ** 2 - h(b) ** 2) / (2 * (ua - ub));
  // The bar pivots at least ~0.75 m behind (flat bar: plates do not touch the chest at the top); the palms are pulled to the arc at the average length.
  const pivot = base.clone().addScaledVector(fwd, Math.min(t, -0.75));
  const len = mids.reduce((s2, m) => s2 + m.distanceTo(pivot), 0) / mids.length;
  const m = constrain(motion, raw, fit, (g, g0) => {
    const mid = g0.L.clone().add(g0.R).multiplyScalar(0.5).sub(pivot).setLength(len).add(pivot);
    return { L: mid.clone().addScaledVector(side, TBAR.grip / 2), R: mid.clone().addScaledVector(side, -TBAR.grip / 2) };
  });
  return { motion: m, pivot, len };
}

/**
 * Press arm (chest / shoulder press): a rigid arm rotating about the pivot's horizontal side axis (world x). Each hand traces a
 * fixed-radius arc in the sagittal plane around its own pivot; the hand's side position (x) is fixed. The pivot is chosen on the perpendicular bisector
 * of the line joining the hand's two farthest positions (up and back) and moved outside the hand (the arm passes beside the forearm); grip points are pulled to this arc.
 */
function fitLever(motion, raw, fit, minR) {
  const gs = motion.keys.map(gripsAt);
  const pivots = {}, radius = {}, axial = {};
  const AX = new THREE.Vector3(1, 0, 0);
  for (const s of SIDES) {
    const pts = gs.map((g) => g[s]);
    let a = pts[0], b = pts[0], best = 0;
    for (const p of pts) for (const q of pts) if (p.distanceTo(q) > best) { best = p.distanceTo(q); a = p; b = q; }
    const t = b.clone().sub(a).setX(0), c = t.length();
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const n = new THREE.Vector3().crossVectors(AX, t.clone().normalize());
    if (n.lengthSq() < 1e-6) n.set(0, 1, 0);
    n.normalize();
    // Pivot up and back.
    if (n.dot(new THREE.Vector3(0, 1, -1)) < 0) n.negate();
    radius[s] = Math.max(minR, c * 0.9);
    axial[s] = mid.x;
    const dx = LEVER_OUTSET * (s === 'L' ? 1 : -1);
    pivots[s] = mid.clone().addScaledVector(n, Math.sqrt(Math.max(0, radius[s] ** 2 - (c / 2) ** 2))).add(new THREE.Vector3(dx, 0, 0));
  }
  const onArc = (s, g) => {
    const v = g.clone().sub(pivots[s]).setX(0);
    if (v.lengthSq() < 1e-8) v.set(0, 1, 0);
    return pivots[s].clone().add(v.setLength(radius[s])).setX(axial[s]);
  };
  const m = constrain(motion, raw, fit, (g) => ({ L: onArc('L', g.L), R: onArc('R', g.R) }));
  const g0 = gripsAt(m.keys[0]);
  const end = {}, handle = {};
  for (const s of SIDES) {
    end[s] = onArc(s, g0[s]).sub(pivots[s]);
    // Handle direction on the arm: average of the palm's thumb axis rotated back to the arm's rest position (angled handle).
    // When the forearm flares out the thumb cannot align with the side axis exactly; the handle rotates with the arm, so it passes through the palm in every phase.
    const sum = new THREE.Vector3();
    for (const q of m.keys.dense) {
      const F = fk(q), t = thumbAxis(F, s, new THREE.Vector3());
      const v = gripPoint(F, s, new THREE.Vector3()).sub(pivots[s]).setX(0);
      const ang = Math.atan2(new THREE.Vector3().crossVectors(end[s].clone().setX(0), v).x, end[s].clone().setX(0).dot(v));
      t.applyAxisAngle(AX, -ang);
      sum.add(t.dot(sum) < 0 ? t.negate() : t);
    }
    handle[s] = sum.normalize().toArray();
    end[s] = end[s].toArray();
  }
  return { motion: m, pivots, lever: { axis: [1, 0, 0], style: 'axle', end, handle } };
}

/** Smallest radius of the press arms (m). */
const LEVER_KINDS = { chest_press: 0.5, shoulder_press: 0.55 };

/**
 * Dip bars are fixed to the floor: grip points stay at those of the first key at all times (the frame is also built from the first key, see equipment.js
 * rigSpec; the pattern places every key at the same height). In in-between poses the root moves down and up linearly and joints blend spherically;
 * the arms are re-solved to these fixed points (the palm does not slide on the bar, bar spacing does not change). Hands pressing on the floor (motion.plantHands:
 * push-up) stay in place the same way.
 */
function fixDipGrips(motion, raw, fit) {
  const t = gripsAt(motion.keys[0]);
  return constrain(motion, raw, fit, () => t);
}

/**
 * Pec deck / reverse pec deck arm: a rigid L arm rotating about a vertical axis above the shoulder; the vertical handle at its end is in the palm.
 * The arc is centered on the shoulder (the arm shape stays fixed while only the horizontal angle changes): the palm is a bit below the shoulder, at a fixed height
 * and a fixed horizontal distance from the pivot. Angle: 0 = out to the side (shoulder line), 90° = straight forward; slightly back in the open pose, hands meet in front of the chest when closed.
 */
export const DECK = {
  /** The pivot is this far (m) above and behind the shoulder: ~35 cm above the head, the arms hang from the sides (real pec deck). Used to be 0.32:
   *  the pivot was level with the top of the head and the horizontal arm passed beside the head (visual review, machine comparison M1). */
  rise: 0.7, back: 0.02,
  /** Horizontal distance of the palm (grip point) from the pivot axis and drop below the shoulder: elbow bent ~30°. */
  radius: 0.6, drop: 0.04,
  /** Open / closed angle (degrees). */
  open: -6, closed: 100,
};

function fitDeck(motion, raw, fit) {
  const F = fk(motion.keys[0]);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.chest).setY(0).normalize();
  const side = new THREE.Vector3(0, 1, 0).cross(fwd).normalize(); // left side of the body
  const sg = { L: 1, R: -1 };
  const pivots = {}, height = {};
  for (const s of SIDES) {
    const sh = F.pos[`upperarm_${s}`];
    pivots[s] = sh.clone().addScaledVector(fwd, -DECK.back).setY(sh.y + DECK.rise);
    height[s] = sh.y - DECK.drop;
  }
  const angle = (s, p) => {
    const d = p.clone().sub(pivots[s]);
    return Math.atan2(d.dot(fwd), d.dot(side) * sg[s]);
  };
  // The pattern's palm angles (keys) are mapped linearly to the real pec deck angle range: the movement's timing is preserved.
  const gs = motion.keys.map(gripsAt);
  const raw0 = {}, raw1 = {};
  for (const s of SIDES) {
    const a = gs.map((g) => angle(s, g[s]));
    raw0[s] = Math.min(...a); raw1[s] = Math.max(...a);
  }
  const D2 = Math.PI / 180;
  const at = (s, th) => pivots[s].clone().addScaledVector(side, sg[s] * Math.cos(th) * DECK.radius).addScaledVector(fwd, Math.sin(th) * DECK.radius).setY(height[s]);
  const m = constrain(motion, raw, fit, (g, g0) => {
    const o = {};
    for (const s of SIDES) {
      const t = (angle(s, g0[s]) - raw0[s]) / Math.max(1e-3, raw1[s] - raw0[s]);
      o[s] = at(s, (DECK.open + (DECK.closed - DECK.open) * Math.min(1, Math.max(0, t))) * D2);
    }
    return o;
  });
  const end = {};
  for (const s of SIDES) end[s] = at(s, DECK.open * D2).sub(pivots[s]).toArray();
  return { motion: m, pivots, lever: { axis: [0, 1, 0], style: 'drop', radius: DECK.radius, drop: height.L - pivots.L.y, end } };
}

/**
 * Rigid equipment correction (after hand postures settle): bar width fixed, machine arm at fixed length.
 * @param {import('./patterns.js').Motion} motion movement with hand posture
 * @param {import('./patterns.js').Motion} raw movement without hand posture
 * @param {string|undefined} machineKind
 * @param {(pose: any) => any} fit function that builds the hand posture of a single pose (hands.js handFitter)
 */
export function rigidify(motion, raw, machineKind, fit) {
  if (machineKind === 'pulldown') return fitPulldown(motion, raw, fit);
  const bar = motion.props.find((p) => p.attach === 'hands' && (RIGID_BARS.has(p.type) || (p.type === 'cable' && p.grip === 'single')));
  if (bar?.fixed) return fixBarPlace(motion, raw, fit);
  if (motion.props.some((p) => p.type === 'barbell' && p.attach === 'back')) return holdBackBar(motion, raw, fit);
  if (bar) return fixBarWidth(motion, raw, fit, bar.type === 'cable' ? 'single' : bar.type);
  // Short equipment in two hands (single dumbbell, kettlebell, plate, cable V-handle): also rigid, fixed hand spacing.
  const held = motion.props.find((p) => p.attach === 'hands' && (HOLD_WIDTH[p.type] || (p.type === 'cable' && !p.toBar && !p.grip)));
  if (held) return fixBarWidth(motion, raw, fit, held.type === 'cable' ? 'v' : held.type);
  if (motion.props.some((p) => p.type === 'dip_bars') || motion.plantHands) return fixDipGrips(motion, raw, fit);
  const spec = motion.props.find((p) => p.type === 'machine');
  if (spec?.sideHandles) {
    // Machine with free hands: palms fixed on the side handles over the rep (in the lying curl on the handles in front of the bench,
    // in the others where they are in the first pose); the handle runs along the palm's thumb axis.
    // handleFrame 'chest': handle on the pad that slides with the torso (hack squat, standing calf): position and axis are in the chest frame.
    const g0 = gripsAt(motion.keys[0]);
    const chest = spec.handleFrame === 'chest';
    const F0 = fk(motion.keys[0]), inv0 = F0.quat.chest.clone().invert();
    const toChest = (p) => p.clone().sub(F0.pos.chest).applyQuaternion(inv0);
    const at = { L: spec.handleAt ? new THREE.Vector3(...spec.handleAt.L) : g0.L, R: spec.handleAt ? new THREE.Vector3(...spec.handleAt.R) : g0.R };
    if (chest) for (const s of SIDES) at[s] = toChest(at[s]);
    const m = constrain(motion, raw, fit, (g, gp, F) => {
      if (!chest) return { L: at.L.clone(), R: at.R.clone() };
      const w = (s) => at[s].clone().applyQuaternion(F.quat.chest).add(F.pos.chest);
      return { L: w('L'), R: w('R') };
    });
    const F = fk(m.keys[0]);
    const axis = (s) => {
      if (spec.handleAxis) return spec.handleAxis;
      if (spec.handleAt) return [1, 0, 0];
      const a = thumbAxis(F, s, new THREE.Vector3());
      return (chest ? a.applyQuaternion(F.quat.chest.clone().invert()) : a).toArray();
    };
    const side = (s) => ({ at: at[s].toArray(), axis: axis(s), ...(chest ? { frame: 'chest' } : {}) });
    const handles = { L: side('L'), R: side('R') };
    return { ...m, props: m.props.map((p) => (p === spec ? { ...p, sideHandles: handles } : p)) };
  }
  if (machineKind === 't_bar') {
    const { motion: m, pivot, len } = fitTBar(motion, raw, fit);
    return { ...m, props: m.props.map((p) => (p.type === 'machine' ? { ...p, barPivot: pivot.toArray(), barLen: len } : p)) };
  }
  // Hand-held machine arms (equipment.js HANDLED): all rigid, rotating about a fixed pivot axis (machines.js rigidLever).
  const fitted = machineKind === 'pec_deck' || machineKind === 'rear_delt' ? fitDeck(motion, raw, fit)
    : LEVER_KINDS[machineKind] ? fitLever(motion, raw, fit, LEVER_KINDS[machineKind]) : null;
  if (fitted) {
    const { motion: m, pivots, lever } = fitted;
    return { ...m, props: m.props.map((p) => (p.type === 'machine' && p.pivots ? { ...p, pivots: { L: pivots.L.toArray(), R: pivots.R.toArray() }, lever } : p)) };
  }
  return motion;
}
