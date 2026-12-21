// Kolun kendi ekseninde dönmesini kemik boyunca dağıtan yardımcı kemikler ("twist" kemikleri): üst kolda omuzdan dirseğe, ön kolda
// dirsekten bileğe.
//
// Kök neden (2026-12-18 omuz düğümü): doğrusal deride (linear blend skinning) deltoid köşeleri omuz kuşağı (köprücük) ile humerus
// arasında karışır. Üst kol kendi ekseninde θ dönünce iki kemiğin dönüşü θ farklıdır; yarı yarıya karışan köşe eksene doğru cos(θ/2)
// oranında çöker (kollar göğüste çapraz ~90°, iki elle sarkan alet ~98°: deltoid hacminin %30'u gider, kas düğüm gibi büzülür).
// Modelde bu dönmeyi taşıyacak kemik yoktu. Burada her üst kola, köprücüğün çocuğu olarak humerusla aynı yerde duran üç yardımcı
// kemik eklenir: kol yönünü (swing) tam, eksen dönmesinin (twist) 0, 1/3, 2/3'ünü taşırlar (humerusun kendisi 3/3). Kas köşesinin
// humerus payı, köşenin humerus boyunca yerine göre bu kemiklere dağılır: omuz ucunda dönme yok, dirseğe doğru artar. Komşu iki
// kemik arasındaki fark θ/3 olduğundan karışma çöküşü cos(θ/6) (99°'de %4) kalır. Kemik (iskelet mesh'i) humerusla tam döner.
//
// Ön kol (2026-12-18 bilek dönmesi): modelde ön kol tek kemik (ulna gibi menteşe) ve pronasyon el ekleminde; el 180°'ye yakın
// dönünce ön kol kaslarının bilek ucu (ön kol + el karışık) aynı biçimde çöküyor, ön kol ise hiç dönmüyordu. Gerçekte radius dirsekte
// yerinde döner, bilek ucu ulnanın üstünden geçer: pronasyon ön kol boyunca artar. Her ön kola, ön kolun çocuğu olarak dirsekte duran
// altı yardımcı kemik eklenir: elin ön kol eksenindeki dönmesinin (forearmSplit) 1/6 … 6/6'sını taşırlar (ön kol kemiğinin kendisi 0).
// Bilekteki köşeler (son yardımcı + el) arasında artık yalnız bilek bükülmesi kalır.
import * as THREE from 'three';
import { BIND_POS, PARENT } from './motion/fk.js';

/** Üst kol: yardımcı kemiklerin taşıdığı dönme payları; 1 = humerusun kendisi. */
export const TWIST_LEVELS = [0, 1 / 3, 2 / 3];
/**
 * Kol başın üstüne yaklaşınca (kol yönü bağlama eksenine göre bu açılardan fazla dönmüş) eksen dönmesi tanımsızlaşır: humerus ekseni
 * 9° eğik olduğundan saf öne kaldırma bile 160°'de "90° dönme" gibi ayrışır. Bu aralıkta yardımcı kemikler yavaşça humerusa katılır
 * (eski davranış): baş üstü kollarda sıçrama olmaz.
 */
export const TWIST_FADE = [130, 160];
/**
 * Dönmenin humerus boyunca dağıldığı aralık (omuz eklemi 0, dirsek 1): humerus başı hizasında (deltoid ve rotator manşet gövdesi,
 * kürek kemiğine/akromiyona bağlı yumuşak doku) dönme yok, cerrahi boyundan (~6 cm aşağı) dirseğe doğrusal artar. Dağılım omuz
 * ekleminden başlayınca deltoidin dönme payı %45'e çıkıyor, arka deltoid dönmesiz poza göre %30 fazla uzuyordu (ölçüm: 2026-12-18
 * omuz düğümü notu); 0,2'den başlayınca en kötü harekette %11.
 */
export const TWIST_SPAN = [0.2, 1];
/**
 * Ön kol: yardımcıların taşıdığı pronasyon payları; 0 = ön kol kemiğinin kendisi (dirsek, ulna), 1 = elin dönmesinin tamamı (bilek).
 * Ön kol bağlama duruşundan (tam supinasyon) 180°'ye kadar döner: komşu düzeyler arası 180/6 = 30°, karışan köşenin çöküşü
 * cos(15°) = %3,4. Üç düzeyde (60° adım) %13'tü: tamamı ön kola bağlı pronator quadratus bile hacminin %15'ini yitiriyordu.
 */
export const FOREARM_LEVELS = Array.from({ length: 12 }, (_, k) => (k + 1) / 12);
/**
 * Pronasyonun ön kol boyunca dağıldığı aralık (dirsek 0, bilek 1): radius başı dirsekte yerinde döner, bilek ucu tam döner; arada
 * doğrusal. Dirsek üstünden başlayan kasların (brachioradialis, ECRL/ECRB, supinator, pronator teres, FCU) humerus payı ön kolun ilk
 * dörtte birinde biter (t 0,2'de %4): dönme orada başlar. 0'dan başlayınca bu köşeler dönmeyen humerusla dönen ön kol arasında
 * karışıp çöküyordu (brachioradialis hacmi %81).
 */
export const FOREARM_SPAN = [0.25, 1];
/** Ön kol payının el payıyla birlikte elin dönmesine yaklaşma katsayısı (twistWeights): el payı yarıysa dönmenin kalanının yarısı. */
const FOLLOW = 1;

/**
 * Dönmesi dağıtılan zincirler (asıl eklem → ayar). end: kemik ekseninin öbür ucu; parent: yardımcıların ebeveyni; own: asıl eklemin
 * köşe payı ölçeğindeki yeri (üst kolda humerus dirsek ucunda 1, ön kolda dirsek ucunda 0); levels: yardımcıların payları; span: dağılım
 * aralığı. self: eklemin kendi eksen dönmesi dağıtılır (üst kol). driver: dönmesi dağıtılan çocuk eklem (ön kol: elin pronasyonu).
 */
export const TWIST_CHAINS = Object.fromEntries([
  ...['L', 'R'].map((s) => [`upperarm_${s}`, { side: s, end: `forearm_${s}`, parent: `clavicle_${s}`, own: 1, levels: TWIST_LEVELS, span: TWIST_SPAN, driver: null }]),
  ...['L', 'R'].map((s) => [`forearm_${s}`, { side: s, end: `hand_${s}`, parent: `forearm_${s}`, own: 0, levels: FOREARM_LEVELS, span: FOREARM_SPAN, driver: `hand_${s}` }]),
]);

/** Yardımcı kemiğin eklem adı. */
export const twistJoint = (base, k) => `${base}_tw${k}`;
/** Bütün yardımcı eklem adları (iskelete bu sırayla eklenir). */
export const TWIST_JOINTS = Object.entries(TWIST_CHAINS).flatMap(([b, c]) => c.levels.map((_, k) => twistJoint(b, k)));
/** Yardımcı eklem → asıl eklem (diğer adlar değişmez). */
export const baseJoint = (name) => (name ? name.replace(/_tw\d+$/, '') : name);

const AXIS = Object.fromEntries(Object.entries(TWIST_CHAINS).map(([b, c]) => {
  const d = BIND_POS[c.end].map((v, k) => v - BIND_POS[b][k]);
  const L = Math.hypot(...d);
  return [b, { a: new THREE.Vector3(...d).divideScalar(L), L }];
}));

// ---- Ön kol dönmesi: elin ön kola göre dönüşünün anatomik ayrışımı ----
/**
 * Ön kol ekseninin çerçevesi: yerel -y (parmak yönü) ön kol kemiğinin eksenine (dirsek → bilek, bağlama duruşu) en kısa yoldan çevrilir.
 * Yerel eksenler bağlama duruşunda dünya eksenleri, ön kol kemiği ise ~17° eğik (taşıma açısı): dönme bu eksende olmalı, yoksa bilek
 * dönerken yerinden kayar.
 */
const BASIS = Object.fromEntries(['L', 'R'].map((s) => [s, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), AXIS[`forearm_${s}`].a)]));
const BASIS_INV = Object.fromEntries(['L', 'R'].map((s) => [s, BASIS[s].clone().invert()]));
const D2R = Math.PI / 180;
const _e = new THREE.Euler(), _s = new THREE.Quaternion();

/**
 * Elin ön kola göre yerel dönüşü → ön kol dönmesi + bilek. Bilek kendi ekseninde dönmez (iki serbestlik: sapma, bükülme); elin ön kol
 * ekseni etrafındaki dönmesi radiusun ulna etrafında dönmesidir (pronasyon/supinasyon). Ayrışım: önce ön kol ekseninde dönme, sonra
 * bilekte sapma (avuç ekseni) ve bükülme (başparmak ekseni): ön kol çerçevesinde YZX Euler. Swing-twist ayrışımı bileğin büyük
 * bükülme + sapma bileşkesini dönme sayıyordu (46° + 38°'de 16°). Sapma–bükülme sırası: sapma ±40°'yi geçmez, kilitlenme (±90°)
 * olmaz; bükülme önce olsaydı yere basan elde (bilek 90° açık) dönme ile sapma ayırt edilemezdi.
 * twist, sol/sağ işaretli derece cinsinden bağlama yönünde supinasyon +100°'yi geçmeyecek biçimde sarılır: anatomik aralık [-180, 0]
 * tek parça kalır (tam pronasyonda ±180 sıçraması yok).
 * @param {'L'|'R'} side @param {THREE.Quaternion} q elin ön kola göre yerel dönüşü
 * @returns {{ twist: number, dev: number, flex: number }} radyan; twist ön kol çerçevesinin +y ekseninde (sol elde + = supinasyon)
 */
export function forearmSplit(side, q, out = { twist: 0, dev: 0, flex: 0 }) {
  _s.copy(BASIS_INV[side]).multiply(q).multiply(BASIS[side]);
  _e.setFromQuaternion(_s, 'YZX');
  const sg = side === 'L' ? 1 : -1;
  let r = _e.y * sg;
  if (r > 100 * D2R) r -= 2 * Math.PI;
  out.twist = r * sg; out.dev = _e.z; out.flex = _e.x;
  return out;
}
const _split = { twist: 0, dev: 0, flex: 0 };
/** Ön kol ekseninde θ dönüş (elin yerel çerçevesinde; forearmSplit'in twist'iyle aynı yön). */
function forearmTurn(side, theta, out) {
  return out.copy(BASIS[side]).multiply(_t.setFromAxisAngle(_Y, theta)).multiply(BASIS_INV[side]);
}
const _Y = new THREE.Vector3(0, 1, 0);

/**
 * Köşenin kemik boyunca dönme payı: zincirin aralığının (span) başına kadar 0, sonunda 1, arada doğrusal. Üst kolda aralık humerus
 * başının altından (akromiyon, deltoid başlangıcı, humerus başı: 0) dirseğe, ön kolda dirsekten bileğe.
 * @param {number} x @param {number} y @param {number} z bağlama duruşu, m
 */
export function twistShare(base, x, y, z) {
  const { a, L } = AXIS[base], p = BIND_POS[base], span = TWIST_CHAINS[base].span;
  const t = ((x - p[0]) * a.x + (y - p[1]) * a.y + (z - p[2]) * a.z) / L;
  return Math.min(1, Math.max(0, (t - span[0]) / (span[1] - span[0])));
}

/**
 * Kas köşelerinin asıl eklem payını (humerus / ön kol) yardımcı kemiklere dağıtır (yerinde). Köşe, dönme payını (twistShare) çevreleyen
 * iki düzeye doğrusal bölünür; köşenin boş yuvası yoksa pay en yakın düzeye gider. Toplam değişmez. jointOf yardımcı eklemleri
 * içermiyorsa (iskelet genişletilmemiş) dokunmaz.
 * @param {ArrayLike<number>} positions bağlama duruşu, m @param {Uint16Array|number[]} skinIndex @param {Float32Array|number[]} skinWeight
 * @param {(string|null)[]} jointOf
 * @returns {number} değişen köşe sayısı
 */
export function twistWeights(positions, skinIndex, skinWeight, jointOf) {
  const chains = ladders(jointOf);
  if (!chains.length) return 0;
  let changed = 0;
  const n = skinWeight.length / 4;
  for (let v = 0; v < n; v++) {
    const o = v * 4;
    // Zincirler sırayla (üst kollar, sonra ön kollar): biri boş yuvayı doldurursa öbürü onu görür.
    for (const ch of chains) {
      let slot = -1, free = 0, h = 0;
      for (let c = 0; c < 4; c++) {
        const i = skinIndex[o + c], wc = skinWeight[o + c];
        if (!wc) free++;
        else if (i === ch.J) slot = c;
        else if (i === ch.D) h = wc;
      }
      if (slot < 0) continue;
      const w = skinWeight[o + slot];
      let f = twistShare(ch.base, positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
      // Elle de hareket eden köşe (el payı h): ön kol payı elin tam dönmesine yaklaşır. Kısmen dönmüş düzeyle tam dönmüş el
      // karışınca köşe eksene çöker (doğrusal karışım; 180° pronasyonda bilek kaslarında hacim %30 gidiyordu).
      if (h) f += (1 - f) * Math.min(1, (FOLLOW * h) / (h + w));
      const { idx, at } = ch;
      let k = 0;
      while (k < at.length - 2 && f > at[k + 1]) k++;
      const u = (f - at[k]) / (at[k + 1] - at[k]);
      if (free && u > 1e-3 && u < 1 - 1e-3) {
        skinIndex[o + slot] = idx[k]; skinWeight[o + slot] = w * (1 - u);
        for (let c = 0; c < 4; c++) if (!skinWeight[o + c]) { skinIndex[o + c] = idx[k + 1]; skinWeight[o + c] = w * u; break; }
      } else {
        const to = idx[u < 0.5 ? k : k + 1];
        if (to === ch.J) continue;
        skinIndex[o + slot] = to;
      }
      changed++;
    }
  }
  return changed;
}

/** Zincir başına düzey merdiveni (iskelet dizisi başına bir kez): eklem indisleri ve paylar, pay sırasıyla. */
const _ladders = new WeakMap();
function ladders(jointOf) {
  let out = _ladders.get(jointOf);
  if (out) return out;
  out = [];
  for (const [base, chain] of Object.entries(TWIST_CHAINS)) {
    const J = jointOf.indexOf(base);
    const levels = chain.levels.map((_, k) => jointOf.indexOf(twistJoint(base, k)));
    if (J < 0 || levels.some((i) => i < 0)) continue;
    // Asıl eklem kendi payında (üst kol 1, ön kol 0).
    const ladder = [[J, chain.own], ...chain.levels.map((f, k) => [levels[k], f])].sort((p, q) => p[1] - q[1]);
    out.push({ base, J, D: chain.driver ? jointOf.indexOf(chain.driver) : -2, idx: ladder.map((l) => l[0]), at: ladder.map((l) => l[1]) });
  }
  if (typeof jointOf === 'object') _ladders.set(jointOf, out);
  return out;
}

const _t = new THREE.Quaternion(), _a = new THREE.Vector3();
/**
 * Yardımcı kemiklerin yerel dönüşleri (ebeveynlerine göre).
 * Üst kol: q asıl eklemin yerel dönüşü (köprücüğe göre); yardımcı = q · R(eksen, (g − 1)·θ), g = düzeyin payı.
 * Ön kol: q elin yerel dönüşü (ön kola göre); yardımcı = ön kol ekseninde g·(elin ön kol dönmesi).
 * @param {string} base @param {THREE.Quaternion} q @param {THREE.Quaternion[]} out zincirin düzey sayısı uzunluğunda
 */
export function twistLocals(base, q, out) {
  const chain = TWIST_CHAINS[base];
  if (chain.driver) {
    const { twist } = forearmSplit(chain.side, q, _split);
    chain.levels.forEach((g, k) => forearmTurn(chain.side, g * twist, out[k]));
    return out;
  }
  const { a } = AXIS[base];
  let d = q.x * a.x + q.y * a.y + q.z * a.z, w = q.w;
  if (w < 0) { d = -d; w = -w; }
  const theta = 2 * Math.atan2(d, w);
  const swing = Math.acos(THREE.MathUtils.clamp(_a.copy(a).applyQuaternion(q).dot(a), -1, 1)) * (180 / Math.PI);
  const keep = 1 - THREE.MathUtils.smoothstep(swing, TWIST_FADE[0], TWIST_FADE[1]);
  chain.levels.forEach((f, k) => {
    const g = 1 - keep * (1 - f);
    out[k].copy(q).multiply(_t.setFromAxisAngle(a, (g - 1) * theta));
  });
  return out;
}

/**
 * fk çıktısına yardımcı kemiklerin dünya konum ve dönüşlerini ekler (yeni nesne; F değişmez).
 * @param {{ pos: Record<string, THREE.Vector3>, quat: Record<string, THREE.Quaternion> }} F
 */
export function withTwist(F) {
  const pos = { ...F.pos }, quat = { ...F.quat };
  for (const [base, chain] of Object.entries(TWIST_CHAINS)) {
    const parent = F.quat[chain.parent];
    const driver = chain.driver ?? base;
    const local = F.quat[PARENT[driver]].clone().invert().multiply(F.quat[driver]);
    const out = twistLocals(base, local, chain.levels.map(() => new THREE.Quaternion()));
    out.forEach((l, k) => { pos[twistJoint(base, k)] = F.pos[base].clone(); quat[twistJoint(base, k)] = parent.clone().multiply(l); });
  }
  return { pos, quat };
}

/**
 * Sahnedeki iskelete yardımcı kemikleri ekler: üst kolda köprücüğün çocuğu (humerusla aynı yerde), ön kolda ön kolun çocuğu (dirsekte).
 * Her deri mesh'inin iskeleti bu kemiklerle yeniden kurulur; ters bağlama matrisi mesh'in kendi asıl eklem matrisinin kopyası (bağlama
 * duruşunda aynı dünya matrisi, köşe sıkıştırması da o matriste). Model henüz poz almadan çağrılmalı.
 * @param {THREE.Object3D} root @param {THREE.SkinnedMesh[]} meshes
 * @returns {{ base: string, bone: THREE.Bone, driver: THREE.Bone, twist: THREE.Bone[] }[]}
 */
export function addTwistBones(root, meshes) {
  const byName = new Map();
  root.traverse((o) => { if (o.isBone) byName.set(o.name, o); });
  const chains = [];
  for (const [base, chain] of Object.entries(TWIST_CHAINS)) {
    const bone = byName.get(`j__${base}`), driver = byName.get(`j__${chain.driver ?? base}`);
    const parent = chain.driver ? bone : bone?.parent;
    if (!bone || !driver || !parent?.isBone) continue;
    const twist = chain.levels.map((_, k) => {
      const b = new THREE.Bone();
      b.name = `j__${twistJoint(base, k)}`;
      if (!chain.driver) b.position.copy(bone.position);
      b.rotation.order = bone.rotation.order;
      parent.add(b);
      return b;
    });
    chains.push({ base, bone, driver, twist });
  }
  root.updateMatrixWorld(true);
  const rebuilt = new Map();
  for (const m of meshes) {
    if (!m.isSkinnedMesh) continue;
    let sk = rebuilt.get(m.skeleton);
    if (!sk) {
      const bones = [...m.skeleton.bones], inv = [...m.skeleton.boneInverses];
      for (const c of chains) {
        const i = bones.indexOf(c.bone);
        if (i < 0) continue;
        for (const b of c.twist) { bones.push(b); inv.push(m.skeleton.boneInverses[i].clone()); }
      }
      sk = new THREE.Skeleton(bones, inv);
      rebuilt.set(m.skeleton, sk);
    }
    m.bind(sk, m.bindMatrix);
  }
  return chains;
}

const _locals = Array.from({ length: Math.max(...Object.values(TWIST_CHAINS).map((c) => c.levels.length)) }, () => new THREE.Quaternion());
/** setPose sonrası: yardımcı kemiklerin yerel dönüşleri asıl eklemden (ön kolda elden). @param {ReturnType<typeof addTwistBones>} chains */
export function poseTwistBones(chains) {
  for (const c of chains) {
    twistLocals(c.base, c.driver.quaternion, _locals);
    c.twist.forEach((b, k) => b.quaternion.copy(_locals[k]));
  }
}
