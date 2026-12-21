// Anatomik ölçü: bir pozdaki eklem açılarını klinik terimlerle (fleksiyon, abdüksiyon, rotasyon) okur ve
// normal hareket genişliği (ROM) tablosuyla karşılaştırır. Test ve denetim betikleri kullanır; sahneye girmez.
//
// Kaynak değerler: AAOS (American Academy of Orthopaedic Surgeons) eklem hareket genişliği çizelgesi ve
// AMA Guides to the Evaluation of Permanent Impairment; Norkin & White, "Measurement of Joint Motion".
// Her sınır = klinik normal + payı. Yük altında derin çömelme, barfiks gibi hareketler normalin biraz
// üstüne çıkar (ör. derin çömelmede ayak bileği dorsifleksiyonu ~40°); pay bu yüzden var, her birinin yanında yazılı.
import * as THREE from 'three';
import { fk, PARENT } from './fk.js';
import { forearmSplit } from '../twist-bones.js';

const R2D = 180 / Math.PI;
const _q = new THREE.Quaternion();
const _s = new THREE.Quaternion();
const _v = new THREE.Vector3();

/** Eklemin ebeveynine göre yerel dönüşü. */
function rel(F, j) {
  const p = PARENT[j];
  return p ? F.quat[p].clone().invert().multiply(F.quat[j]) : F.quat[j].clone();
}

/** q'nun kemik ekseni (yerel y) etrafındaki dönme bileşeni (derece, -180..180): swing-twist ayrışımı. */
export function twistDeg(q, up = false) {
  const ref = new THREE.Vector3(0, up ? 1 : -1, 0);
  const d = ref.clone().applyQuaternion(q);
  _s.setFromUnitVectors(ref, d); // swing: kemik ekseninin en kısa yoldan götürüldüğü dönüş
  _q.copy(_s).invert().multiply(q); // geri kalan = kemiğin kendi ekseninde dönme
  let a = 2 * Math.atan2(_q.y, _q.w) * R2D;
  if (a > 180) a -= 360;
  if (a < -180) a += 360;
  return a;
}
const dirOf = (q, v) => new THREE.Vector3(...v).applyQuaternion(q);
const atan = (y, x) => Math.atan2(y, x) * R2D;

/**
 * Pozun klinik eklem açıları. İşaretler: fleksiyon + (öne/yukarı kıvrılma), ekstansiyon -;
 * abdüksiyon + (vücuttan uzaklaşma); dış rotasyon +; lateral eğilme + = o tarafa (sol +).
 * @returns {Record<string, number>}
 */
export function measure(pose) {
  const F = fk(pose);
  const out = {};
  for (const s of ['L', 'R']) {
    const sg = s === 'L' ? 1 : -1;
    // Kalça: uyluk, leğene göre.
    {
      const q = rel(F, `thigh_${s}`), d = dirOf(q, [0, -1, 0]);
      out[`hip_flex_${s}`] = atan(d.z, -d.y);
      out[`hip_abd_${s}`] = Math.asin(THREE.MathUtils.clamp(sg * d.x, -1, 1)) * R2D;
      // Uyluk 100°'den fazla kalkınca swing-twist ayrışımı belirsizleşir (kemik ekseni baş aşağı bakar): dönmeyi ölçme.
      out[`hip_rot_${s}`] = out[`hip_flex_${s}`] > 100 ? 0 : twistDeg(q) * sg;
    }
    // Diz: kaval, uyluğa göre (fleksiyon: kaval geriye = +).
    {
      const q = rel(F, `shin_${s}`), d = dirOf(q, [0, -1, 0]);
      out[`knee_flex_${s}`] = -atan(d.z, -d.y);
      out[`knee_var_${s}`] = Math.asin(THREE.MathUtils.clamp(d.x, -1, 1)) * R2D;
      out[`knee_rot_${s}`] = twistDeg(q) * sg;
    }
    // Ayak bileği: ayak, kavale göre. Ayak ucu yukarı = dorsifleksiyon +.
    {
      const q = rel(F, `foot_${s}`), f = dirOf(q, [0, 0, 1]), u = dirOf(q, [0, 1, 0]);
      out[`ankle_dorsi_${s}`] = atan(f.y, f.z);
      out[`ankle_inv_${s}`] = Math.asin(THREE.MathUtils.clamp(sg * u.x, -1, 1)) * R2D; // + = inversiyon (taban içe döner, ayak sırtı dışa bakar)
      out[`ankle_yaw_${s}`] = atan(f.x * sg, f.z); // ayak ucu dışa = +
    }
    // Omuz: kol, göğse göre (köprücük dahil).
    {
      const q = rel(F, `clavicle_${s}`).multiply(rel(F, `upperarm_${s}`)), d = dirOf(q, [0, -1, 0]);
      out[`sh_elev_${s}`] = Math.acos(THREE.MathUtils.clamp(-d.y, -1, 1)) * R2D;
      // Yükselme düzlemi: 0° = yana (koronal), 90° = öne (sagital), <0 = gövdenin arkasına.
      // Kolun koronal düzlemin gerisine kaçış açısı: kol yanda geriye = ekstansiyon (≤60), yatayda geriye = yatay abdüksiyon (≤45).
      out[`sh_behind_${s}`] = Math.asin(THREE.MathUtils.clamp(-d.z, -1, 1)) * R2D;
      // Kol dikeye yakın havadayken (>130°) swing-twist belirsiz: iç/dış rotasyonu ölçme.
      out[`sh_rot_${s}`] = out[`sh_elev_${s}`] > 130 ? 0 : twistDeg(q) * sg;
      out[`clav_${s}`] = rel(F, `clavicle_${s}`).angleTo(new THREE.Quaternion()) * R2D;
    }
    // Dirsek: ön kol, üst kola göre.
    {
      const q = rel(F, `forearm_${s}`), d = dirOf(q, [0, -1, 0]);
      out[`elbow_flex_${s}`] = atan(d.z, -d.y);
      out[`elbow_var_${s}`] = Math.asin(THREE.MathUtils.clamp(d.x, -1, 1)) * R2D;
      out[`forearm_rot_${s}`] = twistDeg(q) * sg;
    }
    // Bilek: el, ön kola göre. Avuç içi yönüne bükülme = fleksiyon +; baş parmak tarafı = radyal. Anatomik ayrışım (twist-bones.js
    // forearmSplit): elin ön kol eksenindeki dönmesi ön kolundur (radius ulnanın üstünden geçer), bilek yalnız sapar ve bükülür.
    {
      const w = forearmSplit(s, rel(F, `hand_${s}`));
      out[`wrist_flex_${s}`] = -w.flex * R2D;
      out[`wrist_dev_${s}`] = w.dev * sg * R2D; // + = radyal (başparmak tarafı; sol elde +x, sağ elde -x)
      // Model ön kolda ayrı bir pronasyon eklemi taşımaz: ön kol (menteşe, ~0) + elin ön kol dönmesi toplam pronasyon/supinasyondur (supinasyon +).
      out[`forearm_rot_${s}`] += w.twist * sg * R2D;
      if (out[`forearm_rot_${s}`] > 100) out[`forearm_rot_${s}`] -= 360; // tam pronasyon ±180 sarar: -180 tarafında tut
    }
  }
  // Gövde: göğüs, leğene göre (bel + sırt birlikte). Yerel y ekseni yukarı.
  {
    const q = rel(F, 'spine').multiply(rel(F, 'chest')), u = dirOf(q, [0, 1, 0]);
    out.trunk_flex = atan(u.z, u.y);
    out.trunk_lat = atan(u.x, u.y);
    out.trunk_rot = twistDeg(q, true);
  }
  // Boyun + baş: başın göğse göre dönüşü.
  {
    const q = rel(F, 'neck').multiply(rel(F, 'head')), u = dirOf(q, [0, 1, 0]);
    out.neck_flex = atan(u.z, u.y);
    out.neck_lat = atan(u.x, u.y);
    out.neck_rot = twistDeg(q, true);
  }
  return out;
}

/** Yalnız bilek radyal/ulnar sapması (derece, + = radyal) — kol çözücüsü (rigid.js) bunu sıfıra çeker. */
export function wristDeviation(F, s) {
  const q = F.quat[`forearm_${s}`].clone().invert().multiply(F.quat[`hand_${s}`]);
  return forearmSplit(s, q).dev * (s === 'L' ? 1 : -1) * R2D;
}

/**
 * Toplam ön kol dönmesi (pronasyon/supinasyon; supinasyon +): bağlama duruşu (anatomik duruş, avuç öne) tam supinasyon 0°, nötr
 * (başparmak öne) -90°, tam pronasyon -180°. Ön kol kemiğinin üst kola göre eksen dönmesi (menteşe: ~0) + elin ön kol ekseninde
 * dönmesi (twist-bones.js forearmSplit; bilek bükülmesi ve sapması sayılmaz).
 * @param {THREE.Quaternion} [handWorld] elin dünya dönüşü yerine bu (aday el duruşunu denemek için)
 */
export function forearmRotation(F, s, handWorld = F.quat[`hand_${s}`]) {
  const sg = s === 'L' ? 1 : -1;
  const qf = F.quat[`upperarm_${s}`].clone().invert().multiply(F.quat[`forearm_${s}`]);
  const qh = F.quat[`forearm_${s}`].clone().invert().multiply(handWorld);
  let r = (twistDeg(qf) + forearmSplit(s, qh).twist * R2D) * sg;
  if (r > 100) r -= 360;
  return r;
}

/** forearmRotation'ın pozun eklem değerlerinden hesabı (ileri kinematik gerekmez; ön kolun ebeveyni üst kol, elin ön kol). */
export function forearmRotationOf(pose, s) {
  const sg = s === 'L' ? 1 : -1;
  let r = (twistDeg(quat(pose.joints[`forearm_${s}`])) + forearmSplit(s, quat(pose.joints[`hand_${s}`])).twist * R2D) * sg;
  if (r > 100) r -= 360;
  return r;
}

/**
 * Klinik sınırlar [alt, üst] (derece). Yorum: normal değer → payla alınan sınır.
 * Fleksiyon/abdüksiyon/rotasyon adları measure() ile aynı.
 */
export const ROM = {
  // Kalça (AAOS): fleksiyon 120, ekstansiyon 20–30, abdüksiyon 45, adduksiyon 30, iç/dış rotasyon 45 → pay 10.
  hip_flex: [-35, 130],
  hip_abd: [-35, 55],
  hip_rot: [-55, 55],
  // Diz: fleksiyon 135 (pasif derin çömelmede ~150), hiperekstansiyon ≤5; varus/valgus 0; rotasyon ≤40 (bükükken).
  knee_flex: [-5, 155],
  knee_var: [-8, 8],
  knee_rot: [-45, 45],
  // Ayak bileği: dorsifleksiyon 20 (derin çömelmede işlevsel ~40), plantar fleksiyon 50, inversiyon 35, eversiyon 15–20.
  ankle_dorsi: [-55, 45],
  ankle_inv: [-25, 40],
  ankle_yaw: [-40, 40], // ayak yaw'ı kalça dış rotasyonundan gelir; ayak bileği kendi dönmez, burası toplam sapma.
  // Omuz (AAOS): fleksiyon 180, abdüksiyon 180, ekstansiyon 60, iç rotasyon 70, dış rotasyon 90.
  sh_elev: [0, 185],
  sh_behind: [-181, 65], // ekstansiyon 60 / yatay abdüksiyon 45 + pay
  // Dış rotasyon normal 90°; bar sırtta (rack) ya da baş üstü hareketlerde kürek kemiği ve torakal ekstansiyonun yardımıyla 105–125°'ye çıkar → üst sınır 125.
  sh_rot: [-100, 125],
  clav: [0, 45], // köprücük: elevasyon ~40 + protraksiyon ~25 bileşik
  // Dirsek: fleksiyon 0–150, hiperekstansiyon ≤5; varus/valgus (taşıma açısı) ≤10.
  elbow_flex: [-5, 155], // aktif 150, pasif/yumuşak doku sıkışmasıyla ~160; +5 pay
  elbow_var: [-12, 12],
  // Ön kol dönmesi: nötrden (başparmak öne) pronasyon 80 / supinasyon 80 (AAOS; Norkin & White), 76 / 82 (Boone & Azen 1979) → her
  // yöne 90 (pay 10). Bağlama duruşu anatomik duruş = tam supinasyon (0), nötr -90, tam pronasyon -180. Eskiden [-205, 20]: el ön kola
  // göre 115° pronasyona, anatomik duruşun 20° ötesine dönebiliyordu (2026-12-18 bilek dönmesi). Üstte +1: dinlenen kol tam bağlama
  // duruşunda (0) durur, ölçüm 1e-4° gürültüyle sınırı aşmasın; el yerleştirme FOREARM_ROM'a çeker.
  forearm_rot: [-180, 1],
  // Bilek: fleksiyon 80, ekstansiyon 70, radyal deviasyon 20, ulnar deviasyon 30; bilek kendi ekseninde dönmez.
  wrist_flex: [-95, 85], // ekstansiyon 70 (şınav/plank gibi yüklü kapalı zincirde el yere düz basarken 90'a çıkar)
  // radyal 20 / ulnar 30; bar tutarken (kavrama) ulnar tarafta +10° pay.
  wrist_dev: [-40, 30],
  // Gövde (torakolomber): fleksiyon 80, ekstansiyon 20–30, yana eğilme 35, rotasyon 45.
  trunk_flex: [-35, 90],
  trunk_lat: [-45, 45],
  trunk_rot: [-55, 55],
  // Boyun (servikal, baş dahil): fleksiyon 45–50, ekstansiyon 60–70, yana eğilme 40–45, rotasyon 70–80.
  neck_flex: [-80, 65],
  neck_lat: [-50, 50],
  neck_rot: [-90, 90],
};

/** Ön kol dönmesinin kaynaktaki aralığı (derece, forearmRotation ölçeği): nötrden (-90) her yöne 90. */
export const FOREARM_ROM = [-180, 0];

/** measure() anahtarından ROM satırı (ör. hip_flex_L → hip_flex). */
export const romKey = (k) => k.replace(/_[LR]$/, '');

/** Pozdaki ROM ihlalleri: [{ key, value, lo, hi }]. */
export function violations(pose, rom = ROM) {
  const m = measure(pose);
  const bad = [];
  for (const [k, v] of Object.entries(m)) {
    const r = rom[romKey(k)];
    if (r && (v < r[0] || v > r[1])) bad.push({ key: k, value: Math.round(v), lo: r[0], hi: r[1] });
  }
  return bad;
}

// ---- Hareket denetimi: bir hareketin tüm döngüsü için anatomik / mekanik tutarlılık ----
import { samplePose, JOINT_NAMES, quat } from './pose.js';
import { createProp, placeProp } from './props.js';
import { gripFrom } from './hands.js';
import { FEET_MOVE } from './plant.js';

/** Döngüde örneklenen evre sayısı (ROM, simetri, alet) ve hız denetimi için ince örnekleme. */
export const N_PHASES = 24;
export const N_FINE = 48;
export const REP_S = 2.5;

/** Ayrı sağ-sol (dönüşümlü) hareketler: simetri aranmaz. Tek taraflı olanlar params.unilateral ile de elenir. */
export const ALTERNATING = new Set(['walking_lunge', 'sprint', 'step_up', 'mountain_climber', 'bicycle_crunch', 'dead_bug', 'bird_dog', 'jump_rope', 'bulgarian_split_squat', 'single_leg_romanian_deadlift', 'cable_knee_drive', 'side_plank', 'copenhagen_plank', 'dumbbell_pronation', 'dumbbell_supination', 'hand_gripper', 'suitcase_carry', 'farmers_walk', 'cable_woodchopper', 'side_lying_hip_abduction', 'lateral_neck_flexion', 'farmers_walk', 'landmine_press', 'concentration_curl', 'cable_serratus_punch', 'side_lying_lateral_crunch', 'lateral_hip_lift', 'banded_lateral_walk']);
/** Çubuğun iki elle tutulduğu, sert (genişliği değişmeyen) aletler. */
const RIGID = new Set(['barbell', 'ez_bar', 'pullup_bar', 'handle_bar', 'roller']);

const angleBetween = (a, b) => quat(a).angleTo(quat(b)) * R2D;
const mirrorQ = (q) => new THREE.Quaternion(q.x, -q.y, -q.z, q.w);

/**
 * Hareketin tüm tutarsızlıklarını döndürür (boş liste = temiz). Her madde "tür: ayrıntı".
 * @param {string} id @param {{ params?: object }} entry @param {import('./patterns.js').Motion} motion
 * @returns {string[]}
 */
export function checkMotion(id, entry, motion) {
  const issues = [];
  const poses = Array.from({ length: N_PHASES }, (_, i) => samplePose(motion.keys, i / N_PHASES));
  const frames = poses.map((p) => fk(p));

  // 1. Eklem hareket genişliği
  const worst = {};
  poses.forEach((p, i) => {
    for (const v of violations(p)) {
      const over = Math.abs(v.value - (v.value < v.lo ? v.lo : v.hi));
      if (!worst[v.key] || over > worst[v.key].over) worst[v.key] = { ...v, over, ph: i / N_PHASES };
    }
  });
  for (const v of Object.values(worst)) issues.push(`ROM: ${v.key}=${v.value}° (sınır ${v.lo}..${v.hi}) evre ${v.ph.toFixed(2)}`);

  // 2. Ani sıçrama: komşu örnekler arasında eklem hızı
  const fine = Array.from({ length: N_FINE }, (_, i) => samplePose(motion.keys, i / N_FINE));
  const cap = (MAX_DEG_PER_S * REP_S) / N_FINE;
  for (let i = 0; i < N_FINE; i++) {
    const a = fine[i], b = fine[(i + 1) % N_FINE];
    for (const j of JOINT_NAMES) {
      const d = angleBetween(a.joints[j], b.joints[j]);
      if (d > cap) { issues.push(`SIÇRAMA: ${j} ${d.toFixed(0)}° / ${((REP_S / N_FINE) * 1000).toFixed(0)} ms (evre ${(i / N_FINE).toFixed(2)})`); break; }
    }
  }
  const pel = fine.map((p) => fk(p).pos.pelvis);
  for (let i = 0; i < N_FINE; i++) {
    const v = pel[i].distanceTo(pel[(i + 1) % N_FINE]) / (REP_S / N_FINE);
    if (v > MAX_PELVIS_SPEED) { issues.push(`SIÇRAMA: leğen ${v.toFixed(1)} m/s (evre ${(i / N_FINE).toFixed(2)})`); break; }
  }

  // 3. Sağ-sol simetri (iki taraflı hareketlerde)
  if (!entry.params?.unilateral && !ALTERNATING.has(id)) {
    // Göğüste çapraz kollar (kit.js CROSSED_ARMS) bilerek simetrik değil: bir ön kol öbürünün üstünde.
    const SYM = motion.crossedArms ? ['thigh', 'shin', 'foot'] : ['thigh', 'shin', 'foot', 'upperarm', 'forearm', 'hand', 'clavicle'];
    let maxD = 0, who = '';
    poses.forEach((p) => {
      for (const j of SYM) {
        const l = quat(p.joints[`${j}_L`]), r = mirrorQ(quat(p.joints[`${j}_R`]));
        const d = l.angleTo(r) * R2D;
        if (d > maxD) { maxD = d; who = j; }
      }
    });
    if (maxD > SYM_TOL) issues.push(`SİMETRİ: ${who} sağ-sol farkı ${maxD.toFixed(0)}° (iki taraflı harekette ≤${SYM_TOL}°)`);
  }

  // 4. Zemin: hiçbir eklem yerin altına inmez; ayaklar yerde kaymaz
  let minY = 9;
  // Parmak eklemi bilek yerde düz basarken yerin biraz altına inebilir (eklem parmakların kökünde, kendisi bükülür): sayılmaz.
  frames.forEach((F) => { for (const j of JOINT_NAMES) if (!j.startsWith('fingers')) minY = Math.min(minY, F.pos[j].y); });
  if (minY < FLOOR_Y) issues.push(`ZEMİN: eklem yerin altında (y=${minY.toFixed(3)} m, sınır ${FLOOR_Y})`);
  if (!FEET_MOVE.has(id) && poses.every((p) => p.plant === 'feet')) {
    for (const s of ['L', 'R']) {
      const xz = fine.map((p) => fk(p).pos[`foot_${s}`]);
      const base = xz[0];
      const drift = Math.max(...xz.map((v) => Math.hypot(v.x - base.x, v.z - base.z)));
      if (drift > FOOT_DRIFT) issues.push(`KAYMA: ${s} ayağı yerde ${(drift * 100).toFixed(0)} cm kayıyor (sınır ${FOOT_DRIFT * 100} cm)`);
    }
  }

  // 5. Aletler: tutuş ve sert çubuk
  const objs = motion.props.map((spec) => createProp(spec));
  const grips = motion.props.map(() => []);
  const sample = frames.map((F) => {
    const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
    return objs.map((o, k) => { placeProp(o, J); grips[k].push((o.userData.grips ?? []).map((g) => ({ ...g }))); return o; });
  });
  void sample;
  motion.props.forEach((spec, k) => {
    const obj = objs[k];
    if (RIGID.has(spec.type) && spec.attach === 'hands') {
      // Genişlik sabit: çubuk elde kaymaz / eller açılıp kapanmaz.
      const widths = frames.map((F) => gripFrom({ pos: (j, o) => o.copy(F.pos[j]), quat: (j, o) => o.copy(F.quat[j]) }, 'L', new THREE.Vector3()).distanceTo(gripFrom({ pos: (j, o) => o.copy(F.pos[j]), quat: (j, o) => o.copy(F.quat[j]) }, 'R', new THREE.Vector3())));
      const spread = Math.max(...widths) - Math.min(...widths);
      if (spread > GRIP_WIDTH_VAR) issues.push(`TUTUŞ: ${spec.type} üzerinde el aralığı ${(Math.min(...widths) * 100).toFixed(0)}–${(Math.max(...widths) * 100).toFixed(0)} cm değişiyor (sınır ${GRIP_WIDTH_VAR * 100} cm)`);
      if (Math.min(...widths) < 0.14) issues.push(`TUTUŞ: eller birbirine ${(Math.min(...widths) * 100).toFixed(0)} cm yakın (≥14 cm)`);
      if (Math.max(...widths) > 2 * GRIP_MAX[spec.type]) issues.push(`TUTUŞ: eller ${(Math.max(...widths) * 100).toFixed(0)} cm açık, ${spec.type} tutma alanı ${(2 * GRIP_MAX[spec.type] * 100).toFixed(0)} cm`);
    }
    if (spec.type === 'barbell' || spec.type === 'ez_bar') {
      let tilt = 0;
      frames.forEach((F) => {
        const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
        placeProp(obj, J);
        const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(obj.quaternion);
        tilt = Math.max(tilt, Math.asin(Math.min(1, Math.abs(ax.y))) * R2D);
      });
      if (tilt > BAR_TILT) issues.push(`BAR: yatayla ${tilt.toFixed(0)}° eğik (sınır ${BAR_TILT}°)`);
    }
    if (spec.attach === 'back' && spec.type === 'barbell') {
      // Bar sırtta: eller bara değmeli (omuz ve bilek bükülmesi ulaşamıyorsa kol gerilir).
      let far = 0;
      frames.forEach((F) => {
        const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
        placeProp(obj, J);
        const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(obj.quaternion);
        for (const s of ['L', 'R']) {
          const p = gripFrom(J, s, new THREE.Vector3()).sub(obj.position);
          far = Math.max(far, p.addScaledVector(ax, -p.dot(ax)).length());
        }
      });
      if (far > BACK_BAR_REACH) issues.push(`TUTUŞ: eller sırttaki bardan ${(far * 100).toFixed(0)} cm uzakta (sınır ${BACK_BAR_REACH * 100} cm)`);
    }
    if (spec.type === 'machine' && obj.userData.spec.pivots) {
      // Makine kolu sert: pivottan sapa uzaklık değişmez.
      for (const s of ['L', 'R']) {
        const piv = new THREE.Vector3(...obj.userData.spec.pivots[s]);
        const d = frames.map((F) => {
          const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
          return gripFrom(J, s, new THREE.Vector3()).distanceTo(piv);
        });
        const spread = Math.max(...d) - Math.min(...d);
        if (obj.userData.spec.kind !== 'hip_ab' && spread > LEVER_VAR) issues.push(`MAKİNE: ${s} kol uzunluğu ${(Math.min(...d) * 100).toFixed(0)}–${(Math.max(...d) * 100).toFixed(0)} cm değişiyor (sert kol sınırı ${LEVER_VAR * 100} cm)`);
      }
    }
  });
  return issues;
}

// ---- Eşikler (her biri neden bu değer) ----
/** En hızlı kontrollü eklem hızı. Sprint/kol sallama ~900°/s'ye çıkar; 2,5 s'lik tekrarda 720°/s üstü sıçramadır. */
export const MAX_DEG_PER_S = 720;
/** Leğen hızı: yürüyüş/koşu döngüsünde bile 2 m/s'yi geçmez (burada yerinde tekrar). */
export const MAX_PELVIS_SPEED = 2.5;
/** İki taraflı harekette sağ-sol eklem farkı. 10° = bilek/ayak küçük oynamaları; üstü asimetri. */
export const SYM_TOL = 10;
/** Eklem merkezi zeminin 1 cm'den fazla altına inmez (yerde yatan omuz / dirsek / el eklemi zemine değer; ayak bileği en alçakta 5,7 cm). */
export const FLOOR_Y = -0.01;
/** Yerde duran ayağın yatay kayması (bacağın dönerken çevresinde ayarlanması dahil). */
export const FOOT_DRIFT = 0.06;
/** Sert çubuk tutarken el aralığı değişimi (bilek bükülmesiyle 2–3 cm normal). */
export const GRIP_WIDTH_VAR = 0.05;
/** Çubuğun tutulabilir yarım boyu (props.js GRIP_HALF ile aynı). */
const GRIP_MAX = { barbell: 0.62, ez_bar: 0.42, pullup_bar: 0.65, handle_bar: 0.49, roller: 0.27 };
/** Bar yatayla en fazla bu kadar eğik (bilek yüksekliği farkı 5 cm / 80 cm ≈ 3.6°; 6° pay). */
export const BAR_TILT = 6;
/** Sırttaki bara avucun uzaklığı: bar yarıçapı + parmak kalınlığı + bilek payı. */
export const BACK_BAR_REACH = 0.06;
/** Makine kolunun pivot-sap uzaklığı değişimi. */
export const LEVER_VAR = 0.05;
