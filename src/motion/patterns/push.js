// Push patterns: chest, front/side shoulder, triceps-dominant.
import {
  buildPose, place, dir, legs, bothArms, pair, W, reach, bentArm, straight, ARMS, lift, CAM, stand, seated, supineBench, prone, SHOULDER_L, FOREARM, solve, toeTip, TOE_Y, HAND_Y,
} from '../kit.js';
import * as THREE from 'three';
import { fk } from '../fk.js';
import { gripDip, gripPoint } from '../hands.js';
import { DIP_BAR_HALF } from '../machine-geom.js';

/** Fixed elbow bend in the fly (degrees): "slightly bent" in sources, 10–30°. */
const FLY_BEND = 22;

/** Axis of the dip bars at this height above the floor (parallel bar station ~1.15 m). */
const DIP_BAR_Y = 1.15;

const SEAT = { type: 'bench', attach: 'seat' };
const PAD = { type: 'pad', attach: 'under', side: 'back' };
const dumbbells = () => [{ type: 'dumbbell', attach: 'hand_L' }, { type: 'dumbbell', attach: 'hand_R' }];
const loadProps = (load) => (load === 'barbell' ? [{ type: 'barbell', attach: 'hands' }] : load === 'dumbbell' ? dumbbells() : []);

/**
 * Bottom of a bench press: palm at `palm` in the chest frame, forearm vertical (perpendicular to the floor; bar above the elbow). The elbow is placed
 * as close as possible to the point that keeps the forearm vertical (pole = elbow of a vertical forearm); the bench angle tilts vertical in the chest
 * frame toward the head (incline) or feet (decline). reach seats the palm on the target (the old closed form missed by 12 cm here and pushed the bar
 * up to the clavicle; elbows looked like a "T").
 */
function pressBottom(palm, incline) {
  const a = incline * (Math.PI / 180), up = [0, Math.sin(a), Math.cos(a)];
  return reach(palm, palm.map((v, i) => v - up[i] * FOREARM - SHOULDER_L[i]));
}

/**
 * Palm position at the bottom (chest frame: +y toward head, +z where the chest faces; shoulder joint y 0.275, nipple line y ≈ 0.14,
 * chest surface z ≈ 0.17). Flat bench: bar just below the nipple line (y 0.11), grip ~1.7x shoulder, elbows ~45° to the torso.
 * Narrow grip: lower chest, elbows close to the torso. Dumbbell: beside the chest, nipple level. Incline: upper chest (y 0.19). Decline: lower
 * chest (y 0.095; z 0.19: at 0.18 the bar was 1.5 cm inside the chest, bar-chest.test.js). In the narrow grip the hands are at shoulder width (outside the deltoids, ~0.46 m): at 0.40 m the elbows stayed 15° from the torso and
 * the forearm turned 16° past anatomical pronation to face the palm to the feet (2026-12-18 wrist rotation).
 */
function bottomPalm(load, narrow, incline) {
  if (load === 'dumbbell') return incline > 0 ? [0.32, 0.19, 0.15] : [0.34, 0.12, 0.15];
  if (narrow) return [0.23, 0.07, 0.19];
  return incline > 0 ? [0.3, 0.19, 0.2] : incline < 0 ? [0.32, 0.095, 0.19] : [0.28, 0.11, 0.2];
}

/** Top of the arms in a supine press (chest frame). */
function benchTop(load, narrow) {
  if (load === 'dumbbell') return reach([0.2, 0.2, 0.6], [1, 0, -0.2]);
  if (narrow) return reach([0.16, 0.2, 0.6], [1, 0, -0.3]);
  return reach([0.26, 0.2, 0.6], [1, 0, -0.3]);
}

/**
 * In decline the arm targets in the chest frame are rotated toward the feet (about the shoulder, by the bench angle): at lockout the arms stay
 * perpendicular to the floor (not to the torso; that slid the bar over the face).
 */
function declineTarget(palm, incline) {
  const a = incline * (Math.PI / 180);
  const y = palm[1] - SHOULDER_L[1], z = palm[2] - SHOULDER_L[2];
  return [palm[0], SHOULDER_L[1] + y * Math.cos(a) + z * Math.sin(a), SHOULDER_L[2] - y * Math.sin(a) + z * Math.cos(a)];
}

function benchPress(params, incline) {
  const narrow = params.stance === 'narrow';
  const lo = pressBottom(bottomPalm(params.load, narrow, incline), incline);
  let hi = benchTop(params.load, narrow);
  // Barbell decline: lockout straight above the shoulders. Grip width at the top equals the bottom (bar width is the average of the keys;
  // if it stays narrow the forearm angles inward at the bottom).
  // Flat bench equivalent is palm y 0.32 (shoulder joint 0.275; grip point ~4 cm toward the feet from the palm): bar above the shoulders.
  if (incline < 0 && params.load !== 'dumbbell') hi = reach(declineTarget(narrow ? [0.14, 0.32, 0.6] : [0.31, 0.32, 0.6], incline), [1, 0, -0.3]);
  const mk = (a) => supineBench({ arms: bothArms(a) }, incline);
  // Decline bench: thigh pad + leg holder (post and arm connecting the roller to the bench body).
  // Incline bench: inclined back pad + seat under the thighs (as on real benches).
  const props = [...loadProps(params.load), incline < 0 ? { ...PAD, legHold: true } : incline > 0 ? { ...PAD, hipSeat: true } : PAD];
  if (incline < 0) props.push({ type: 'roller', attach: 'ankles' });
  // Dumbbell: palms face the feet (pronation).
  return { keys: [mk(lo), mk(hi)], effort: lift(0.08), camera: CAM.lying, props, ...(params.load === 'dumbbell' ? { palmDir: [[0, -1, 0]] } : {}) };
}

export const PUSH = {
  horizontal_press(params = {}) {
    if (params.body === 'seated') {
      const mk = (a) => seated({ axial: { pelvis: [-8, 0, 0] }, arms: bothArms(a) });
      return {
        keys: [mk(reach([0.30, 0.12, 0.34], [0.35, -0.5, -1])), mk(reach([0.24, 0.16, 0.6], [1, -0.5, 0]))],
        effort: lift(0.08), camera: CAM.side, props: [SEAT],
      };
    }
    if (params.body === 'standing') {
      // Serratus punch: back to the tower, pulley directly behind at shoulder height (tower behind, facing the person; before, the tower was diagonally
      // behind and the person stood crooked to it). Right arm straight forward at shoulder height (elbow locked); the shoulder blade slides from back
      // (retraction) to front (protraction) through full range. The cable comes from outside the shoulder (does not touch torso / head).
      const arm = straight([0, 0.02, 1], [0, -1, 0], 0.629);
      const mk = (prot) => stand({ arms: pair(ARMS.rest, arm), axial: { clavicle_R: [0, prot, 0] } });
      return {
        keys: [mk(-14), mk(24)], effort: lift(0.25), camera: CAM.side,
        props: [{ type: 'cable', attach: 'hand_R', anchor: [-0.42, 1.38, -0.9], tower: [0, -1] }],
      };
    }
    return benchPress(params, 0);
  },

  incline_press(params = {}) { return benchPress(params, params.incline ?? 30); },
  decline_press(params = {}) { return benchPress(params, params.incline ?? -15); },

  push_up(params = {}) {
    // Standard push-up: palms under / just outside the shoulders (~1.3x shoulder width), fingers forward, palms flat on the floor.
    // On the way down elbows flare ~40° from the torso (not a T): elbow pole toward the feet and up. Hands fixed on the floor (plantHands: rigid.js
    // solves the arms to the palm points of the first key in every in-between pose; before, the hands slid 4 cm between keys).
    const narrow = params.stance === 'narrow';
    const straightLegs = { L: { thigh: dir(0, 3, 'L'), shin: dir(0, 3, 'L'), frame: 'body', footLocal: [15, 0, 0] }, R: { thigh: dir(0, 3, 'R'), shin: dir(0, 3, 'R'), frame: 'body', footLocal: [15, 0, 0] } };
    const plant = (p) => place(p, { at: ['hand_L', 'hand_R'], y: HAND_Y, z: 0.35 });
    // The closed form of reach() pushes the hand 5–10 cm out on the model's angled arm: the lateral of the palm target is corrected until the wrist
    // lands where wanted (~1.3x shoulder width; just inside the shoulders in the narrow grip).
    const want = narrow ? 0.15 : 0.22;
    const solveX = (mk) => {
      let x = want;
      for (let i = 0; i < 4; i++) x += want - fk(mk(x)).pos.hand_L.x;
      return x;
    };
    // At the top the arms are perpendicular to the floor (not the torso): the torso is inclined 15°, so the palm target shifts toward the feet (shoulder joint y 0.275).
    // The old target y 0.07 was written for the closed form's miss (the palm landed at 0.17); reached exactly, the wrist bent 100°.
    const upArm = (x) => reach([x, 0.17, 0.62], [0.3, -1, -0.2]);
    const up = upArm(solveX((x) => plant(prone({ arms: bothArms(upArm(x)), legs: straightLegs }, 15))));
    // Torso tilt from the toe tips: hands on the floor (plant), toe tips on the mat (TOE_Y). It used to be fixed (15° top, 5° bottom): at the top the
    // toes were 9–10 cm above the mat, in the scapular push-up 8–13 cm in the air in every phase (rule test floor-support.test.js).
    const onToes = (spec) => plant(prone(spec, solve((t) => toeTip(fk(plant(prone(spec, t))), 'L').y - TOE_Y, -10, 40)));
    if (params.depth === 'partial') {
      // Scapular push-up: arms straight, only the shoulder blades move apart and together.
      const mk = (c) => onToes({ arms: bothArms(up), legs: straightLegs, axial: { clavicle_L: [0, c, 0], clavicle_R: [0, -c, 0] } });
      return { keys: [mk(10), mk(-12)], effort: lift(0.25), camera: CAM.floor, props: [], plantHands: true, handRoll: 0 };
    }
    // In the narrow grip the palms drop under the chest (lower chest level) and fingers turn out (handTurnIn): otherwise the forearm exceeds the anatomical
    // pronation limit.
    // At the bottom the palms are just below the shoulders (y 0.25), narrow grip at lower chest level (0.08); the old targets (0.17 / 0.04) allowed for the miss.
    // In the narrow grip the elbow is close to the ribs (upper arm ~10° to the torso; ~34° standard). Before (y 0.1, fingers 30° out) the forearm hit
    // the pronation limit and the limiter turned the elbow 8 cm out on the planted hand: elbows were as wide as in a normal push-up
    // (review close_grip_push_up #1). Palm 2 cm toward the feet and fingers 35° out: rotation stays within the limit, elbow in place.
    // In the standard grip the elbow pole is further back (~35° to the torso): pole [0.9, -0.55, -1] flared the elbow 48°, and with fingers forward forearm
    // pronation exceeded the limit by 16°; turning the fingers out alone pushed the wrist 46° into ulnar deviation.
    const downArm = (x) => reach([x, narrow ? 0.08 : 0.25, 0.2], narrow ? [0.4, -0.6, -1] : [0.6, -0.3, -1.5]);
    const down = downArm(solveX((x) => plant(prone({ arms: bothArms(downArm(x)), legs: straightLegs }, 5))));
    return {
      keys: [onToes({ arms: bothArms(down), legs: straightLegs }), onToes({ arms: bothArms(up), legs: straightLegs })],
      // Fingers slightly out (25° standard, 35° narrow): palm flat, fingers still forward-ish while forearm pronation stays in the anatomical range
      // (≤ 90° from neutral); with fingers straight forward it was 106° at the bottom (2026-12-18 wrist rotation).
      // No hand roll (handRoll 0): palm points are fixed (rigid.js), roll shifted the point ~1 cm and the arm solver glued the elbow 17° to the torso
      // (elbow flare test push-fixes.test.js).
      effort: lift(0.08), camera: CAM.floor, props: [], plantHands: true, handRoll: 0, handTurnIn: narrow ? -35 : -25,
    };
  },

  dip(params = {}) {
    // Parallel bars: hands fixed on the bars, body moves up and down. Torso leans forward in the chest dip.
    // Palms on top of the bars (hands.js gripDip); each key is placed so the grip points come to the same spot (bar axis),
    // in-between poses solve the arms to these points (rigid.js). The bars pass through these points, parallel to the body's front direction.
    const lean = params.direction === 'forward' ? 22 : 4;
    // The lateral position of the palm target is solved so the grip points are on the bar axes (machine-geom.js DIP_BAR_HALF).
    const mk = (palm, d) => {
      let x = palm[0], p, F;
      for (let k = 0; k < 5; k++) {
        p = gripDip(buildPose({
          axial: { pelvis: [lean, 0, 0] }, arms: bothArms(reach([x, palm[1], palm[2]], d)),
          legs: { L: { thigh: dir(8, 3, 'L'), shin: dir(-75, 2, 'L'), footLocal: [30, 0, 0] }, R: { thigh: dir(8, 3, 'R'), shin: dir(-75, 2, 'R'), footLocal: [30, 0, 0] } },
        }));
        F = fk({ ...p, plant: null });
        const half = (gripPoint(F, 'L', new THREE.Vector3()).x - gripPoint(F, 'R', new THREE.Vector3()).x) / 2;
        if (Math.abs(half - DIP_BAR_HALF) < 5e-4) break;
        x += DIP_BAR_HALF - half;
      }
      const g = gripPoint(F, 'L', new THREE.Vector3()).add(gripPoint(F, 'R', new THREE.Vector3())).multiplyScalar(0.5);
      const r = p.root.pos;
      return { ...p, root: { pos: [r[0] - g.x, r[1] + DIP_BAR_Y - g.y, r[2] - g.z], rot: p.root.rot }, plant: null };
    };
    return {
      keys: [mk([0.27, -0.1, 0.05], [0.05, 0.2, -1]), mk([0.26, -0.36, 0.02], [0.05, 0, -1])],
      effort: lift(0.08), camera: CAM.hang, props: [{ type: 'dip_bars', attach: 'dip' }],
    };
  },

  fly(params = {}, id = '') {
    if (params.body === 'supine') {
      // Elbow slightly bent at a constant angle through the movement (FLY_BEND): the arm draws a wide arc from the shoulder. At the bottom arms out to the sides,
      // slightly below the torso plane, forearm bent toward the ceiling; at the top dumbbells over mid-chest, elbows facing out.
      // The elbow used to be 75° at the bottom (upper arm horizontal, forearm vertical: "goalpost") and 44° at the top; the movement turned into a press.
      const mk = (a) => supineBench({ arms: bothArms(a) });
      return {
        keys: [mk(bentArm([0.95, -0.1, -0.22], [0, 0, 1], FLY_BEND)), mk(bentArm([0.22, -0.35, 1], [-1, 0, 0], FLY_BEND))],
        effort: lift(0.08), camera: CAM.lying, props: [...dumbbells(), PAD],
      };
    }
    if (params.body === 'seated') {
      const mk = (a) => seated({ arms: bothArms(a) });
      return { keys: [mk(reach([0.62, 0.3, 0.05], [0, -1, -0.2])), mk(reach([0.12, 0.3, 0.45], [0, -1, 0]))], effort: lift(0.25), camera: CAM.front, props: [SEAT] };
    }
    // Cable: high to low (crossover) or low to high.
    const low = id === 'low_to_high_cable_fly';
    const mk = (a) => stand({ axial: { pelvis: [12, 0, 0] }, arms: bothArms(a) });
    const [a, b] = low
      // Low to high: elbow slightly bent and constant (FLY_BEND), arms go in a wide arc from beside the thighs forward-up and meet between upper chest and chin
      // (~5 cm above the shoulder, 6 cm above the clavicle, 2 cm below the chin). Before, they reached to a palm target: the elbow bent 26° → 85°,
      // the hand stayed only 41 cm in front of the shoulder (review low_to_high_cable_fly #1); later the grips were 4.5 cm above the chin (#2).
      ? [bentArm([0.5, -0.85, 0.12], [0, 0.3, 1], FLY_BEND), bentArm([0.06, 0.0, 1], [-1, 0.4, 0], FLY_BEND)]
      : [bentArm([0.97, -0.1, -0.08], [0, 0, 1], FLY_BEND), bentArm([0.08, -0.7, 0.7], [-1, 0, 0.3], FLY_BEND)];
    const y = low ? 0.25 : 2.1;
    return {
      keys: [mk(a), mk(b)], effort: lift(0.25), camera: CAM.front,
      props: [{ type: 'cable', attach: 'hand_L', anchor: [1.3, y, -0.1] }, { type: 'cable', attach: 'hand_R', anchor: [-1.3, y, -0.1] }],
    };
  },

  lateral_raise(params = {}, id = '') {
    const down = reach([0.21, -0.33, 0.06], [0, 0, -1]);
    // Palm direction (chest frame, x lateral): toward the thighs at the bottom, toward the floor at the top (handle horizontal front-to-back).
    let palmDir = [[-1, 0, 0], [0, -1, 0]];
    let up = reach([0.74, 0.2, 0.08], [0, -0.4, -1]);
    if (id === 'full_can_raise') {
      // Full can: arms in the scapular plane (35° forward of the side), shoulder height, elbow straight; thumb up (palm forward-in),
      // lifting from the neutral grip at the bottom without forearm rotation.
      const a = 37 * (Math.PI / 180);
      up = straight([Math.cos(a), 0.03, Math.sin(a)], [0, -1, 0], 0.625);
      palmDir = [[-1, 0, 0], [-Math.sin(a), 0, Math.cos(a)]];
    }
    if (params.unilateral) {
      // Single-arm cable: left side faces the tower; the low pulley is on the front face of the tower, beside the left foot. The cable crosses diagonally
      // in front of the thighs to the D handle in the right hand. The left hand rests at the side as if holding the tower. Pulley 20 cm in front of the ankles: at 12 cm
      // the cable went 1.2 cm through the right thigh at the bottom; at 25 cm the tower base entered the left foot (collision scan 2026-12-19).
      const mk = (a) => stand({ arms: pair(ARMS.rest, a) });
      // In the single cable version the hand is in front of and outside the thigh at the bottom: the cable passes in front of the thighs. The target is where the old closed form actually put the palm (test-verified): the old target was written to allow for its miss.
      return {
        keys: [mk(reach([0.32, -0.28, 0.11], [0, 0, -1])), mk(up)], effort: lift(0.45), camera: { ...CAM.front, azimuth: -35 }, palmDir, wristExtension: 0,
        props: [{ type: 'cable', attach: 'hand_R', anchor: [0.42, 0.1, 0.2], tower: [1, 0] }],
      };
    }
    const mk = (a) => stand({ arms: bothArms(a) });
    return { keys: [mk(down), mk(up)], effort: lift(0.45), camera: CAM.front, palmDir, wristExtension: 0, props: dumbbells() };
  },

  front_raise(params = {}) {
    if (params.body === 'prone') {
      // Y raise prone on an inclined bench: arms from the floor to overhead in a Y shape.
      // Legs hang down behind the torso, knees slightly bent (shin flatter than thigh). The shin used to be steeper than the thigh:
      // the knee bent backward and the solver fixed it by turning the leg 180°.
      // Chest-supported: torso prone on the inclined pad (45° to the floor), feet on the floor behind the bench, seat between the
      // legs (legs slightly apart); hips and knees slightly bent. Arms first hang to the floor, then Y overhead (~30° open from the
      // head line), thumbs up. Before, the torso stood stiff like a plank rotated 60°, feet in the air.
      const legsBack = { L: { thigh: dir(-15, 13, 'L'), shin: dir(-30, 10, 'L') }, R: { thigh: dir(-15, 13, 'R'), shin: dir(-30, 10, 'R') } };
      const mk = (arms) => place(buildPose({ root: { rot: [45, 0, 0] }, legs: legsBack, arms }), { at: ['foot_L', 'foot_R'], y: 0.057, z: -0.5 });
      return {
        keys: [mk(bothArms(W([0.1, -1, 0.05], [0.08, -1, 0.05]))), mk(bothArms(straight([0.5, 0.85, 0.0], [0, -1, 0], 0.62)))],
        effort: lift(0.45), camera: CAM.side, props: [...dumbbells(), { type: 'pad', attach: 'under', side: 'front', seat: true }],
        palmDir: [[-1, 0, 0], [-0.87, 0.5, 0]], wristExtension: 0,
      };
    }
    // Overhand grip: palms toward the thighs at the bottom (dumbbells in front of the thighs, handles side by side), toward the floor at shoulder height at the top.
    const mk = (a) => stand({ arms: bothArms(a) });
    return {
      keys: [mk(reach([0.18, -0.32, 0.12], [1, 0, -0.3])), mk(reach([0.2, 0.29, 0.6], [1, -0.4, 0]))], effort: lift(0.45), camera: CAM.side, props: dumbbells(),
      palmDir: [[0, 0, -1], [0, -1, 0]], wristExtension: 0,
    };
  },
};

export { legs };
