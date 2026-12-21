// Denetim (QA) görünümleri: test ajanı her hareketi bu 6 açıdan görür. three.js sahnesinden bağımsız saf hesap.
import * as THREE from 'three';

/** Model +z'ye bakar; sol tarafı +x. azimuth: +z'den +x'e doğru derece, elevation: yatayın üstü. */
export const QA_VIEWS = [
  { name: 'on', label: 'Ön', azimuth: 0, elevation: 8 },
  { name: 'arka', label: 'Arka', azimuth: 180, elevation: 8 },
  { name: 'sol', label: 'Sol yan', azimuth: 90, elevation: 8 },
  { name: 'sag', label: 'Sağ yan', azimuth: -90, elevation: 8 },
  { name: 'ust', label: 'Üst', azimuth: 0, elevation: 80 },
  { name: 'capraz', label: 'Ön çapraz', azimuth: 40, elevation: 25 },
];

/**
 * Kutunun tamamı kareye sığacak kamera.
 * @param {THREE.Box3} box sahnedeki vücut + aletler @param {{azimuth:number, elevation:number}} view @param {number} fov dikey açı (derece, kare kadraj)
 */
export function qaCamera(box, view, fov) {
  const target = box.getCenter(new THREE.Vector3());
  const a = THREE.MathUtils.degToRad(view.azimuth), e = THREE.MathUtils.degToRad(view.elevation);
  const back = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)); // hedeften kameraya
  // Kameranın sağ ve yukarı eksenleri (lookAt ile aynı: dünya yukarısı +y).
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), back).normalize();
  const up = new THREE.Vector3().crossVectors(back, right);
  // Sıkı kadraj: kutunun her köşesi bu açıdan görüntüye girecek en kısa uzaklık (köşe kameraya z kadar yakın,
  // görüntüde |x|,|y| kadar yanda → dist ≥ z + max(|x|,|y|) / tan(fov/2)). Eskiden kutunun köşegenine göre uzaklaşıyordu:
  // yatan vücut önden ya da üstten karenin beşte biri kadar kalıyordu.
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

/** Yakın plan bölgeleri: fit=<ad> → yalnız bu eklemlerin çevresi kadraja girer. */
export const QA_REGIONS = {
  eller: ['hand_L', 'hand_R', 'fingers_L', 'fingers_R'],
  ayaklar: ['foot_L', 'foot_R', 'shin_L', 'shin_R'],
  bas: ['head', 'neck'],
  govde: ['pelvis', 'spine', 'chest', 'neck'],
  kollar: ['upperarm_L', 'upperarm_R', 'forearm_L', 'forearm_R', 'hand_L', 'hand_R'],
};
