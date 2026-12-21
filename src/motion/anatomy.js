// Anatomical measure: reads the joint angles of a pose in clinical terms (flexion, abduction, rotation) and compares them with the
// normal range of motion (ROM) table. Used by tests and review scripts; not part of the scene.
//
// Source values: AAOS (American Academy of Orthopaedic Surgeons) joint range of motion chart and
// AMA Guides to the Evaluation of Permanent Impairment; Norkin & White, "Measurement of Joint Motion".
// Each limit = clinical normal + margin. Loaded movements such as deep squats and pull-ups go a little beyond
// normal (e.g. ~40° ankle dorsiflexion in a deep squat); hence the margin, written next to each one.
import * as THREE from 'three';
import { fk, PARENT } from './fk.js';
import { forearmSplit } from '../twist-bones.js';

const R2D = 180 / Math.PI;
const _q = new THREE.Quaternion();
const _s = new THREE.Quaternion();
const _v = new THREE.Vector3();

/** Local rotation of the joint relative to its parent. */
function rel(F, j) {
  const p = PARENT[j];
  return p ? F.quat[p].clone().invert().multiply(F.quat[j]) : F.quat[j].clone();
}

/** Rotation component of q about the bone axis (local y) (degrees, -180..180): swing-twist decomposition. */
export function twistDeg(q, up = false) {
  const ref = new THREE.Vector3(0, up ? 1 : -1, 0);
  const d = ref.clone().applyQuaternion(q);
  _s.setFromUnitVectors(ref, d); // swing: the rotation taking the bone axis along the shortest path
  _q.copy(_s).invert().multiply(q); // the rest = rotation about the bone's own axis
  let a = 2 * Math.atan2(_q.y, _q.w) * R2D;
  if (a > 180) a -= 360;
  if (a < -180) a += 360;
  return a;
}
const dirOf = (q, v) => new THREE.Vector3(...v).applyQuaternion(q);
const atan = (y, x) => Math.atan2(y, x) * R2D;

/**
 * Clinical joint angles of the pose. Signs: flexion + (curling forward/up), extension -;
 * abduction + (away from the body); external rotation +; lateral bend + = towards that side (left +).
 * @returns {Record<string, number>}
 */
export function measure(pose) {
  const F = fk(pose);
  const out = {};
  for (const s of ['L', 'R']) {
    const sg = s === 'L' ? 1 : -1;
    // Hip: thigh relative to pelvis.
    {
      const q = rel(F, `thigh_${s}`), d = dirOf(q, [0, -1, 0]);
      out[`hip_flex_${s}`] = atan(d.z, -d.y);
      out[`hip_abd_${s}`] = Math.asin(THREE.MathUtils.clamp(sg * d.x, -1, 1)) * R2D;
      // With the thigh raised more than 100° the swing-twist decomposition becomes ambiguous (bone axis points upside down): don't measure rotation.
      out[`hip_rot_${s}`] = out[`hip_flex_${s}`] > 100 ? 0 : twistDeg(q) * sg;
    }
    // Knee: shin relative to thigh (flexion: shin backwards = +).
    {
      const q = rel(F, `shin_${s}`), d = dirOf(q, [0, -1, 0]);
      out[`knee_flex_${s}`] = -atan(d.z, -d.y);
      out[`knee_var_${s}`] = Math.asin(THREE.MathUtils.clamp(d.x, -1, 1)) * R2D;
      out[`knee_rot_${s}`] = twistDeg(q) * sg;
    }
    // Ankle: foot relative to shin. Toes up = dorsiflexion +.
    {
      const q = rel(F, `foot_${s}`), f = dirOf(q, [0, 0, 1]), u = dirOf(q, [0, 1, 0]);
      out[`ankle_dorsi_${s}`] = atan(f.y, f.z);
      out[`ankle_inv_${s}`] = Math.asin(THREE.MathUtils.clamp(sg * u.x, -1, 1)) * R2D; // + = inversion (sole turns in, top of the foot faces out)
      out[`ankle_yaw_${s}`] = atan(f.x * sg, f.z); // toes out = +
    }
    // Shoulder: arm relative to chest (clavicle included).
    {
      const q = rel(F, `clavicle_${s}`).multiply(rel(F, `upperarm_${s}`)), d = dirOf(q, [0, -1, 0]);
      out[`sh_elev_${s}`] = Math.acos(THREE.MathUtils.clamp(-d.y, -1, 1)) * R2D;
      // Plane of elevation: 0° = sideways (coronal), 90° = forward (sagittal), <0 = behind the trunk.
      // How far the arm goes behind the coronal plane: arm at the side backwards = extension (≤60), at horizontal backwards = horizontal abduction (≤45).
      out[`sh_behind_${s}`] = Math.asin(THREE.MathUtils.clamp(-d.z, -1, 1)) * R2D;
      // With the arm in the air near vertical (>130°) swing-twist is ambiguous: don't measure internal/external rotation.
      out[`sh_rot_${s}`] = out[`sh_elev_${s}`] > 130 ? 0 : twistDeg(q) * sg;
      out[`clav_${s}`] = rel(F, `clavicle_${s}`).angleTo(new THREE.Quaternion()) * R2D;
    }
    // Elbow: forearm relative to upper arm.
    {
      const q = rel(F, `forearm_${s}`), d = dirOf(q, [0, -1, 0]);
      out[`elbow_flex_${s}`] = atan(d.z, -d.y);
      out[`elbow_var_${s}`] = Math.asin(THREE.MathUtils.clamp(d.x, -1, 1)) * R2D;
      out[`forearm_rot_${s}`] = twistDeg(q) * sg;
    }
    // Wrist: hand relative to forearm. Bending towards the palm = flexion +; thumb side = radial. Anatomical decomposition (twist-bones.js
    // forearmSplit): the hand's rotation about the forearm axis belongs to the forearm (radius crosses over the ulna), the wrist only deviates and flexes.
    {
      const w = forearmSplit(s, rel(F, `hand_${s}`));
      out[`wrist_flex_${s}`] = -w.flex * R2D;
      out[`wrist_dev_${s}`] = w.dev * sg * R2D; // + = radial (thumb side; +x on the left hand, -x on the right)
      // The model has no separate pronation joint in the forearm: forearm (hinge, ~0) + the hand's forearm rotation is total pronation/supination (supination +).
      out[`forearm_rot_${s}`] += w.twist * sg * R2D;
      if (out[`forearm_rot_${s}`] > 100) out[`forearm_rot_${s}`] -= 360; // full pronation wraps at ±180: keep it on the -180 side
    }
  }
  // Trunk: chest relative to pelvis (lumbar + thoracic together). Local y axis is up.
  {
    const q = rel(F, 'spine').multiply(rel(F, 'chest')), u = dirOf(q, [0, 1, 0]);
    out.trunk_flex = atan(u.z, u.y);
    out.trunk_lat = atan(u.x, u.y);
    out.trunk_rot = twistDeg(q, true);
  }
  // Neck + head: the head's rotation relative to the chest.
  {
    const q = rel(F, 'neck').multiply(rel(F, 'head')), u = dirOf(q, [0, 1, 0]);
    out.neck_flex = atan(u.z, u.y);
    out.neck_lat = atan(u.x, u.y);
    out.neck_rot = twistDeg(q, true);
  }
  return out;
}

/** Only the wrist's radial/ulnar deviation (degrees, + = radial); the arm solver (rigid.js) pulls this to zero. */
export function wristDeviation(F, s) {
  const q = F.quat[`forearm_${s}`].clone().invert().multiply(F.quat[`hand_${s}`]);
  return forearmSplit(s, q).dev * (s === 'L' ? 1 : -1) * R2D;
}

/**
 * Total forearm rotation (pronation/supination; supination +): bind pose (anatomical position, palm forward) is full supination 0°, neutral
 * (thumb forward) -90°, full pronation -180°. Axial rotation of the forearm bone relative to the upper arm (hinge: ~0) + the hand's rotation
 * about the forearm axis (twist-bones.js forearmSplit; wrist flexion and deviation don't count).
 * @param {THREE.Quaternion} [handWorld] use this instead of the hand's world rotation (to try a candidate hand pose)
 */
export function forearmRotation(F, s, handWorld = F.quat[`hand_${s}`]) {
  const sg = s === 'L' ? 1 : -1;
  const qf = F.quat[`upperarm_${s}`].clone().invert().multiply(F.quat[`forearm_${s}`]);
  const qh = F.quat[`forearm_${s}`].clone().invert().multiply(handWorld);
  let r = (twistDeg(qf) + forearmSplit(s, qh).twist * R2D) * sg;
  if (r > 100) r -= 360;
  return r;
}

/** forearmRotation computed from the pose's joint values (no forward kinematics needed; the forearm's parent is the upper arm, the hand's the forearm). */
export function forearmRotationOf(pose, s) {
  const sg = s === 'L' ? 1 : -1;
  let r = (twistDeg(quat(pose.joints[`forearm_${s}`])) + forearmSplit(s, quat(pose.joints[`hand_${s}`])).twist * R2D) * sg;
  if (r > 100) r -= 360;
  return r;
}

/**
 * Clinical limits [low, high] (degrees). Comment: normal value → limit taken with margin.
 * Flexion/abduction/rotation names are the same as in measure().
 */
export const ROM = {
  // Hip (AAOS): flexion 120, extension 20–30, abduction 45, adduction 30, internal/external rotation 45 → margin 10.
  hip_flex: [-35, 130],
  hip_abd: [-35, 55],
  hip_rot: [-55, 55],
  // Knee: flexion 135 (~150 passive in a deep squat), hyperextension ≤5; varus/valgus 0; rotation ≤40 (when bent).
  knee_flex: [-5, 155],
  knee_var: [-8, 8],
  knee_rot: [-45, 45],
  // Ankle: dorsiflexion 20 (functionally ~40 in a deep squat), plantar flexion 50, inversion 35, eversion 15–20.
  ankle_dorsi: [-55, 45],
  ankle_inv: [-25, 40],
  ankle_yaw: [-40, 40], // ankle yaw comes from hip external rotation; the ankle doesn't turn by itself, this is the total deviation.
  // Shoulder (AAOS): flexion 180, abduction 180, extension 60, internal rotation 70, external rotation 90.
  sh_elev: [0, 185],
  sh_behind: [-181, 65], // extension 60 / horizontal abduction 45 + margin
  // External rotation is normally 90°; with the bar on the back (rack) or overhead it reaches 105–125° helped by the shoulder blade and thoracic extension → upper limit 125.
  sh_rot: [-100, 125],
  clav: [0, 45], // clavicle: elevation ~40 + protraction ~25 combined
  // Elbow: flexion 0–150, hyperextension ≤5; varus/valgus (carrying angle) ≤10.
  elbow_flex: [-5, 155], // active 150, ~160 passive/soft-tissue compression; +5 margin
  elbow_var: [-12, 12],
  // Forearm rotation: pronation 80 / supination 80 from neutral (thumb forward) (AAOS; Norkin & White), 76 / 82 (Boone & Azen 1979) → 90 each
  // way (margin 10). Bind pose, the anatomical position, = full supination (0), neutral -90, full pronation -180. It used to be [-205, 20]: the hand could turn
  // 115° into pronation relative to the forearm, 20° past the anatomical position (2026-12-18 wrist rotation). +1 at the top: a resting arm sits exactly at bind
  // (0), and 1e-4° noise must not exceed the limit; hand placement clamps to FOREARM_ROM.
  forearm_rot: [-180, 1],
  // Wrist: flexion 80, extension 70, radial deviation 20, ulnar deviation 30; the wrist does not rotate about its own axis.
  wrist_flex: [-95, 85], // extension 70 (rises to 90 in loaded closed chain such as push-up/plank with the hand flat on the floor)
  // radial 20 / ulnar 30; +10° margin on the ulnar side when holding a bar (grip).
  wrist_dev: [-40, 30],
  // Trunk (thoracolumbar): flexion 80, extension 20–30, side bend 35, rotation 45.
  trunk_flex: [-35, 90],
  trunk_lat: [-45, 45],
  trunk_rot: [-55, 55],
  // Neck (cervical, head included): flexion 45–50, extension 60–70, side bend 40–45, rotation 70–80.
  neck_flex: [-80, 65],
  neck_lat: [-50, 50],
  neck_rot: [-90, 90],
};

/** Source range of forearm rotation (degrees, forearmRotation scale): 90 each way from neutral (-90). */
export const FOREARM_ROM = [-180, 0];

/** ROM row from a measure() key (e.g. hip_flex_L → hip_flex). */
export const romKey = (k) => k.replace(/_[LR]$/, '');

/** ROM violations of the pose: [{ key, value, lo, hi }]. */
export function violations(pose, rom = ROM) {
  const m = measure(pose);
  const bad = [];
  for (const [k, v] of Object.entries(m)) {
    const r = rom[romKey(k)];
    if (r && (v < r[0] || v > r[1])) bad.push({ key: k, value: Math.round(v), lo: r[0], hi: r[1] });
  }
  return bad;
}

// ---- Movement check: anatomical / mechanical consistency over the whole cycle of an exercise ----
import { samplePose, JOINT_NAMES, quat } from './pose.js';
import { createProp, placeProp } from './props.js';
import { gripFrom } from './hands.js';
import { FEET_MOVE } from './plant.js';

/** Number of phases sampled in the cycle (ROM, symmetry, equipment) and fine sampling for the speed check. */
export const N_PHASES = 24;
export const N_FINE = 48;
export const REP_S = 2.5;

/** Separate left-right (alternating) exercises: symmetry is not expected. One-sided ones are also excluded by params.unilateral. */
export const ALTERNATING = new Set(['walking_lunge', 'sprint', 'step_up', 'mountain_climber', 'bicycle_crunch', 'dead_bug', 'bird_dog', 'jump_rope', 'bulgarian_split_squat', 'single_leg_romanian_deadlift', 'cable_knee_drive', 'side_plank', 'copenhagen_plank', 'dumbbell_pronation', 'dumbbell_supination', 'hand_gripper', 'suitcase_carry', 'farmers_walk', 'cable_woodchopper', 'side_lying_hip_abduction', 'lateral_neck_flexion', 'farmers_walk', 'landmine_press', 'concentration_curl', 'cable_serratus_punch', 'side_lying_lateral_crunch', 'lateral_hip_lift', 'banded_lateral_walk']);
/** Rigid equipment (fixed width) held with both hands on a bar. */
const RIGID = new Set(['barbell', 'ez_bar', 'pullup_bar', 'handle_bar', 'roller']);

const angleBetween = (a, b) => quat(a).angleTo(quat(b)) * R2D;
const mirrorQ = (q) => new THREE.Quaternion(q.x, -q.y, -q.z, q.w);

/**
 * Returns all inconsistencies of the exercise (empty list = clean). Each item is "type: detail".
 * @param {string} id @param {{ params?: object }} entry @param {import('./patterns.js').Motion} motion
 * @returns {string[]}
 */
export function checkMotion(id, entry, motion) {
  const issues = [];
  const poses = Array.from({ length: N_PHASES }, (_, i) => samplePose(motion.keys, i / N_PHASES));
  const frames = poses.map((p) => fk(p));

  // 1. Joint range of motion
  const worst = {};
  poses.forEach((p, i) => {
    for (const v of violations(p)) {
      const over = Math.abs(v.value - (v.value < v.lo ? v.lo : v.hi));
      if (!worst[v.key] || over > worst[v.key].over) worst[v.key] = { ...v, over, ph: i / N_PHASES };
    }
  });
  for (const v of Object.values(worst)) issues.push(`ROM: ${v.key}=${v.value}° (limit ${v.lo}..${v.hi}) phase ${v.ph.toFixed(2)}`);

  // 2. Sudden jumps: joint speed between neighbouring samples
  const fine = Array.from({ length: N_FINE }, (_, i) => samplePose(motion.keys, i / N_FINE));
  const cap = (MAX_DEG_PER_S * REP_S) / N_FINE;
  for (let i = 0; i < N_FINE; i++) {
    const a = fine[i], b = fine[(i + 1) % N_FINE];
    for (const j of JOINT_NAMES) {
      const d = angleBetween(a.joints[j], b.joints[j]);
      if (d > cap) { issues.push(`JUMP: ${j} ${d.toFixed(0)}° / ${((REP_S / N_FINE) * 1000).toFixed(0)} ms (phase ${(i / N_FINE).toFixed(2)})`); break; }
    }
  }
  const pel = fine.map((p) => fk(p).pos.pelvis);
  for (let i = 0; i < N_FINE; i++) {
    const v = pel[i].distanceTo(pel[(i + 1) % N_FINE]) / (REP_S / N_FINE);
    if (v > MAX_PELVIS_SPEED) { issues.push(`JUMP: pelvis ${v.toFixed(1)} m/s (phase ${(i / N_FINE).toFixed(2)})`); break; }
  }

  // 3. Left-right symmetry (two-sided exercises)
  if (!entry.params?.unilateral && !ALTERNATING.has(id)) {
    // Arms crossed on the chest (kit.js CROSSED_ARMS) are deliberately not symmetric: one forearm lies over the other.
    const SYM = motion.crossedArms ? ['thigh', 'shin', 'foot'] : ['thigh', 'shin', 'foot', 'upperarm', 'forearm', 'hand', 'clavicle'];
    let maxD = 0, who = '';
    poses.forEach((p) => {
      for (const j of SYM) {
        const l = quat(p.joints[`${j}_L`]), r = mirrorQ(quat(p.joints[`${j}_R`]));
        const d = l.angleTo(r) * R2D;
        if (d > maxD) { maxD = d; who = j; }
      }
    });
    if (maxD > SYM_TOL) issues.push(`SYMMETRY: ${who} left-right difference ${maxD.toFixed(0)}° (≤${SYM_TOL}° in a two-sided exercise)`);
  }

  // 4. Floor: no joint goes below the floor; feet don't slide on it
  let minY = 9;
  // The finger joint may dip slightly below the floor with the wrist flat (the joint is at the finger base and bends itself): not counted.
  frames.forEach((F) => { for (const j of JOINT_NAMES) if (!j.startsWith('fingers')) minY = Math.min(minY, F.pos[j].y); });
  if (minY < FLOOR_Y) issues.push(`FLOOR: joint below the floor (y=${minY.toFixed(3)} m, limit ${FLOOR_Y})`);
  if (!FEET_MOVE.has(id) && poses.every((p) => p.plant === 'feet')) {
    for (const s of ['L', 'R']) {
      const xz = fine.map((p) => fk(p).pos[`foot_${s}`]);
      const base = xz[0];
      const drift = Math.max(...xz.map((v) => Math.hypot(v.x - base.x, v.z - base.z)));
      if (drift > FOOT_DRIFT) issues.push(`SLIDE: ${s} foot slides ${(drift * 100).toFixed(0)} cm on the floor (limit ${FOOT_DRIFT * 100} cm)`);
    }
  }

  // 5. Equipment: grip and rigid bar
  const objs = motion.props.map((spec) => createProp(spec));
  const grips = motion.props.map(() => []);
  const sample = frames.map((F) => {
    const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
    return objs.map((o, k) => { placeProp(o, J); grips[k].push((o.userData.grips ?? []).map((g) => ({ ...g }))); return o; });
  });
  void sample;
  motion.props.forEach((spec, k) => {
    const obj = objs[k];
    if (RIGID.has(spec.type) && spec.attach === 'hands') {
      // Width constant: the bar doesn't slide in the hands / the hands don't spread or close.
      const widths = frames.map((F) => gripFrom({ pos: (j, o) => o.copy(F.pos[j]), quat: (j, o) => o.copy(F.quat[j]) }, 'L', new THREE.Vector3()).distanceTo(gripFrom({ pos: (j, o) => o.copy(F.pos[j]), quat: (j, o) => o.copy(F.quat[j]) }, 'R', new THREE.Vector3())));
      const spread = Math.max(...widths) - Math.min(...widths);
      if (spread > GRIP_WIDTH_VAR) issues.push(`GRIP: hand spacing on ${spec.type} varies ${(Math.min(...widths) * 100).toFixed(0)}–${(Math.max(...widths) * 100).toFixed(0)} cm (limit ${GRIP_WIDTH_VAR * 100} cm)`);
      if (Math.min(...widths) < 0.14) issues.push(`GRIP: hands ${(Math.min(...widths) * 100).toFixed(0)} cm apart, too close (≥14 cm)`);
      if (Math.max(...widths) > 2 * GRIP_MAX[spec.type]) issues.push(`GRIP: hands ${(Math.max(...widths) * 100).toFixed(0)} cm apart, ${spec.type} grip area ${(2 * GRIP_MAX[spec.type] * 100).toFixed(0)} cm`);
    }
    if (spec.type === 'barbell' || spec.type === 'ez_bar') {
      let tilt = 0;
      frames.forEach((F) => {
        const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
        placeProp(obj, J);
        const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(obj.quaternion);
        tilt = Math.max(tilt, Math.asin(Math.min(1, Math.abs(ax.y))) * R2D);
      });
      if (tilt > BAR_TILT) issues.push(`BAR: tilted ${tilt.toFixed(0)}° from horizontal (limit ${BAR_TILT}°)`);
    }
    if (spec.attach === 'back' && spec.type === 'barbell') {
      // Bar on the back: the hands must touch it (if shoulder and wrist bending can't reach, the arm is stretched).
      let far = 0;
      frames.forEach((F) => {
        const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
        placeProp(obj, J);
        const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(obj.quaternion);
        for (const s of ['L', 'R']) {
          const p = gripFrom(J, s, new THREE.Vector3()).sub(obj.position);
          far = Math.max(far, p.addScaledVector(ax, -p.dot(ax)).length());
        }
      });
      if (far > BACK_BAR_REACH) issues.push(`GRIP: hands ${(far * 100).toFixed(0)} cm from the bar on the back (limit ${BACK_BAR_REACH * 100} cm)`);
    }
    if (spec.type === 'machine' && obj.userData.spec.pivots) {
      // The machine arm is rigid: the distance from pivot to handle doesn't change.
      for (const s of ['L', 'R']) {
        const piv = new THREE.Vector3(...obj.userData.spec.pivots[s]);
        const d = frames.map((F) => {
          const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
          return gripFrom(J, s, new THREE.Vector3()).distanceTo(piv);
        });
        const spread = Math.max(...d) - Math.min(...d);
        if (obj.userData.spec.kind !== 'hip_ab' && spread > LEVER_VAR) issues.push(`MACHINE: ${s} arm length varies ${(Math.min(...d) * 100).toFixed(0)}–${(Math.max(...d) * 100).toFixed(0)} cm (rigid arm limit ${LEVER_VAR * 100} cm)`);
      }
    }
  });
  return issues;
}

// ---- Thresholds (why each value) ----
/** Fastest controlled joint speed. Sprinting/arm swing reaches ~900°/s; in a 2.5 s rep above 720°/s is a jump. */
export const MAX_DEG_PER_S = 720;
/** Pelvis speed: even in a walking/running cycle it doesn't exceed 2 m/s (here reps are in place). */
export const MAX_PELVIS_SPEED = 2.5;
/** Left-right joint difference in a two-sided exercise. 10° = small wrist/foot play; above is asymmetry. */
export const SYM_TOL = 10;
/** A joint centre goes no more than 1 cm below the floor (shoulder / elbow / hand joints of a lying body touch the floor; the ankle is 5.7 cm at its lowest). */
export const FLOOR_Y = -0.01;
/** Horizontal slide of a planted foot (including adjustment around it as the leg rotates). */
export const FOOT_DRIFT = 0.06;
/** Change in hand spacing on a rigid bar (2–3 cm is normal with wrist bending). */
export const GRIP_WIDTH_VAR = 0.05;
/** Graspable half length of the bar (same as GRIP_HALF in props.js). */
const GRIP_MAX = { barbell: 0.62, ez_bar: 0.42, pullup_bar: 0.65, handle_bar: 0.49, roller: 0.27 };
/** Maximum bar tilt from horizontal (wrist height difference 5 cm / 80 cm ≈ 3.6°; 6° margin). */
export const BAR_TILT = 6;
/** Palm distance to the bar on the back: bar radius + finger thickness + wrist margin. */
export const BACK_BAR_REACH = 0.06;
/** Change in the pivot-handle distance of a machine arm. */
export const LEVER_VAR = 0.05;
