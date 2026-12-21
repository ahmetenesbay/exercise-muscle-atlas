// Eller: yerdeki avuç düz basar, tutulan bar / sap avucun içinden geçer ve parmaklar ona sarılır.
// Bağlama duruşunda el ekseni dünya eksenleriyle aynı: parmaklar -y, avuç içi +z, sol başparmak +x.
import * as THREE from 'three';
import { fk } from './fk.js';
import { quat, euler } from './pose.js';
import { forearmRotation, forearmRotationOf, FOREARM_ROM, measure, ROM } from './anatomy.js';
import { FLAT_FINGERS, FLAT_ROLL, handPoints, hullPoints, HAND_HULL } from './hulls.js';
import { zarfDeepest } from './zarf.js';

/** Ön kol dönmesinin anatomik aralığı aşması (derece; 0 = aralıkta). */
const excessOf = (r) => Math.max(0, r - FOREARM_ROM[1], FOREARM_ROM[0] - r);
/**
 * İki tutuş kolundan (başparmak bir yana / öbür yana; ön kol dönmesinde ~180° fark) seçerken yanlış kol aralığın çok dışına düşer.
 * Aralığın ROOT_SLACK kadar dışı seçimde sayılmaz: bu küçük aşımı sonda limitForearm kapatır; seçimi eldeki duruş belirler.
 * (Sınır tam aşımla seçilince kablo crunch'ta halat düğümü, bayesian curl'de avuç yönü ters kola atlıyordu.)
 */
const ROOT_SLACK = 8;
const rootCost = (r) => Math.max(0, excessOf(r) - ROOT_SLACK);
const rotExcess = (pose, s) => rootCost(forearmRotation(fk(pose), s));

/**
 * Tutma noktası (el ekleminden, elin yerel ekseninde, metre): avuç ile bükülü parmakların arasındaki cep. Parmaklar tek parça
 * büküldüğünden cebin yeri bükme açısına bağlı: modelin el köşelerinden ölçüldü (tests/grip-pocket.test.js), 1,6–2,2 cm'lik sap
 * deriye gömülmez ve avuç + parmaklar onu ~250° sarar. Eskiden parmaklar -110° bükülüp avuca yapışıyordu ve bu nokta parmakların
 * içinde kalıyordu: sap parmakları kesiyor, "parmaklar sapı sarmıyor" görünüyordu.
 */
export const GRIP_LOCAL = { L: [0.002, -0.04, 0.054], R: [-0.002, -0.04, 0.054] };
/** Tutarken bilek hafif geriye açılır (bar ön kol çizgisine yaklaşır) ve parmaklar bara sarılır (dik açı: cep açık kalır). */
export const GRIP_EXTENSION = 30;
export const GRIP_CURL = -90;
const CUP_CURL = -50;
/** Yumruk: parmaklar avuca kapanır. */
export const FIST_CURL = -105;

/** Alt tutuşla (avuç yukarı / öne) tutulan barlar; geri kalanlar üst tutuş. */
const UNDERHAND = new Set(['barbell_curl', 'preacher_curl', 'chin_up', 'reverse_grip_lat_pulldown', 'reverse_grip_triceps_pushdown', 'wrist_curl']);
/** İki elin aynı sapı tuttuğu aletler. */
const BARS = new Set(['barbell', 'ez_bar', 'pullup_bar', 'handle_bar', 'roller', 'kettlebell']);

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

/** @param {{pos: Record<string, THREE.Vector3>, quat: Record<string, THREE.Quaternion>}} F fk sonucu */
export const gripPoint = (F, side, out) => out.fromArray(GRIP_LOCAL[side]).applyQuaternion(F.quat[`hand_${side}`]).add(F.pos[`hand_${side}`]);
/** Başparmak–serçe parmak ekseni (sapın avuçta yattığı yön). */
export const thumbAxis = (F, side, out) => out.copy(X).applyQuaternion(F.quat[`hand_${side}`]);
export const palmNormal = (F, side, out) => out.copy(Z).applyQuaternion(F.quat[`hand_${side}`]);
export const fingerDir = (F, side, out) => out.set(0, -1, 0).applyQuaternion(F.quat[`hand_${side}`]);

/** Sahnedeki eklemlerden (J.pos / J.quat) tutma noktası: aletleri yerleştirirken. */
export function gripFrom(J, side, out) {
  const q = J.quat(`hand_${side}`, _q);
  return J.pos(`hand_${side}`, out).add(_v.fromArray(GRIP_LOCAL[side]).applyQuaternion(q));
}

/** Elin dünya dönüşü → pozdaki yerel açı (ön kola göre). */
function setHandWorld(pose, F, side, world) {
  const local = F.quat[`forearm_${side}`].clone().invert().multiply(world);
  pose.joints[`hand_${side}`] = euler(local);
}

/** Bilek açısı: tutuş açılması + kalıbın kendi bükümü (ör. wrist curl'de bilek bükülüp açılır). */
const extension = (flex = 0) => quat([GRIP_EXTENSION + flex, 0, 0]);

/**
 * Sırttaki barda el bara üstten oturur: başparmak ekseni bar boyunca (üst tutuş), avuç içi barın arka-üst yüzüne (gövde
 * çerçevesinde aşağı-öne), el (tarak kemikleri) ön kolun devamında ama gövdenin dikinden en az BACK_BAR_FINGERS[0] derece öne
 * eğik (en çok [1]); parmaklar barın önünden aşağı sarılır. Bilek nötre yakın, hafif bükük; geriye kırılmaz. Modelin parmakları
 * tek eklem: başparmağın barın altından dolanması çizilmez.
 * Eskiden el ayarlanmıyordu: avuç geriye bakıyor, düz parmaklar barın üstünde yukarı pençe gibi açık, bilek geriye kırıktı.
 */
export const BACK_BAR_FINGERS = [60, 100];
function onBackBar(pose, side) {
  const F = fk(pose);
  const q = F.quat.chest, inv = q.clone().invert();
  const u = new THREE.Vector3().subVectors(F.pos[`hand_${side}`], F.pos[`forearm_${side}`]).applyQuaternion(inv);
  const [lo, hi] = BACK_BAR_FINGERS.map((d) => d * (Math.PI / 180));
  const a = Math.min(hi, Math.max(lo, Math.atan2(u.z, u.y)));
  const x = new THREE.Vector3(-1, 0, 0).applyQuaternion(q);
  const f = new THREE.Vector3(0, Math.cos(a), Math.sin(a)).applyQuaternion(q);
  const y = f.negate(), z = new THREE.Vector3().crossVectors(x, y);
  setHandWorld(pose, F, side, new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(x, y, z)));
  pose.joints[`fingers_${side}`] = [GRIP_CURL, 0, 0];
}

/** Avuç yere düz: parmaklar gövdenin baş yönünde (yatay), avuç içi aşağı. */
/**
 * Bileği bundan alçak, ön kolu aşağı inen boş el yere basıyor sayılır (m). Düz basan avucun bileği ~6 cm'de (kit.js HAND_Y). Eskiden
 * 0,15: yerden 15 cm yukarıda düşüşü karşılamaya hazır el (nordic'in altı) de yere yapıştırılıyor, ara pozlarda bilek 33° sapıyordu.
 */
const HAND_FLOOR = 0.12;
function flatten(pose, F, side, turnIn = 0, maxRoll = FLAT_ROLL) {
  const f = _v.set(0, 1, 0).applyQuaternion(F.quat.chest).setY(0);
  if (f.lengthSq() < 1e-4) f.set(0, 0, 1).applyQuaternion(F.quat.chest).setY(0);
  f.normalize();
  if (turnIn) {
    // Parmaklar içe dönük (dar şınav): sol elde -x'e, sağ elde +x'e doğru turnIn derece.
    const a = turnIn * (Math.PI / 180), lat = new THREE.Vector3().crossVectors(Y, f);
    f.multiplyScalar(Math.cos(a)).addScaledVector(lat, -(side === 'L' ? 1 : -1) * Math.sin(a)).normalize();
  }
  const y = f.clone().negate(), z = new THREE.Vector3(0, -1, 0);
  const x = new THREE.Vector3().crossVectors(y, z);
  // Parmaklar avuç düzleminde, el başparmak tarafı yukarı hafif yatık (hulls.js FLAT_FINGERS / FLAT_ROLL; bilek yüksekliği FLAT_HAND_DEPTH):
  // modelin başparmağı avucun 3 cm altında sabit (karşıt duruş), avuç tam düzken başparmak ucu yere gömülüyordu. Yatıklık radyal sapma
  // ve ön kol dönmesi demek: ikisinden biri eklem sınırını aşarsa (şınavın altında ön kol pronasyon sınırında) yatıklık azaltılır.
  const flat = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(x, y, z));
  pose.joints[`fingers_${side}`] = [FLAT_FINGERS, 0, 0];
  let best = null;
  // Son çare ters yatıklık (yalnız radyal sapma sınırı aşılırsa; ör. nordic'te düşüşü karşılayan el).
  for (const r of [maxRoll, maxRoll * 0.66, maxRoll * 0.33, 0, -4, -8]) {
    const trial = { ...pose, joints: { ...pose.joints } };
    setHandWorld(trial, F, side, flat.clone().multiply(quat([0, side === 'L' ? r : -r, 0])));
    const dev = measure(trial)[`wrist_dev_${side}`], [dlo, dhi] = ROM.wrist_dev;
    const over = excessOf(forearmRotationOf(trial, side)) + Math.max(0, dev - dhi + 1, dlo + 1 - dev);
    if (!best || over < best.over) best = { over, joints: trial.joints };
    if (over === 0) break;
  }
  pose.joints[`hand_${side}`] = best.joints[`hand_${side}`];
}

/**
 * İki el aynı barda: başparmak ekseni bara paralel, parmaklar ön kolun devamında, üst/alt tutuşa göre avuç yönü.
 * wrists: bar yönü bileklerin doğrusundan (yan yana eller, tek kısa sap). Eller 9 cm aralıktayken tutma noktaları el döndükçe
 * 5 cm'lik kolla yer değiştirir: noktaların doğrusuna göre döndürmek ara pozlarda yakınsamıyor, el sapa dik dönüyordu.
 */
function gripBar(pose, under, wrists = false) {
  const flex = { L: pose.joints.hand_L?.[0] ?? 0, R: pose.joints.hand_R?.[0] ?? 0 };
  // Tek sapta her el, kalıbın verdiği duruşa en yakın yönde kavrar (sap aşağıdan / yukarıdan): eller üst üste dururken (pallof:
  // biri öbürünün üstünde, başparmaklar yukarı) birinde üst, öbüründe alt tutuş olur; ön kol dönmesi anatomik aralıkta kalır.
  let sign = null;
  for (let it = 0; it < 3; it++) {
    const F = fk(pose);
    const d = wrists ? F.pos.hand_L.clone().sub(F.pos.hand_R) : gripPoint(F, 'L', new THREE.Vector3()).sub(gripPoint(F, 'R', new THREE.Vector3()));
    if (d.lengthSq() < 1e-4) return;
    d.normalize();
    const worldOf = (s, sg) => {
      const u = new THREE.Vector3().subVectors(F.pos[`hand_${s}`], F.pos[`forearm_${s}`]);
      u.addScaledVector(d, -u.dot(d));
      if (u.lengthSq() < 1e-6) return null;
      const y = u.normalize().negate();
      const x = d.clone().multiplyScalar(sg);
      const z = new THREE.Vector3().crossVectors(x, y);
      return new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(x, y, z)).multiply(extension(flex[s]));
    };
    if (wrists && !sign) {
      // İki yönden ön kol dönmesi anatomik aralıkta kalanı; ikisi de uygunsa elin şimdiki başparmak yönüne yakın olanı.
      sign = {};
      for (const s of ['L', 'R']) {
        const cost = (sg) => { const w = worldOf(s, sg); if (!w) return 0; const p = { ...pose, joints: { ...pose.joints } }; setHandWorld(p, F, s, w); return rotExcess(p, s); };
        const a = cost(1), b = cost(-1);
        sign[s] = Math.abs(a - b) > 1 ? (a < b ? 1 : -1) : X.clone().applyQuaternion(F.quat[`hand_${s}`]).dot(d) >= 0 ? 1 : -1;
      }
    }
    for (const s of ['L', 'R']) {
      const world = worldOf(s, sign ? sign[s] : under ? 1 : -1);
      if (!world) continue;
      setHandWorld(pose, F, s, world);
      pose.joints[`fingers_${s}`] = [GRIP_CURL, 0, 0];
    }
  }
}

/**
 * Kablo sapı kabloya dik tutulur: el ön kol ekseni etrafında, başparmak ekseni (sapın yattığı yön) kablo yönüne dik olacak
 * en küçük açıyla döndürülür. Sap kabloyla aynı çizgide olursa kablo elin ötesine uzuyor gibi görünür ve sap elden kayar.
 */
function alignToCable(pose, side, anchor, ref) {
  const F = fk(pose);
  const g = gripPoint(F, side, new THREE.Vector3());
  const c = _v.fromArray(anchor).sub(g).normalize().clone();
  const f = F.pos[`hand_${side}`].clone().sub(F.pos[`forearm_${side}`]).normalize();
  const t0 = thumbAxis(F, side, new THREE.Vector3());
  const perp = t0.clone().addScaledVector(f, -t0.dot(f));
  const A = t0.dot(f) * f.dot(c), B = perp.dot(c), C = new THREE.Vector3().crossVectors(f, t0).dot(c);
  const r = Math.hypot(B, C);
  if (r < 1e-3 || Math.abs(A) > r) return; // kablo ön kolla aynı çizgide ya da çözüm yok
  // A + B cosθ + C sinθ = 0 → θ = atan2(C, B) ± acos(-A / r); küçük olan
  const base = Math.atan2(C, B), d = Math.acos(-A / r);
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  // İki çözüm (başparmak yukarı / aşağı) var: hareketin ilk pozundaki başparmak yönüne (ref) yakın olan seçilir; böylece
  // kökler arasında sıçrama olmaz.
  const thumbAt = (a) => new THREE.Vector3().addScaledVector(f, t0.dot(f)).addScaledVector(perp, Math.cos(a)).addScaledVector(new THREE.Vector3().crossVectors(f, t0), Math.sin(a));
  // Önce ön kol dönmesi anatomik aralıkta (FOREARM_ROM) kalan çözüm; ikisi de uygunsa ref'e yakın olan.
  const bad = (a) => rootCost(forearmRotation(F, side, F.quat[`hand_${side}`].clone().premultiply(new THREE.Quaternion().setFromAxisAngle(f, a))));
  // ref (önceki örnekteki başparmak yönü) varsa süreklilik önceliklidir; yoksa ROM'a uyan çözüm.
  const th = [wrap(base + d), wrap(base - d)].sort((a, b) => (ref ? thumbAt(b).dot(ref) - thumbAt(a).dot(ref) : Math.abs(bad(a) - bad(b)) > 1 ? bad(a) - bad(b) : Math.abs(a) - Math.abs(b)))[0];
  const world = F.quat[`hand_${side}`].clone().premultiply(new THREE.Quaternion().setFromAxisAngle(f, th));
  setHandWorld(pose, F, side, world);
  return thumbAt(th);
}

/**
 * Dambıl tutan elin avuç yönü: ön kol ekseni etrafında, avuç içi normali göğüs çerçevesindeki `dir` yönünün (ön kola dik bileşeni)
 * doğrultusuna dönecek kadar döndürülür. dir.x sol el için +x, sağ el için -x sayılır (yan = dışa). frame: 'chest' (varsayılan),
 * 'world' (dünya yönü, aynalanmaz) ya da 'head' (baş çerçevesi: başa yaslı plakayı tutan avuç baş eğildikçe onunla döner).
 */
function orientPalm(pose, side, dir, frame = 'chest') {
  const F = fk(pose);
  const f = F.pos[`hand_${side}`].clone().sub(F.pos[`forearm_${side}`]).normalize();
  const tg = frame === 'world' ? new THREE.Vector3(...dir).normalize()
    : new THREE.Vector3(dir[0] * (side === 'L' ? 1 : -1), dir[1], dir[2]).normalize().applyQuaternion(F.quat[frame === 'head' ? 'head' : 'chest']);
  const proj = (v) => v.clone().addScaledVector(f, -v.dot(f));
  const a = proj(palmNormal(F, side, new THREE.Vector3())), b = proj(tg);
  if (a.lengthSq() < 1e-6 || b.lengthSq() < 1e-6) return;
  a.normalize(); b.normalize();
  const th = Math.atan2(new THREE.Vector3().crossVectors(a, b).dot(f), a.dot(b));
  setHandWorld(pose, F, side, F.quat[`hand_${side}`].clone().premultiply(new THREE.Quaternion().setFromAxisAngle(f, th)));
}

/**
 * Makine kolunun sapı kolun dönme eksenine paraleldir: el ön kol ekseni etrafında, elin yerel +x ekseni (sol elde başparmak,
 * sağ elde serçe parmak yönü) `dir` yönüne en yakın olacak kadar döndürülür. Pec deckte sap dikey, başparmaklar yukarı;
 * preslerde sap yatay, başparmaklar içe (avuç öne, pronasyon: ön kol dönmesi anatomik aralıkta kalır); T-bar V sapında nötr tutuş,
 * başparmaklar öne.
 */
function alignThumb(pose, side, dir) {
  const F = fk(pose);
  const f = F.pos[`hand_${side}`].clone().sub(F.pos[`forearm_${side}`]).normalize();
  const proj = (v) => v.clone().addScaledVector(f, -v.dot(f));
  const a = proj(thumbAxis(F, side, new THREE.Vector3())), b = proj(dir);
  if (a.lengthSq() < 1e-6 || b.lengthSq() < 1e-6) return;
  a.normalize(); b.normalize();
  const th = Math.atan2(new THREE.Vector3().crossVectors(a, b).dot(f), a.dot(b));
  setHandWorld(pose, F, side, F.quat[`hand_${side}`].clone().premultiply(new THREE.Quaternion().setFromAxisAngle(f, th)));
}
/**
 * Bilek yana sapmadan düz: el avuç içi çevresinde döner, elin çizgisi (bilekten parmak köküne) avuç düzleminde ön kol çizgisinin
 * devamına gelir (bükülme / açılma korunur, avuç yönü değişmez). Bağlama duruşunda el ön kola göre ~10° ulnar sapmada; avuç aşağı ya
 * da içe dönünce bu sapma elin dışa açılması olarak kalıyordu: el sıkacağında ve parmak lastiğinde el gövdenin önünden 15–24° dışa
 * bakıyordu (yeniden denetim hand_gripper #3, band_finger_extension #4, 2026-12-19). Kalıp motion.wristStraight ile ister.
 */
function straightWrist(pose, side) {
  const F = fk(pose), n = palmNormal(F, side, new THREE.Vector3());
  const proj = (v) => v.addScaledVector(n, -v.dot(n));
  const a = proj(F.pos[`fingers_${side}`].clone().sub(F.pos[`hand_${side}`])), b = proj(F.pos[`hand_${side}`].clone().sub(F.pos[`forearm_${side}`]));
  if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) return;
  a.normalize(); b.normalize();
  const th = Math.atan2(new THREE.Vector3().crossVectors(a, b).dot(n), a.dot(b));
  setHandWorld(pose, F, side, F.quat[`hand_${side}`].clone().premultiply(new THREE.Quaternion().setFromAxisAngle(n, th)));
}
/** Triceps halatının bir kolu: düğümden (kablonun kancası) yumruğa (m); 70 cm'lik halatın yarısından uçtaki topuz payı çıkar. */
export const ROPE_STRAND = 0.3;

/**
 * Halatın düğümü: iki kol (ROPE_STRAND) düğümde birleşir; düğüm, yumrukların ortasından makaraya doğru (yumrukları birleştiren doğruya
 * dik) kolların boyu kadar ileridedir. props.js çizer, ropeHold eli ona göre döndürür.
 */
export function ropeKnot(gL, gR, anchor, out = new THREE.Vector3()) {
  const across = gL.clone().sub(gR);
  const half = across.length() / 2;
  across.normalize();
  out.addVectors(gL, gR).multiplyScalar(0.5);
  const u = new THREE.Vector3().fromArray(anchor).sub(out);
  u.addScaledVector(across, -u.dot(across)).normalize();
  return out.addScaledVector(u, Math.sqrt(Math.max(ROPE_STRAND ** 2 - half ** 2, 0.05 ** 2)));
}

/**
 * Halat yumruğun içinden geçer: el ön kol ekseni etrafında, başparmak–serçe ekseni halatın düğüme giden koluna en yakın olacak kadar
 * döndürülür; halat yumruğun bir ucundan çıkar, avucun ya da parmakların içinden değil. Düğüm başparmak tarafında mı (cable crunch:
 * halat yumruğun üstünden çıkar) serçe tarafında mı (face pull: başparmaklar yüze bakar) ön kol dönmesinin anatomik aralığına göre
 * seçilir. Tekrar uygulanınca aynı sonucu verir (kalıplar kol çözümünde de kullanır: tutma noktası el dönünce kayar).
 */
export function ropeHold(pose, anchor) {
  const out = { ...pose, joints: { ...pose.joints } };
  const sign = {};
  for (let it = 0; it < 3; it++) {
    const F = fk(out);
    const gL = gripPoint(F, 'L', new THREE.Vector3()), gR = gripPoint(F, 'R', new THREE.Vector3());
    const knot = ropeKnot(gL, gR, anchor);
    const strand = { L: knot.clone().sub(gL), R: gR.clone().sub(knot) }; // elin yerel +x yönü (sağ elde serçe tarafı)
    for (const s of ['L', 'R']) {
      if (!sign[s]) {
        const cost = (sg) => { const p = { ...out, joints: { ...out.joints } }; alignThumb(p, s, strand[s].clone().multiplyScalar(sg)); return rotExcess(p, s); };
        const a = cost(1), b = cost(-1);
        sign[s] = Math.abs(a - b) > 1 ? (a < b ? 1 : -1) : X.clone().applyQuaternion(F.quat[`hand_${s}`]).dot(strand[s]) >= 0 ? 1 : -1;
      }
      alignThumb(out, s, strand[s].multiplyScalar(sign[s]));
    }
  }
  for (const s of ['L', 'R']) out.joints[`fingers_${s}`] = [GRIP_CURL, 0, 0];
  return out;
}

const NEG_X = new THREE.Vector3(-1, 0, 0), NEG_Y = new THREE.Vector3(0, -1, 0), NEG_Z = new THREE.Vector3(0, 0, -1);
/** Makine türü → elin yerel +x ekseninin hedef yönü (sol, sağ). */
export const LEVER_THUMB = { pec_deck: [Y, NEG_Y], torso_rot: [Y, NEG_Y], rear_delt: [Y, NEG_Y], chest_press: [NEG_X, NEG_X], shoulder_press: [NEG_X, NEG_X], t_bar: [Z, NEG_Z], leg_curl_lying: [NEG_X, NEG_X], leg_press: [NEG_Z, Z], hack_squat: [NEG_Z, Z], calf_frame: [NEG_Z, Z] };

/**
 * Kablo saplı hareketlerde (kablo kendi sapını taşıyorsa) her pozda sapı kabloya dik tutan işlev; yoksa null.
 * Ara pozlarda da geçerli olsun diye hareketin sık örneklerine uygulanır (bkz. patterns.js).
 */
export function cableAligner(motion) {
  const hold = [];
  for (const p of motion.props) {
    if (p.type !== 'cable' || !p.anchor || p.grips === false || p.toBar) continue;
    // Çift elli halat / V sap (face pull, pallof, crunch…) sapları halat boyunca tutulur: yalnız tek elli D sapı kabloya dik.
    if (p.attach === 'hand_L' || p.attach === 'hand_R') hold.push([p.attach.slice(-1), p.anchor]);
  }
  if (!hold.length) return null;
  // Sıralı örnekler (evre sırasıyla): her elde önceki örneğin başparmak yönü süreklilik için kullanılır.
  return (poses) => {
    const prev = {};
    return poses.map((pose) => {
      const q = { ...pose, joints: { ...pose.joints } };
      hold.forEach(([s, a], i) => { prev[i] = alignToCable(q, s, a, prev[i]) ?? prev[i]; });
      return limitForearm(q);
    });
  };
}

/** Dip barında bilek açılması: avuç içi barın üstüne (aşağı-içe) bakar, bar bileğin hemen altında avuçta durur. */
export const DIP_EXTENSION = 50;
/** Dip'te bileğin bar yönünde (radyal/ulnar) en çok sapması, derece (ROM: ulnar 30 + kavrama payı 10). */
const DIP_DEVIATION = 28;

/**
 * Paralel bar (dip): iki el de vücudun ön yönüne (+z) paralel barın üstünde. Başparmak öne, parmaklar ön kolun devamında (barın
 * dik düzleminde) aşağı iner ve bilek DIP_EXTENSION kadar geriye açılır: avuç içi bara yukarıdan basar, parmaklar barın dışından
 * sarılır. Tutma noktası (GRIP_LOCAL) barın ekseni olur. Dünya yönü mutlak kurulur: tekrar uygulanınca aynı sonucu verir.
 */
export function gripDip(pose) {
  const F = fk(pose);
  for (const s of ['L', 'R']) {
    const f = new THREE.Vector3().subVectors(F.pos[`hand_${s}`], F.pos[`forearm_${s}`]).normalize();
    const u = f.clone().addScaledVector(Z, -f.dot(Z));
    if (u.lengthSq() < 1e-6) continue;
    u.normalize();
    // Ön kol bar boyunca eğikse (dip'in dibinde dirsek geride) el tam bar düzlemine çevrilmez: bilek en çok DIP_DEVIATION kadar
    // sapar, kalanında bar avucu hafif çapraz geçer (gerçekte de öyle). Yoksa bilek 50° ulnar sapıyordu.
    const tilt = u.angleTo(f), lim = DIP_DEVIATION * (Math.PI / 180);
    if (tilt > lim) u.lerp(f, 1 - lim / tilt).normalize();
    const y = u.negate();
    const x = Z.clone().multiplyScalar(s === 'L' ? 1 : -1).addScaledVector(y, -Z.dot(y) * (s === 'L' ? 1 : -1)).normalize(); // başparmak öne (sağ elde başparmak yerel -x)
    const z = new THREE.Vector3().crossVectors(x, y); // avuç içi: vücudun ortasına (bilek açılınca aşağı-içe)
    const world = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).multiply(quat([DIP_EXTENSION, 0, 0]));
    setHandWorld(pose, F, s, world);
    pose.joints[`fingers_${s}`] = [GRIP_CURL, 0, 0];
  }
  return pose;
}

/** Dirsek omuz–bilek doğrusu etrafında en çok bu kadar döner (derece). */
const SWIVEL_MAX = 45;
/** Dönerken dirsek en çok bu kadar yer değiştirir (m): bükük kolda dirseğin yeri hareketin biçimidir (şınavda, preste dirsek açısı). */
const ELBOW_SHIFT = 0.05;
/** Aşan dönme sınırın bu kadar içine çekilir (derece): anahtarlar ve sık örnekler arasındaki ara pozlar da aralıkta kalsın. */
const ROT_MARGIN = 2;
/** Dirsek bundan çok bükülüyse (derece) dirsek döndürülmez (yere basan el hariç). */
const SWIVEL_ELBOW = 50;
/** Dirsek bükülmesi (derece): üst kol ile ön kol doğrultuları arası. */
const elbowFlex = (F, s) => {
  const u = F.pos[`forearm_${s}`].clone().sub(F.pos[`upperarm_${s}`]), f = F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]);
  return (u.angleTo(f) * 180) / Math.PI;
};
/** Önce el ön kol ekseninde en çok bu kadar döner (derece): avuç/bar açısı denetimleri ≤ 15° izin verir. */
const TURN_FIRST = 8;

/**
 * Kol, omuz eklemi ile bilek eklemini birleştiren doğru etrafında φ (radyan) döner; el dünyada sabit kalır. Dirsek yer değiştirir,
 * avucun yönü ve tutma noktası değişmez; ön kol dönmesinin bir kısmı omzun iç/dış dönmesine geçer.
 */
function swivel(pose, F, s, phi) {
  const ax = F.pos[`hand_${s}`].clone().sub(F.pos[`upperarm_${s}`]).normalize();
  const up = new THREE.Quaternion().setFromAxisAngle(ax, phi).multiply(F.quat[`upperarm_${s}`]);
  const joints = { ...pose.joints };
  joints[`upperarm_${s}`] = euler(F.quat[`clavicle_${s}`].clone().invert().multiply(up));
  const fore = up.multiply(quat(pose.joints[`forearm_${s}`]));
  joints[`hand_${s}`] = euler(fore.invert().multiply(F.quat[`hand_${s}`]));
  return { ...pose, joints };
}

/**
 * El ön kolun ekseninde (dirsek→bilek) dönerek ön kol dönmesini goal'e en çok maxDeg yaklaştırır; bilek bükülmesi ve sapması
 * değişmez. (Bilek→tutma noktası ekseni tutma noktasını sabit tutardı ama bilek bükülüyken, ör. squat'ta bar sırtta, bileği kırıyor.)
 */
function turnHand(pose, s, goal, maxDeg = Infinity) {
  const F = fk(pose);
  const D2R = Math.PI / 180;
  const f = F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]).normalize();
  const turn = (a) => new THREE.Quaternion().setFromAxisAngle(f, a).multiply(F.quat[`hand_${s}`]);
  // k: 1° el dönmesinde ölçülen dönme (≈ ±1, yöne göre işaretli).
  const r = forearmRotation(F, s), k = forearmRotation(F, s, turn(D2R)) - r;
  if (Math.abs(k) < 1e-3) return pose;
  const deg = Math.max(-maxDeg, Math.min(maxDeg, goal - r));
  const out = { ...pose, joints: { ...pose.joints } };
  setHandWorld(out, F, s, turn((deg / k) * D2R));
  return out;
}

/** Dirseği omuz–bilek doğrusu etrafında döndürerek (el sabit) ön kol dönmesini goal'e yaklaştırır; dirsek en çok ELBOW_SHIFT kayar. */
function swivelToward(pose, s, goal) {
  const F = fk(pose);
  const D2R = Math.PI / 180;
  const r0 = forearmRotation(F, s);
  // Dirseğin omuz–bilek doğrusuna uzaklığı dönme açısını sınırlar (düz kolda dirsek yerinde döner).
  const sh = F.pos[`upperarm_${s}`], ax = F.pos[`hand_${s}`].clone().sub(sh).normalize();
  const off = F.pos[`forearm_${s}`].clone().sub(sh);
  const de = off.addScaledVector(ax, -off.dot(ax)).length();
  const maxPhi = Math.min(SWIVEL_MAX * D2R, de > 1e-4 ? 2 * Math.asin(Math.min(1, ELBOW_SHIFT / (2 * de))) : Infinity);
  // Dönmüş kolun ön kol dönmesi ileri kinematiksiz: üst kol ve ön kol dünyada R kadar döner, el yerinde kalır.
  const R = new THREE.Quaternion(), turned = { quat: { ...F.quat } };
  const rAt = (phi) => {
    R.setFromAxisAngle(ax, phi);
    turned.quat[`upperarm_${s}`] = R.clone().multiply(F.quat[`upperarm_${s}`]);
    turned.quat[`forearm_${s}`] = R.clone().multiply(F.quat[`forearm_${s}`]);
    return forearmRotation(turned, s);
  };
  // Kiriş yöntemi: dönme açısı → ön kol dönmesi (düz kolda ~1°/°, bükük kolda daha az).
  let best = { phi: 0, r: r0 }, phi = 0, r = r0;
  let slope = (rAt(D2R) - r0) / D2R;
  for (let i = 0; i < 6 && Math.abs(slope) > 0.05 / D2R; i++) {
    const next = Math.min(maxPhi, Math.max(-maxPhi, phi + (goal - r) / slope));
    if (Math.abs(next - phi) < 1e-5) break;
    const rn = rAt(next);
    if (Math.abs(rn - goal) < Math.abs(best.r - goal)) best = { phi: next, r: rn };
    slope = Math.abs(rn - r) > 1e-6 ? (rn - r) / (next - phi) : slope;
    phi = next; r = rn;
    if (Math.abs(rn - goal) < 0.25) break;
  }
  return best.phi ? swivel(pose, F, s, best.phi) : pose;
}

/**
 * Ön kol dönmesini anatomik aralığa (anatomy.js FOREARM_ROM: nötrden ±90°) çeker. Kalıplar ve el yerleştirme avucun yönünü
 * (bar boyunca başparmak, yere düz avuç, dambılda avuç yönü) dirseğin yerine bakmadan kurar; dönmenin tamamı el eklemine düşüyordu
 * (katalogda 34 harekette sınırın 1–21° ötesi). Sırası: (1) el ön kol ekseninde en çok TURN_FIRST döner (avuç yönü o kadar değişir;
 * bar avuçta hafif çapraz durur, preste ön kol dik kalır); (2) kol düzse (dirsek < SWIVEL_ELBOW) ya da el yere basıyorsa kalan aşım
 * omza geçer: dirsek omuz–bilek doğrusu etrafında döner (el sabit, dirsek en çok ELBOW_SHIFT kayar); (3) hâlâ kalan aşımı el kapatır.
 * Yere düz basan elde yalnız (2). Aralıktaki poza dokunmaz. Kol çözücüsünün içinde (handFitter → rigid.js) ve kablo hizalamasından
 * sonra çalışır.
 * @param {import('./pose.js').Pose} pose @param {{ L?: boolean, R?: boolean }} [fixed] eli döndürülemeyen taraflar (yere basan el)
 */
export function limitForearm(pose, fixed = {}) {
  let out = pose;
  const [lo, hi] = FOREARM_ROM;
  for (const s of ['L', 'R']) {
    const r0 = forearmRotationOf(out, s);
    // Üstte küçük pay: dinlenen kol tam bağlama duruşunda (0) durur; ölçüm gürültüsü (~1e-4°) eli oynatmasın.
    if (r0 >= lo && r0 <= hi + 0.01) continue;
    const goal = r0 > hi ? hi - ROT_MARGIN : lo + ROT_MARGIN;
    const outside = () => excessOf(forearmRotationOf(out, s)) > 0;
    if (!fixed[s]) out = turnHand(out, s, goal, TURN_FIRST);
    // Bükük kolda dirsek döndürmek hareketin biçimini bozar (preste ön kol dikliği, şınavda dirsek açısı); orada dönmeyi el taşır.
    // Yere basan elin başka yolu yoktur.
    if (outside() && (fixed[s] || elbowFlex(fk(out), s) < SWIVEL_ELBOW)) out = swivelToward(out, s, goal);
    if (!fixed[s] && outside()) out = turnHand(out, s, goal);
  }
  return out;
}

const DOWN = new THREE.Vector3(0, -1, 0);
/** Sarkan kol: üst kol ve ön kol dikeyden en çok bu kadar (derece). */
const HANG_DEG = 30;
/**
 * Kol yanda sarkıyor mu: üst kol ve ön kol dikeyden ≤ HANG_DEG, el aynı taraftaki uyluğun ≤ 30 cm yakınında ve onun yanında (uyluğun
 * çerçevesinde yana uzaklık ≥ öne uzaklık: dizlere dayanan, yerde ya da sehpada duran eller sayılmaz).
 */
export function hangsBeside(F, s) {
  const sh = F.pos[`upperarm_${s}`], el = F.pos[`forearm_${s}`], wr = F.pos[`hand_${s}`];
  const lim = HANG_DEG * (Math.PI / 180);
  if (_v.subVectors(el, sh).angleTo(DOWN) > lim || _v.subVectors(wr, el).angleTo(DOWN) > lim) return false;
  const a = F.pos[`thigh_${s}`], ab = new THREE.Vector3().subVectors(F.pos[`shin_${s}`], a);
  const t = THREE.MathUtils.clamp(_v.subVectors(wr, a).dot(ab) / ab.lengthSq(), 0, 1);
  const off = new THREE.Vector3().subVectors(wr, a.clone().addScaledVector(ab, t));
  if (off.length() > 0.3) return false;
  off.applyQuaternion(F.quat[`thigh_${s}`].clone().invert());
  return (s === 'L' ? off.x : -off.x) >= Math.abs(off.z);
}
/** Yanda sarkan kolda taşınan tek elli yükler: tutuş nötr (avuç uyluğa). */
const SIDE_LOADS = new Set(['dumbbell', 'plate', 'kettlebell']);

/** Dambıl başının (altıgen plaka) yarıçapı, kütleye göre (m; props.js çizer). */
export const dumbbellRadius = (kg = 12) => Math.min(0.1, 0.04 + 0.0058 * Math.sqrt(kg));
/**
 * Tek elle kıstırılan plaka (450 mm, 50 mm): üst kenarı avuçta (parmak kökleri hizası, bilekten `depth` aşağıda), parmaklar dış
 * yüzde düz, başparmak iç yüzde. Plakanın dış yüzü avuç içinde: merkezi avuç yönünde bilekten `in` kadar içeride.
 */
export const PINCH_PLATE = { r: 0.225, t: 0.05, in: 0.04, depth: 0.08 };
/**
 * İki elle tutulan plaka (russian twist): 10 kg demir plaka (Ø 32 cm). İki yan kenarından kavranır: tutma noktaları kenar üstünde,
 * avuçlar birbirine (plakanın merkezine) bakar. Eskiden 45 cm'lik plaka ön yüzünün ortasından tutuluyordu (denetim russian_twist #1).
 */
export const RIM_PLATE = { r: 0.16, t: 0.035 };
/** Kıstırırken parmaklar neredeyse düz (plakanın yüzünde), bilek düz. */
const PINCH_CURL = -10;
/**
 * Tek elle kıstırılan plaka yerçekimiyle dikey sarkar: yüzü avuca paralel ama dikey (normali avuç yönünün yatay bileşeni), merkezi
 * kenarın tutulduğu noktanın tam altında. Eskiden plaka elin dönüşünü olduğu gibi alıyordu: bilek açılması ve kol açısıyla 55° yatık,
 * merkezi parmak yönünde 17 cm dışarıdaydı (denetim plate_pinch #1, #2).
 * @param {THREE.Vector3} hand bilek (el eklemi) dünya konumu @param {THREE.Quaternion} hq elin dünya dönüşü
 * @param {THREE.Vector3} pos çıktı: plaka merkezi @param {THREE.Quaternion} q çıktı: plaka dönüşü (yerel z = normal)
 */
export function pinchedPlate(hand, hq, pos, q) {
  const n = new THREE.Vector3().copy(Z).applyQuaternion(hq).setY(0);
  if (n.lengthSq() < 1e-6) n.set(1, 0, 0).applyQuaternion(hq).setY(0).cross(Y);
  n.normalize();
  const rim = new THREE.Vector3(0, -1, 0).applyQuaternion(hq).multiplyScalar(PINCH_PLATE.depth).add(hand).addScaledVector(n, PINCH_PLATE.in);
  pos.copy(rim).setY(rim.y - PINCH_PLATE.r);
  q.setFromRotationMatrix(_m.makeBasis(new THREE.Vector3().crossVectors(Y, n), Y, n));
  return pos;
}

/**
 * Yük ile uyluk yüzeyi arasındaki boşluk (m): gerçekte kol dikey sarkar, yük uyluğa neredeyse değer. Kesit modeli gerçek kas
 * yüzeyinden ±1,5 cm şaşar (kalça gerideyken kaba et); 2,5 cm hedef gerçekte 0,9–3,1 cm verir (tests/side-load.test.js).
 */
const THIGH_CLEAR = 0.025;
/**
 * Bacağın kesiti, kemik çizgisi çevresinde elips (m; modelin kas yüzeyinden, bağlama duruşu). side: yana yarı genişlik, kalça–diz
 * çizgisinin üst yarısında ~9 cm (iliotibial bant), dize doğru 5,6 cm'ye iner; kalça ekleminin üstünde (büyük trokanter) 8,5 cm;
 * kaval 6 cm. depth: öne-arkaya yarı kalınlık; front: kesitin merkezi kemik çizgisinin bu kadar önünde.
 */
function legSection(seg, t) {
  if (seg === 'shin') return { side: 0.06, depth: 0.06, front: 0 };
  const side = t < 0 ? 0.085 : t < 0.5 ? 0.09 : 0.09 - (0.09 - 0.056) * ((t - 0.5) / 0.5);
  return { side, depth: 0.1, front: 0.01 };
}
/** Yükün uyluğa bakan yüzünden örnek noktalar (dünya). */
function loadInner(F, s, spec, out = []) {
  const sg = s === 'L' ? 1 : -1;
  const medial = new THREE.Vector3(-sg, 0, 0).applyQuaternion(F.quat.pelvis);
  if (spec.type === 'plate') {
    const c = new THREE.Vector3(), q = new THREE.Quaternion();
    pinchedPlate(F.pos[`hand_${s}`], F.quat[`hand_${s}`], c, q);
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(q), u = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    if (n.dot(medial) < 0) n.negate();
    const r = PINCH_PLATE.r * 0.9;
    for (const [a, b] of [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0], [0.6, 0.6], [-0.6, 0.6], [0.6, -0.6], [-0.6, -0.6]]) {
      out.push(c.clone().addScaledVector(n, PINCH_PLATE.t / 2).addScaledVector(u, a * r).addScaledVector(Y, b * r));
    }
    return out;
  }
  const g = gripPoint(F, s, new THREE.Vector3());
  if (spec.type === 'kettlebell') { out.push(g.addScaledVector(Y, -0.19).addScaledVector(medial, 0.1)); return out; }
  const ax = thumbAxis(F, s, new THREE.Vector3()).normalize();
  const m = medial.clone().addScaledVector(ax, -medial.dot(ax)).normalize();
  const R = dumbbellRadius(spec.kg);
  // Bir ucundan yüklü dambılda (spec.end) yalnız başparmak tarafındaki baş (sağ elde başparmak -x).
  const thumb = s === 'L' ? 1 : -1;
  for (const a of [-0.15, -0.115, -0.08, 0.08, 0.115, 0.15]) if (!spec.end || Math.sign(a) === thumb) out.push(g.clone().addScaledVector(ax, a).addScaledVector(m, R));
  return out;
}
/**
 * Yük noktalarının (dünya) aynı taraftaki bacak yüzeyine yanal boşluğu (m; eksi: bacağın içinde), leğen çerçevesinde. Bacak, kemik
 * çizgisi çevresinde legSection elipsi: nokta kesitin önünde ya da arkasındaysa o parça onu sınırlamaz.
 */
function legGap(F, s, pts) {
  const sg = s === 'L' ? 1 : -1;
  const inv = F.quat.pelvis.clone().invert(), o = F.pos.pelvis;
  const loc = (v) => v.clone().sub(o).applyQuaternion(inv);
  const segs = [['thigh', loc(F.pos[`thigh_${s}`]), loc(F.pos[`shin_${s}`])], ['shin', loc(F.pos[`shin_${s}`]), loc(F.pos[`foot_${s}`])]];
  let gap = Infinity;
  for (const w of pts) {
    const p = loc(w);
    for (const [seg, a, b] of segs) {
      const dy = b.y - a.y, dz = b.z - a.z, L2 = dy * dy + dz * dz;
      if (L2 < 1e-9) continue;
      // Parçanın boyunun dışındaki noktalar (kaval için dizin üstü, uyluk için trokanterin üstü) o parçaya bakmaz.
      const t = ((p.y - a.y) * dy + (p.z - a.z) * dz) / L2;
      if (t < (seg === 'thigh' ? -0.25 : 0) || t > 1) continue;
      // Kesitte öne doğru uzaklık: parçaya dik, sagital düzlemde (dikey parçada +z, öne kalkmış parçada +y).
      const L = Math.sqrt(L2), c = legSection(seg, t);
      const fwd = ((p.y - a.y - dy * t) * dz - (p.z - a.z - dz * t) * dy) / L - c.front;
      if (Math.abs(fwd) >= c.depth) continue;
      gap = Math.min(gap, sg * (p.x - (a.x + (b.x - a.x) * t)) - c.side * Math.sqrt(1 - (fwd / c.depth) ** 2));
    }
  }
  return gap;
}
/**
 * El belde: avuç içe (leğen kemiğinin üstüne), parmaklar ön kolun yönünde ama belin yüzeyine yatık (ön kolun içe bileşeni atılır:
 * bilek geriye açılır, yana sapmaz), hafif bükük. Eskiden yalnız avucun yönü ön kol ekseni çevresinde çevriliyordu: parmaklar içe-aşağı,
 * kasığa doğru bakıyor, uçları leğenin içine giriyordu.
 */
function handOnHip(pose, s) {
  const F = fk(pose), sg = s === 'L' ? 1 : -1;
  const n = new THREE.Vector3(-sg, 0, 0).applyQuaternion(F.quat.pelvis);
  const f = F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]).normalize();
  f.addScaledVector(n, -f.dot(n)).normalize();
  const z = n.addScaledVector(f, -n.dot(f)).normalize(), y = f.clone().negate(), x = new THREE.Vector3().crossVectors(y, z);
  setHandWorld(pose, F, s, new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(x, y, z)));
  pose.joints[`fingers_${s}`] = [-15, 0, 0];
}
/** Beldeki elin zarfa gömülmesi hedefi (m): avuç deriye değer (zarf en dış köşeyi aldığından ~0,5 cm fazla ölçer). */
const WAIST_TOUCH = 0.005;
/**
 * Eller belde: kol omuzda yana açılıp kapanır (abductArm), el ve parmakların kabuğu leğen / bel / göğüs zarfına (zarf.js) yalnız
 * değecek kadar girer. Eskiden kalıbın sabit avuç hedefi bele göre yazılmıştı, parmaklar leğenin 7–11 cm içindeydi (yan plank,
 * lateral hip lift, copenhagen, lastikle yan yürüyüş; çarpışma taraması 2026-12-18). Kural testi body-clearance.test.js.
 * @param {import('./pose.js').Pose} pose @param {'L'|'R'} s
 */
function restOnWaist(pose, s) {
  const D2R = Math.PI / 180, hand = `hand_${s}`;
  // Kol yana açılır: gömülme açıyla azalır, ±30° içinde ikiye bölme (el bele değmiyorsa içe kapanır).
  const touch = (p) => {
    const depth = (phi) => { const F = fk(abductArm(p, s, phi)); return zarfDeepest(F, handPoints(F, s), WAIST); };
    let lo = -30 * D2R, hi = 30 * D2R;
    if (depth(hi) > WAIST_TOUCH || depth(lo) < WAIST_TOUCH) return null;
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (depth(m) > WAIST_TOUCH) lo = m; else hi = m; }
    return abductArm(p, s, hi);
  };
  // Bilek geriye açılarak avuç da bele yaslanır: parmaklar ve avuç birlikte değecek açı (avucun zarfa en yakın kaldığı).
  let best = null;
  for (const ext of [0, 10, 20, 30]) {
    const t = touch({ ...pose, joints: { ...pose.joints, [hand]: euler(quat(pose.joints[hand] ?? [0, 0, 0]).multiply(quat([ext, 0, 0]))) } });
    if (!t) continue;
    const F = fk(t), palm = zarfDeepest(F, hullPoints(F, hand, HAND_HULL), WAIST);
    if (!best || palm > best.palm + 0.002) best = { pose: t, palm };
  }
  return best ? best.pose : pose;
}
/** Beldeki elin değebileceği zarflar: gövde ve uyluklar (kalça bükülünce parmaklar uyluğun önüne iner). */
const WAIST = ['pelvis', 'spine', 'chest', 'thigh_L', 'thigh_R'];
/** Kolu omuzda, leğenin ön ekseni çevresinde φ (radyan; + yana açar) döndürür; dirsek ve el açıları değişmez. */
function abductArm(pose, s, phi) {
  const F = fk(pose);
  const ax = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.pelvis);
  const up = new THREE.Quaternion().setFromAxisAngle(ax, (s === 'L' ? 1 : -1) * phi).multiply(F.quat[`upperarm_${s}`]);
  return { ...pose, joints: { ...pose.joints, [`upperarm_${s}`]: euler(F.quat[`clavicle_${s}`].clone().invert().multiply(up)) } };
}
/**
 * Yanda sarkan kolda tek elli yük uyluğun hemen yanında: kol omuzda yana açılıp kapanır (hareket boyunca aynı açı), yükün iç yüzü
 * anahtarlarda en yakın anında bacak yüzeyinden THIGH_CLEAR uzakta kalır. Eskiden kol kalıbın sabit 'yanda' yönünde (omuzdan ~15°
 * açık) sarkıyordu: dambıl uyluktan 5–12 cm, plaka 13 cm dışta duruyordu (denetim dumbbell_shrug #1, suitcase_carry #1).
 * @returns {Record<'L'|'R', number>} kol açısı düzeltmesi (radyan); yanda sarkan yük yoksa boş
 */
function thighHug(poses, holds, hanging) {
  const out = {};
  for (const s of ['L', 'R']) {
    const p = holds[s];
    if (!p || p.attach !== `hand_${s}` || !SIDE_LOADS.has(p.type) || !hanging[s]) continue;
    const sg = s === 'L' ? 1 : -1;
    const sets = poses.map((pose) => { const F = fk(pose); return { F, pts: loadInner(F, s, p) }; });
    const gapAt = (phi) => {
      let g = Infinity;
      for (const { F, pts } of sets) {
        const S = F.pos[`upperarm_${s}`];
        const R = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.pelvis), sg * phi);
        g = Math.min(g, legGap(F, s, pts.map((w) => w.clone().sub(S).applyQuaternion(R).add(S))));
      }
      return g;
    };
    if (!Number.isFinite(gapAt(0))) continue;
    // Boşluk φ ile artar: ikiye bölme, ±20°.
    let lo = -20 * (Math.PI / 180), hi = 20 * (Math.PI / 180);
    if (gapAt(lo) >= THIGH_CLEAR) { out[s] = lo; continue; }
    if (gapAt(hi) <= THIGH_CLEAR) { out[s] = hi; continue; }
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (gapAt(mid) < THIGH_CLEAR) lo = mid; else hi = mid; }
    out[s] = (lo + hi) / 2;
  }
  return out;
}

/** Kol göğüste çapraz: el orta hattın öbür yanında (ya da üstünde), göğüs ekleminin önünde ve ona 35 cm'den yakın. */
function crossedOnChest(F, s) {
  const l = _v.subVectors(F.pos[`hand_${s}`], F.pos.chest).applyQuaternion(_q.copy(F.quat.chest).invert());
  return (s === 'L' ? l.x : -l.x) < 0.02 && l.z > 0 && l.length() < 0.35;
}
/** Avuç gövdenin orta hattına (leğen çerçevesinde içe) döner: sarkan kolda avuç uyluğa bakar (ön kol nötr). */
function palmToThigh(pose, s) {
  const medial = new THREE.Vector3(s === 'L' ? -1 : 1, 0, 0).applyQuaternion(fk(pose).quat.pelvis);
  orientPalm(pose, s, medial.toArray(), 'world');
}

/** Tek elde sap (dambıl, kablo sapı): elin kendi duruşu korunur, bilek hafif açılır, parmaklar sarılır. */
function gripOwn(pose, side, curl = GRIP_CURL, ext = GRIP_EXTENSION) {
  pose.joints[`hand_${side}`] = euler(quat(pose.joints[`hand_${side}`]).multiply(quat([ext, 0, 0])));
  pose.joints[`fingers_${side}`] = [curl, 0, 0];
}

/**
 * Hareketin tek bir pozuna el duruşlarını ekleyen işlev (anahtarlar ve ara pozlar için aynı).
 * Alet tanımlarını da düzenler (bar varken kablo barın ortasına bağlanır).
 * @param {import('./patterns.js').Motion} motion
 * @param {string} id
 * @returns {(k: import('./pose.js').Pose) => import('./pose.js').Pose}
 */
export function handFitter(motion, id) {
  const props = motion.props;
  const under = UNDERHAND.has(id);
  // Tek kablo sapı iki elde (woodchopper, pallof): bar gibi, başparmak eksenleri sap boyunca.
  const bar = props.find((p) => p.attach === 'hands' && (BARS.has(p.type) || (p.type === 'cable' && p.grip === 'single')));
  const holds = { L: null, R: null };
  // Makine kolunun sapı: pec deckte dikey (nötr tutuş, başparmak yukarı), preslerde yatay (yan eksen).
  const machine = props.find((p) => p.type === 'machine');
  const thumb = LEVER_THUMB[machine?.kind];
  // Elleri boşta kalan makinelerde avuçlar yan tutamakları kavrar.
  if (machine?.sideHandles) holds.L = holds.R = machine;
  // Bar sırtta: iki el bara üstten oturur.
  const backBar = props.find((p) => p.type === 'barbell' && p.attach === 'back');
  if (backBar) holds.L = holds.R = backBar;
  for (const p of props) {
    if (p.attach === 'hands' || p.attach === 'dip') holds.L = holds.R = holds.L ?? p;
    else if (p.attach === 'hand_L' || p.attach === 'hand_R') holds[p.attach.slice(-1)] ??= p;
  }
  // Bar varken kablo barın ortasına bağlanır; kablonun kendi sapı yok.
  if (bar && bar.type !== 'cable') for (const p of props) if (p.type === 'cable' && p.attach === 'hands') { p.grips = false; p.toBar = true; }
  const rope = props.find((p) => p.type === 'cable' && p.attach === 'hands' && p.grip === 'rope');
  // Kolu her anahtarda yanda sarkan eller: boşsa ya da tek elli yük taşıyorsa (kalıp avuç yönü vermediyse) avuç uyluğa döner.
  // Bağlama duruşu anatomik duruştur (avuç öne, tam supinasyon); gevşek sarkan kolda ön kol nötrdedir. Eskiden boştaki el bağlama
  // duruşunda kalıyor, tek kollu hareketlerde dinlenen kol ve lunge / tibialis raise / shrug'da kollar avuç öne sarkıyordu.
  // Tek elli yükte yalnız ön kolun sarkması yeter (kol gövdenin altında / önünde de sarkabilir: tek bacak RDL, side bend, dambıl
  // row'lar); eskiden yükte de kolun uyluğun yanında olması aranıyordu, bunlarda avuç öne / geriye kalıyordu (78–86°).
  // Kollar göğüste çaprazken (kalıbın elleri boş, el orta hattın öbür yanında, göğsün önünde) avuçlar göğse yaslanır.
  const hangF = motion.keys.map((k) => fk(k));
  const forearmHangs = (F, s) => _v.subVectors(F.pos[`hand_${s}`], F.pos[`forearm_${s}`]).angleTo(DOWN) <= HANG_DEG * (Math.PI / 180);
  const restPalm = {}, onChest = {};
  for (const s of ['L', 'R']) {
    const p = holds[s];
    const h = motion.hands && (motion.hands.L || motion.hands.R ? motion.hands[s] : motion.hands);
    const carried = p && p.attach === `hand_${s}` && SIDE_LOADS.has(p.type) && !motion.palmDir && !motion.thumbUp;
    restPalm[s] = !h && !motion.plantHands && (p ? carried && hangF.every((F) => forearmHangs(F, s)) : hangF.every((F) => hangsBeside(F, s)));
    onChest[s] = !h && !p && !motion.plantHands && hangF.every((F) => crossedOnChest(F, s));
  }
  const hanging = { L: hangF.every((F) => hangsBeside(F, 'L')), R: hangF.every((F) => hangsBeside(F, 'R')) };
  const fitPose = (k, ki = 0) => {
    const pose = { ...k, joints: { ...k.joints } };
    // Yan yana iki avuç kısa sapta (tek kablo sapı, kettlebell kulpu: el aralığı ~9 cm, rigid.js): sap yönü bileklerin doğrusundan.
    if (bar) gripBar(pose, under, bar.type === 'cable' || bar.type === 'kettlebell');
    const dip = holds.L?.attach === 'dip';
    if (dip) gripDip(pose);
    for (const s of ['L', 'R']) {
      const p = holds[s];
      if ((bar && p === bar) || dip) continue;
      if (p === backBar) { onBackBar(pose, s); continue; }
      if (p) {
        const cup = (p.type === 'dumbbell' || p.type === 'plate') && p.attach === 'hands';
        const rim = p.type === 'plate' && p.attach === 'hands';
        // motion.wristExtension: kalıp bileği düz isterse (yana / öne kaldırma: avuç tam yere baksın) tutuş açılmasının yerine geçer.
        // Tek elde plaka kıstırılır: parmaklar düz, bilek düz (PINCH_PLATE).
        const pinch = p.type === 'plate' && p.attach === `hand_${s}`;
        // El sıkacağında parmak bükülmesi kalıbın (sap parmaklarla kapanır): üstüne yazılmaz.
        const own = p.type === 'gripper' ? pose.joints[`fingers_${s}`]?.[0] ?? GRIP_CURL : null;
        gripOwn(pose, s, own ?? (cup ? CUP_CURL : pinch ? PINCH_CURL : GRIP_CURL), pinch ? 0 : motion.wristExtension ?? GRIP_EXTENSION);
        // Dambıl presleri: avuç yönü kalıbın tanımına göre (pronasyon: öne / ayaklara; Arnold'da dönerek).
        // Tek elli kablo sapı da (yana kaldırma) aynı tanımı izler; sap sonra kabloya dik çevrilir (cableAligner).
        if (motion.palmDir && (p.type === 'dumbbell' || (p.type === 'cable' && p.attach !== 'hands'))) orientPalm(pose, s, motion.palmDir[ki % motion.palmDir.length]);
        if (thumb && p.type === 'machine') alignThumb(pose, s, thumb[s === 'L' ? 0 : 1]);
        // Plaka kenarından: avuçlar birbirine bakar (göğüs çerçevesinde içe).
        if (rim) orientPalm(pose, s, [-1, 0, 0]);
        // motion.thumbUp (rotator manşet): tutuş nötr, başparmak hep yukarı; ön kol dönmesi hareket boyunca sabit kalır.
        if (motion.thumbUp && p.attach !== 'hands') alignThumb(pose, s, s === 'L' ? Y : NEG_Y);

      }
    }
    for (const s of ['L', 'R']) if (restPalm[s]) palmToThigh(pose, s);
    for (const s of ['L', 'R']) if (onChest[s]) orientPalm(pose, s, [0, 0, -1]);
    // Halat yumruğun başparmak tarafından düğüme çıkar.
    if (rope) Object.assign(pose.joints, ropeHold(pose, rope.anchor).joints);
    // motion.hands: boştaki ellerin duruşu (kalıbın form tanımı). shape: 'fist' (yumruk) | 'on_hips' (avuç belde);
    // palm: avuç içinin göğüs çerçevesindeki yönü (x: sol elde dışa +, sağda aynalanır).
    // Yan yana farklı eller için { L: {...}, R: {...} }; frame: 'world' → palm dünya yönü (aynalanmaz).
    if (motion.hands) for (const s of ['L', 'R']) {
      const h = motion.hands.L || motion.hands.R ? motion.hands[s] : motion.hands;
      if (holds[s] || !h) continue;
      const { shape, palm, frame } = h;
      if (palm) orientPalm(pose, s, palm, frame);
      if (shape === 'fist') pose.joints[`fingers_${s}`] = [FIST_CURL, 0, 0];
      else if (shape === 'on_hips') { handOnHip(pose, s); Object.assign(pose.joints, restOnWaist(pose, s).joints); }
      else if (shape === 'flat') {
        // Yere düz basan avuç (flatten gibi): parmaklar avuç düzleminde, başparmak tarafı FLAT_ROLL yukarı (eskiden parmaklar gevşek
        // bükük kalıyordu: yan plankta parmak uçları matın 2–3 cm içindeydi).
        const Fh = fk(pose);
        setHandWorld(pose, Fh, s, Fh.quat[`hand_${s}`].clone().multiply(quat([0, s === 'L' ? FLAT_ROLL : -FLAT_ROLL, 0])));
        pose.joints[`fingers_${s}`] = [FLAT_FINGERS, 0, 0];
      }
    }
    // motion.wristStraight: bilek yana sapmaz (true: iki el, ya da ['R'] gibi taraflar; el sıkacağı, parmak lastiği).
    const straight = motion.wristStraight === true ? ['L', 'R'] : motion.wristStraight ?? [];
    for (const s of straight) straightWrist(pose, s);
    const F = fk(pose);
    // Yalnızca yere basan el: bilek yere yakın (HAND_FLOOR) ve ön kol aşağı iniyor (başın yanında yatan eller değil).
    const down = (s) => F.pos[`hand_${s}`].y - F.pos[`forearm_${s}`].y < -0.5 * F.pos[`hand_${s}`].distanceTo(F.pos[`forearm_${s}`]);
    // motion.plantHands (şınav): eller her pozda yerde; koşul aranmaz (kol çözücüsü ara pozlarda süreksiz el duruşuyla takılıyordu).
    // motion.handTurnIn: yere basan avucun parmakları içe dönük (derece; dar şınavda ön kol aşırı pronasyona girmesin).
    // motion.handRoll: yere basan avucun en çok yatıklığı (derece, varsayılan FLAT_ROLL; şınavda 0, bkz. push.js).
    const flat = {};
    for (const s of ['L', 'R']) if (!holds[s] && (motion.plantHands || (F.pos[`hand_${s}`].y < HAND_FLOOR && down(s)))) { flatten(pose, F, s, motion.handTurnIn ?? 0, motion.handRoll ?? FLAT_ROLL); flat[s] = true; }
    // Ön kol dönmesi anatomik aralıkta: dönmenin bir kısmı omza geçer (yere düz basan el yerinde kalır).
    return limitForearm(pose, flat);
  };
  // Yanda sarkan kolda tek elli yük uyluğun yanında: kol omuzda bütün olarak döner (ön kol dönmesi değişmez).
  const hug = thighHug(motion.keys.map((k, i) => fitPose(k, i)), holds, hanging);
  if (!Object.keys(hug).length) return fitPose;
  return (k, ki = 0) => {
    let pose = fitPose(k, ki);
    for (const s of ['L', 'R']) if (hug[s]) pose = abductArm(pose, s, hug[s]);
    return pose;
  };
}

/**
 * Bir hareketin anahtar pozlarına el duruşlarını ekler (pozlar kopyalanır).
 * @param {import('./patterns.js').Motion} motion
 * @param {string} id
 */
export function fitHands(motion, id) {
  const fit = handFitter(motion, id);
  return { ...motion, keys: motion.keys.map((k, i) => fit(k, i)) };
}
