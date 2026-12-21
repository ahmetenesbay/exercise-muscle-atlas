// Bacak ve kalça kalıpları. Anahtarlar [gerilmiş, kasılmış]: ilk yarı kaldırma, ikinci yarı indirme.
import * as THREE from 'three';
import { fk, unplant } from '../fk.js';
import { euler, quat, samplePose } from '../pose.js';
import {
  buildPose, place, dir, legDir, legs, leg, straightLeg, bothArms, pair, W, reach, ARMS, BACK_BAR, lift, hold, CAM, solve, ANKLE_Y, SIDE_Y,
  stand, hinge as hingePose, seated, supineFloor, sideLying, KNEES_UP, flatSoles, bell, onKnees, NORDIC_PAD,
  restOn, CROSSED_ARMS, footOn,
} from '../kit.js';
import { LEG_PRESS_RAIL, HACK, CALF_STEP, TIB_HEEL_Y } from '../machine-geom.js';
import { FOOT_HULL, hullLow, hullPoints } from '../hulls.js';
import { CRATE_RUBBER } from '../props.js';

const D2R = Math.PI / 180;

const SEAT = { type: 'bench', attach: 'seat' };
/** Oturan makinelerde boştaki eller: kalçanın yanında, koltuğun yan tutamaklarında (kollar aşağı, hafif bükük). */
const SEAT_GRIP = reach([0.27, -0.32, 0.06], [1, 0, -0.6]);
const dumbbells = () => [{ type: 'dumbbell', attach: 'hand_L' }, { type: 'dumbbell', attach: 'hand_R' }];
/** Yanda taşınan dambıllar nötr tutuşta: avuçlar gövdeye bakar, sap öne doğru. */
const NEUTRAL = [[-1, 0, 0]];
/** Ayak bileğine göre sabit kutu (ayağın altında; en, derinlik). */
function boxUnder(pose, joint, w = 0.45, d = 0.42) {
  const a = fk(pose).pos[joint];
  return { type: 'box', variant: 'bench', attach: 'fixed', pos: [a.x, 0, a.z + 0.05], size: [w, Math.max(0.05, a.y - 0.06), d] };
}
/** Bacak yönleri (ayak tabanı ayağın kendi duruşunda: yatan / oturan pozlar). */
const freeLeg = (thighFwd, shinFwd, side, out = 6, foot = [5, 0, 0]) =>
  ({ thigh: dir(thighFwd, out, side), shin: dir(shinFwd, out * 0.4, side), footLocal: foot });
const freeLegs = (t, s, out, foot) => ({ L: freeLeg(t, s, 'L', out, foot), R: freeLeg(t, s, 'R', out, foot) });

/**
 * Sağ bacağı, ayak bileği `goal` noktasında kalacak biçimde çözer (yan düzlemde iki kemikli IK, diz önde/aşağıda).
 * Kalça yeri bacaktan bağımsız olmalı (ör. öbür ayağa göre yerleştirilmiş poz). fk ile birkaç kez düzeltilir.
 * @returns {[number, number]} [uyluk, kaval] öne açıları (derece)
 */
function rearLegTo(probe, poseOf, goal) {
  const hip = fk(probe).pos.thigh_R;
  const LT = 0.4386, LS = 0.368;
  let aim = { y: goal.y, z: goal.z }, t = 0, s = 0;
  for (let k = 0; k < 4; k++) {
    const dy = aim.y - hip.y, dz = aim.z - hip.z;
    const D = Math.min(Math.hypot(dy, dz), LT + LS - 1e-4);
    const phi = Math.atan2(dz, -dy);
    const a = Math.acos(Math.max(-1, Math.min(1, (LT * LT + D * D - LS * LS) / (2 * LT * D))));
    t = phi + a;
    const kz = hip.z + LT * Math.sin(t), ky = hip.y - LT * Math.cos(t);
    s = Math.atan2(aim.z - kz, -(aim.y - ky));
    t *= 180 / Math.PI; s *= 180 / Math.PI;
    const got = fk(poseOf(t, s)).pos.foot_R;
    aim = { y: aim.y + goal.y - got.y, z: aim.z + goal.z - got.z };
  }
  return [t, s];
}

/**
 * Sol ayak bileğini (y, z) hedefine getiren uyluk / kaval açıları (sayısal Newton, fk ile): poseOf(t, s) iki açıdan pozu kurar.
 * @param {(t: number, s: number) => any} poseOf @param {[number, number]} start @returns {[number, number]}
 */
function legTo(poseOf, start, y, z) {
  return solve2((t, s) => { const p = fk(poseOf(t, s)).pos.foot_L; return [p.y, p.z]; }, start, [y, z]);
}

/** f(t, s) → [y, z] ölçüsünü hedefe getiren (t, s) (sayısal Newton, açılar derece). */
function solve2(f, start, [y, z]) {
  let [t, s] = start;
  for (let k = 0; k < 14; k++) {
    const p = f(t, s), ey = y - p[0], ez = z - p[1];
    if (Math.hypot(ey, ez) < 2e-4) break;
    const h = 0.5, pt = f(t + h, s), ps = f(t, s + h);
    const a = (pt[0] - p[0]) / h, b = (ps[0] - p[0]) / h, c = (pt[1] - p[1]) / h, d = (ps[1] - p[1]) / h, det = a * d - b * c;
    t += (d * ey - b * ez) / det;
    s += (-c * ey + a * ez) / det;
  }
  return [t, s];
}

/**
 * Yol anahtarları: gidiş (k0 … kN) ve dönüş (kN-1 … k1) tek yumuşak geçişle oynar (pose.js samplePose glide); ara anahtarlar yalnız
 * eklem uzayındaki yolu düzeltir, hareket onlarda durmaz.
 */
function glide(up) {
  return [...up, ...up.slice(1, -1).reverse()].map((k) => ({ ...k, glide: true }));
}

/** Ayağın ön tabanı (metatars başları ve parmaklar) ve topuğu: dış kabuk noktaları (ayağın yerel z'si bilekten öne, m). */
const FORE_SOLE = FOOT_HULL.filter((p) => p[2] >= CALF_STEP.edge), HEEL_SOLE = FOOT_HULL.filter((p) => p[2] <= -0.03);
/** İki ayağın `pts` noktalarından en alçağı (dünya). */
function footLowest(F, pts) {
  let best = null;
  for (const s of ['L', 'R']) for (const p of pts) {
    // Kabuk sol ayağın; sağda x aynalanır (hulls.js hullLow).
    const q = s === 'R' ? [-p[0], p[1], p[2]] : p;
    const w = new THREE.Vector3(...q).applyQuaternion(F.quat[`foot_${s}`]).add(F.pos[`foot_${s}`]);
    if (!best || w.y < best.y) { best = w; best.s = s; best.p = q; }
  }
  return best;
}
/**
 * Pozu kaydırır: ayağın `pts` ucunun en alçak noktası y'de, `pin` noktası ({ s: taraf, p: ayağın yerel noktası }) z'de: ayak o ucun üstünde
 * döner. Calf raise'te ön taban, tibialis'te topuk. Ayak katı (parmak kemiği yok): uç döndükçe dayanma noktası tabanda yuvarlanır
 * (ayak topu → parmak ucu); z'yi tepedeki dayanma noktası tutar, yoksa bilek her anahtarda ileri geri kayıyordu. Eskiden ayak
 * sabitlemesi en alçak noktayı yere koyup kök sabit miktarda kaldırılıyordu: tepede bütün ayak 6–7 cm havadaydı (denetim
 * standing_calf_raise #1). Kural testi: calf-pivot.test.js.
 */
function pivotOn(pose, pts, y, pin, z) {
  const p = unplant(pose), F = fk(p), w = footLowest(F, pts), r = p.root.pos;
  const pz = new THREE.Vector3(...pin.p).applyQuaternion(F.quat[`foot_${pin.s}`]).add(F.pos[`foot_${pin.s}`]).z;
  return { ...p, root: { ...p.root, pos: [r[0], r[1] + y - w.y, r[2] + z - pz] } };
}

/** Ayağın dünya duruşunu `world` yapan yerel dönüş (kavala göre). */
function footTo(pose, world) {
  const F = fk(pose), joints = { ...pose.joints };
  for (const s of ['L', 'R']) joints[`foot_${s}`] = euler(F.quat[`shin_${s}`].clone().invert().multiply(world[s]));
  return { ...pose, joints };
}

/**
 * Makinede hack squat (machine-geom.js HACK): gövde sırt pedine yaslı, dikeyden 45° geride ve tekrar boyunca aynı açıda; leğen kızak
 * boyunca iner (aşağı-öne), ayaklar öndeki 8° eğimli platformda sabit, dizler öne çıkar. Tepede bacaklar ~15° bükük, ayak bileği
 * kalçanın 35° önünde; altta diz ~105° bükük. Eskiden serbest squat pozuydu (gövde öne eğiliyor, kalça geri gidiyordu), kızak ondan
 * türüyor ve kişinin önüne doğru yükseliyordu (denetim makine kıyası B M1–M2; tasarım: yönetici).
 */
/** Hack squat tepesinde kalçadan ayak bileğine uzaklık (m; bacak boyu 0,807): diz ~20° bükük. */
const HACK_TOP = 0.79;
/** Yana yürüyüş: dar (kalça genişliği, lastik gergin) ve geniş duruşta bacakların yana açıklığı (°), adım atan uyluğun kalkışı (°). */
const LATERAL_WALK = { NARROW: 7, WIDE: 18, LIFT: 14 };

export function hackSquat() {
  const R = new THREE.Vector3(...HACK.rail), down = R.clone().negate();
  const arms = bothArms(ARMS.padGrip);
  const P0 = new THREE.Vector3(0, HACK.plateY + ANKLE_Y + HACK_TOP * Math.cos(35 * D2R), 0);
  const ankle = { y: HACK.plateY + ANKLE_Y, z: HACK_TOP * Math.sin(35 * D2R) };
  // Ayak: parmak ucu 8° yukarıda (platform), uçlar 8° dışa.
  const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -HACK.plate * D2R);
  const yaw = (s) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (s === 'L' ? 8 : -8) * D2R);
  const footWorld = { L: tilt.clone().multiply(yaw('L')), R: tilt.clone().multiply(yaw('R')) };
  const mk = (u, t, s) => {
    const p = P0.clone().addScaledVector(down, u);
    const pose = place(buildPose({
      root: { rot: [-HACK.lean, 0, 0] }, axial: { neck: [24, 0, 0], head: [8, 0, 0] }, arms, plant: null,
      legs: { L: { thigh: legDir(t, 5, 'L'), shin: legDir(s, 0, 'L'), footLocal: [0, 0, 0] }, R: { thigh: legDir(t, 5, 'R'), shin: legDir(s, 0, 'R'), footLocal: [0, 0, 0] } },
    }), { at: ['pelvis'], y: p.y, z: p.z });
    return footTo(pose, footWorld);
  };
  // Kızak boyunca iniş: tepeden (u = 0) dibe (u = TRAVEL); her anahtarda bacaklar ayak bileğini platformdaki yerinde tutacak açıda.
  const STEPS = 4, TRAVEL = HACK.travel;
  const keys = [];
  let ts = [41, 26]; // dünyada öne açılar: uyluk kavaldan önde (diz öne bükük)
  for (let i = 0; i <= STEPS; i++) {
    const u = (TRAVEL * i) / STEPS;
    ts = legTo((t, s) => mk(u, t, s), ts, ankle.y, ankle.z);
    keys.push(mk(u, ...ts));
  }
  return {
    keys: glide(keys),
    // İnişte orta, kalkışın ilk yarısında en yüksek, tepede düşük (squat ile aynı).
    effort: (p) => Math.max(0.15 + 0.3 * Math.sin(Math.PI * p), 0.15 + 0.85 * bell(p, 0.56, 0.15)),
    camera: { azimuth: 70, elevation: 8, distance: 3.6, height: 0.8 },
    props: [],
  };
}

/** Oturarak dizler yana açık: uyluk öne yatay, yana açıklık `o` derece (legDir: uyluk yataydayken de açılır), kaval dik. */
function seatedSpread(o) {
  const lg = (side) => ({ thigh: legDir(88, o, side), shin: dir(2, o * 0.3, side), footLocal: [0, 0, 0] });
  return place(buildPose({ arms: bothArms(SEAT_GRIP), legs: { L: lg('L'), R: lg('R') } }), { at: ['pelvis'], y: 0.55, z: 0 });
}

export const LEGS = {
  hinge(params = {}, id = '') {
    const load = params.load ?? 'barbell';
    if (params.unilateral) {
      // Tek bacak RDL: sol bacakta durur, sağ bacak gövdeyle aynı çizgide geriye; dambıl sağ elde.
      const arms = pair(ARMS.rest, W([0.08, -1, 0.04], [0.05, -1, 0.04]));
      const top = buildPose({ axial: { pelvis: [6, 0, 0] }, legs: { L: leg(6, -2, 'L'), R: leg(-6, -8, 'R', { footLocal: [10, 0, 0] }) }, arms });
      const bottom = buildPose({
        axial: { pelvis: [72, 0, 0], spine: [4, 0, 0], neck: [-12, 0, 0] },
        legs: { L: leg(18, -8, 'L'), R: { ...straightLeg(dir(-74, 4, 'R')), footLocal: [20, 0, 0] } },
        arms,
      });
      const plant = (p) => place(p, { at: ['foot_L'], y: 0.057, z: -0.047 });
      // Boştaki sol kol serbest sarkar, avuç uyluğa (nötr; dambıllı elde de nötr tutuş: hands.js).
      // Çalışan: yere basan sol bacak (dambıl karşı elde, sağda: kol kasları sağda).
      return { keys: [plant(bottom), plant(top)], effort: lift(0.08), camera: CAM.side, props: [{ type: 'dumbbell', attach: 'hand_R' }], hands: { L: { palm: [-1, 0, 0] } }, work: { legs: 'L' } };
    }
    const sumo = params.stance === 'sumo';
    const stance = sumo ? 'sumo' : 'shoulder';
    const goodMorning = id === 'good_morning';
    const romanian = id.includes('romanian');
    // Kilitlenmede bar uyluğun önüne yaslanır (içine girmez).
    // Good morning: bar sırtta, tutuş omuzlardan geniş, dirsekler aşağı-geriye (eskiden squat'taki dar tutuş eğik gövdede
    // elleri boyna doğru çekilmiş gösteriyordu).
    const arms = goodMorning ? bothArms(ARMS.backRackWide) : bothArms(W(sumo ? [0.02, -1, 0.1] : [0.1, -1, 0.1], sumo ? [0, -1, 0.09] : [0.07, -1, 0.1]));
    const joints = {}; // sırttaki barda el duruşu hands.js onBackBar'da
    const top = stand({ legs: legs(0, 0, stance), arms, joints });
    const head = { neck: [-22, 0, 0], head: [-12, 0, 0] };
    const bottom = goodMorning || romanian
      ? buildPose({ legs: legs(romanian ? 34 : 16, romanian ? -4 : -8, stance), axial: { pelvis: [72, 0, 0], spine: [8, 0, 0], ...head }, arms: romanian ? bothArms(W([0.1, -1, -0.42], [0.07, -1, -0.42])) : arms, joints })
      : params.depth === 'partial'
        // Rack pull: bar diz altında, orta ayağın üstünde; kaval dik, kalça yüksek, gövde ~50° eğik, kollar dik sarkar. Eskiden dizler
        // fazla bükük, gövde dik, bar orta ayağın ~20 cm önündeydi ve kalkarken 10 cm geri kayıyordu (denetim rack_pull #2, #4).
        ? buildPose({ legs: legs(55, -2, stance), axial: { pelvis: [52, 0, 0], spine: [4, 0, 0], ...head }, arms: bothArms(W([0.08, -0.99, 0])) })
        // Yerden çekiş: bar orta ayağın üstünde, kaval kemiklerine değer; kalça dizden yukarıda, omuz barın biraz önünde,
        // kollar düz ve hafif geriye eğik (açılar fk ile çözüldü: avuç plaka yarıçapı yüksekliğinde, kaval kemiği bara değiyor).
        : buildPose({
          legs: sumo ? legs(73, -10, 'sumo', 4) : legs(73.5, -12, 'shoulder'),
          axial: { pelvis: [sumo ? 52.5 : 54.6, 0, 0], spine: [6, 0, 0], ...head },
          arms: bothArms(sumo ? W([0.03, -0.99, -0.06]) : W([0.08, -0.99, 0])),
        });
    const props = goodMorning ? [{ type: 'barbell', attach: 'back' }]
      : load === 'barbell' ? [{ type: 'barbell', attach: 'hands' }] : dumbbells();
    // Yerden çekişte bar dizlerin önünden dik yükselir: önce dizler açılır (kaval dikey, kalça yüksek), bar dizi geçince
    // kalça öne gelir. Yalnız iki anahtarla eklem uzayında geçiş dizleri barın önüne itiyordu (bar dizlerin içinden geçiyordu).
    if (!goodMorning && !romanian && params.depth !== 'partial' && load === 'barbell') {
      const knees = buildPose({
        legs: sumo ? legs(40, -2, 'sumo', 4) : legs(38, 0, 'shoulder'),
        axial: { pelvis: [sumo ? 40 : 44, 0, 0], spine: [4, 0, 0], ...head },
        arms: bothArms(sumo ? W([0.03, -0.99, -0.03]) : W([0.08, -0.99, 0.02])),
      });
      return { keys: [bottom, knees, top, knees], effort: lift(0.08), camera: CAM.side, props };
    }
    if (params.depth === 'partial' && load === 'barbell' && !goodMorning && !romanian) {
      // Bar başlangıçta iki bloğun üstünde (barbell.blocks: patterns.js barBlocks, ellerin son yerinden). Eskiden destek yoktu, bar diz
      // altında havada duruyordu (denetim rack_pull #1).
      return { keys: [bottom, top], effort: lift(0.08), camera: CAM.side, props: [{ ...props[0], blocks: true }] };
    }
    return { keys: [bottom, top], effort: lift(0.08), camera: CAM.side, props };
  },

  lunge(params = {}, id = '') {
    if (id === 'sprint') {
      // Koşu: kollar bacaklarla ters salınır; hiçbir ayak sabit değil, en alttaki yere değer.
      // Kollar dirsekte ~90° bükülü, omuzdan sagital düzlemde sallanır (hint verilmez: bükülme yönü sagital; eski reach hedefleri
      // arka kolda dirsek yönünü ters çevirip üst kolu 165° döndürüyordu). Bacaklar geçiş pozundan da geçer: iki anahtar arasında
      // eklem uzayında geçiş ayağı yerin 6 cm altına sokuyordu.
      // Öndeki kol: üst kol ~25° önde, ön kol öne ve biraz yukarı (el göğüs hizasında, yüzün önüne çıkmaz); arkadaki kol: üst kol ~35° geride, el kalça yanında.
      const fwdArm = { upper: [0.06, -0.9, 0.42], fore: [0.03, 0.3, 0.95] };
      const backArm = { upper: [0.07, -0.82, -0.57], fore: [0.04, -0.45, 0.89] };
      const sideArm = { upper: [0.07, -0.99, 0.05], fore: [0.03, -0.05, 1] };
      const fist = { fingers_L: [-100, 0, 0], fingers_R: [-100, 0, 0] }; // eller yumruk
      // Ayak burnu hafif dışa (~10°) basar.
      const toe = (side, flex) => [flex, side === 'L' ? 4 : -4, 0];
      // Adım anı tepe diz sürüşü: öndeki uyluk yataya yakın, kaval aşağı sarkar; arka bacak ayak ucuyla iter. Gövde ~15° önde.
      // Eskiden öndeki uyluk dikeyden ~51°, gövde ~8° öndeydi: koşu gibi görünüyordu (denetim sprint #1, #2).
      const stride = (a, b) => buildPose({
        axial: { pelvis: [16, 0, 0], neck: [-12, 0, 0] },
        legs: { [a]: leg(86, -4, a, { footYaw: 10, footLocal: [15, 0, 0] }), [b]: leg(-22, -40, b, { footLocal: toe(b, 35) }) },
        arms: a === 'L' ? pair(backArm, fwdArm) : pair(fwdArm, backArm),
        joints: fist,
      });
      // Geçiş: dayanan bacak dikey, savrulan bacak dizi bükülü öne gelir.
      const pass = (st, sw) => buildPose({
        axial: { pelvis: [16, 0, 0], neck: [-12, 0, 0] },
        legs: { [st]: leg(8, -4, st, { footYaw: 10 }), [sw]: leg(40, -115, sw, { footLocal: toe(sw, 20) }) },
        arms: pair(sideArm, sideArm),
        joints: fist,
      });
      const ground = (p) => place(p, { at: ['foot_L', 'foot_R'], y: 0.06 });
      // Adım anında vücut havada (uçuş evresi): leğen, dayanma evresindeki yüksekliğin biraz üstünde kalır; ayak yere
      // gömülmez. Eskiden öndeki ayak yere oturtuluyordu ve kalça her adımda ~28 cm iniyordu.
      const passL = ground(pass('L', 'R')), passR = ground(pass('R', 'L'));
      const hipY = fk(passL).pos.pelvis.y + 0.02;
      const fly = (p) => { const q = ground(p); const dy = hipY - fk(q).pos.pelvis.y; return dy > 0 ? { ...q, root: { ...q.root, pos: [q.root.pos[0], q.root.pos[1] + dy, q.root.pos[2]] } } : q; };
      return {
        keys: [fly(stride('L', 'R')), passL, fly(stride('R', 'L')), passR], effort: (p) => 0.55 + 0.35 * Math.abs(Math.sin(2 * Math.PI * p)), camera: CAM.side, props: [],
        hands: { shape: 'fist', palm: [-1, 0, 0] },
      };
    }
    // Lunge: sol ayak önde, sağ dizi yere yaklaşır.
    const arms = bothArms(ARMS.side);
    const top = buildPose({ axial: { pelvis: [4, 0, 0] }, legs: { L: leg(32, 32, 'L'), R: leg(-32, -32, 'R', { foot: [35, 0, 0] }) }, arms });
    const bottom = buildPose({ axial: { pelvis: [6, 0, 0] }, legs: { L: leg(82, -6, 'L'), R: leg(-8, -82, 'R', { foot: [55, 0, 0] }) }, arms });
    return { keys: [bottom, top], effort: lift(0.08), camera: CAM.side, props: params.load === 'dumbbell' ? dumbbells() : [], palmDir: NEUTRAL };
  },

  split_squat() {
    // Bulgarian split squat: sol ayak önde, sağ ayak arkada sehpada.
    const arms = bothArms(ARMS.side);
    const axial = { pelvis: [10, 0, 0] };
    const plant = (p) => place(p, { at: ['foot_L'], y: 0.057, z: 0.3 });
    const pose = (front, t, s, f = 40) => plant(buildPose({ axial, arms, legs: { L: front, R: leg(t, s, 'R', { footLocal: [f, 0, 0] }) } }));
    // Altta arka diz yere yakın; arka ayağın yeri (ayak bileği ve parmak ucu) buradan alınır ve bütün tekrar boyunca aynı kalır:
    // ayak sehpada sabit, sehpa da bu ayağın altına kurulur. Ara pozlar da yazılır: iki poz arasında eklem uzayında geçiş
    // ayakları kaydırıyordu (ön ayak yere giriyor, arka ayak sehpaya gömülüyordu).
    const toe = (F) => F.pos.foot_R.clone().add(F.pos.foot_R.clone().set(0, -0.05, 0.14).applyQuaternion(F.quat.foot_R));
    // Ayak sırtı sehpada: parmak ucu geriye bakar, bilekten biraz aşağıda.
    const lay = (front, t, s2) => solve((f) => { const F = fk(pose(front, t, s2, f)); return toe(F).y - (F.pos.foot_R.y - 0.03); }, 0, 45);
    const bottom = pose(leg(70, -14, 'L'), -10, -165, lay(leg(70, -14, 'L'), -10, -165));
    const B = fk(bottom);
    const toeB = toe(B);
    const STEPS = 4;
    const keys = [bottom];
    for (let i = 1; i <= STEPS; i++) {
      const u = i / STEPS;
      const front = leg(70 + (8 - 70) * u, -14 + (-2 + 14) * u, 'L');
      const [t, sh] = rearLegTo(pose(front, -10, -165), (t, s2) => pose(front, t, s2), B.pos.foot_R);
      const f = solve((f) => toe(fk(pose(front, t, sh, f))).y - toeB.y, 0, 45); // ayak bileği sınırı içinde: gerekirse ayak sehpada biraz yuvarlanır
      keys.push(pose(front, t, sh, f));
    }
    const top = keys[STEPS];
    // Döngü: alt → ara → üst → ara → alt (anahtarlar eşit aralıklı, üst yine evrenin ortasında).
    for (let i = STEPS - 1; i >= 1; i--) keys.push(keys[i]);
    // Sehpa ayağın arkasında: ön kenarı ayak bileğinin hemen gerisinde (kaval kemiği önünden sarkar), üstü ayak sırtının altında.
    const D = 0.4, a = B.pos.foot_R;
    const bench = { type: 'box', variant: 'bench', attach: 'fixed', pos: [a.x, 0, a.z - 0.03 - D / 2], size: [0.4, Math.min(a.y, toeB.y) - 0.05, D] };
    // Çalışan: öndeki sol bacak (ölçümler ön bacaktan).
    return { keys, effort: lift(0.08), camera: CAM.side, props: [...dumbbells(), bench], palmDir: NEUTRAL, work: { legs: 'L' } };
  },

  step_up() {
    // Sol ayak kutuda; sağ ayak yerden kalkar, önce kutu yüksekliğinin üstüne çıkıp sonra kutuya, sol ayağın yanına basar
    // (iki poz arasında doğrudan geçiş ayağı kutunun içinden geçiriyordu). Sağ bacak her anahtarda ayak bileği hedefine çözülür.
    const arms = bothArms(ARMS.side);
    const H = 0.3, BOX_Z = 0.36, BOX_D = 0.42;
    // Kutudaki sol ayak düz, tabanı kutunun kauçuk yüzünde (kit.js footOn).
    const plant = (p) => footOn(p, 'L', H + CRATE_RUBBER + 0.002, 0.3);
    const pose = (front, t, s, f = 0) => plant(buildPose({ arms, legs: { L: front, R: leg(t, s, 'R', { footLocal: [f, 0, 0] }) } }));
    const toe = (F) => F.pos.foot_R.clone().add(F.pos.foot_R.clone().set(0, -0.05, 0.14).applyQuaternion(F.quat.foot_R));
    const key = (front, goal, toeDrop) => {
      const probe = pose(front, 0, 0);
      const g = fk(probe).pos.foot_R.clone().set(fk(probe).pos.thigh_R.x, goal[0], goal[1]);
      const [t, sh] = rearLegTo(probe, (t, s2) => pose(front, t, s2), g);
      const f = solve((f) => toe(fk(pose(front, t, sh, f))).y - (g.y - toeDrop), -40, 80);
      return pose(front, t, sh, f);
    };
    const edge = BOX_Z - BOX_D / 2; // kutunun kişiye bakan yüzü
    const bottom = key(leg(78, -14, 'L'), [ANKLE_Y, edge - 0.22], 0.05);
    const lift1 = key(leg(40, -5, 'L'), [H + 0.17, edge - 0.2], 0.1);
    const over = key(leg(16, -2, 'L'), [H + 0.15, edge + 0.05], 0.06);
    const top = key(leg(2, 0, 'L'), [ANKLE_Y + H, 0.3], 0.05);
    // Çalışan: kutudaki sol bacak (sağ bacak yalnız adım atar).
    // Anahtarlar arası ara pozlar da ayağı kutunun yüzüne oturtur (eklem açılarının ara değerinde taban eğilip kutuya giriyordu).
    const coarse = [bottom, lift1, over, top, over, lift1], SUB = 3;
    const keys = Array.from({ length: coarse.length * SUB }, (_, i) => (i % SUB ? plant(samplePose(coarse, i / (coarse.length * SUB))) : coarse[i / SUB]));
    return { keys, effort: lift(0.08), camera: CAM.side, props: [...dumbbells(), { type: 'box', attach: 'fixed', pos: [0.05, 0, BOX_Z], size: [0.5, H, BOX_D] }], palmDir: NEUTRAL, work: { legs: 'L' } };
  },

  hip_thrust() {
    // Üst sırt sehpanın kenarında; kalça aşağıdan yukarı itilir, bar kalçada. Gövde açısı ayaklar yere basacak şekilde çözülür.
    const mk = (rot, l, arms = bothArms(ARMS.hip)) => place(buildPose({ root: { rot: [rot, 0, 0] }, axial: { neck: [rot < -70 ? 30 : 20, 0, 0] }, legs: l, arms }), { at: ['neck'], y: 0.5, z: -0.3 });
    const feetAt = (l) => (rot) => fk(mk(rot, l)).pos.foot_L.y - ANKLE_Y;
    // Bar kalça kıvrımında, leğen kemiğinin önüne yaslı: avuç her pozda kalça ekleminin HIP_BAR önünde (gövdeye dik), göğüs çerçevesine çevrilip kola verilir.
    const HIP_BAR = 0.155;
    const onHips = (rot, l) => {
      const F = fk(mk(rot, l));
      const front = F.pos.pelvis.clone().set(0, 0, 1).applyQuaternion(F.quat.pelvis);
      const palm = F.pos.pelvis.clone().addScaledVector(front, HIP_BAR).sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert());
      return mk(rot, l, bothArms(reach([0.24, palm.y, palm.z], [1, 0, -0.3])));
    };
    // Ayaklar kalça genişliğinde, dizler ayakların üstünde, uçlar ~5° dışa (köprüyle aynı). Eskiden 'wide': uyluklar 16° açık, uçlar
    // 25° dışa; ayaklar 48 cm (kalça genişliğinin 3,3 katı) "kurbağa" duruşu (denetim barbell_hip_thrust #1).
    const lowLegs = legs(112, -20, 'narrow'), highLegs = legs(76, -2, 'narrow');
    const bottom = onHips(solve(feetAt(lowLegs), -75, -25), lowLegs);
    const top = onHips(solve(feetAt(highLegs), -100, -80), highLegs);
    return {
      keys: [bottom, top], effort: lift(0.45), camera: CAM.lying,
      props: [{ type: 'barbell', attach: 'hands' }, { type: 'box', variant: 'bench', attach: 'fixed', pos: [0, 0, -0.52], size: [1.0, 0.42, 0.42] }],
    };
  },

  glute_bridge() {
    const arms = bothArms(ARMS.floor);
    const plant = (p) => place(p, { at: ['neck'], y: 0.09, z: -0.45 });
    // Altta kalça matta, içinde değil (kit.js restOn).
    const bottom = restOn(plant(buildPose({ root: { rot: [-90, 0, 0] }, legs: KNEES_UP, arms })), { lift: true });
    const top = plant(buildPose({ root: { rot: [-118, 0, 0] }, axial: { neck: [25, 0, 0] }, legs: legs(100, -5, 'narrow'), arms }));
    return { keys: [bottom, top], effort: lift(0.45), camera: CAM.floor, props: [] };
  },

  leg_press() {
    // 45° leg press: sırt eğik minderde, ayaklar platformda çapraz yukarı iter.
    // Eller oturağın yan tutamaklarında, kalçanın yanında-önünde. Hedef, eski kapalı formun avucu gerçekte koyduğu (testle doğrulanmış) yer: eski hedef ıskalamaya göre yazılmıştı.
    const arms = bothArms(reach([0.3, -0.08, 0.04], [0, -0.5, -1]));
    const feet = (side) => ({ footLocal: [-16, 0, 0] }); // ayak bileği hafif dorsifleksiyonda; platform ayağın tabanına göre yerleşir
    const mk = (t, s) => place(flatSoles(buildPose({
      root: { rot: [-45, 0, 0] }, arms,
      legs: { L: { thigh: legDir(t, 10, 'L'), shin: legDir(s, 2, 'L'), ...feet('L') }, R: { thigh: legDir(t, 10, 'R'), shin: legDir(s, 2, 'R'), ...feet('R') } },
    })), { at: ['pelvis'], y: 0.5, z: 0 });
    // Ayaklar kızak doğrultusunda (machine-geom.js, sabit 45°) iter: altta kalça ~135° / diz ~110° bükülü (uyluk düşeye yakın); her
    // anahtarda ayak bileği alttaki noktadan kızak doğrultusunda TRAVEL·i/STEPS ileride. Eskiden yalnız iki anahtar vardı, ayak yolu 53°'ydi
    // ve kızak ondan türüyordu (denetim makine kıyası B M1).
    const STEPS = 4, TRAVEL = 0.29;
    const bottom = mk(170, 62);
    const f0 = fk(bottom).pos.foot_L, r = LEG_PRESS_RAIL;
    const up = [bottom];
    let ts = [170, 62];
    for (let i = 1; i <= STEPS; i++) {
      const d = (TRAVEL * i) / STEPS;
      ts = legTo((t, s) => mk(t, s), ts, f0.y + r[1] * d, f0.z + r[2] * d);
      up.push(mk(...ts));
    }
    return {
      keys: glide(up), effort: lift(0.08), camera: CAM.lying,
      props: [{ type: 'pad', attach: 'under', side: 'back' }, { type: 'platform', attach: 'feet' }],
    };
  },

  leg_extension() {
    const arms = bothArms(SEAT_GRIP);
    const mk = (s) => place(buildPose({ axial: { pelvis: [-6, 0, 0] }, arms, legs: freeLegs(90, s, 6, [0, 0, 0]) }), { at: ['pelvis'], y: 0.55, z: 0 });
    return { keys: [mk(-8), mk(84)], effort: lift(0.25), camera: CAM.side, props: [SEAT, { type: 'roller', attach: 'ankles' }] };
  },

  leg_curl(params = {}, id = '') {
    if (params.body === 'seated') {
      const arms = bothArms(SEAT_GRIP);
      const mk = (s) => place(buildPose({ axial: { pelvis: [-6, 0, 0] }, arms, legs: freeLegs(90, s, 6, [0, 0, 0]) }), { at: ['pelvis'], y: 0.55, z: 0 });
      return { keys: [mk(82), mk(-28)], effort: lift(0.25), camera: CAM.side, props: [SEAT, { type: 'roller', attach: 'ankles', side: 'back' }] };
    }
    if (id === 'glute_ham_raise') {
      // Standart GHR, glute-ham developer'da (GHD): ayak tabanları arkadaki dikey plakada, ayak bilekleri silindirin altında, dizler
      // pedin üstünde. Kaval kemikleri ayağa doğru 8° yükselir. Gövde ile uyluk düz bir çizgide kalır (kalça bükülmez); vücut diz
      // eklemi çevresinde döner: altta (evre 0) yere paralelin 4° altında, diz neredeyse düz; hamstring dizi bükerek vücudu dik
      // duruşa (üstte gövde dikeyden 15° önde, diz ~81° bükük) çeker. Eskiden yalnız kalça menteşesiydi, dizler düzdü (back
      // extension gibi; denetim glute_ham_raise #1). Ara anahtarlar diz çevresindeki yayı izler: iki anahtar arasında kök doğrusal
      // kaydığından diz ve ayaklar kayıyordu (20°'lik adımda ≤ 3 mm).
      const arms = CROSSED_ARMS;
      const SHIN = -98, KNEE = { y: 0.86, z: -0.2 };
      // Uyluk ve kaval aynı yanal açıda (3°): diz neredeyse düzken (altta 2°) bükülme düzlemi ipucundan alınır; açılar farklıyken
      // alttaki anahtarda kaval yana sapıp ayağı 14 mm kaydırıyordu.
      const lg = (a, side) => ({ thigh: legDir(-a, 3, side), shin: legDir(SHIN, 3, side), footLocal: [0, 0, 0] });
      const mk = (a) => place(buildPose({
        root: { rot: [a, 0, 0] }, axial: { neck: [-6, 0, 0] }, arms, legs: { L: lg(a, 'L'), R: lg(a, 'R') },
      }), { at: ['shin_L', 'shin_R'], ...KNEE });
      const BOTTOM = 94, TOP = 15, STEPS = 5;
      const up = Array.from({ length: STEPS + 1 }, (_, i) => mk(BOTTOM + ((TOP - BOTTOM) * i) / STEPS));
      // Döngü: alt → … → üst (evre 0,5) → … → alt. En zor an kalkışın başı: vücut yataydayken ağırlığın dize kolu en uzun.
      return {
        keys: glide(up), effort: lift(0.1), camera: CAM.side, crossedArms: true,
        props: [{ type: 'roller', attach: 'ankles', side: 'back' }],
      };
    }
    if (params.body === 'kneeling') {
      // Nordic: dizler yerde, ayaklar sabit; gövde dizlerden öne yavaşça iner (asıl iş inişte).
      // Eller düşüşü karşılamaya hazır: omuz genişliğinde göğsün önünde, bilek geriye bükük (avuçlar öne-aşağı), dirsekler hafif bükük.
      const arms = bothArms(reach([0.25, 0.12, 0.4], [1, -1, -0.2]));
      // Dizler yerde (kit.js onKnees; eskiden diz eklemi 7 cm'de, diz kapağının altı yerden 3 cm yukarıdaydı).
      // Dizler istasyonun diz minderinin üstünde (NORDIC_PAD + 0,5 cm).
      const mk = (lean) => onKnees(buildPose({
        root: { rot: [lean, 0, 0] }, arms, joints: { hand_L: [-55, 0, 0], hand_R: [-55, 0, 0] },
        legs: { L: { thigh: dir(-lean, 6, 'L'), shin: dir(-90, 3, 'L'), footLocal: [40, 0, 0] }, R: { thigh: dir(-lean, 6, 'R'), shin: dir(-90, 3, 'R'), footLocal: [40, 0, 0] } },
      }), NORDIC_PAD + 0.005);
      return { keys: [mk(0), mk(62)], effort: lift(0.4), camera: CAM.floor, props: [{ type: 'roller', attach: 'ankles', side: 'back', variant: 'nordic' }] };
    }
    // Yüzüstü leg curl: dizler bükülür, topuklar kalçaya.
    // Eller benchin önündeki tutamaklarda; dirsekler aşağıda (yere doğru), gövdenin yanında. Eskiden dirsek kutbu yana bakıyordu:
    // kollar 62° "kanat gibi" açıktı (denetim lying_leg_curl #1).
    const arms = bothArms(reach([0.2, 0.5, 0.22], [0.3, 0, 1]));
    const mk = (s) => place(buildPose({
      root: { rot: [90, 0, 0] }, arms,
      legs: { L: freeLeg(-90, s, 'L', 5, [25, 0, 0]), R: freeLeg(-90, s, 'R', 5, [25, 0, 0]) },
    }), { at: ['pelvis', 'chest'], y: 0.6, z: 0 });
    return {
      keys: [mk(-92), mk(160)], effort: lift(0.25), camera: CAM.lying,
      props: [{ type: 'pad', attach: 'under', side: 'front' }, { type: 'roller', attach: 'ankles', side: 'back' }],
    };
  },

  calf_raise(params = {}, id = '') {
    const tib = id.includes('tibialis');
    const side = id.includes('eversion') ? 'ev' : id.includes('inversion') ? 'in' : null;
    if (side) {
      // Tek ayak lastikle içe / dışa çevrilir (oturarak, sağ ayak).
      const arms = bothArms(reach([0.2, -0.28, 0.3], [1, 0, 0]));
      const z = side === 'ev' ? -25 : 25;
      const mk = (a) => seated({ arms, legs: { L: { ...leg(88, 0, 'L') }, R: { ...leg(88, 0, 'R'), foot: [0, -12, a] } } });
      return {
        keys: [mk(0), mk(z)], effort: lift(0.25), camera: { azimuth: 30, elevation: 25, distance: 2.4, height: 0.3 },
        props: [SEAT, { type: 'band', attach: 'foot_R', anchor: side === 'ev' ? [0.45, 0.06, 0.25] : [-0.6, 0.06, 0.25] }],
      };
    }
    // Tam derinlikte topuk basamağın 3–5 cm altına iner (denetim standing_calf_raise #2); tibialis'te ayak ucu kavala doğru belirgin
    // kalkar (eskiden tepede yataydan yalnız 5°: denetim seated_tibialis_raise #3).
    const lo = tib ? 0 : params.body === 'seated' ? -18 : params.depth === 'full' ? -22 : -8, hi = tib ? -30 : 30;
    const feet = (a) => (l) => ({ ...l, L: { ...l.L, foot: [a, 12, 0] }, R: { ...l.R, foot: [a, -12, 0] } });
    if (params.incline) {
      // Leg press'te calf raise: bacaklar düz, ayak bileği iter.
      const arms = bothArms(reach([0.3, -0.08, 0.04], [0, -0.5, -1])); // leg press ile aynı tutamak
      const mk = (a) => place(flatSoles(buildPose({
        root: { rot: [-45, 0, 0] }, arms,
        legs: { L: { ...straightLeg(legDir(132, 9, 'L')), footLocal: [a, 0, 0] }, R: { ...straightLeg(legDir(132, 9, 'R')), footLocal: [a, 0, 0] } },
      })), { at: ['pelvis'], y: 0.5, z: 0 });
      return { keys: [mk(-10), mk(28)], effort: lift(0.25), camera: CAM.lying, props: [{ type: 'pad', attach: 'under', side: 'back' }, { type: 'platform', attach: 'feet' }] };
    }
    if (params.body === 'seated' && !tib) {
      // Oturarak calf makinesi (machine-geom.js CALF_STEP): ayağın ön tabanı basamakta, topuk basamağın gerisinde boşta. Leğen oturakta
      // sabit; her anahtarda uyluk / kaval açıları ön tabanın en alçak noktasını basamağın üstünde ve metatars başını aynı yerde tutar:
      // topuk inip kalkarken diz (ve üstündeki ped) yükselip alçalır. Eskiden ayaklar yerde düz plakadaydı; bilek dönünce parmaklar
      // plakanın altına giriyordu (denetim makine kıyası B M3).
      // Avuçlar uylukların ortasında: diz silindiri dizkapağının üstünde (zarf.js KNEE_ROLLER_UP), eller onun gerisinde.
      const arms = bothArms(reach([0.145, -0.2, 0.29], [1, 0, 0]));
      const fore = FOOT_HULL.filter((p) => p[2] >= CALF_STEP.edge);
      const ball = new THREE.Vector3(0, -ANKLE_Y, 0.11);
      const ref = fk(seated({ arms, legs: feet(lo)(legs(88, 0, 'seat')) }));
      const pelvisY = ref.pos.pelvis.y + CALF_STEP.top;
      const mk = (a, t, s) => place(seated({ arms, legs: feet(a)(legs(t, s, 'seat')) }), { at: ['pelvis'], y: pelvisY, z: ref.pos.pelvis.z });
      const ballZ = ball.clone().applyQuaternion(ref.quat.foot_L).add(ref.pos.foot_L).z;
      const at = (a) => (t, s) => {
        const F = fk(mk(a, t, s));
        return [hullLow(F, 'foot_L', fore), ball.clone().applyQuaternion(F.quat.foot_L).add(F.pos.foot_L).z];
      };
      const STEPS = 4, up = [];
      let ts = [88, 0];
      for (let i = 0; i <= STEPS; i++) {
        const a = lo + ((hi - lo) * i) / STEPS;
        ts = solve2(at(a), ts, [CALF_STEP.top + 0.009, ballZ]);
        up.push(mk(a, ...ts));
      }
      return {
        keys: glide(up), effort: lift(0.25), camera: { azimuth: 50, elevation: 10, distance: 2.6, height: 0.45 },
        props: [SEAT, { type: 'roller', attach: 'knees' }],
      };
    }
    // Ayak bir ucunun üstünde döner (pivotOn): calf raise'te ön taban dayanakta kalır, topuk kalkar; tibialis'te topuk kalır, ön ayak
    // kalkar. Ara anahtarlar dönüş yayını izler (iki anahtar arasında kök doğrusal kayar, uç dayanaktan ayrılırdı).
    const STEPS = 4;
    const pivotKeys = (base, pts, top) => {
      // Dayanma noktası tepedeki pozdan (sol ayak); yeri alttaki pozun ayak bileği yerinden.
      const { s, p } = footLowest(fk(unplant(base(hi))), pts), pin = { s, p };
      const F0 = fk(unplant(base(lo))), z = new THREE.Vector3(...p).applyQuaternion(F0.quat[`foot_${s}`]).add(F0.pos[`foot_${s}`]).z;
      return glide(Array.from({ length: STEPS + 1 }, (_, i) => pivotOn(base(lo + ((hi - lo) * i) / STEPS), pts, top + 0.002, pin, z)));
    };
    if (params.body === 'seated') {
      // Eller dizlerin üstünde. Hedef, eski kapalı formun avucu gerçekte koyduğu (testle doğrulanmış) yer: eski hedef ıskalamaya göre yazılmıştı.
      // Topuklar makinenin topuk plakasında (machine-geom.js TIB_HEEL_Y).
      const arms = bothArms(reach([0.145, -0.205, 0.39], [1, 0, 0]));
      const base = (a) => seated({ arms, legs: feet(a)(legs(88, 0, 'seat')) });
      return {
        keys: pivotKeys(base, HEEL_SOLE, params.load === 'machine' ? TIB_HEEL_Y : 0), effort: lift(0.25),
        camera: { azimuth: 50, elevation: 10, distance: 2.6, height: 0.45 }, props: [SEAT],
      };
    }
    const arms = bothArms(params.load === 'machine' ? ARMS.padGrip : ARMS.side); // makinede omuz pedlerinin tutamakları
    // Topuk düşüşü için ayağın ön kısmı 7 cm'lik basamakta; topuk basamağın dışında sarkar (makinede / ağırlıklı tırmanışta).
    const STEP = !tib && params.load === 'machine' ? 0.07 : 0;
    const base = (a) => stand({ arms, legs: feet(a)(legs(0, 0, 'shoulder')) });
    const keys = pivotKeys(base, tib ? HEEL_SOLE : FORE_SOLE, STEP ? STEP + CRATE_RUBBER : 0);
    // Basamağın arka kenarı ön tabanın 1 cm gerisinde (oturarak calf'taki CALF_STEP gibi): altta topuk ve taban ortası boşta sarkar.
    // Eskiden basamak sabit yerdeydi; derin altta taban ortası basamağın kenarına 2,6 cm giriyordu.
    const F0 = fk(keys[0]);
    const edge = Math.min(...['L', 'R'].flatMap((s) => hullPoints(F0, `foot_${s}`, FORE_SOLE).map((w) => w.z))) - 0.01;
    return {
      keys, effort: lift(0.25),
      camera: { azimuth: 60, elevation: 8, distance: 3.0, height: 0.55 },
      props: STEP ? [{ type: 'box', attach: 'fixed', pos: [0, 0, edge + 0.1], size: [0.55, STEP, 0.2] }] : [],
    };
  },

  hip_abduction(params = {}, id = '') {
    if (id === 'side_lying_hip_abduction') {
      // Sağ yanına yatmış; üstteki (sol) bacak yukarı açılır.
      const arms = pair(reach([0.2, 0.1, 0.35], [1, 0.5, 0]), reach([0.15, 0.85, 0.05], [0, 0, -1]));
      const mk = (up) => place(sideLying('R', {
        arms,
        legs: { L: { ...straightLeg([0.97, up, 0.05]), footLocal: [10, 0, 0] }, R: { ...straightLeg([1, -0.02, 0.05]), footLocal: [10, 0, 0] } },
      }), { at: ['pelvis', 'chest'], y: SIDE_Y, z: 0 });
      // Çalışan: üstteki sol bacak (kas boyaması alttaki bacağı karartır; denetim 2026-12-19: iki glute eşit parlıyordu).
      return { keys: [mk(0.02), mk(0.6)], effort: lift(0.25), camera: { azimuth: 8, elevation: 22, distance: 3.3, height: 0.35 }, props: [], work: { legs: 'L' } };
    }
    if (id === 'banded_lateral_walk') {
      // Yana yürüyüş (yarım squat, kalça geride): sol ayak yana adım atar (sağ ayak basar), sağ ayak peşinden gelir (sol basar); iki adım
      // sola, iki adım sağa (döngü kapanır). Ayaklar hiç birleşmez: dar duruş da kalça genişliğinde, lastik hep gergin. Eskiden iki ayak
      // simetrik açılıp kapanıyordu, gövde yerindeydi, evre 0'da ayaklar bitişikti (denetim banded_lateral_walk #1, 2026-12-19).
      // Eller belde: avuç leğen kemiğinin üstünde belin yanında, dirsekler yana. Mavi mini bant iki uyluğu dizin hemen üstünde sarar.
      const arms = bothArms(reach([0.17, -0.14, -0.01], [1, 0, -0.5]));
      const { NARROW, WIDE, LIFT } = LATERAL_WALK;
      const legOf = (side, out, up) => ({ thigh: legDir(42 + up, out, side), shin: legDir(-26 + up * 0.2, out * 0.4, side), footYaw: 8 });
      // out: { L, R } yana açıklık (°); up: adım atan bacağın kalkışı (uyluk öne, °); at: basan ayak ve ayak bileğinin x'i.
      const mk = (out, up, at) => {
        let p = buildPose({ axial: { pelvis: [30, 0, 0] }, arms, legs: { L: legOf('L', out.L, up.L ?? 0), R: legOf('R', out.R, up.R ?? 0) } });
        p = place(p, { at: [`foot_${at.side}`], y: ANKLE_Y, z: 0 });
        const dx = at.x - fk(p).pos[`foot_${at.side}`].x;
        return { ...p, root: { ...p.root, pos: [p.root.pos[0] + dx, p.root.pos[1], p.root.pos[2]] } };
      };
      const F0 = fk(mk({ L: NARROW, R: NARROW }, {}, { side: 'R', x: 0 }));
      const half0 = (F0.pos.foot_L.x - F0.pos.foot_R.x) / 2;
      const F1 = fk(mk({ L: WIDE, R: WIDE }, {}, { side: 'R', x: 0 }));
      const step = F1.pos.foot_L.x - F1.pos.foot_R.x - 2 * half0;
      const mid = (NARROW + WIDE) / 2;
      const keys = [
        mk({ L: NARROW, R: NARROW }, {}, { side: 'R', x: -half0 }),
        mk({ L: mid, R: mid }, { L: LIFT }, { side: 'R', x: -half0 }),
        mk({ L: WIDE, R: WIDE }, {}, { side: 'R', x: -half0 }),
        mk({ L: mid, R: mid }, { R: LIFT }, { side: 'L', x: half0 + step }),
        mk({ L: NARROW, R: NARROW }, {}, { side: 'L', x: half0 + step }),
        mk({ L: mid, R: mid }, { R: LIFT }, { side: 'L', x: half0 + step }),
        mk({ L: WIDE, R: WIDE }, {}, { side: 'L', x: half0 + step }),
        mk({ L: mid, R: mid }, { L: LIFT }, { side: 'R', x: -half0 }),
      ];
      return {
        keys, effort: hold(0.55), camera: CAM.front, props: [{ type: 'loop_band', attach: 'knees' }],
        hands: { shape: 'on_hips', palm: [-1, 0, 0] },
      };
    }
    if (id === 'cable_glute_kickback') {
      const arms = bothArms(reach([0.16, 0.1, 0.45], [1, -1, 0]));
      const mk = (t, s) => place(buildPose({ axial: { pelvis: [28, 0, 0] }, arms, legs: { L: leg(10, -4, 'L'), R: leg(t, s, 'R', { footLocal: [10, 0, 0] }) } }), { at: ['foot_L'], y: 0.057, z: -0.047 });
      return { keys: [mk(14, -10), mk(-38, -48)], effort: lift(0.25), camera: CAM.side, props: [{ type: 'cable', attach: 'foot_R', anchor: [-0.1, 0.15, 1.0] }] };
    }
    if (id === 'cable_hip_external_rotation') {
      // Oturarak, sağ kaval içe salınır (kalça dışa döner).
      // Kablo dışarıdan (sağ yandan, ayak bileği hizasından) çeker: ayağı içe getirmek dış rotasyondur, direnç dışa doğru.
      const arms = bothArms(SEAT_GRIP);
      const mk = (o) => place(buildPose({ arms, legs: { L: { thigh: legDir(88, 10, 'L'), shin: dir(0, 0, 'L'), footLocal: [0, 0, 0] }, R: { thigh: legDir(88, 10, 'R'), shin: dir(0, o, 'R'), footLocal: [0, 0, 0] } } }), { at: ['pelvis'], y: 0.55, z: 0 });
      return { keys: [mk(10), mk(-30)], effort: lift(0.25), camera: CAM.front, props: [SEAT, { type: 'cable', attach: 'foot_R', anchor: [-0.8, 0.12, 0.42] }] };
    }
    // Makine: oturarak dizler dışa açılır.
    return { keys: [seatedSpread(6), seatedSpread(36)], effort: lift(0.25), camera: CAM.front, props: [SEAT] };
  },

  hip_adduction() {
    return { keys: [seatedSpread(36), seatedSpread(6)], effort: lift(0.25), camera: CAM.front, props: [SEAT] };
  },

  swing() {
    // Kettlebell swing: kalça menteşesinden patlayıcı açılma; çan bacak arasından göğüs hizasına.
    // Eller kulpta yan yana: hedefler, kollar öne uzanınca tutma noktalarının yana kaymasını karşılar; ara anahtar geçişte ayrılmayı önler
    // (tutma cebi değişince yeniden ayarlandı: ortada eller ~10 cm, tepede ~12 cm aralıklı, hiçbir evrede üst üste binmez).
    // Hedef, eski kapalı formun avucu gerçekte koyduğu (testle doğrulanmış) yer: eski hedef ıskalamaya göre yazılmıştı.
    const bottom = buildPose({ axial: { pelvis: [62, 0, 0], neck: [-25, 0, 0] }, legs: legs(40, -20, 'wide'), arms: bothArms(reach([0.013, -0.29, 0.2], [1, -1, 0.3])) });
    const mid = buildPose({ axial: { pelvis: [30, 0, 0], neck: [-12, 0, 0] }, legs: legs(20, -10, 'wide'), arms: bothArms(reach([0.023, -0.11, 0.49], [1, -1, 0])) });
    const top = stand({ legs: legs(0, 0, 'wide'), arms: bothArms(reach([0.013, 0.34, 0.57], [1, -1, 0])) });
    return { keys: [bottom, mid, top, mid], effort: lift(0.15), camera: CAM.side, props: [{ type: 'kettlebell', attach: 'hands' }] };
  },

  jump() {
    // İp atlama: ayak toplarında alçak sıçramalar, ayaklar bitişiğe yakın; dirsekler gövdenin yanında bükük, eller kalça–bel hizasında
    // kalçanın iki yanında; ipi bilekler çevirir. Bir tur = bir sıçrama; JUMP.keys eşit aralıklı anahtar, aralarında doğrusal geçiş
    // (pose.js spin): ip ve bilekler sabit hızla döner. Eskiden 4 anahtarın her aralığı ayrı yumuşatılıyordu: ip her çeyrek turda
    // duruyor, el dairesi dört noktanın kirişlerinden geçiyordu.
    // θ: ipin halka açısı (0 baş üstü, 90° önde, 180° ayakların altında, 270° arkada); h = (1 − cos θ) / 2 sıçramanın evresi (0 iniş, 1 havada).
    // - Kollar: avuç hedefi göğüs çerçevesinde (JUMP.hand); dirsek aşağı-hafif yana itilir (JUMP.pole): üst kol ~10–18° açık, dirsek
    //   gövdenin yanında. Eskiden (8a04755) üst kol ~20° geride, dirsek pelvisin 12–15 cm gerisindeydi.
    // - Bilekler: avuç hedefi yan düzlemde JUMP.circle yarıçaplı bir daire çizer, dairedeki yeri θ ile aynı evrede; bilek JUMP.wrist derece
    //   eğilerek döner (ropeAngle bu eğimin yönünden). Eskiden 2 cm'lik daire, tutuş neredeyse yerindeydi (denetim #2). Tutuş nötr
    //   (JUMP_TWIST: avuçlar içe, başparmak öne-yukarı, sap aşağı); dönme bilek eğiminin ardından elin kendi ekseninde uygulanır.
    // - Ayaklar: uyluk dışa açılmaz, ayak uçları 4° dışa (eskiden 8° + 12°: ayak bilekleri 30–36 cm açıktı, denetim #4). Vücut tabanın
    //   en alçak noktasından yerleşir (atSole): inişte ayak topu yerde, topuk ~3 cm yukarıda; ip altından geçerken taban yerden JUMP.air.
    //   Eskiden ayak bileği yükseltiliyor ama ayak ucu bükülünce yerde kalıyordu: topuk 3 → 10 cm kalkıyor, taban havalanmıyordu (denetim #3).
    const arm = (t) => {
      const [x, y, z] = JUMP.hand, [ry, rz] = JUMP.circle;
      return bothArms(reach([x - JUMP.sway * Math.sin(t), y + ry * Math.cos(t), z + rz * Math.sin(t)], JUMP.pole));
    };
    const wq = (a, b) => euler(quat([a, 0, b]).multiply(quat([0, JUMP_TWIST, 0])));
    const wrist = (a, b) => ({ hand_L: wq(a, b), hand_R: (([x, y, z]) => [x, -y, -z])(wq(a, b)), fingers_L: [-100, 0, 0], fingers_R: [-100, 0, 0] });
    const side = (t, s, toe, k) => ({ thigh: legDir(t, 0, k), shin: legDir(s, 0, k), footYaw: 4, foot: [toe, 0, 0] });
    const atSole = (p, y) => {
      const F = fk({ ...p, plant: null });
      const low = Math.min(hullLow(F, 'foot_L', FOOT_HULL), hullLow(F, 'foot_R', FOOT_HULL));
      return { ...p, root: { ...p.root, pos: [p.root.pos[0], p.root.pos[1] + y - low, p.root.pos[2]] }, plant: null };
    };
    const lerp = (a, b, h) => a + (b - a) * h;
    const key = (k) => {
      const t = (2 * Math.PI * k) / JUMP.keys, h = (1 - Math.cos(t)) / 2;
      const [l, a] = JUMP.legs;
      const legs = { L: side(lerp(l[0], a[0], h), lerp(l[1], a[1], h), lerp(l[2], a[2], h), 'L'), R: side(lerp(l[0], a[0], h), lerp(l[1], a[1], h), lerp(l[2], a[2], h), 'R') };
      const pose = buildPose({ legs, arms: arm(t), joints: wrist(JUMP.wrist * Math.cos(t), JUMP.wrist * Math.sin(t)) });
      // Bütün anahtarlar aynı yatay yerde (ayak bileklerinin ortası z = 0); taban yalnız ipin altından geçtiği yarıda havada.
      return { ...atSole(place(pose, { at: ['foot_L', 'foot_R'], y: 0, z: 0 }), JUMP.air * Math.max(0, 2 * h - 1)), spin: true };
    };
    return { keys: Array.from({ length: JUMP.keys }, (_, k) => key(k)), effort: hold(0.5), camera: CAM.side, props: [{ type: 'rope', attach: 'hands' }] };
  },
};

/**
 * İp atlama ölçüleri. hand: avuç merkezinin göğüs çerçevesindeki ortalama yeri (m; x yana, y yukarı, z öne); circle: bilek dairesinin
 * [yukarı, öne] yarıçapı (bilek eğimi tutuşu ayrıca kaydırır, ölçülen daire ~4–5 cm); wrist: bilek eğimi (derece); sway: avucun bilek yana
 * saptıkça yana kayması; pole: dirseğin itildiği yön; legs: [uyluk, kaval, ayak ucu] açıları (derece) inişte / havada; air: havadayken
 * tabanın yerden yüksekliği (m); keys: tur başına anahtar.
 */
const JUMP = { hand: [0.19, -0.125, 0.3], circle: [0.055, 0.045], wrist: 15, sway: 0.01, pole: [0.04, -1, 0.15], legs: [[8, -7, 8], [3, -3, 15]], air: 0.025, keys: 8 };
/** İp atlamada tutuşun ön kol dönmesi (derece; -90: nötr, avuçlar içe). */
const JUMP_TWIST = -90;

export { BACK_BAR };
