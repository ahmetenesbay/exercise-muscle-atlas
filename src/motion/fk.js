// İleri kinematik: bir pozda eklemlerin dünya konumları (metre). scene.js'in kemiklere yaptığının
// aynısını saf matematikle yapar; kalıplar vücudu yere / sehpaya / bara oturtmak için kullanır.
import * as THREE from 'three';
import { JOINT_NAMES, quat } from './pose.js';
import { FOOT_HULL, hullLow } from './hulls.js';

/** Bağlama duruşunda eklemlerin dünya konumları (public/model/body.gltf.json'dan). */
export const BIND_POS = {
  pelvis: [0, 0.8617, -0.019], spine: [0, 0.9595, -0.0429], chest: [0, 1.114, -0.0546],
  neck: [0, 1.4374, -0.0515], head: [0, 1.5409, -0.0254],
  clavicle_L: [0.0138, 1.388, 0.0191], upperarm_L: [0.1652, 1.3887, -0.038], forearm_L: [0.2111, 1.0914, -0.0515], hand_L: [0.264, 0.8485, 0.0013], fingers_L: [0.2666, 0.7663, 0.0305],
  clavicle_R: [-0.0138, 1.388, 0.0191], upperarm_R: [-0.1652, 1.3887, -0.038], forearm_R: [-0.2111, 1.0914, -0.0515], hand_R: [-0.264, 0.8485, 0.0013], fingers_R: [-0.2666, 0.7663, 0.0305],
  thigh_L: [0.0719, 0.8617, -0.019], shin_L: [0.0719, 0.424, -0.0425], foot_L: [0.0724, 0.057, -0.0474],
  thigh_R: [-0.0719, 0.8617, -0.019], shin_R: [-0.0719, 0.424, -0.0425], foot_R: [-0.0724, 0.057, -0.0474],
};

export const PARENT = {
  spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck',
  clavicle_L: 'chest', upperarm_L: 'clavicle_L', forearm_L: 'upperarm_L', hand_L: 'forearm_L', fingers_L: 'hand_L',
  clavicle_R: 'chest', upperarm_R: 'clavicle_R', forearm_R: 'upperarm_R', hand_R: 'forearm_R', fingers_R: 'hand_R',
  thigh_L: 'pelvis', shin_L: 'thigh_L', foot_L: 'shin_L',
  thigh_R: 'pelvis', shin_R: 'thigh_R', foot_R: 'shin_R',
};

const FEET0 = new THREE.Vector3(...BIND_POS.foot_L).add(new THREE.Vector3(...BIND_POS.foot_R)).multiplyScalar(0.5);

/** Bağlama duruşunda ayakların en alçak noktasının yüksekliği (tabanın altı, ~-0,2 cm). */
export const SOLE_Y = Math.min(...FOOT_HULL.map((p) => p[1])) + BIND_POS.foot_L[1];
/**
 * Ayak sabitlemesinin kaydırması (fk ve scene.js aynısını kullanır): yatayda iki ayak bileğinin ortası bağlama duruşundaki yerine,
 * düşeyde iki ayağın en alçak noktası (dış kabuk, hulls.js) yere (SOLE_Y) gelir. Eskiden düşeyde de ayak bileklerinin ortası sabitti:
 * topuk kalkınca (sissy squat, ucunda duran arka ayak) ya da bir ayak geride bükülüp öbürü öne basınca (taşıma, yürüyen lunge) ayak ucu
 * 3–12 cm zeminin içine giriyordu (floor-clearance.test.js).
 * @param {{ pos: Record<string, THREE.Vector3>, quat: Record<string, THREE.Quaternion> }} F kaydırılmamış ayak eklemleri
 */
export function plantShift(F) {
  const mid = F.pos.foot_L.clone().add(F.pos.foot_R).multiplyScalar(0.5);
  return new THREE.Vector3(FEET0.x - mid.x, SOLE_Y - Math.min(hullLow(F, 'foot_L', FOOT_HULL), hullLow(F, 'foot_R', FOOT_HULL)), FEET0.z - mid.z);
}
/**
 * @param {import('./pose.js').Pose} pose
 * @returns {{ pos: Record<string, THREE.Vector3>, quat: Record<string, THREE.Quaternion> }}
 */
export function fk(pose) {
  const pos = {}, q = {};
  for (const j of JOINT_NAMES) {
    const local = quat(pose.joints[j]);
    if (j === 'pelvis') {
      q[j] = quat(pose.root.rot).multiply(local);
      pos[j] = new THREE.Vector3(...BIND_POS.pelvis);
      continue;
    }
    const p = PARENT[j];
    const offset = new THREE.Vector3(...BIND_POS[j]).sub(new THREE.Vector3(...BIND_POS[p]));
    pos[j] = offset.applyQuaternion(q[p]).add(pos[p]);
    q[j] = q[p].clone().multiply(local);
  }
  // scene.js ile aynı sıra: önce ayakları yerine oturt (plantShift), sonra kök kaydırmasını ekle.
  const shift = new THREE.Vector3(...pose.root.pos);
  if (pose.plant === 'feet') shift.add(plantShift({ pos, quat: q }));
  for (const j of JOINT_NAMES) pos[j].add(shift);
  return { pos, quat: q };
}

/**
 * Ayak sabitlemesini kök kaydırmasına çevirir: aynı duruş, plant null. İki pozu karıştırırken
 * ikisi de bu biçimde olmalı; yoksa karışımın ortasında sabitleme açılıp kapanır ve vücut sıçrar.
 * @param {import('./pose.js').Pose} pose
 */
export function unplant(pose) {
  if (pose.plant !== 'feet') return pose;
  const pelvis = fk(pose).pos.pelvis;
  return { ...pose, root: { pos: [pelvis.x - BIND_POS.pelvis[0], pelvis.y - BIND_POS.pelvis[1], pelvis.z - BIND_POS.pelvis[2]], rot: pose.root.rot }, plant: null };
}

/**
 * Pozu dikey (ve istenirse ileri-geri) kaydırır: `at` eklemlerinin en alçağı y'ye, ortalaması z'ye gelir.
 * Ayak sabitlemesini kapatır; vücut artık kök konumuyla yerleşir.
 * @param {import('./pose.js').Pose} pose @param {{ at: string[], y: number, z?: number }} spec
 */
export function place(pose, { at, y, z }) {
  const P = fk({ ...pose, plant: null }).pos;
  const pts = at.map((j) => P[j]);
  const dy = y - Math.min(...pts.map((p) => p.y));
  const dz = z === undefined ? 0 : z - pts.reduce((s, p) => s + p.z, 0) / pts.length;
  return { ...pose, root: { pos: [pose.root.pos[0], pose.root.pos[1] + dy, pose.root.pos[2] + dz], rot: pose.root.rot }, plant: null };
}
