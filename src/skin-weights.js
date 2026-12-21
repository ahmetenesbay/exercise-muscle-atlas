// All the fixes applied, in order, to the skin weights of every muscle and tendon mesh when the model loads.
// The scene (scene.js) and the tests that work on the model use the same function: the weights a test measures are those in the scene.
import { thighOwnsBelowHip, ownSideLeg } from './hip-weights.js';
import { allowedJoints } from './muscle-joints.js';
import { restrictWeights, boneSegments, cervicalWeights, CERVICAL, trunkWeights, TRUNK, elbowWeights, kneeWeights } from './muscle-weights.js';
import { BIND_POS } from './motion/fk.js';
import { twistWeights } from './twist-bones.js';

const SEGMENTS = boneSegments(BIND_POS);

/**
 * Fixes vertex weights in place.
 * @param {string} name mesh name (`m__<muscle>__L|R|C` or `t__<tendon>__L|R`)
 * @param {ArrayLike<number>} positions bind pose, metres, xyz
 * @param {Uint16Array|number[]} skinIndex 4 bone indices per vertex
 * @param {Float32Array|number[]} skinWeight 4 weights per vertex
 * @param {(string|null)[]} jointOf bone index → joint name
 * @returns {number} number of changes (0: untouched)
 */
export function fixMuscleWeights(name, positions, skinIndex, skinWeight, jointOf) {
  const side = /__([LR])$/.exec(name)?.[1];
  // Vertices below the hip go to the thigh, weight given to the opposite leg goes to its own leg.
  const below = thighOwnsBelowHip(positions, skinIndex, skinWeight, jointOf, BIND_POS.thigh_L[1], side);
  const own = ownSideLeg(skinIndex, skinWeight, jointOf, side);
  // A muscle stays bound only to the bones it anatomically sits on (muscle-joints.js).
  const mm = /^[mt]__(.+?)(?:__([LRC]))?$/.exec(name);
  const allowed = mm && allowedJoints(mm[1], mm[2], name.startsWith('t__'));
  const kept = allowed ? restrictWeights(positions, skinIndex, skinWeight, jointOf, allowed, SEGMENTS) : 0;
  // Back-of-neck muscles move with the neck and head (they used to stay bound to the chest and stay put).
  const neck = mm && mm[1] in CERVICAL ? cervicalWeights(positions, skinIndex, skinWeight, jointOf, { neck: BIND_POS.neck[1], head: BIND_POS.head[1] }, CERVICAL[mm[1]]) : 0;
  // The abdominal wall bends with the lumbar vertebrae between ribs and pelvis (it used to tear at the chest/pelvis boundary at waist level).
  const trunk = mm && TRUNK.has(mm[1]) ? trunkWeights(positions, skinIndex, skinWeight, jointOf, { spine: BIND_POS.spine[1], chest: BIND_POS.chest[1] }) : 0;
  // Muscles crossing the elbow rest on their own bones on the inner side of the bend (a gap used to open in the elbow pit). Before the helper
  // bones: the humerus share is still on a single joint.
  const elbow = side && !name.startsWith('t__') ? elbowWeights(positions, skinIndex, skinWeight, jointOf, side, BIND_POS) : 0;
  // Same behind the knee (femur/tibia condyles used to stick out of the muscle surface at the back-inner side of a bent knee).
  const knee = side && !name.startsWith('t__') ? kneeWeights(positions, skinIndex, skinWeight, jointOf, side, BIND_POS) : 0;
  // The upper arm's axial rotation is spread from shoulder to elbow (twist-bones.js): if the skeleton has helper bones, the humerus share is split among them.
  const twist = twistWeights(positions, skinIndex, skinWeight, jointOf);
  return own + below + kept + neck + trunk + elbow + knee + twist;
}
