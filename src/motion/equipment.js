// Temsili spor salonu aletleri: kablolu hareketlere kule + makara + ağırlık yığını, makine hareketlerine
// makinenin gövdesi. Sabit parçaların yeri hareketin ilk pozundan bir kez hesaplanır (spec'e yazılır);
// hareketli parçalar (kollar, pedler) her karede machines.js'te eklemlere göre yerleşir.
import * as THREE from 'three';
import { fk } from './fk.js';
import { samplePose } from './pose.js';
import { ANKLE_Y } from './kit.js';
import { LEG_PRESS_RAIL, HACK, CALF_STEP, DIP_BAR_HALF } from './machine-geom.js';
import { gripFrom } from './hands.js';
import { boxSurface, padShift, padClear, zarfDeepest, PAD_BONES, PAD_SINK } from './zarf.js';
import { legPadCenter, legLeverEnd, hipPadLeverEnd, kneePadPose, LYING_PAD_DROP } from './machines.js';
import { preacherBox, hyperBox } from './props.js';

/** Hareket → makine türü. */
export const MACHINE_OF = {
  leg_press: 'leg_press', leg_press_calf_raise: 'leg_press',
  hack_squat: 'hack_squat', standing_calf_raise: 'calf_frame',
  machine_chest_press: 'chest_press', machine_shoulder_press: 'shoulder_press',
  pec_deck_fly: 'pec_deck', reverse_pec_deck: 'rear_delt',
  hip_abduction_machine: 'hip_ab', hip_adduction_machine: 'hip_ab',
  leg_extension: 'leg_ext', seated_leg_curl: 'leg_curl_seated', lying_leg_curl: 'leg_curl_lying',
  seated_calf_raise: 'calf_seated', seated_tibialis_raise: 'tib', glute_ham_raise: 'ghd',
  lat_pulldown: 'pulldown', reverse_grip_lat_pulldown: 'pulldown',
  t_bar_row: 't_bar', machine_torso_rotation: 'torso_rot',
};
/** Kolları elle tutulan makineler (eller saplara sarılır). */
const HANDLED = new Set(['chest_press', 'shoulder_press', 'pec_deck', 'rear_delt', 't_bar', 'torso_rot']);
/** Elleri boşta kalan makineler: yan tutamaklar avuçların yerinde (rigid.js avuçları orada sabitler). */
export const IDLE_HANDS = new Set(['leg_ext', 'leg_curl_seated', 'calf_seated', 'tib', 'hip_ab', 'leg_curl_lying']);

const arr = (v) => v.toArray().map((x) => Math.round(x * 1e4) / 1e4);

/** Kule kablonun bağlantı noktasının arkasında durur; vücuda yakınsa geri çekilir, makara bir kolla öne uzanır. */
function stationSpec(p, keys, camera) {
  const P = new THREE.Vector3();
  for (const k of keys) P.add(fk(k).pos.pelvis);
  P.divideScalar(keys.length);
  const [ax, ay, az] = p.anchor;
  let hx = ax - P.x, hz = az - P.z;
  const dist = Math.hypot(hx, hz);
  if (dist < 1e-3) { hx = 0; hz = 1; } else { hx /= dist; hz /= dist; }
  // Kule, hareketin hiçbir anında (anahtarlar arası dahil) hiçbir ekleme 25 cm'den yakın olmamalı.
  const joints = Array.from({ length: 16 }, (_, f) => Object.values(fk(samplePose(keys, f / 16)).pos)).flat();
  const clear = (x, z) => joints.every((j) => Math.hypot(j.x - x, j.z - z) >= 0.25);
  let cx, cz;
  if (p.tower) {
    // Kalıp kulenin yönünü verir (makaradan kuleye): makara kulenin ön yüzünde, kişi kuleye göre durur (ör. yana kaldırmada
    // kule kişinin yanında, makara ona bakar).
    const n = Math.hypot(p.tower[0], p.tower[1]);
    hx = p.tower[0] / n; hz = p.tower[1] / n;
    let off = 0.07;
    while (!clear(ax + hx * off, az + hz * off) && off < 2) off += 0.05;
    cx = ax + hx * off; cz = az + hz * off;
  } else if (dist < 0.6) {
    // Bağlantı vücudun hemen üstünde: kule vücudun herhangi bir yanına konabilir, makaraya yatay bir kol uzanır.
    // Kameraya bakan yan seçilmez (vücudu kapatır).
    const az = ((camera?.azimuth ?? 0) * Math.PI) / 180, kx = Math.sin(az), kz = Math.cos(az);
    // Bağlantı kişinin önündeyse (pushdown) kule önde durur, kişi kuleye bakar: gerçek istasyon böyle (eskiden kamera kuralı kuleyi
    // kişinin 0,55 m yanına itiyordu, makara başın üstünden geçen çapraz kolun ucundaydı; denetim makine kıyası C).
    const options = [[hx, hz], [-hz, hx], [hz, -hx], [-hx, -hz]];
    if (hz > 0.7) {
      // Makara kulenin ön yüzünde (bağlantının hemen ötesinde), kablo kulenin önünden ellere iner.
      let off = 0.07;
      while (!clear(ax + hx * off, az + hz * off) && off < 2) off += 0.05;
      cx = ax + hx * off; cz = az + hz * off;
    } else {
      [hx, hz] = options.find(([x, z]) => x * kx + z * kz <= 0.3) ?? [-kx, -kz];
      let r = 0.35;
      while (!clear(P.x + hx * r, P.z + hz * r) && r < 2) r += 0.05;
      cx = P.x + hx * r; cz = P.z + hz * r;
    }
  } else {
    let off = 0.07;
    while (!clear(ax + hx * off, az + hz * off) && off < 2) off += 0.05;
    cx = ax + hx * off; cz = az + hz * off;
  }
  return {
    type: 'station', attach: 'fixed', anchor: p.anchor, stack: p.type === 'cable',
    column: [cx, cz], dir: [hx, hz], height: Math.max(p.type === 'cable' ? 2.25 : 1.6, ay + 0.15),
  };
}

/** Yatay düzlemdeki noktalardan geçen çemberin merkezi (x, z; Kasa yöntemi); noktalar neredeyse doğrusal ya da çakışıksa null. */
function arcCenterXZ(pts) {
  let sxx = 0, sxz = 0, szz = 0, sx = 0, sz = 0, sxr = 0, szr = 0, sr = 0;
  const n = pts.length;
  for (const p of pts) {
    const r = p.x * p.x + p.z * p.z;
    sxx += p.x * p.x; sxz += p.x * p.z; szz += p.z * p.z; sx += p.x; sz += p.z; sxr += p.x * r; szr += p.z * r; sr += r;
  }
  // [sxx sxz sx; sxz szz sz; sx sz n] [a b c]' = [sxr szr sr]'  →  merkez (a/2, b/2)
  const M = [[sxx, sxz, sx], [sxz, szz, sz], [sx, sz, n]], v = [sxr, szr, sr];
  const det = (A) => A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
  const D = det(M);
  if (Math.abs(D) < 1e-12) return null;
  const col = (i) => M.map((row, r) => row.map((x, c) => (c === i ? v[r] : x)));
  const a = det(col(0)) / D, b = det(col(1)) / D;
  const c = [a / 2, b / 2];
  const r = Math.hypot(pts[0].x - c[0], pts[0].z - c[1]);
  return Number.isFinite(r) && r < 1.5 ? c : null;
}

/** Her anahtarda iki avuç da iki uyluktan (kalça–diz doğrusu) en az 14 cm uzakta mı. */
function palmsClearOfThighs(keys) {
  const seg = (p, a, b) => {
    const ab = b.clone().sub(a), t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / (ab.lengthSq() || 1)));
    return a.clone().addScaledVector(ab, t).distanceTo(p);
  };
  return keys.every((k) => {
    const F = fk(k);
    const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
    return ['L', 'R'].every((s) => {
      const g = gripFrom(J, s, new THREE.Vector3());
      return ['L', 'R'].every((t) => seg(g, F.pos[`thigh_${t}`], F.pos[`shin_${t}`]) > 0.14);
    });
  });
}

/** Hip abduction / adduction diz pedi (machines.js kneepad: 7 × 22 × 16 cm) merkezinin diz ekleminden yana uzaklığı (m): ped hiçbir
 *  evrede uyluk / kaval zarfına PAD_SINK'ten derin girmez. */
export const KNEE_PAD = [0.07, 0.22, 0.16];
function kneePadOut(keys, inside, pivots) {
  const phases = Array.from({ length: 16 }, (_, f) => fk(samplePose(keys, f / 16)));
  const c = new THREE.Vector3(), q = new THREE.Quaternion(), M = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  const sink = (o) => phases.some((F) => ['L', 'R'].some((s) => {
    kneePadPose(F.pos[`shin_${s}`], new THREE.Vector3(...pivots[s]), inside, s === 'L' ? 1 : -1, o, c, q);
    return zarfDeepest(F, boxSurface({ size: KNEE_PAD, center: [0, 0, 0] }, M.compose(c, q, one), 0.02), [`thigh_${s}`, `shin_${s}`]) > PAD_SINK;
  }));
  let o = 0.08;
  while (o < 0.2 && sink(o)) o += 0.005;
  return Math.round(o * 1e3) / 1e3;
}

function machineSpec(kind, keys, id) {
  const F = fk(keys[0]);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.chest);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat.chest);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.chest); // vücudun solu (+x)
  if (kind === 'torso_rot') {
    // Gövde döndürmede göğüs ilk pozda yana dönük: makinenin yönü leğenden alınır (oturak ve taban gövdeyle dönmez).
    fwd.set(0, 0, 1).applyQuaternion(F.quat.pelvis);
    up.set(0, 1, 0).applyQuaternion(F.quat.pelvis);
    right.set(1, 0, 0).applyQuaternion(F.quat.pelvis);
  }
  const spec = { type: 'machine', kind, attach: HANDLED.has(kind) ? 'hands' : 'machine', fwd: arr(fwd), up: arr(up), side: arr(right) };
  // Çerçeve (oturak, taban, direkler) bu referans noktalarından kurulur.
  spec.pelvis = arr(F.pos.pelvis);
  const mid = F.pos.pelvis.clone().lerp(F.pos.neck, 0.45);
  // Sırt pedi: sırt derisi omurga eklemlerinin ~10 cm arkasında; ped 7 cm kalın. Göğüs pedi (ters pec deck) göğsün önünde. Son yerleri
  // hareketin son anahtarlarıyla seatMachinePads'te (vücudun en dış yerine yaslanır).
  spec.backrest = arr(mid.clone().addScaledVector(fwd, -0.13));
  spec.chestPad = arr(mid.clone().addScaledVector(fwd, 0.16).addScaledVector(up, 0.08));
  const sh = (s) => F.pos[`upperarm_${s}`];
  const sgn = { L: 1, R: -1 };
  const pivot = (s, o, u, f) => arr(sh(s).clone().addScaledVector(right, sgn[s] * o).addScaledVector(up, u).addScaledVector(fwd, f));
  if (kind === 'chest_press') spec.pivots = { L: pivot('L', 0.14, 0.38, -0.2), R: pivot('R', 0.14, 0.38, -0.2) };
  if (kind === 'shoulder_press') spec.pivots = { L: pivot('L', 0.16, 0.05, -0.32), R: pivot('R', 0.16, 0.05, -0.32) };
  if (kind === 'pec_deck') spec.pivots = { L: pivot('L', 0, 0.7, -0.02), R: pivot('R', 0, 0.7, -0.02) };
  if (kind === 'rear_delt') spec.pivots = { L: pivot('L', 0, 0.7, 0.12), R: pivot('R', 0, 0.7, 0.12) };
  if (kind === 'torso_rot') {
    // Dönme ekseni leğenden geçen dikey; yatağı başın üstünde. Boyunduruk omuzların arkasından ve üstünden saplara uzanır.
    spec.axisTop = arr(new THREE.Vector3(F.pos.pelvis.x, F.pos.head.y + 0.36, F.pos.pelvis.z));
    spec.shoulderY = Math.round(((sh('L').y + sh('R').y) / 2) * 1e4) / 1e4;
  }
  const knees = F.pos.shin_L.clone().add(F.pos.shin_R).multiplyScalar(0.5);
  const hips = F.pos.thigh_L.clone().add(F.pos.thigh_R).multiplyScalar(0.5);
  spec.knees = arr(knees);
  // Oturağın ön kenarı için: dizin (iki diz, bütün evreler) makinenin ileri yönündeki en geri konumu (oturak dize kadar uzanır).
  const yaw = fwd.clone().setY(0).normalize();
  spec.kneeReach = Math.round(Math.min(...Array.from({ length: 17 }, (_, f) => fk(samplePose(keys, f / 16)))
    .flatMap((P) => ['L', 'R'].map((s) => P.pos[`shin_${s}`].dot(yaw)))) * 1e4) / 1e4;
  spec.feet = arr(F.pos.foot_L.clone().add(F.pos.foot_R).multiplyScalar(0.5));
  if (kind === 'hip_ab') {
    spec.pads = id === 'hip_adduction_machine' ? 'inside' : 'outside';
    // Pivotlar oturağın altında (kollar uyluğun altından değil, oturağın altından geçer); iç pedde (addüksiyon) sağ kol 4 cm daha
    // alçakta yürür: kollar altlı üstlü geçer, dizler birleşince pedler birbirine değer ama kollar çakışmaz.
    const inside = spec.pads === 'inside';
    const py = { L: F.pos.pelvis.y - 0.24, R: F.pos.pelvis.y - (inside ? 0.28 : 0.24) };
    // Pivotun yatay konumu dizin (tekrar boyunca) çizdiği yayın merkezi (en küçük kareler çember uydurma): kol sert kalırken
    // ucu her evrede dizin yanında.
    spec.pivots = {};
    for (const s of ['L', 'R']) {
      const c = arcCenterXZ(Array.from({ length: 16 }, (_, f) => fk(samplePose(keys, f / 16)).pos[`shin_${s}`])) ?? [F.pos[`thigh_${s}`].x, F.pos[`thigh_${s}`].z];
      spec.pivots[s] = [Math.round(c[0] * 1e4) / 1e4, Math.round(py[s] * 1e4) / 1e4, Math.round(c[1] * 1e4) / 1e4];
    }
    // Sert kol: pivotun dikey ekseni etrafında döner; oturağın altından yatay uzanır, diz pedine yükselir (dış pedde dizin dış
    // yanından, iç pedde pedin altından).
    // Diz pedi dizin yanına değer, içine girmez: pedin merkezi diz ekleminden yana padOut (zarf.js; eskiden sabit 8 cm, ped uyluğun
    // 5–7 cm içindeydi; çarpışma taraması 2026-12-18).
    spec.padOut = kneePadOut(keys, inside, spec.pivots);
    const end = (s) => {
      const sg = s === 'L' ? 1 : -1, p = new THREE.Vector3(...spec.pivots[s]), c = new THREE.Vector3();
      const side = kneePadPose(F.pos[`shin_${s}`], p, inside, sg, spec.padOut, c, new THREE.Quaternion());
      return arr(hipPadLeverEnd(c, inside, sg, side).sub(p));
    };
    spec.lever = { axis: [0, 1, 0], style: 'drop', handle: false, end: { L: end('L'), R: end('R') } };
    // Ayak plakası: tabanlar tekrar boyunca üstünde kayar (eskiden yoktu, ayaklar ~9 cm havadaydı; denetim makine kıyası M1). Üst yüzü
    // tabanın en alçak olduğu evrede tabanda; ayakların açılıp kapandığı bütün alanı (bilekten yana 17 cm, öne 22 cm, geriye 10 cm) kaplar.
    const ft = Array.from({ length: 17 }, (_, f) => fk(samplePose(keys, f / 16))).flatMap((P) => [P.pos.foot_L, P.pos.foot_R]);
    const r4 = (v) => Math.round(v * 1e4) / 1e4;
    spec.footPlate = {
      top: r4(Math.min(...ft.map((p) => p.y)) - ANKLE_Y), halfX: r4(Math.max(...ft.map((p) => Math.abs(p.x))) + 0.17),
      z0: r4(Math.min(...ft.map((p) => p.z)) - 0.1), z1: r4(Math.max(...ft.map((p) => p.z)) + 0.22),
    };
  }
  // Bacak makinelerinin kolu sert ve kısa; pivot çalışan eklemin ekseninde, koltuğun / benchin yanında (x = ±0,24):
  // leg extension / curl'de dizde, tibialiste ayak bileğinde. Oturarak calf'ta diz pedi kolu koltuğun önündeki pivottan uyluk
  // boyunca uzanır (ped topuk kalkınca küçük bir yayla yükselir).
  const J0 = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
  if (['leg_ext', 'leg_curl_seated', 'leg_curl_lying'].includes(kind)) spec.leverPivot = arr(knees.clone().add(new THREE.Vector3(0.24, 0, 0)));
  if (kind === 'tib') spec.leverPivot = arr(F.pos.foot_L.clone().add(F.pos.foot_R).multiplyScalar(0.5).add(new THREE.Vector3(0.24, 0, 0)));
  if (kind === 'calf_seated') spec.leverPivot = arr(legPadCenter(kind, J0, new THREE.Vector3()).add(new THREE.Vector3(0.24, 0, -0.36)));
  if (kind === 'calf_seated') {
    // Basamak (machine-geom.js CALF_STEP): üst yüzü sabit yükseklikte, arka kenarı ayağın ön tabanının hemen gerisinde; topuk boşta.
    const edge = (s) => new THREE.Vector3(0, -ANKLE_Y, CALF_STEP.edge).applyQuaternion(F.quat[`foot_${s}`]).add(F.pos[`foot_${s}`]).z;
    spec.footStep = { top: CALF_STEP.top, z0: Math.round((Math.min(edge('L'), edge('R')) - 0.01) * 1e4) / 1e4 };
  }
  if (spec.leverPivot) {
    const lp = new THREE.Vector3(...spec.leverPivot);
    const end = (s) => arr(legLeverEnd(kind, J0, lp.clone().setX(lp.x * (s === 'L' ? 1 : -1)), s));
    spec.lever = { axis: [1, 0, 0], style: 'axle', handle: false, end: { L: end('L'), R: end('R') } };
  }
  if (kind === 'leg_curl_lying') {
    spec.neck = arr(F.pos.neck); spec.chest = arr(F.pos.chest);
    // Tutamaklar benchin ön ucunun önünde, iki yanda, ped yüzeyinin altında (x boyunca, üst tutuş): eller başın iki yanından öne uzanır.
    const top = F.pos.chest.y - LYING_PAD_DROP;
    const at = (sg) => arr(new THREE.Vector3(0.22 * sg, top - 0.1, F.pos.neck.z + 0.25));
    spec.handleAt = { L: at(1), R: at(-1) };
  }
  // Elleri boşta olan makinelerde (oturarak bacak makineleri, yatarak leg curl) yan tutamaklar: avuçlar onları tutar.
  // Avuç uyluğun üstünde / yanında duruyorsa (eller bacaklarda) tutamak kurulmaz: tutamak ve dikmesi bacağa girerdi.
  if (IDLE_HANDS.has(kind) && (kind === 'leg_curl_lying' || palmsClearOfThighs(keys))) spec.sideHandles = true;
  // Leg press: koltuğun iki yanında, kalçanın hizasında öne uzanan tutamaklar (eskiden çiziliyordu ama eller dizde / havadaydı).
  if (kind === 'leg_press') {
    const at = (sg) => arr(F.pos.pelvis.clone().add(new THREE.Vector3(0.32 * sg, 0.11, -0.11)));
    spec.handleAt = { L: at(1), R: at(-1) };
    spec.handleAxis = [0, 0, 1];
    spec.sideHandles = true;
  }
  // Hack squat / ayakta calf: omuz pedlerinin dışında öne uzanan tutamaklar; pedlerle birlikte kayar (gövde çerçevesinde sabit).
  if (kind === 'hack_squat' || kind === 'calf_frame') { spec.sideHandles = true; spec.handleFrame = 'chest'; }
  if (kind === 'leg_curl_seated' || kind === 'pulldown' || kind === 'ghd') {
    // Uyluğu tutan silindir: dizlerin hemen gerisinde, uyluğun üstünde (GHD'de altında).
    const along = knees.clone().sub(hips).normalize();
    const n = new THREE.Vector3(0, 1, 0).addScaledVector(along, -along.y).normalize();
    // Ped uyluğun üstüne değer, içine girmez: uyluk yarıçapı (~7 cm) + ped yarıçapı (5 cm).
    spec.thighPad = arr(knees.clone().addScaledVector(along, -0.1).addScaledVector(n, kind === 'ghd' ? -0.09 : 0.125));
  }
  // GHD'de ayak bileği silindirinin ekseni (props.js rollerAt 'ankles' / 'back' ile aynı nokta: ayaklar sabit): çerçeve ona uzanır.
  if (kind === 'ghd') spec.ankleRoller = arr(F.pos.foot_L.clone().add(F.pos.foot_R).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.08, -0.07).applyQuaternion(F.quat.shin_L)));
  if (kind === 'leg_press') {
    const feet = (P) => P.foot_L.clone().add(P.foot_R).multiplyScalar(0.5);
    // Kızak sabit 45° (machine-geom.js; hareket pozu ayakları bu doğrultuda iter). Eskiden ayak yolundan türüyordu: aynı makine leg
    // press'te 53°, calf raise'te 40° kuruluyordu (denetim makine kıyası B M1).
    spec.rail = [...LEG_PRESS_RAIL];
    spec.railAt = arr(feet(F.pos).addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat.foot_L), -0.11));
  }
  if (kind === 'hack_squat' || kind === 'calf_frame') {
    // Omuz pedleri raylarda kayar: raylar omuzların arkasında, hareket yönünde.
    // Hack squat'ta kızak sabit: kişinin arkasına doğru 45° yükselir (machine-geom.js HACK; eskiden kalça yolundan türüyor ve öne doğru
    // yükseliyordu, denetim makine kıyası B M1). Ayakta calf'ta dikey (boyun yolundan).
    const tops = keys.map((k) => fk(k).pos[kind === 'hack_squat' ? 'pelvis' : 'neck']);
    const lo = tops.reduce((a, b) => (b.y < a.y ? b : a)), hi = tops.reduce((a, b) => (b.y > a.y ? b : a));
    const t = hi.clone().sub(lo);
    spec.rail = kind === 'hack_squat' ? [...HACK.rail] : arr(t.lengthSq() > 1e-4 ? t.normalize() : new THREE.Vector3(0, 1, 0));
    // Raylar omuzların gerisinde: hack squat'ta sırt pedinin arkasında (pedin ön yüzü sırtta, arka yüzü leğen–boyun çizgisinin ~18 cm
    // gerisinde), kızağa dik doğrultuda 24 cm; ayakta calf'ta omuzların 20 cm gerisinde.
    const back = kind === 'hack_squat' ? new THREE.Vector3(0, -HACK.rail[2], HACK.rail[1]).negate() : fwd.clone().negate();
    const off = kind === 'hack_squat' ? 0.24 : 0.2;
    spec.railAt = { L: arr(sh('L').clone().addScaledVector(back, off)), R: arr(sh('R').clone().addScaledVector(back, off)) };

    if (kind === 'hack_squat') {
      // Eğimli ayak platformu: tabanların altında (ayak bileğinin ANKLE_Y altı, tabanın normali boyunca), parmak ucu tarafı yukarıda.
      const n = new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat.foot_L);
      const c = F.pos.foot_L.clone().add(F.pos.foot_R).multiplyScalar(0.5).addScaledVector(n, -ANKLE_Y);
      spec.footPlate = { point: arr(c), normal: arr(n) };
    }
  }
  return spec;
}

/**
 * Makinenin sırt / göğüs pedi tekrar boyunca vücudun en dış yerine yaslanır (zarf.js padShift; hattın son adımı: kollar yan
 * tutamaklara, ayaklar plakaya oturduktan sonra). Eklemden sabit uzaklıkta kürek kemikleri sırt pedinin 2 cm, ters pec deck'te göğüs
 * pedin 2,3, kollar 4,8 cm içindeydi (çarpışma taraması 2026-12-18). Oturuşta leğen zarfı sayılmaz (kalça eti uylukla döner, leğenle
 * dönen zarf oturağa sarkar).
 * @param {import('./patterns.js').Motion} motion
 */
export function seatMachinePads(motion) {
  const i = (motion.props ?? []).findIndex((p) => p.type === 'machine');
  if (i < 0) return motion;
  const spec = motion.props[i];
  if (spec.kind === 'leg_curl_lying') return seatLyingPads(motion, i);
  if (spec.kind === 'ghd') return seatGhd(motion, i);
  const back = BACK_PAD[spec.kind], chest = spec.kind === 'rear_delt';
  if (!back && !chest && spec.kind !== 'hack_squat') return motion;
  const fwd = new THREE.Vector3(...spec.fwd), up = new THREE.Vector3(...spec.up);
  const phases = Array.from({ length: 16 }, (_, f) => fk(samplePose(motion.keys, f / 16)));
  const bones = PAD_BONES.filter((b) => b !== 'pelvis');
  // face: pedin temas yüzü; n: vücuttan dışarı (pedin içine); ped kutusu temas yüzünden n yönünde t kalın, merkezi o kadar yukarıda.
  const box = (face, n, [w, h, t, o]) => {
    const c = face.clone().addScaledVector(n, t / 2).addScaledVector(up, o), yAx = up.clone().addScaledVector(n, -up.dot(n)).normalize();
    const M = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(yAx, n), yAx, n).setPosition(c);
    return boxSurface({ size: [w, h, t], center: [0, 0, 0] }, M);
  };
  const seat = (face, n, dims, b = bones) => face.addScaledVector(n, padShift(phases, box(face, n, dims), n, b));
  const padDepth = (Fs, face, dims, b) => Math.max(...Fs.map((F) => zarfDeepest(F, box(face, fwd, dims), b)));
  const out = { ...spec };
  // Ped yüzü: sırt pedinde spec.backrest + 3 cm öne, göğüs pedinde spec.chestPad − 3 cm (machines.js çizimi).
  if (spec.kind === 'hack_squat' && spec.footPlate) {
    // Eğimli ayak platformunun kauçuk yüzü tabanlara yaslanır (zarf.js padClear): bileğin sabit ANKLE_Y altında tabanın dış kenarı
    // kauçuğun 3,9 cm içindeydi (2026-12-19).
    const n = new THREE.Vector3(...spec.footPlate.normal), c0 = new THREE.Vector3(...spec.footPlate.point);
    const al = new THREE.Vector3(0, n.z, -n.y).multiplyScalar(n.y > 0 ? -1 : 1), x = new THREE.Vector3().crossVectors(al, n).normalize();
    const pts = [];
    for (let i = 0; i <= 31; i++) for (let k = 0; k <= 24; k++) pts.push(c0.clone().addScaledVector(al, 0.05 - 0.24 + k * 0.02).addScaledVector(x, -0.31 + i * 0.02));
    const down = n.clone().negate();
    out.footPlate = { ...spec.footPlate, point: arr(c0.addScaledVector(down, padClear(phases, pts, down, ['foot_L', 'foot_R']))) };
  }
  if (spec.kind === 'leg_press') {
    // Oturak (yatay, 0,4 × 0,44 m, 9 cm kalın; üst yüzü leğenin 9 cm altında) kalçaya yaslanır: 45° yatık calf raise duruşunda leğen
    // zarfı oturağın 3,4 cm içindeydi (2026-12-19).
    const P = new THREE.Vector3(...spec.pelvis), top = P.clone().add(new THREE.Vector3(0, -0.09, -0.08));
    const slab = boxSurface({ size: [0.4, 0.09, 0.44], center: [0, 0, 0] }, new THREE.Matrix4().makeTranslation(top.x, top.y - 0.045, top.z), 0.02);
    out.seatY = Math.round((top.y - padShift(phases, slab, new THREE.Vector3(0, -1, 0), ['pelvis', 'thigh_L', 'thigh_R'], { out: true })) * 1e4) / 1e4;
  }
  if (back) out.backrest = arr(seat(new THREE.Vector3(...spec.backrest).addScaledVector(fwd, 0.03), fwd.clone().negate(), back).addScaledVector(fwd, -0.03));
  if (chest) {
    // Göğüs pedi göğse yaslanır; kollar pedin üstünden geçer: üst kenarı kollara değmeyecek kadar alçak (eskiden boyun hizasındaydı,
    // öne uzanan kollar pedin 4,8 cm içindeydi).
    // Alt kenarı uyluklara değmez (oturuşta uyluklar pedin altından öne uzanır). Boyu 46 cm'den en çok 26 cm'ye kısalır.
    const face = seat(new THREE.Vector3(...spec.chestPad).addScaledVector(fwd, -0.03), fwd.clone(), [0.34, 0.46, 0.07, 0], TRUNK);
    const arms = ['upperarm_L', 'upperarm_R', 'forearm_L', 'forearm_R'], legs = ['thigh_L', 'thigh_R'];
    let top = 0.23, bot = -0.23;
    const at = (a, b) => [face.clone().addScaledVector(up, (a + b) / 2), [0.34, a - b, 0.07, 0]];
    while (top - bot > 0.26 && padDepth(phases, ...at(top, bot), arms) > PAD_SINK) top -= 0.01;
    while (top - bot > 0.26 && padDepth(phases, ...at(top, bot), legs) > PAD_SINK) bot += 0.01;
    const [c] = at(top, bot);
    out.chestPad = arr(c.addScaledVector(fwd, 0.03));
    out.chestPadH = Math.round((top - bot) * 1e3) / 1e3;
  }
  const props = motion.props.slice();
  props[i] = out;
  return { ...motion, props };
}
/**
 * Sabit aletin minderi (preacher, hiperekstansiyon sehpası) tekrar boyunca vücuda yaslanır, içine girmez (zarf.js; hattın son adımı).
 * Kalıp minderi eklemlerden sabit uzaklıkla koyuyordu: preacher minderinin koltuk altı ucu göğsün 16 cm, back extension'ın alt
 * evresinde karın ve kasık hiper minderinin 11 cm içindeydi (çarpışma taraması 2026-12-19).
 * - Preacher: üst kollar minderin yüzüne yaslanır (iki yönlü); koltuk altı ucu göğse değene kadar kısalır (göğüs minderin üst
 *   kenarına dayanır).
 * - Hiper: minder uyluk boyunca kalçadan uzaklaşır (gövde kenarından öne katlanır, karın ve kasık minderin üstünden geçer), sonra
 *   uyluklar yüzüne yaslanır.
 * @param {import('./patterns.js').Motion} motion
 */
export function seatFixedPads(motion) {
  if (!(motion.props ?? []).some((p) => p.type === 'preacher' || p.type === 'hyper' || p.type === 'foot_plate')) return motion;
  const Fs = Array.from({ length: 16 }, (_, f) => fk(samplePose(motion.keys, f / 16)));
  const surf = (bx) => boxSurface({ size: bx.size, center: [0, 0, 0] }, bx.M, 0.02);
  const deepest = (pts, bones) => Math.max(...Fs.map((F) => zarfDeepest(F, pts, bones)));
  const props = motion.props.map((p) => {
    if (p.type === 'preacher') {
      const ARMS = ['upperarm_L', 'upperarm_R'];
      const trunk = PAD_BONES.filter((b) => !/^(upperarm|forearm)_/.test(b));
      const a0 = new THREE.Vector3(...p.a), b = new THREE.Vector3(...p.b), a = a0.clone();
      const box = () => preacherBox({ a: a.toArray(), b: b.toArray() });
      const { dir } = box(), span = a0.distanceTo(b) - 0.05;
      // Koltuk altı ucu dirseğe doğru kısalır (ikiye bölme; yalnız kısalır): göğüs minderin ucuna değer.
      const shorten = () => {
        const from = a0.distanceTo(a);
        if (deepest(surf(box()), trunk) <= PAD_SINK) return;
        let lo = from, hi = span;
        for (let i = 0; i < 14; i++) {
          const m = (lo + hi) / 2;
          a.copy(a0).addScaledVector(dir, m);
          if (deepest(surf(box()), trunk) <= PAD_SINK) hi = m; else lo = m;
        }
        a.copy(a0).addScaledVector(dir, hi);
      };
      for (let it = 0; it < 3; it++) {
        shorten();
        const { n } = box(), k = padShift(Fs, surf(box()), n.clone().negate(), ARMS);
        a0.addScaledVector(n, -k); a.addScaledVector(n, -k); b.addScaledVector(n, -k);
      }
      shorten();
      // Yerdeki taban borusu (x ±0,3, yarıçap 2,4 cm) ayakların önünde: eskiden dirseğin altındaydı, gövde öne eğilince ayaklar üstüne
      // basıyordu.
      const LEGS = ['foot_L', 'foot_R', 'shin_L', 'shin_R'];
      const tube = (z) => Array.from({ length: 31 }, (_, i) => new THREE.Vector3(-0.3 + i * 0.02, 0.025, z));
      let baseZ = b.z - 0.05;
      while (baseZ < b.z + 0.5 && deepest(tube(baseZ), LEGS) > -0.03) baseZ += 0.01;
      return { ...p, a: arr(a), b: arr(b), baseZ: Math.round(baseZ * 1e4) / 1e4 };
    }
    if (p.type === 'foot_plate') {
      // Kablo row ayak plakası: kauçuk yüzü (spec.pos, normal spec.normal) tabanlara yaslanır. Tabanın sabit SOLE noktasıyla konunca
      // dışa dönük tabanın kenarı kauçuğun 2,8 cm içindeydi (2026-12-19).
      const n = new THREE.Vector3(...p.normal).normalize(), along = new THREE.Vector3(1, 0, 0).cross(n).normalize(), c = new THREE.Vector3(...p.pos);
      const [w, h] = p.size ?? [0.6, 0.4], pts = [];
      for (let i = 0; i <= 28; i++) for (let k = 0; k <= 18; k++) pts.push(c.clone().addScaledVector(new THREE.Vector3(1, 0, 0), (w - 0.04) * (i / 28 - 0.5)).addScaledVector(along, (h - 0.04) * (k / 18 - 0.5)));
      const down = n.clone().negate();
      // Gömülme payı 1,3 cm (kauçuk + taban): 0,5 cm'de dışa dönük tabanın topuğu plakadan 2,2 cm uzak kalıyordu (back-pull.test.js).
      return { ...p, pos: arr(c.addScaledVector(down, padClear(Fs, pts, down, ['foot_L', 'foot_R'], 0.013))) };
    }
    if (p.type === 'hyper') {
      const trunk = ['pelvis', 'spine', 'chest'], thighs = ['thigh_L', 'thigh_R'];
      let q = { ...p, pos: [...p.pos] };
      const moved = (v) => ({ ...q, pos: [q.pos[0], q.pos[1], q.pos[2] + v.z], padY: (q.padY ?? 0.82) + v.y });
      for (let it = 0; it < 3; it++) {
        const { up, fw } = hyperBox(q);
        // Gövde minderin üst kenarından geçsin: minder uyluk boyunca aşağı (ikiye bölme, en çok 25 cm).
        if (deepest(surf(hyperBox(q)), trunk) > PAD_SINK) {
          let lo = 0, hi = 0.25;
          for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (deepest(surf(hyperBox(moved(fw.clone().multiplyScalar(-m)))), trunk) <= PAD_SINK) hi = m; else lo = m; }
          q = moved(fw.clone().multiplyScalar(-hi));
        }
        const k = padShift(Fs, surf(hyperBox(q)), up.clone().negate(), thighs);
        q = moved(up.clone().multiplyScalar(-k));
      }
      const r = (v) => Math.round(v * 1e4) / 1e4;
      return { ...q, pos: q.pos.map(r), padY: r(q.padY) };
    }
    return p;
  });
  return { ...motion, props };
}

/**
 * Yatarak leg curl: gövde pedi ve uyluk pedi (yatay) vücudun altında, ona yaslı. Eskiden gövde pedinin üstü göğüs ekleminin sabit
 * 11 cm altındaydı: göğsün ön yüzü (eklemden ~15 cm) pedin 6,8, karın ve leğen 3,5 cm içindeydi (çarpışma taraması 2026-12-19).
 * Yükseklikler tekrarın bütün evrelerinde en derin gömülme PAD_SINK olacak biçimde (zarf.js padShift, aşağı).
 */
function seatLyingPads(motion, i) {
  const spec = motion.props[i];
  const Fs = Array.from({ length: 16 }, (_, f) => fk(samplePose(motion.keys, f / 16)));
  const F0 = Fs[0], down = new THREE.Vector3(0, -1, 0);
  const knee = (F0.pos.shin_L.z + F0.pos.shin_R.z) / 2, pel = F0.pos.pelvis.z, neck = F0.pos.neck.z;
  // Yatay ped: z0..z1 arası, en w, üst yüzü y'de, 7 cm kalın.
  const slab = (z0, z1, y, w) => boxSurface({ size: [w, 0.07, Math.abs(z1 - z0)], center: [0, 0, 0] }, new THREE.Matrix4().makeTranslation(0, y - 0.035, (z0 + z1) / 2), 0.02);
  const fit = (z0, z1, y0, w, bones) => y0 - padShift(Fs, slab(z0, z1, y0, w), down, bones);
  const out = { ...spec };
  const padTop = fit(pel + 0.04, neck - 0.02, F0.pos.chest.y - LYING_PAD_DROP, 0.34, ['pelvis', 'spine', 'chest', 'neck', 'head', 'clavicle_L', 'clavicle_R']);
  const thighTop = fit(knee + 0.07, pel + 0.04, (F0.pos.pelvis.y + (F0.pos.shin_L.y + F0.pos.shin_R.y) / 2) / 2 - 0.08, 0.3, ['thigh_L', 'thigh_R']);
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  out.padTop = r4(padTop);
  out.thighTop = r4(thighTop);
  // Tutamaklar yerinde kalır (eller onlara oturmuş: hands.js).
  const props = motion.props.slice();
  props[i] = out;
  return { ...motion, props };
}
/**
 * GHD: diz pedi uylukların altına, ayak plakası tabanlara yaslanır (zarf.js padShift; bütün evreler). Eskiden ped diz ekleminin sabit
 * 9 cm altında, plaka bileğin 6 cm altındaydı: altta uyluklar pedin 4,7, tabanlar kauçuğun 4 cm içindeydi (çarpışma taraması
 * 2026-12-19). spec.thighPad yeni merkez, spec.plateShift plakanın diz→ayak yönündeki kayması (m; machines.js).
 */
function seatGhd(motion, i) {
  const spec = motion.props[i];
  const Fs = Array.from({ length: 16 }, (_, f) => fk(samplePose(motion.keys, f / 16)));
  const t = new THREE.Vector3(...spec.thighPad), f = new THREE.Vector3(...spec.feet);
  const along = f.clone().sub(t).setY(0).normalize();
  const boxAt = (c, size, up, fwd, step = 0.02) => {
    const z = fwd.clone().addScaledVector(up, -fwd.dot(up)).normalize(), x = new THREE.Vector3().crossVectors(up, z);
    return boxSurface({ size, center: [0, 0, 0] }, new THREE.Matrix4().makeBasis(x, up, z).setPosition(c), step);
  };
  const Y = new THREE.Vector3(0, 1, 0);
  const k = padShift(Fs, boxAt(t, [0.44, 0.1, 0.26], Y, along), Y.clone().negate(), ['thigh_L', 'thigh_R', 'shin_L', 'shin_R']);
  const pad = t.clone().addScaledVector(Y, -k);
  // Kauçuk yüz (machines.js): plaka noktası (ayak, 6 cm aşağı) + along × 0,06, 1,2 cm kalın.
  const rubber = new THREE.Vector3(f.x, f.y - 0.06, f.z).addScaledVector(along, 0.06);
  const face = boxAt(rubber, [0.42, 0.32, 0.012], Y, along, 0.01), FEET = ['foot_L', 'foot_R'];
  const shift = padClear(Fs, face, along, FEET);
  const props = motion.props.slice();
  props[i] = { ...spec, thighPad: arr(pad), plateShift: Math.round(shift * 1e4) / 1e4 };
  return { ...motion, props };
}

/** Sırt pedi olan makineler: pedin eni, boyu, kalınlığı, merkezinin spec.backrest'ten yukarı kayması (m; machines.js çizimi). */
const TRUNK = ['spine', 'chest', 'neck', 'head', 'clavicle_L', 'clavicle_R'];
const BACK_PAD = Object.fromEntries([
  ...['chest_press', 'shoulder_press', 'pec_deck', 'hip_ab', 'leg_ext', 'leg_curl_seated', 'calf_seated'].map((k) => [k, [0.36, 0.62, 0.07, 0]]),
  ['leg_press', [0.4, 0.72, 0.075, -0.02]],
]);

/**
 * Harekete kule / makine aletlerini ekler.
 * @param {import('./patterns.js').Motion} motion
 * @param {string} exerciseId
 */
export function addEquipment(motion, exerciseId) {
  const extra = [];
  let props = motion.props;
  const kind = MACHINE_OF[exerciseId];
  // Makinenin kendi oturağı / sırt pedi var: tek ayaklı genel oturak çizilmez.
  if (kind && !['leg_press', 'hack_squat', 'calf_frame', 'leg_curl_lying', 'ghd'].includes(kind)) props = props.filter((p) => !(p.type === 'bench' && p.attach === 'seat'));
  // Yatarak leg curl: bench makinenin parçası (gövde ve uyluk pedi, çerçeve); genel minder çizilmez.
  // Leg press: koltuk ve 45° sırt pedi makinenin (machines.js); genel sırt minderi + kalça oturağı üstüne biniyordu (denetim makine kıyası B M2).
  if (kind === 'leg_curl_lying' || kind === 'leg_press') props = props.filter((p) => !(p.type === 'pad' && p.attach === 'under'));
  // Kablo barlı (lat pulldown) barı barfiks barından ayır: duvar flanşı yerine kablo gözü.
  if (props.some((p) => p.type === 'cable' && p.attach === 'hands' && p.anchor)) props = props.map((p) => (p.type === 'pullup_bar' ? { ...p, variant: 'lat' } : p));
  for (const p of props) {
    // Lat pulldown'un makarası makinenin kendi kulesinde (machines.js): ayrı kablo kulesi kurulmaz.
    if ((p.type === 'cable' || p.type === 'band') && p.anchor && kind !== 'pulldown') extra.push(stationSpec(p, motion.keys, motion.camera));
    if (p.type === 'landmine') extra.push({ type: 'station', attach: 'fixed', anchor: p.anchor, landmine: true, column: [p.anchor[0], p.anchor[2]], dir: [0, 1], height: 0.12 });
    if ((p.type === 'pullup_bar' && p.variant !== 'lat') || p.type === 'dip_bars') extra.push(rigSpec(p, motion.keys));
  }
  // Back extension sehpası: ayak plakası tabanların altında, taban düzleminde (yüzü ayaklara bakar); bilek silindiri üstten tutar.
  // Eskiden plaka yoktu, ayaklar yalnız silindire asılıydı (denetim makine kıyası C M1).
  props = props.map((p) => {
    if (p.type !== 'hyper' || p.footPlate) return p;
    const F = fk(motion.keys[0]), c = new THREE.Vector3(), n = new THREE.Vector3();
    for (const s of ['L', 'R']) {
      c.add(new THREE.Vector3(0, -ANKLE_Y, 0.045).applyQuaternion(F.quat[`foot_${s}`]).add(F.pos[`foot_${s}`]));
      n.add(new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat[`foot_${s}`]));
    }
    const r = (v) => Math.round(v * 1e4) / 1e4;
    return { ...p, footPlate: { point: c.multiplyScalar(0.5).toArray().map(r), normal: n.setX(0).normalize().toArray().map(r) } };
  });
  // Kablo row: oturak, ayak plakası ve kule tek makine. Kulenin tabanından oturağın arkasına yerde boyuna kiriş (machines.js
  // createStation spec.base); eskiden üçü yerde birbirine bağlı olmayan ayrı parçalardı (denetim makine kıyası C M1).
  if (props.some((p) => p.type === 'foot_plate') && props.some((p) => p.type === 'bench' && p.attach === 'seat')) {
    const st = extra.find((e) => e.type === 'station' && e.stack);
    if (st) {
      const P = fk(motion.keys[0]).pos.pelvis, d = new THREE.Vector3(st.column[0] - P.x, 0, st.column[1] - P.z).normalize();
      st.base = [P.x - d.x * 0.35, P.z - d.z * 0.35].map((v) => Math.round(v * 1e4) / 1e4);
    }
  }
  // İskeleti olan barfiks barı dünyada sabittir (rigid.js tutuşları her evrede aynı yere çeker): kalıpta `fixed` unutulunca bar
  // ellerle birlikte kayıp kirişten ayrılıyordu (hanging leg raise).
  if (props.some((p) => p.type === 'pullup_bar' && p.variant !== 'lat' && !p.fixed)) props = props.map((p) => (p.type === 'pullup_bar' && p.variant !== 'lat' ? { ...p, fixed: true } : p));
  if (kind) {
    const spec = machineSpec(kind, motion.keys, exerciseId);
    // Sert kol: rigid.js pivotları, avuç yayına uyacak biçimde seçer (pivottan sapa uzaklık sabit).
    if (motion.leverPivots && spec.pivots) spec.pivots = motion.leverPivots;
    extra.push(spec);
  }
  return extra.length || props !== motion.props ? { ...motion, props: [...props, ...extra] } : motion;
}

/** Barfiks / dip iskeleti: bar elin tuttuğu yükseklikte ve genişlikte, ilk pozdan. */
function rigSpec(p, keys) {
  const F = fk(keys[0]);
  const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
  const L = gripFrom(J, 'L', new THREE.Vector3()), R = gripFrom(J, 'R', new THREE.Vector3());
  if (p.type === 'dip_bars') {
    // Barlar sabit aralıklı (machine-geom.js DIP_BAR_HALF), tutuşların ortasına göre; poz elleri bu eksenlere koyar (push.js dip).
    const r = (v) => Math.round(v * 1e4) / 1e4, c = L.clone().add(R).multiplyScalar(0.5), y = r(c.y - 0.03);
    return { type: 'rig', kind: 'dip', attach: 'fixed', bars: [[r(c.x + DIP_BAR_HALF), y, r(L.z)], [r(c.x - DIP_BAR_HALF), y, r(R.z)]], len: 0.6 };
  }
  const c = L.clone().add(R).multiplyScalar(0.5);
  return { type: 'rig', kind: 'pullup', attach: 'fixed', center: arr(c), width: 1.3 };
}
