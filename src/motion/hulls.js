// Outer hulls: the points of the hand and foot that touch the floor or a surface.
import * as THREE from 'three';

// Points picked from the convex hull of the model's left foot / hand / finger vertices (muscle, tendon, bone; mainly bound to the bone), in the
// joint's bind frame (m); the right side is mirrored in x. In every direction the hull is within 1 cm of the model's outermost vertex (floor-clearance.test.js).
// The lowest point of a limb is measured from these: neither the ankle nor a single toe point stays the lowest point as the foot bends / rotates.
export const FOOT_HULL = [[0.034, -0.059, 0.109], [-0.011, 0.018, -0.046], [0.039, -0.005, 0.032], [0.01, -0.054, -0.036], [0.009, -0.051, 0.169],
  [-0.02, -0.007, 0.029], [0.063, -0.055, 0.149], [-0.014, -0.047, 0.108], [0.026, -0.01, -0.024], [0.008, 0.029, 0.026], [0.065, -0.046, 0.085],
  [-0.014, -0.023, -0.05], [-0.023, 0.005, -0.011], [0.046, -0.041, 0.027], [0.073, -0.056, 0.119], [-0.017, -0.048, -0.032], [0.005, -0.057, 0.143],
  [0.035, -0.053, 0.171], [0.009, -0.034, -0.056], [0.042, -0.058, 0.139], [0.026, 0.019, 0.017], [-0.023, -0.012, -0.023], [0.062, -0.058, 0.102],
  [0.008, 0.014, -0.046], [-0.02, 0.016, -0.028], [0.051, -0.059, 0.084], [-0.007, -0.048, -0.048], [-0.012, -0.005, -0.049], [-0.001, -0.058, 0.114],
  [0.035, -0.007, 0.015], [0.05, -0.055, 0.164], [0.031, -0.02, -0.013]];
export const HAND_HULL = [[0.033, -0.094, 0.017], [-0.024, 0.005, 0.014], [-0.036, -0.069, 0.029], [0.039, -0.023, 0.035], [0.07, -0.087, 0.061],
  [0.004, -0.049, 0.001], [0.015, -0.002, -0.009], [-0.024, -0.028, 0.028], [-0.009, -0.086, 0.017], [0.064, -0.064, 0.04],
  [0.02, -0.001, 0.022], [0.055, -0.044, 0.025], [-0.01, 0.001, -0.01], [0.026, -0.061, 0.005], [0.001, -0.021, -0.006],
  [-0.034, -0.047, 0.026], [0.007, -0.069, 0.008], [-0.023, -0.067, 0.012], [0, 0.005, 0.021], [0.011, -0.091, 0.018], [-0.025, -0.011, 0.003],
  [-0.019, -0.01, 0.023], [0.028, 0, 0.004], [0.026, -0.013, 0.033]];
export const FINGER_HULL = [[0.021, -0.077, 0.052], [-0.037, 0.008, -0.001], [0.038, -0.023, -0.007], [-0.039, -0.049, 0.039], [-0.01, -0.031, 0.004],
  [0.054, -0.055, 0.031], [0.009, 0, 0.005], [-0.011, -0.064, 0.051], [-0.039, -0.024, 0.017], [0.019, -0.06, 0.027], [-0.011, -0.05, 0.024],
  [-0.012, -0.006, -0.011], [0.046, -0.043, 0.007], [0.03, -0.004, 0.004], [0.054, -0.067, 0.044], [-0.04, -0.037, 0.028],
  [-0.035, -0.017, 0.004], [0.04, -0.003, -0.008], [0.016, -0.069, 0.038], [-0.011, -0.059, 0.035], [0.048, -0.052, 0.017],
  [-0.026, 0.008, 0.006], [-0.011, -0.04, 0.012], [-0.031, 0, -0.008]];
const _hp = new THREE.Vector3();
/** Height (m) of the hull's lowest point in the world. @param {{ pos: object, quat: object }} F fk output */
export function hullLow(F, joint, hull) {
  const k = joint.endsWith('_R') ? -1 : 1, q = F.quat[joint], P = F.pos[joint];
  let low = Infinity;
  for (const p of hull) low = Math.min(low, _hp.set(k * p[0], p[1], p[2]).applyQuaternion(q).y);
  return low + P.y;
}
/** World positions of the hull points (x is mirrored on the right side). */
export function hullPoints(F, joint, hull) {
  const k = joint.endsWith('_R') ? -1 : 1, q = F.quat[joint], P = F.pos[joint];
  return hull.map((p) => new THREE.Vector3(k * p[0], p[1], p[2]).applyQuaternion(q).add(P));
}
/** Hull points of the hand (palm + fingers), in world space. */
export const handPoints = (F, s) => [...hullPoints(F, `hand_${s}`, HAND_HULL), ...hullPoints(F, `fingers_${s}`, FINGER_HULL)];

/**
 * Hand pressed flat on the floor (hands.js flatten): the model's relaxed fingers are curled ~32° toward the palm, so the fingertips reached
 * 4.6 cm below the palm plane (in push-up / mountain climber the fingers were 3 cm inside the mat); the fingers open out to the palm plane. The
 * opposed thumb reaches 2.6 cm below the palm (it has no joint of its own in the model): the hand rolls FLAT_ROLL degrees about its own axis,
 * thumb side up, so the weight rests on the little finger side of the palm.
 */
export const FLAT_FINGERS = 32, FLAT_ROLL = 12;
/** Height of the wrist joint above the palm surface for a hand flat on the floor (from the hull; ~4.5 cm). */
export const FLAT_HAND_DEPTH = (() => {
  const roll = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), FLAT_ROLL * Math.PI / 180);
  const bend = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), FLAT_FINGERS * Math.PI / 180);
  const off = new THREE.Vector3(0.0026, -0.0822, 0.0292); // finger joint in the hand joint's frame (BIND_POS difference in fk.js)
  let z = 0;
  for (const p of HAND_HULL) z = Math.max(z, _hp.set(...p).applyQuaternion(roll).z);
  for (const p of FINGER_HULL) z = Math.max(z, _hp.set(...p).applyQuaternion(bend).add(off).applyQuaternion(roll).z);
  return z;
})();
