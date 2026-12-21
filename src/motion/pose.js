// Poz: eklem başına yerel Euler açıları (derece). Bağlama duruşunda (ayakta) her eklemin
// ekseni dünya eksenleriyle aynı: +x vücudun solu, +y yukarı, +z ön.
import * as THREE from 'three';

/** Modelin iskeletiyle aynı sırada eklemler (tools/lib/rig.mjs JOINTS). */
export const JOINT_NAMES = [
  'pelvis', 'spine', 'chest', 'neck', 'head',
  'clavicle_L', 'upperarm_L', 'forearm_L', 'hand_L', 'fingers_L',
  'clavicle_R', 'upperarm_R', 'forearm_R', 'hand_R', 'fingers_R',
  'thigh_L', 'shin_L', 'foot_L',
  'thigh_R', 'shin_R', 'foot_R',
];

/** Önce kemiğin kendi ekseni (y, dönme), sonra yana açma (z), en son öne-arkaya (x). */
export const EULER_ORDER = 'XZY';

/**
 * @typedef {[number, number, number]} Vec3
 * @typedef {{ root: { pos: Vec3, rot: Vec3 }, joints: Record<string, Vec3>, plant?: 'feet'|null }} Pose
 */

/** Ayakta duruş. plant: 'feet' → ayaklar yerden kalkmaz, gövde ona göre iner. */
export const BIND = Object.freeze({ root: Object.freeze({ pos: [0, 0, 0], rot: [0, 0, 0] }), joints: Object.freeze({}), plant: 'feet' });

export const ease = (t) => t * t * (3 - 2 * t);

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const _e = new THREE.Euler(0, 0, 0, EULER_ORDER);

/** Derece Euler → quaternion. */
export function quat(e, out = new THREE.Quaternion()) {
  _e.set((e?.[0] ?? 0) * D2R, (e?.[1] ?? 0) * D2R, (e?.[2] ?? 0) * D2R, EULER_ORDER);
  return out.setFromEuler(_e);
}
/** Quaternion → derece Euler. */
export function euler(q) {
  _e.setFromQuaternion(q, EULER_ORDER);
  return [_e.x * R2D, _e.y * R2D, _e.z * R2D];
}

const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
function slerpEuler(a, b, t) {
  quat(a, _qa);
  quat(b, _qb);
  return euler(_qa.slerp(_qb, t));
}

/**
 * İki poz arasında geçiş (eklemler küresel, konum doğrusal). Eksik eklem = 0.
 * @param {Pose} a @param {Pose} b @param {number} t 0..1
 * @returns {Pose}
 */
export function lerpPose(a, b, t) {
  const joints = {};
  for (const j of JOINT_NAMES) {
    const ja = a.joints[j], jb = b.joints[j];
    if (!ja && !jb) continue;
    joints[j] = slerpEuler(ja, jb, t);
  }
  return {
    root: {
      pos: a.root.pos.map((v, i) => v + (b.root.pos[i] - v) * t),
      rot: slerpEuler(a.root.rot, b.root.rot, t),
    },
    joints,
    plant: (t < 0.5 ? a.plant : b.plant) ?? null,
  };
}

/**
 * Döngüdeki anahtar pozlar eşit aralıklı: n anahtar, i. anahtar i/n evresinde; sonuncudan ilkine döner.
 * @param {Pose[] & { dense?: Pose[] }} keys @param {number} phase 0..1
 */
export function samplePose(keys, phase) {
  // keys.dense: kısıtlı (sert bar / makine kolu) hareketler için önceden çözülmüş sık anahtarlar; aralarında doğrusal geçiş
  // (kolları ara pozlarda yeniden çözmek yerine; bkz. rigid.js). Anahtar sayısı kalıbın kendi anahtarlarından farklıdır.
  const dense = keys.dense;
  if (dense) {
    const m = dense.length;
    const u = (((phase % 1) + 1) % 1) * m;
    const i = Math.floor(u);
    return lerpPose(dense[i], dense[(i + 1) % m], u - i);
  }
  const n = keys.length;
  // Yol anahtarları (glide): k0 … kN yolun gidişi, kN-1 … k1 dönüşü (n = 2N). Bir yarım tekrar tek yumuşak geçiştir: anahtarlar
  // arasında doğrusal, uçlarda yavaşlar. Her anahtar aralığına ayrı yumuşatma uygulansaydı eklem uzayında sabit bir yolu (kızakta
  // düz giden ayak / leğen) izlemek için konan ara anahtarların her birinde hareket durup kalkardı.
  if (keys[0]?.glide && n >= 2) {
    const p = ((phase % 1) + 1) % 1;
    const x = (n / 2) * ease(p < 0.5 ? 2 * p : 2 - 2 * p);
    const u = p < 0.5 ? x : n - x;
    const i = Math.min(Math.floor(u), n - 1);
    return lerpPose(keys[i % n], keys[(i + 1) % n], u - i);
  }
  const s = (((phase % 1) + 1) % 1) * n;
  const i = Math.floor(s);
  // Dönen döngü (spin): anahtarlar bir turun eşit aralıklı örnekleri, aralarında doğrusal geçiş; dönüş anahtarlarda durmadan sabit hızla
  // sürer (ip atlama: ip ve bilekler).
  return lerpPose(keys[i], keys[(i + 1) % n], keys[0]?.spin ? s - i : ease(s - i));
}

// ---- Uzuv yönlerinden eklem açıları ----

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]).normalize();

/**
 * Kemiğin aşağı ekseni u'yu gösterecek, bükülme düzlemi w yönüne bakacak dünya dönüşü.
 * bendSign: +1 → bükülen alt parça yerel +z'ye gider (dirsek), -1 → yerel -z'ye (diz).
 */
function aimRotation(u, w, bendSign) {
  const y = u.clone().negate();
  const z = w.clone().multiplyScalar(bendSign);
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/** c'nin u'ya dik bileşeni (birim) ya da null. */
function perp(u, c) {
  if (!c) return null;
  const p = c.clone().addScaledVector(u, -c.dot(u));
  return p.lengthSq() > 1e-8 ? p.normalize() : null;
}

/**
 * Bükülme düzlemi: alt parçanın üst parçaya dik bileşeni. Uzuv neredeyse düzken bu yön
 * gürültüdür (ör. bacak 5° yana açık → diz yana bükülür, uyluk kendi ekseninde 90° döner);
 * o zaman beklenen bükülme yönü (hint) kullanılır, arada yumuşak geçiş.
 */
function bendPlane(u, f, hint, bendDeg) {
  const pf = perp(u, f), ph = perp(u, hint);
  const s = THREE.MathUtils.smoothstep(bendDeg, 4, 24);
  let w = null;
  if (pf && ph) {
    w = pf.clone().multiplyScalar(s).addScaledVector(ph, 1 - s);
    if (w.lengthSq() < 1e-6) w = s >= 0.5 ? pf : ph;
  } else w = pf ?? ph;
  for (const c of [w, perp(u, new THREE.Vector3(1, 0, 0)), perp(u, new THREE.Vector3(0, 0, 1))]) if (c && c.lengthSq() > 1e-8) return c.normalize();
  throw new Error('dik eksen bulunamadı');
}

/**
 * Bükülme yönü verilmemişse: gövdenin sagital düzleminde, üst parçaya dik yön (uyluk aşağıyken geri,
 * kalça 90° bükükken aşağı; kol aşağıyken ileri, omuz 90° bükükken yukarı). Sabit bir dünya yönü
 * üst parçayla çakışınca (düz bacak yatay, dizler uzarken) uzuv kendi ekseninde 180° dönüyordu.
 * Üst parça yana doğruysa (sagital düzleme dik) eski sabit yön kullanılır.
 * @param {number} bendSign +1 kol (alt parça ileri/yukarı), -1 bacak (alt parça geri/aşağı)
 */
function sagittalHint(upperDir, frameQ, bendSign) {
  const u = v3(upperDir);
  const side = new THREE.Vector3(1, 0, 0).applyQuaternion(frameQ);
  const h = bendSign < 0 ? new THREE.Vector3().crossVectors(side, u) : new THREE.Vector3().crossVectors(u, side);
  if (h.length() < 0.35) return bendSign < 0 ? [0, 0, -1] : [0, 0, 1]; // yana açık: eski varsayılan
  return h.normalize().toArray();
}

/**
 * İki parçalı uzuv (kol / bacak): üst parçanın ve alt parçanın yönü verilir; eklem açıları hesaplanır.
 * @returns {{ upper: Vec3, lower: Vec3, lowerWorld: THREE.Quaternion }}
 */
function limb(parentWorld, upperDir, lowerDir, hintDir, bendSign) {
  const u = v3(upperDir);
  const f = v3(lowerDir);
  const bend = Math.acos(THREE.MathUtils.clamp(u.dot(f), -1, 1)) * R2D;
  const w = bendPlane(u, f, hintDir && v3(hintDir), bend);
  const world = aimRotation(u, w, bendSign);
  const local = parentWorld.clone().invert().multiply(world);
  const lower = [-bendSign * bend, 0, 0];
  return { upper: euler(local), lower, lowerWorld: world.clone().multiply(quat(lower)) };
}

/** Ritmin başladığı kol yükselmesi (derece, kol aşağıdan) ve en çok köprücük yükselmesi. */
export const RHYTHM_START = 90, RHYTHM_MAX = 22;
/**
 * Kol göğüs çerçevesinde `u` yönündeyken köprücüğün yükselmesi (derece): kol yataydan yukarı kalktıkça yükselmenin ~1/4'ü,
 * başın üstünde en çok 22°. Gerçekte kürek kemiği kol 180°'ye kalkarken ~60° yukarı döner; köprücük ~30° yükselir.
 */
export function scapularRhythm(u) {
  const elev = Math.acos(THREE.MathUtils.clamp(-u.y, -1, 1)) * R2D;
  return Math.min(RHYTHM_MAX, Math.max(0, (elev - RHYTHM_START) * 0.25));
}

/**
 * Okunur bir tanımdan poz kurar.
 * @param {{
 *   root?: { pos?: Vec3, rot?: Vec3 },
 *   axial?: Partial<Record<'pelvis'|'spine'|'chest'|'neck'|'head'|'clavicle_L'|'clavicle_R', Vec3>>,
 *   arms?: Partial<Record<'L'|'R', { upper: Vec3, fore: Vec3, hint?: Vec3, frame?: 'chest'|'world'|'body' }>>,
 *   legs?: Partial<Record<'L'|'R', { thigh: Vec3, shin: Vec3, hint?: Vec3, frame?: 'world'|'body', footYaw?: number, foot?: Vec3, footLocal?: Vec3 }>>,
 *   joints?: Record<string, Vec3>,
 *   plant?: 'feet'|null,
 * }} spec
 *   Kol yönleri varsayılan olarak göğüs çerçevesinde (gövde eğilince kollar da onunla döner);
 *   bacak yönleri dünya çerçevesinde (yere göre). 'body': kök dönüşünden önceki çerçeve (vücuda göre).
 * @returns {Pose}
 */
export function buildPose(spec = {}) {
  const joints = {};
  const axial = spec.axial ?? {};
  for (const [j, e] of Object.entries(axial)) joints[j] = [...e];
  // Kökün dönüşü de dahil: yatan / asılı pozlarda 'world' gerçekten dünya demektir.
  const qRoot = quat(spec.root?.rot);
  const qPelvis = qRoot.clone().multiply(quat(axial.pelvis));
  const qChest = qPelvis.clone().multiply(quat(axial.spine)).multiply(quat(axial.chest));
  const inFrame = (frame, d, chestQ) => (frame === 'world' ? d
    : frame === 'body' ? v3(d).applyQuaternion(qRoot).toArray()
    : v3(d).applyQuaternion(chestQ).toArray());

  for (const side of ['L', 'R']) {
    const arm = spec.arms?.[side];
    if (arm) {
      const f = arm.frame ?? 'chest';
      const upperDir = inFrame(f, arm.upper, qChest);
      // Skapulohumeral ritim: kol başın üstüne kalktıkça omuz kuşağı da yükselip döner (kalıp köprücüğü kendisi vermediyse).
      if (!axial[`clavicle_${side}`] && spec.rhythm !== false) {
        const k = scapularRhythm(v3(upperDir).applyQuaternion(qChest.clone().invert()));
        if (k) joints[`clavicle_${side}`] = [0, 0, side === 'L' ? k : -k];
      }
      const qClav = qChest.clone().multiply(quat(joints[`clavicle_${side}`] ?? axial[`clavicle_${side}`]));
      const r = limb(qClav, upperDir, inFrame(f, arm.fore, qChest), arm.hint ? inFrame(f, arm.hint, qChest) : sagittalHint(upperDir, qChest, 1), 1);
      joints[`upperarm_${side}`] = r.upper;
      joints[`forearm_${side}`] = r.lower;
    }
    const leg = spec.legs?.[side];
    if (leg) {
      const f = leg.frame ?? 'world';
      const thighDir = inFrame(f, leg.thigh);
      const r = limb(qPelvis, thighDir, inFrame(f, leg.shin), leg.hint ? inFrame(f, leg.hint) : sagittalHint(thighDir, qPelvis, -1), -1);
      joints[`thigh_${side}`] = r.upper;
      joints[`shin_${side}`] = r.lower;
      if (leg.footLocal) {
        joints[`foot_${side}`] = [...leg.footLocal];
      } else {
        // Ayak tabanı yere paralel, burun footYaw derece dışa dönük (foot: dünya çerçevesinde başka bir yön).
        const yaw = (leg.footYaw ?? 0) * (side === 'L' ? 1 : -1);
        const target = leg.foot ? quat(leg.foot) : quat([0, yaw, 0]);
        if (f === 'body') target.premultiply(qRoot);
        joints[`foot_${side}`] = euler(r.lowerWorld.clone().invert().multiply(target));
      }
    }
  }
  Object.assign(joints, spec.joints ?? {});
  return {
    root: { pos: [...(spec.root?.pos ?? [0, 0, 0])], rot: [...(spec.root?.rot ?? [0, 0, 0])] },
    joints,
    plant: spec.plant === undefined ? 'feet' : spec.plant,
  };
}
