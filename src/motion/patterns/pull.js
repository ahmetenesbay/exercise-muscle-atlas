// Pull patterns: back, rear shoulder, trapezius.
import * as THREE from 'three';
import { fk, BIND_POS } from '../fk.js';
import {
  buildPose, place, dir, legs, bothArms, pair, W, reach, straight, ARMS, lift, hold, CAM, stand, hinge, seated, supineBench, solve, ANKLE_Y, hangFrom, bracedForearm,
} from '../kit.js';
import { envelopeLowest, PAD_SINK } from '../envelope.js';

/**
 * Upright row: lateral distance of the palm target in the bottom and middle keys (m, chest frame; gives a ~55 cm grip on the bar) and the top (uprightTop).
 */
const UPRIGHT = { grip: 0.24, top: { wx: 0.275, wz: 0.13, dy: 0.02, drop: 0.06 } };

/**
 * Arms at the top of the upright row: wrist joint `wx` (m) out from the midline, `wz` (m) in front of the shoulder joint; elbow joint `dy` (m) above the
 * shoulder joint and `drop` (m) above the wrist, out-forward from the shoulder: its forward angle is solved from the forearm length. The forearm
 * direction follows from this (bracedForearm).
 */
function uprightTop(wx, wz, dy, drop) {
  const spec = { legs: legs(0, 0, 'shoulder'), axial: { pelvis: [2, 0, 0] } };
  const F = fk(stand({}));
  const bone = (a, b) => new THREE.Vector3(...BIND_POS[a]).distanceTo(new THREE.Vector3(...BIND_POS[b]));
  const up = bone('forearm_L', 'upperarm_L'), fore = bone('hand_L', 'forearm_L');
  const arm = (s) => {
    const sg = s === 'L' ? 1 : -1, S = F.pos[`upperarm_${s}`];
    const h = Math.sqrt(up * up - dy * dy);
    const Wr = new THREE.Vector3(sg * wx, S.y + dy - drop, S.z + wz);
    const elbow = (phi) => new THREE.Vector3(S.x + sg * h * Math.cos(phi), S.y + dy, S.z + h * Math.sin(phi));
    const phi = solve((r) => elbow(r).distanceTo(Wr) - fore, -0.6, 1.2);
    const E = elbow(phi);
    return bracedForearm(spec, s, E.toArray(), Wr.clone().sub(E).toArray());
  };
  return { L: arm('L'), R: arm('R') };
}

const SEAT = { type: 'bench', attach: 'seat' };
const dumbbells = () => [{ type: 'dumbbell', attach: 'hand_L' }, { type: 'dumbbell', attach: 'hand_R' }];
const hanging = { L: { thigh: dir(12, 3, 'L'), shin: dir(-35, 2, 'L'), footLocal: [25, 0, 0] }, R: { thigh: dir(12, 3, 'R'), shin: dir(-35, 2, 'R'), footLocal: [25, 0, 0] } };

/**
 * Low seat, feet on the footplate in front (cable row). Legs are written as world directions: the feet stay put while the torso leans
 * forward and back. Knees ~22° bent, shin 62° inclined forward: the sole sits on the plate tilted ~28° back. The knees used to be straight (4°), feet
 * ~20 cm above the floor in mid-air, no plate (review single_arm_cable_row #1, seated_cable_row #1, wide_grip #2).
 */
function floorSeat(spec) {
  const l = (side) => ({ thigh: dir(84, 10, side), shin: dir(62, 4, side), footLocal: [0, 0, 0] });
  return place(buildPose({ ...spec, legs: { L: l('L'), R: l('R') } }), { at: ['pelvis'], y: 0.42, z: 0 });
}

/** Sole: 5.7 cm below the ankle joint (model's foot bones), its centre 4.5 cm in front of the joint. */
const SOLE = [0, -0.057, 0.045];
/** Footplate under the soles, in the sole plane (face toward the feet), with a floor-standing leg frame (props.js footPlateStand). */
function footPlateUnder(pose) {
  const F = fk(pose);
  const c = new THREE.Vector3(), n = new THREE.Vector3();
  for (const s of ['L', 'R']) {
    c.add(new THREE.Vector3(...SOLE).applyQuaternion(F.quat[`foot_${s}`]).add(F.pos[`foot_${s}`]));
    n.add(new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat[`foot_${s}`]));
  }
  const r = (v) => Math.round(v * 1e4) / 1e4;
  n.setX(0).normalize();
  return { type: 'foot_plate', attach: 'fixed', pos: c.multiplyScalar(0.5).toArray().map(r), normal: n.toArray().map(r), size: [0.6, 0.4] };
}

export const PULL = {
  row(params = {}, id = '') {
    if (params.body === 'seated') {
      // Wide grip: straight cable bar (palms down, wider than shoulders). Neutral grip: V handle (two parallel handles ~15 cm apart, rigid.js
      // HOLD_WIDTH), at the end of the pull the handle is in front of the upper abdomen. The wide grip also used to have two separate handles (a "Y" to the cable), and with the V handle
      // the hands spread and closed between 19 and 33 cm.
      const wide = params.grip === 'pronated';
      // End of the wide-grip pull: bar ~4 cm in front of the lower chest / upper abdomen. The old target (palm 5 cm in front of the chest axis), with the fixed bar
      // width (rigid.js), sank the bar 14 cm into the abdomen; rule test collision.test.js (bar not buried in the front of the torso).
      const start = reach([wide ? 0.33 : 0.075, 0.15, 0.6], [0.5, -1, 0]);
      const end = wide ? reach([0.33, 0.06, 0.225], [1, 0.3, -0.6]) : reach([0.075, -0.02, 0.26], [1, -0.2, -0.8]);
      if (params.unilateral) {
        const rest = reach([0.2, -0.3, 0.3], [1, 0, 0]);
        const mk = (a, lean) => floorSeat({ axial: { pelvis: [lean, 0, 0], chest: [0, lean > 0 ? -8 : 10, 0] }, arms: pair(rest, a) });
        // In the single-arm version the D handle turns perpendicular to the cable (cableAligner); with these targets the hand swung 80° between phases. The target is where the old closed form actually put the palm (test-verified): the old target was written to allow for its miss.
        const one = [reach([0.2, 0.25, 0.585], [0.5, -1, 0]), reach([0.275, 0.09, 0.12], [0.2, 0, -1])];
        const keys = [mk(one[0], 14), mk(one[1], -4)];
        return { keys, effort: lift(0.45), camera: CAM.side, props: [SEAT, footPlateUnder(keys[0]), { type: 'cable', attach: 'hand_R', anchor: [0, 0.4, 1.4] }] };
      }
      const mk = (a, lean) => floorSeat({ axial: { pelvis: [lean, 0, 0] }, arms: bothArms(a) });
      const cable = { type: 'cable', attach: 'hands', anchor: [0, 0.4, 1.4] };
      const keys = [mk(start, 14), mk(end, -4)];
      const base = [SEAT, footPlateUnder(keys[0])];
      return { keys, effort: lift(0.45), camera: CAM.side, props: wide ? [...base, { type: 'handle_bar', attach: 'hands' }, cable] : [...base, cable] };
    }
    if (params.body === 'prone') {
      // Chest-supported: prone on an inclined bench (45°); feet on the floor behind the bench, seat between the legs, hips and
      // knees slightly bent (same pose as the Y raise). The torso used to be nearly horizontal at 30°, legs stretched out in the air behind,
      // only the chest resting on a pad.
      const legsBack = { L: { thigh: dir(-15, 13, 'L'), shin: dir(-30, 10, 'L') }, R: { thigh: dir(-15, 13, 'R'), shin: dir(-30, 10, 'R') } };
      const mk = (arms) => place(buildPose({ root: { rot: [45, 0, 0] }, legs: legsBack, arms }), { at: ['foot_L', 'foot_R'], y: 0.057, z: -0.5 });
      return {
        // At the top the dumbbells are beside the torso at rib level (the old target z 0 forced the shoulder 66° back, limit 65°).
        keys: [mk(bothArms(W([0.12, -1, 0.05], [0.1, -1, 0.05]))), mk(bothArms(reach([0.26, 0.0, 0.05], [0.2, 0.3, -1])))],
        effort: lift(0.45), camera: CAM.side, props: [...dumbbells(), { type: 'pad', attach: 'under', side: 'front', seat: true }],
      };
    }
    if (params.body === 'supine') {
      // Inverted row: supine under the bar, heels on the floor; chest is pulled to the bar.
      const straightLegs = { L: { thigh: dir(0, 4, 'L'), shin: dir(0, 4, 'L'), frame: 'body', footLocal: [-5, 0, 0] }, R: { thigh: dir(0, 4, 'R'), shin: dir(0, 4, 'R'), frame: 'body', footLocal: [-5, 0, 0] } };
      const mk = (rot, a) => place(buildPose({ root: { rot: [rot, 0, 0] }, legs: straightLegs, arms: bothArms(a) }), { at: ['hand_L', 'hand_R'], y: 1.0, z: -0.3 });
      // Hands fixed on the bar; torso angle is solved so the heels touch the floor.
      const grounded = (a) => mk(solve((rot) => fk(mk(rot, a)).pos.foot_L.y - ANKLE_Y, -85, -20), a);
      // Hands fixed on the bar, heels fixed on the floor; the body rotates about the heels. For that the hand–heel distance must be the same in both poses:
      // the direction of the straight arm at the bottom (in the chest frame, tilted θ toward the feet) is solved to achieve this distance.
      // The bottom arm used to be perpendicular to the chest: heels slid 26 cm through the rep, the bar moved 10 cm with the hands.
      // At the top the bar is at mid-chest (slightly above nipple level), grip wider than shoulders. The palm now lands exactly (before, it fell to y 0.29, the clavicle).
      // The bar only touches the chest (z 0.185; at 0.17 the chest was 2.8 cm inside the bar, rule test bar-chest.test.js).
      const top = grounded(reach([0.3, 0.18, 0.185], [0.3, -0.6, -1]));
      const span = (p) => { const F = fk(p); return F.pos.hand_L.distanceTo(F.pos.foot_L); };
      const D = span(top);
      const lowArm = (t) => straight([0.42, -Math.sin(t), Math.cos(t)], [1, 0, -0.3], 0.6);
      const t = solve((x) => span(grounded(lowArm(x))) - D, -0.2, 1.2);
      return {
        keys: [grounded(lowArm(t)), top],
        effort: lift(0.45), camera: CAM.side, props: [{ type: 'pullup_bar', attach: 'hands', fixed: true }],
      };
    }
    if (params.unilateral) {
      // Single-arm dumbbell row: left hand braced on the bench, right arm pulls.
      const arms = (r) => pair(W([0.04, -1, 0.12], [0.03, -1, 0.1]), r);
      const mk = (r) => hinge(62, { arms: arms(r), legs: legs(16, -8, 'wide') });
      const bottom = mk(W([0.08, -1, 0.05], [0.06, -1, 0.05]));
      const F0 = fk(bottom), hand = F0.pos.hand_L;
      // The top of the bench is at the lowest point of the bracing hand's hull (compressed 0.5 cm): 5 cm below the wrist joint the fingers were 3.2 cm
      // inside the pad (collision scan 2026-12-19).
      const top = envelopeLowest(F0, ['hand_L', 'fingers_L']) + PAD_SINK;
      return {
        // At the top the dumbbell is beside the hip, 26 cm out from the torso: at 20 cm the rear head of the dumbbell went 1.5 cm through the right thigh /
        // hip in the middle of the pull (collision scan 2026-12-19).
        keys: [bottom, mk(reach([0.26, -0.08, 0.05], [0.2, 0.3, -1]))], effort: lift(0.45), camera: CAM.side,
        props: [{ type: 'dumbbell', attach: 'hand_R' }, { type: 'box', variant: 'bench', attach: 'fixed', pos: [hand.x, 0, hand.z], size: [0.35, Math.max(0.1, top), 0.5] }],
      };
    }
    // Bent-over barbell row.
    const mk = (a) => hinge(46, { arms: bothArms(a), legs: legs(24, -12, 'shoulder') });
    if (id === 't_bar_row') {
      // T-bar row: the bar runs between the legs along the body's front axis, rear end on a floor pivot behind (landmine),
      // plates at the front end; hands hold a neutral narrow V handle just behind the plates. Bar and handle are drawn as a machine
      // (equipment.js 't_bar'); rigid.js seats the palms on the arc of the bar about the pivot.
      return {
        // At the top the handle is in front of the upper abdomen; rigid.js seats the palms on the V handle. The target is where the old closed form actually put the palm: the old
        // target ([0.08, -0.1, 0.22]), reached exactly, put the bar into the chest/neck and bent the elbow backward at the bottom.
        keys: [mk(W([-0.14, -1, 0.06], [-0.1, -1, 0.35])), mk(reach([0.18, -0.017, 0.265], [0.5, 0.2, -1]))],
        effort: lift(0.45), camera: CAM.side, props: [],
      };
    }
    return {
      // At the top the bar touches the lower chest / upper abdomen without entering the torso (z 0.185; at 0.175 the bar was 2 cm inside the chest, bar-chest.test.js).
      // The target is where the old closed form actually put the palm (test-verified): the old target was written to allow for its miss.
      keys: [mk(W([0.12, -1, 0.05], [0.09, -1, 0.05])), mk(reach([0.3, 0.055, 0.185], [0.25, 0.2, -1]))],
      effort: lift(0.45), camera: CAM.side, props: [{ type: 'barbell', attach: 'hands' }],
    };
  },

  pulldown(params = {}) {
    const narrow = params.grip === 'supinated';
    // In the underhand grip (palms back) the shoulder girdle elevates less: with full rhythm the forearm exceeded the supination limit.
    const mk = (a, lean, clav) => seated({ axial: { pelvis: [lean, 0, 0], ...(clav != null && { clavicle_L: [0, 0, clav], clavicle_R: [0, 0, -clav] }) }, arms: bothArms(a) });
    return {
      keys: [
        // Underhand grip (palms back): elbows fully in front at the top, grip at shoulder width: with the pole out to the side the forearm exceeded the supination
        // limit (20°).
        mk(reach([narrow ? 0.22 : 0.34, 0.86, 0.06], narrow ? [0, 0, 1] : [0.3, 0, 1]), -2, narrow ? 8 : null),
        // At the bottom the bar is in front of the upper chest (chest surface z ≈ 0.17; the cable drops vertically from the pulley, rigid.js fitPulldown). The old wide-grip target
        // z 0.1 was inside the chest (written for the closed form's miss).
        mk(reach([narrow ? 0.28 : 0.3, narrow ? 0.22 : 0.26, narrow ? 0.22 : 0.2], narrow ? [0.3, -1, 0.4] : [0.8, -1, -0.3]), -12),
      ],
      effort: lift(0.25), camera: CAM.front,
      props: [SEAT, { type: 'pullup_bar', attach: 'hands' }, { type: 'cable', attach: 'hands', anchor: [0, 2.5, 0.1] }],
    };
  },

  pull_up(params = {}, id = '') {
    // The bar is fixed in the world (fixed: rigid.js pulls the grip points to the same place in every phase); the body is what rises and lowers:
    // on every key the hands are seated at the bar (y and z), the torso rises by root translation.
    const plant = hangFrom;
    const bar = [{ type: 'pullup_bar', attach: 'hands', fixed: true }];
    if (id === 'dead_hang') {
      const arm = reach([0.27, 0.9, 0.03], [1, 0, 0]);
      const mk = (c) => plant(buildPose({ arms: bothArms(arm), legs: hanging, axial: { clavicle_L: [0, 0, c], clavicle_R: [0, 0, -c] } }));
      return { keys: [mk(10), mk(-4)], effort: hold(0.55), camera: CAM.hang, props: bar };
    }
    const chin = params.grip === 'supinated';
    const x = chin ? 0.17 : 0.23;
    const mk = (a) => plant(buildPose({ arms: bothArms(a), legs: hanging, axial: { neck: [-8, 0, 0] } }));
    return {
      // At the top the chin is 2–3 cm above the bar, the bar in front of the throat: the body hangs slightly behind the bar, the head never passes
      // through it. Palm targets: at the bottom above the head, at forehead level (z 0.14); at the top ~10 cm above the shoulder, just in front of the face.
      // The old top (palm 0.46–0.5 m above the chest joint) left the chin 5–10 cm below the bar (review pull_up #1, chin_up #1).
      keys: [mk(reach([x, 0.87, 0.14], [0, 0, 1])), mk(reach([x + 0.02, chin ? 0.38 : 0.37, chin ? 0.19 : 0.18], chin ? [0.3, -1, 0.5] : [0.6, -1, 0]))],
      effort: lift(0.22), camera: CAM.hang, props: bar,
    };
  },

  pullover(params = {}) {
    if (params.body === 'supine') {
      // Dumbbell in both hands, elbows ~20° bent through the movement (palm at constant distance from the shoulder: constant elbow angle). At the bottom the arms
      // drop below the torso line behind the head (lat / chest stretch), dumbbell beyond the end of the bench; at the top over the
      // chest. Before, the elbows were 50° bent at the top (a "lyre") and at the bottom the dumbbell went into the end of the bench.
      // Elbow bend plane is sagittal: at the bottom the elbow faces the ceiling, at the top the feet (same rotation as the arm arcs). A pole pushing the elbow
      // out ([1, 0, 0]) with a narrow dumbbell grip took the elbows outside the shoulders ("O" arms, review dumbbell_pullover #3).
      const mk = (a) => supineBench({ arms: bothArms(a) });
      return {
        // At the top palms 2 cm toward the head (y 0.22): at y 0.2, returning from the top, the right fingers were 1.7 cm inside the dumbbell head
        // (collision scan 2026-12-19).
        // The dumbbell rotates with the forearms (props.js; before it was always vertical): palms 12 cm apart cup the plate (at 6 cm the plate went 2.3 cm into the
        // forearms at the bottom); the pad ends at the top of the head (end: 'head') so the dumbbell along the forearm does not enter the bench end at the bottom.
        keys: [mk(reach([0.06, 0.885, -0.145], [0.3, 0, 1])), mk(reach([0.06, 0.22, 0.59], [0.3, -1, 0]))],
        effort: lift(0.08), camera: CAM.lying, props: [{ type: 'dumbbell', attach: 'hands' }, { type: 'pad', attach: 'under', side: 'back', end: 'head' }],
      };
    }
    const mk = (a) => hinge(24, { arms: bothArms(a), legs: legs(10, -4, 'shoulder') });
    return {
      keys: [mk(straight([0.25, 0.6, 0.75])), mk(straight([0.2, -0.9, 0.35]))], effort: lift(0.25), camera: CAM.side,
      props: [{ type: 'handle_bar', attach: 'hands' }, { type: 'cable', attach: 'hands', anchor: [0, 2.2, 1.1] }],
    };
  },

  shrug(params = {}, id = '') {
    const bar = params.load === 'barbell' ? [{ type: 'barbell', attach: 'hands' }] : dumbbells();
    if (id === 'barbell_upright_row') {
      const mk = (a) => stand({ arms: bothArms(a) });
      // Overhand grip at shoulder width (hands ~55 cm apart); bar rises close to the body (middle key: keeps the bar from swinging forward), at the top
      // on the upper chest, ~8 cm below the clavicles; elbows out to the sides, at shoulder level (2 cm above), 6 cm above the wrists, just behind
      // the shoulder. Palm targets in the chest frame, in front of the thigh and torso surface; the old targets (z 0.1) were written for the closed form's
      // miss, the palm landed 10–13 cm in front of them.
      // The top used to be a palm target (y 0.05): bar 25 cm below the clavicle (lower ribs / upper abdomen), forearms hanging near vertical
      // (review barbell_upright_row #1, #2). Raising the bar with a palm target and elbow pole sent the elbow either above or behind
      // the shoulder; the top is now built from the elbow and wrist points (uprightTop). As the bar rises the forearm drops obliquely to it and the wrist
      // deviates ulnar: grip width sets the deviation (−46° at 50 cm, limit −40°; −38° at 55 cm). Rule test: upright-row.test.js,
      // pull-gear.test.js.
      const { grip, top: T } = UPRIGHT;
      const bottom = mk(reach([grip, -0.24, 0.21], [1, 0, -0.2]));
      const mid = mk(reach([grip - 0.01, -0.04, 0.2], [1, -0.5, 0.2]));
      const top = stand({ arms: uprightTop(T.wx, T.wz, T.dy, T.drop) });
      return { keys: [bottom, mid, top, mid], effort: lift(0.25), camera: CAM.front, props: bar };
    }
    const arms = bothArms(params.load === 'barbell' ? W([0.06, -1, 0.1], [0.04, -1, 0.1]) : ARMS.side);
    const mk = (c) => stand({ arms, axial: { clavicle_L: [0, 0, c], clavicle_R: [0, 0, -c] } });
    // At the top the clavicle rises 20°: acromion ~4.5 cm higher (a real shrug is 4–6 cm). The old 13° lifted only 3 cm
    // (review barbell_shrug #1, dumbbell_shrug #2). The outer half of the trapezius is bound to the clavicle (80–95%), the inner half to the neck: the muscle shortens.
    return { keys: [mk(0), mk(20)], effort: lift(0.25), camera: CAM.front, props: bar };
  },

  face_pull() {
    const mk = (a, c) => stand({ legs: legs(4, -2, 'shoulder'), arms: bothArms(a), axial: { clavicle_L: [0, c, 0], clavicle_R: [0, -c, 0] } });
    return {
      // At the end the hands are at eye level, just in front of the ears, on both sides of the head (hand spacing ~1.5x head width); elbows
      // out and below the hands, forearms rotated up; the rope knot stops in front of the face. The old target ([0.26, 0.42, 0.17]), reached
      // exactly, ended the pull at the chin with the hands wide (review face_pull).
      keys: [mk(reach([0.1, 0.32, 0.6], [1, -0.5, 0]), -4), mk(reach([0.14, 0.5, 0.1], [1, -0.6, -0.4]), 10)],
      effort: lift(0.45), camera: CAM.side, props: [{ type: 'cable', attach: 'hands', grip: 'rope', anchor: [0, 1.65, 1.4] }],
    };
  },

  reverse_fly(params = {}) {
    if (params.body === 'seated') {
      const mk = (a) => seated({ arms: bothArms(a) });
      return { keys: [mk(reach([0.13, 0.3, 0.55], [1, 0, 0])), mk(reach([0.7, 0.3, 0.05], [0, -0.4, -1]))], effort: lift(0.45), camera: CAM.back, props: [SEAT] };
    }
    const mk = (a) => hinge(62, { arms: bothArms(a), legs: legs(20, -10, 'shoulder') });
    return {
      keys: [mk(W([0.1, -1, 0.05], [0.06, -1, 0.05])), mk(reach([0.74, 0.24, 0.05], [0, 0.2, -1]))],
      // Neutral grip: palms face each other at the bottom; the forearm does not rotate as the arm opens (at the top the palm faces the floor, forearm rotation ~5°).
      palmDir: [[-1, 0, 0], [0, -1, 0]],
      effort: lift(0.45), camera: CAM.back, props: dumbbells(),
    };
  },
};
