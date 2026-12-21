// Visual review (QA) views: every exercise is seen from these 6 angles. Pure math, independent of the three.js scene.
import * as THREE from 'three';

/** The model faces +z; its left is +x. azimuth: degrees from +z towards +x, elevation: above horizontal. */
export const QA_VIEWS = [
  { name: 'front', label: 'Front', azimuth: 0, elevation: 8 },
  { name: 'back', label: 'Back', azimuth: 180, elevation: 8 },
  { name: 'left', label: 'Left', azimuth: 90, elevation: 8 },
  { name: 'right', label: 'Right', azimuth: -90, elevation: 8 },
  { name: 'top', label: 'Top', azimuth: 0, elevation: 80 },
  { name: 'diagonal', label: 'Front diagonal', azimuth: 40, elevation: 25 },
];

/**
 * Camera that fits the whole box into a square.
 * @param {THREE.Box3} box body + equipment in the scene @param {{azimuth:number, elevation:number}} view @param {number} fov vertical angle (degrees, square frame)
 */
export function qaCamera(box, view, fov) {
  const target = box.getCenter(new THREE.Vector3());
  const a = THREE.MathUtils.degToRad(view.azimuth), e = THREE.MathUtils.degToRad(view.elevation);
  const back = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)); // from target to camera
  // Camera right and up axes (same as lookAt: world up is +y).
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), back).normalize();
  const up = new THREE.Vector3().crossVectors(back, right);
  // Tight framing: the shortest distance at which every box corner is in view from this angle (a corner z closer to the camera and
  // |x|,|y| off to the side in the image → dist ≥ z + max(|x|,|y|) / tan(fov/2)). It used to back off by the box diagonal:
  // a lying body filled only a fifth of the frame from the front or top.
  const t = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  let dist = 0;
  const c = new THREE.Vector3();
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    c.set(x, y, z).sub(target);
    dist = Math.max(dist, c.dot(back) + Math.max(Math.abs(c.dot(right)), Math.abs(c.dot(up))) / t);
  }
  const position = back.multiplyScalar(dist * 1.04).add(target);
  return { position, target };
}

/** Close-up regions: fit=<name> → only the surroundings of these joints are framed. */
export const QA_REGIONS = {
  hands: ['hand_L', 'hand_R', 'fingers_L', 'fingers_R'],
  feet: ['foot_L', 'foot_R', 'shin_L', 'shin_R'],
  head: ['head', 'neck'],
  torso: ['pelvis', 'spine', 'chest', 'neck'],
  arms: ['upperarm_L', 'upperarm_R', 'forearm_L', 'forearm_R', 'hand_L', 'hand_R'],
};
