// Gövde kalıpları: karın, yan karın, bel, taşıma, boyun.
import * as THREE from 'three';
import { fk } from '../fk.js';
import { HEAD_GEAR, HEAD_PLATE, STRAP } from '../head-gear.js';
import { gripFrom, ropeHold, gripPoint } from '../hands.js';
import { handPoints } from '../hulls.js';
import { zarfWorst } from '../zarf.js';
import {
  buildPose, place, dir, legDir, legs, leg, straightLeg, bothArms, pair, W, reach, straight, ARMS, lift, hold, CAM,
  stand, hinge, seated, supineBench, supineFloor, prone, sideLying, SIDE_Y, solve, hangFrom, toeTip, TOE_Y, kneePad, HAND_Y, hullLow, onKnees, FOOT_HULL,
  restOn, CROSSED_ARMS,
} from '../kit.js';

const SEAT = { type: 'bench', attach: 'seat' };
/** Pallof sapının avuçtaki cepten yana uzanan kısmı (m): D sap çerçevesi ve kabloya giden kısa halatlar. */
const PALLOF_HANDLE = 0.06;
/** Dünyadaki nokta → göğüs ekleminin çerçevesi (kol ters kinematiği reach() bunu bekler). */
const worldToChest = (F, w) => w.clone().sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert()).toArray();
/** Baş çerçevesindeki noktanın dünyadaki yeri. */
const headWorld = (F, local) => new THREE.Vector3(...local).applyQuaternion(F.quat.head).add(F.pos.head);
const headPoint = (F, local) => headWorld(F, local).toArray();
/** Baş çerçevesindeki nokta → göğüs çerçevesi. */
const toChest = (F, local) => worldToChest(F, headWorld(F, local));
const jointsOf = (F) => ({ pos: (j, o) => o.copy(F.pos[j]), quat: (j, o) => o.copy(F.quat[j]) });
const flipX = (v) => [-v[0], v[1], v[2]];
/**
 * Avuçları dünyadaki hedeflere götüren kollar. reach() ön kolu hedefe çevirir ama avuç (tutma noktası) bilekten yana
 * kayık durur: hedef, avucun gerçekte düştüğü yerin sapması kadar üç adımda düzeltilir.
 * @param {(arms: object) => object} body kollar → poz
 * @param {(F: ReturnType<typeof fk>) => { L?: THREE.Vector3, R?: THREE.Vector3 }} want avuç hedefleri (dünya)
 * @param {{ L?: number[], R?: number[] }} poles dirsek yönü (sol kol gibi yazılır) @param {object} rest hedefsiz kol
 */
function handsOn(body, want, poles, rest = ARMS.rest) {
  const sides = Object.keys(want(fk(body(bothArms(rest)))));
  const own = (s, v) => (s === 'R' ? flipX(v) : v); // sağ kol sol gibi yazılır (pair aynalar)
  let F = fk(body(bothArms(rest)));
  const t = Object.fromEntries(sides.map((s) => [s, own(s, worldToChest(F, want(F)[s]))]));
  const armsOf = () => pair(t.L ? reach(t.L, poles.L) : rest, t.R ? reach(t.R, poles.R) : rest);
  for (let it = 0; it < 4; it++) {
    F = fk(body(armsOf()));
    const w = want(F);
    for (const s of sides) {
      const got = own(s, worldToChest(F, gripFrom(jointsOf(F), s, new THREE.Vector3())));
      const goal = own(s, worldToChest(F, w[s]));
      t[s] = t[s].map((v, i) => v + goal[i] - got[i]);
    }
  }
  return armsOf();
}
/**
 * İki el tek kablo sapında yan yana (woodchopper): sapın ortası `mid` (göğüs çerçevesi), tutma noktaları sap boyunca 9,4 cm aralıklı
 * (iki avuç eni). Sap kollara dik, omuz çizgisi doğrultusunda.
 */
function clasp(body, mid, poles) {
  return handsOn(body, (F) => {
    const m = new THREE.Vector3(...mid).applyQuaternion(F.quat.chest).add(F.pos.chest);
    const arm = m.clone().sub(F.pos.upperarm_L.clone().add(F.pos.upperarm_R).multiplyScalar(0.5)).normalize();
    const e = F.pos.upperarm_L.clone().sub(F.pos.upperarm_R);
    e.addScaledVector(arm, -e.dot(arm)).normalize();
    return { L: m.clone().addScaledVector(e, 0.047), R: m.clone().addScaledVector(e, -0.047) };
  }, poles);
}
const NECK_CAM = { azimuth: 70, elevation: 10, distance: 2.6, height: 0.9 };
const bodyLegs = (foot = [15, 0, 0]) => ({ L: { thigh: dir(0, 3, 'L'), shin: dir(0, 3, 'L'), frame: 'body', footLocal: foot }, R: { thigh: dir(0, 3, 'R'), shin: dir(0, 3, 'R'), frame: 'body', footLocal: foot } });
/** Diz üstü bacaklar; ayak sırtı / ucu hareket kalıbı kurulduktan sonra mata yatırılır (plant.js clearFloor). */
const kneeling = (thighFwd = 0) => ({ L: { thigh: dir(thighFwd, 6, 'L'), shin: dir(-90, 3, 'L'), footLocal: [40, 0, 0] }, R: { thigh: dir(thighFwd, 6, 'R'), shin: dir(-90, 3, 'R'), footLocal: [40, 0, 0] } });
/** Dört ayak (eller ve dizler yerde). */
/**
 * Dört ayak: eller (bilek eklemi 6 cm) ve dizler (KNEE_PAD) matta. Gövdenin öne eğimi ikisi birlikte yere değecek kadar çözülür: sırt
 * yuvarlanınca (stomach vacuum) eğim sabit kalırsa eller iniyor, dizler 10 cm kalkıyordu. Yerde kalan el ve diz: alçakta olanlar
 * (bird dog'da kalkan kol / bacak sayılmaz).
 */
const quadruped = (spec) => {
  const at = (r) => buildPose({ legs: kneeling(0), arms: bothArms(W([0.1, -1, 0.03], [0.08, -1, 0.03])), ...spec, root: { rot: [r, 0, 0] } });
  const gap = (r) => {
    const F = fk(at(r));
    return (Math.min(F.pos.hand_L.y, F.pos.hand_R.y) - HAND_Y) - (Math.min(kneePad(F, 'L').y, kneePad(F, 'R').y) - TOE_Y);
  };
  const p = at(solve(gap, 60, 100));
  const F = fk(p);
  const low = Math.min(kneePad(F, 'L').y, kneePad(F, 'R').y), sh = Math.min(F.pos.shin_L.y, F.pos.shin_R.y);
  return place(p, { at: ['shin_L', 'shin_R'], y: sh - low + TOE_Y, z: 0 });
};

const D2R = Math.PI / 180;
/** Pozu kökten kaydırır: `joint` dünyada `to` noktasına gelir (place() yalnız y ve z'yi ayarlar). */
function pin(pose, joint, to) {
  const p = fk({ ...pose, plant: null }).pos[joint];
  return { ...pose, root: { ...pose.root, pos: [pose.root.pos[0] + to.x - p.x, pose.root.pos[1] + to.y - p.y, pose.root.pos[2] + to.z - p.z] } };
}

/**
 * Yan yatarak yana mekik (Konrad ve ark. 2001, şekil 1F): sağ yanına yatmış, bacaklar düz ve yerde; üstteki (sol) ayak alt bacağın
 * önüne çaprazlanıp yere basar (sabit). Kollar göğüste çapraz: bükülmeyi kollar çekmez. Gövde belden yana bükülür, üst gövde
 * yerden ~30° kalkar; kalça ve bacaklar yerde, kımıldamaz.
 */
function sideCrunch() {
  const bottom = { ...straightLeg([1, -0.02, 0.03]), footLocal: [10, 0, 0] };
  // b > 0: gövde sola (yukarı) bükülür (sağ yana yatışta eksenel z açısı eksi).
  const body = (b, top, tilt) => sideLying('R', {
    arms: CROSSED_ARMS, legs: { L: top, R: bottom },
    axial: { spine: [0, 0, -b * 0.45], chest: [0, 0, -b * 0.55], neck: [0, 0, -b * 0.15] },
  }, tilt);
  // Üst ayak alt bacağın önünden çaprazlanır: bileği alt bileğin ~26 cm önünde, yerden ~8 cm (ayak yan kenarıyla yerde);
  // dizler 15 cm aralıklı (üst uyluk alttakinin önünden geçer, içine girmez).
  const topLeg = (y) => ({ ...straightLeg([0.96, y, 0.38]), footLocal: [10, 0, 0] });
  const lie = (top, tilt) => place(body(0, top, tilt), { at: ['pelvis'], y: SIDE_Y, z: 0 });
  // Omuzlar kalçadan geniş: gövde baş tarafı hafif yukarı eğik yatar, alttaki dirsek matta (eskiden omuz matın içindeydi).
  const tilt = solve((t) => fk(lie(topLeg(-0.2), t)).pos.forearm_R.y - 0.05, -10, 30);
  const top = topLeg(solve((y) => fk(lie(topLeg(y), tilt)).pos.foot_L.y - 0.08, -0.4, 0.1));
  const k0 = lie(top, tilt);
  const k1 = { ...body(SIDE_CRUNCH, top, tilt), root: k0.root, plant: null };
  return { keys: [k0, k1], effort: lift(0.25), camera: { azimuth: 5, elevation: 15, distance: 3.4, height: 0.45 }, props: [], crossedArms: true };
}
/** Yan mekikte gövdenin yana bükülmesi (derece; + yukarı, sol yana). */
const SIDE_CRUNCH = 30;

/**
 * Yan köprüde kalça kaldırma (Konrad ve ark. 2001, şekil 1G): sağ ön kol ve ayaklar yerde, kalça aşağıdan (gövde bacaklarla ~25–30°
 * açı yapar, kalça matın hemen üstünde) omuzdan topuğa düz çizgiye kalkar. Dirsek ve ayaklar yerinde kalır: altta omuz dirseğin
 * biraz ayak tarafına kayar (üst kol eğilir), gövde belden yana bükülür. Üstteki el kalçada.
 */
function hipLift() {
  const hands = { L: { shape: 'on_hips', palm: [-1, 0, 0] }, R: { shape: 'flat', palm: [0, -1, 0], frame: 'world' } };
  const bridge = (tilt, bend, lean) => {
    const a = (90 - tilt) * D2R, d = [Math.sin(a), -Math.cos(a)];
    const arms = pair(reach([0.17, -0.14, -0.01], [1, 0, -0.5]), { upper: [Math.sin(lean * D2R), -Math.cos(lean * D2R), 0], fore: SIDE_FORE, frame: 'world' });
    const legsB = { L: { ...straightLeg([d[0], d[1], 0.04]), footLocal: [10, 0, 0] }, R: { ...straightLeg([d[0], d[1], 0.02]), footLocal: [10, 0, 0] } };
    return place(sideLying('R', { arms, legs: legsB, axial: { spine: [0, 0, bend * 0.5], chest: [0, 0, bend * 0.5] } }, tilt), { at: ['forearm_R'], y: PLANK_ELBOW_Y, z: 0 });
  };
  // Üst nokta: yan plank (alttaki ayağın kenarı matta, en alçak noktasından).
  const tilt0 = solve((t) => hullLow(fk(bridge(t, 0, 0)), 'foot_R', FOOT_HULL) - TOE_Y, 0, 30);
  const top = bridge(tilt0, 0, 0);
  const T = fk(top).pos, elbow = T.forearm_R, foot = T.foot_R; // dirsek ve ayak yerinde kalır
  // Alt / ara nokta: bacak eğimi `tilt`; bel bükülmesi ayak bileğini yere indirir, üst kolun eğimi ayağı yerinde tutar.
  const at = (tilt) => {
    const fit = (lean) => {
      const bend = solve((b) => hullLow(fk(pin(bridge(tilt, b, lean), 'forearm_R', elbow)), 'foot_R', FOOT_HULL) - TOE_Y, -45, 15);
      return pin(bridge(tilt, bend, lean), 'forearm_R', elbow);
    };
    return fit(solve((l) => fk(fit(l)).pos.foot_R.x - foot.x, -30, 30));
  };
  const low = at(HIP_LIFT_LOW), mid = at((HIP_LIFT_LOW + tilt0) / 2);
  return { keys: [low, mid, top, mid], effort: lift(0.25), camera: { azimuth: 5, elevation: 15, distance: 3.4, height: 0.45 }, props: [], hands };
}
/** Gövde döndürmede her yana dönüş (derece, bel + sırt): sola +38°, sağa -38°. */
const TORSO_TURN = 38;
/**
 * Yan plank ön kolu (dünya yönü, sol kol gibi yazılır; pair aynalar): öne ve dışa, dirsek ve bilek eklemi aynı yükseklikte (ön kol matta
 * düz, avuç bilek yüksekliğinde düz basar). Ön kol kemiği taşıma açısı kadar kantlı: düşey bileşen yatırılmış pozda ölçülerek çözülür.
 * Eskiden sabit [0,22, -0,3, 1]: bilek dirsekten 2–2,5 cm alçaktı, düz avuç matın 2–4 cm içindeydi.
 */
const SIDE_FORE = (() => {
  const drop = (k) => { const F = fk(sideLying('R', { arms: { R: { upper: [0, -1, 0], fore: [-0.22, k, 1], frame: 'world' } } })); return F.pos.hand_R.y - F.pos.forearm_R.y; };
  return [0.22, solve(drop, -0.5, 0.4), 1];
})();
/** Yan köprü alt noktasında bacakların yerle açısı (derece). */
const HIP_LIFT_LOW = 4;

/**
 * Mountain climber bacakları (derece, gövde çerçevesinde öne; [uyluk, kaval, ayak bükülmesi]): destek bacağının kalça bükülmesi (kalça
 * ~8 cm yukarıda), sürülen bacak (kalça fleksiyonu 120°: diz göğsün altında, ~145° bükük, ayak yerden kalkık) ve ara anahtar (kalça 50°,
 * kaval yukarı: dönen bacakta diz yerden ≥ 9 cm, ayak ≥ 5 cm); bilek eklemi omuz ekleminin `wrist` (m) dışında.
 */
/** Ön kol plank'ında dirsek ekleminin yüksekliği: ön kolun alt yüzü matta (eskiden 6 cm: ön kol matın 2 cm üstündeydi). */
const PLANK_ELBOW_Y = 0.045;
const CLIMB = { hip: 20, drive: [120, -25, 30], swing: [50, -60, 30], wrist: 0.05 };

export const CORE = {
  crunch(params = {}, id = '') {
    if (params.body === 'kneeling') {
      // Cable crunch: kuleye dönük diz çökülür (makara önde-yukarıda); triceps halatının iki ucu başın iki yanında, şakak hizasında
      // tutulur, düğüm alnın önünde-üstünde. Kalça sabit, gövde omurgadan bükülür; kollar başla birlikte iner, dirsekler öne-aşağı.
      // Eskiden makara başın tam üstündeydi (kule yanda), eller kulak altında: halatın düğümü ensede, kablo kafatasının içinden
      // geçiyordu.
      const anchor = [0, 2.05, 0.85];
      const body = (axial, arms) => ropeHold(onKnees(buildPose({ legs: kneeling(0), axial, arms })), anchor);
      const fists = (F) => ({ L: headWorld(F, [0.12, 0.05, 0.05]), R: headWorld(F, [-0.12, 0.05, 0.05]) });
      const mk = (axial) => body(axial, handsOn((a) => body(axial, a), fists, { L: [0.6, -1, 0.5], R: [0.6, -1, 0.5] }));
      return {
        keys: [mk({ pelvis: [15, 0, 0] }), mk({ pelvis: [30, 0, 0], spine: [25, 0, 0], chest: [22, 0, 0], neck: [15, 0, 0] })],
        effort: lift(0.25), camera: CAM.side, wristExtension: 0, props: [{ type: 'cable', attach: 'hands', grip: 'rope', anchor }],
      };
    }
    if (id === 'bicycle_crunch') {
      const tuck = (side) => ({ thigh: dir(-150, 6, side), shin: dir(90, 3, side), footLocal: [20, 0, 0] });
      const ext = (side) => ({ thigh: dir(110, 6, side), shin: dir(105, 3, side), footLocal: [20, 0, 0] });
      // Pedal: uzayan bacak alçaktan, toplanan bacak yüksekten geçer (ara anahtarlar). Eskiden 2 anahtarın ara değeri evre 0.25 ve
      // 0.75'te iki bacağı aynı pozda topluyordu.
      const out = (side) => ({ thigh: dir(150, 6, side), shin: dir(115, 3, side), footLocal: [20, 0, 0] });
      const back = (side) => ({ thigh: dir(190, 6, side), shin: dir(75, 3, side), footLocal: [20, 0, 0] });
      const pose = (twist, legs) => supineFloor({ axial: { spine: [15, twist / 2, 0], chest: [15, twist, 0], neck: [22, 0, 0] }, arms: bothArms(ARMS.ears), legs });
      const mk = (twist, a, b) => pose(twist, { [a]: tuck(a), [b]: ext(b) });
      const mid = (a, b) => pose(0, { [a]: out(a), [b]: back(b) });
      return { keys: [mk(-25, 'L', 'R'), mid('L', 'R'), mk(25, 'R', 'L'), mid('R', 'L')], effort: (p) => 0.5 + 0.35 * Math.abs(Math.sin(2 * Math.PI * p)), camera: CAM.floor, props: [] };
    }
    if (params.depth === 'full') {
      // Sit-up: gövde kalçadan tamamen kalkar.
      const mk = (axial) => supineFloor({ axial, arms: CROSSED_ARMS });
      return { keys: [mk({}), mk({ pelvis: [68, 0, 0], spine: [12, 0, 0], chest: [6, 0, 0] })], effort: lift(0.25), camera: CAM.floor, props: [], crossedArms: true };
    }
    const mk = (axial) => supineFloor({ axial, arms: bothArms(ARMS.ears) });
    // Boyun gövdeyle birlikte kıvrılır, çene içeride (eskiden 12°: gövde 34° kalkarken baş geriye atık görünüyordu).
    return { keys: [mk({}), mk({ spine: [18, 0, 0], chest: [16, 0, 0], neck: [24, 0, 0] })], effort: lift(0.25), camera: CAM.floor, props: [] };
  },

  leg_raise(params = {}, id = '') {
    if (params.body === 'hanging') {
      const arms = bothArms(reach([0.28, 0.9, 0.03], [1, 0, 0]));
      // Tepede pelvis arkaya kıvrılır (arka tilt), gövde barın altında hafif geride: karın pelvisi yukarı çeker (eskiden yalnız kalça
      // bükülüyordu, pelvis ve gövde dikey). Göğüs pelvisin döndüğünün bir kısmını geri alır.
      const mk = (t, s, curl) => hangFrom(buildPose({
        arms, axial: { pelvis: [-curl, 0, 0], spine: [curl * 0.35, 0, 0], chest: [curl * 0.25, 0, 0] },
        legs: { L: { thigh: dir(t, 4, 'L'), shin: dir(s, 2, 'L'), footLocal: [20, 0, 0] }, R: { thigh: dir(t, 4, 'R'), shin: dir(s, 2, 'R'), footLocal: [20, 0, 0] } },
      }));
      return { keys: [mk(4, 0, 0), mk(95, 88, 18)], effort: lift(0.45), camera: CAM.hang, props: [{ type: 'pullup_bar', attach: 'hands', fixed: true }] };
    }
    if (params.unilateral) {
      // Kablo diz sürüşü: sağ diz öne-yukarı.
      // Kollar koşudaki gibi bacağa ters salınır, eller yumruk: sağ diz öne gelirken sol kol öne, sağ kol geriye.
      const fwd = { upper: [0.06, -0.9, 0.42], fore: [0.03, 0.3, 0.95] };
      const back = { upper: [0.07, -0.82, -0.57], fore: [0.04, -0.45, 0.89] };
      const fist = { fingers_L: [-100, 0, 0], fingers_R: [-100, 0, 0] };
      const mk = (t, s, arms) => place(stand({ arms, joints: fist, legs: { L: leg(4, -2, 'L'), R: leg(t, s, 'R', { footLocal: [15, 0, 0] }) } }), { at: ['foot_L'], y: 0.057, z: -0.047 });
      return { keys: [mk(-25, -40, pair(back, fwd)), mk(85, -10, pair(fwd, back))], effort: lift(0.22), camera: CAM.side, props: [{ type: 'cable', attach: 'foot_R', anchor: [-0.1, 0.15, -1.2] }] };
    }
    const floorArms = bothArms(ARMS.floor);
    if (id === 'dead_bug') {
      const table = (side) => ({ thigh: dir(180, 6, side), shin: dir(90, 3, side), footLocal: [10, 0, 0] });
      const long = (side) => ({ thigh: dir(100, 6, side), shin: dir(97, 3, side), footLocal: [10, 0, 0] });
      const up = ARMS.ceiling, over = W([0.1, 0.25, -1]);
      const neutral = supineFloor({ arms: bothArms(up), legs: { L: table('L'), R: table('R') } });
      const a = supineFloor({ arms: pair(up, over), legs: { L: long('L'), R: table('R') } });
      const b = supineFloor({ arms: pair(over, up), legs: { L: table('L'), R: long('R') } });
      return {
        keys: [neutral, a, neutral, b], effort: (p) => 0.35 + 0.35 * Math.abs(Math.sin(2 * Math.PI * p)), camera: CAM.floor, props: [],
        // İlk yarıda sol bacak + sağ kol kalkar, ikinci yarıda sağ bacak + sol kol (kas boyaması o yarıda öbür yanı karartır).
        work: { phases: [{ from: 0, to: 0.5, legs: 'L', arms: 'R' }, { from: 0.5, to: 1, legs: 'R', arms: 'L' }] },
      };
    }
    // Düz bacaklar bitişik: ayaklar ~11 cm, dizler ~12,5 cm aralıklı (eklem merkezleri; daha yakını dizleri içe geçirir). Eskiden
    // 4° yana açıktı: tepede ayaklar arası kalça genişliğinin iki katı, "V".
    const mk = (d) => supineFloor({ arms: floorArms, legs: { L: { ...straightLeg(legDir(d, -1.2, 'L')), footLocal: [15, 0, 0] }, R: { ...straightLeg(legDir(d, -1.2, 'R')), footLocal: [15, 0, 0] } } });
    return { keys: [mk(86), mk(172)], effort: lift(0.25), camera: CAM.floor, props: [] };
  },

  plank(params = {}, id = '') {
    if (id === 'ab_wheel_rollout') {
      const mk = (lean, thigh, arms) => onKnees(buildPose({ axial: { pelvis: [lean, 0, 0] }, legs: kneeling(thigh), arms }));
      return {
        // Uzanışta kollar baş üstünde düz, eller tekerleğin saplarında. Hedef, eski kapalı formun avucu gerçekte koyduğu (testle doğrulanmış) yer: eski hedef ıskalamaya göre yazılmıştı.
        keys: [mk(70, 8, bothArms(W([-0.04, -1, 0.1]))), mk(82, -55, bothArms(reach([0.26, 0.875, 0.08], [0, -1, 0])))],
        effort: lift(0.35), camera: CAM.floor, props: [{ type: 'roller', attach: 'hands' }],
      };
    }
    if (id === 'mountain_climber') {
      // Yüksek plank: kollar düz ve dünyada dik (avuçlar omuzların altında). Destek bacağı düz, kalçadan CLIMB.hip bükük (kalça
      // hafif yukarıda: geçen diz yere sürtmez), ayak ucu matta; gövde eğimi destek ayağının ucu mata değecek kadar çözülür ve bütün
      // anahtarlarda aynıdır: yalnız sürülen bacak oynar, destek ayağı kımıldamaz. Sürülen diz göğse gelir (kalça CLIMB.drive, kaval
      // geriye-yukarı). Bacak bir ara anahtardan geçer (kalça yarı bükük, kaval yukarı): eklem uzayında düz geçişte ayak matın 10 cm
      // içinden geçiyordu. Sekiz anahtar: sol diz içte → sol ara → iki ayak yerde → sağ ara → sağ diz içte → sağ ara → iki ayak yerde →
      // sol ara; her evrede en az bir ayak yerde, bacaklar yarım döngü farkla. Eskiden iki anahtar vardı, gövde eğimi sabit 15°'ydi:
      // ayaklar her evrede matın 6–42 cm üstünde, kalça fleksiyonu en çok 29° (yüzme gibi; 2026-12-18 kullanıcı). Test: floor-support.test.js.
      // Kol kemikleri bağlama duruşunda dışa eğik (el omzun 10 cm dışında sarkar): kolun yanal yönü bilek omzun CLIMB.wrist dışına
      // gelene dek düzeltilir.
      const armsOf = (dx) => bothArms(W([dx, -1, 0]));
      let dx = 0;
      for (let i = 0; i < 4; i++) { const F = fk(prone({ arms: armsOf(dx) })); dx += (F.pos.upperarm_L.x + CLIMB.wrist - F.pos.hand_L.x) / 0.55; }
      const arms = armsOf(dx);
      const leg = (side, [t, s, f]) => ({ thigh: dir(t, 6, side), shin: dir(s, 3, side), frame: 'body', footLocal: [f, 0, 0] });
      const support = [CLIMB.hip, CLIMB.hip, 15];
      const body = (L, R, tilt) => place(prone({ arms, legs: { L: leg('L', L), R: leg('R', R) } }, tilt), { at: ['hand_L', 'hand_R'], y: HAND_Y, z: 0.35 });
      const tilt = solve((t) => toeTip(fk(body(support, support, t)), 'L').y - TOE_Y, 0, 40);
      const k = (L, R) => body(L, R, tilt);
      const { drive, swing } = CLIMB;
      return {
        keys: [k(drive, support), k(swing, support), k(support, support), k(support, swing), k(support, drive), k(support, swing), k(support, support), k(swing, support)],
        effort: hold(0.7), camera: CAM.floor, props: [],
      };
    }
    if (params.body === 'quadruped') {
      // Stomach vacuum: dört ayak üstünde, nefes verilip karın içe çekilir: göğüs kafesi kalkar, sırt hafif yuvarlanır. Karın duvarının
      // kendisi oynatılamıyor (karında kemik yok: model sınırı); görünen kısım gövde pozu (denetim stomach_vacuum #1, 2026-12-19: üç evre
      // aynı görünüyordu). Boyun hafif açık: baş omurgayla aynı çizgide, bakış yere (eskiden baş omuz çizgisinin altına sarkıyordu, #2).
      const head = { neck: [-20, 0, 0], head: [-6, 0, 0] };
      return { keys: [quadruped({ axial: head }), quadruped({ axial: { spine: [14, 0, 0], chest: [10, 0, 0], ...head } })], effort: hold(0.5), camera: CAM.floor, props: [] };
    }
    // Ön kol plank: durarak tutma. Dirsekler omuzların altında, ön kollar matta paralel (hafif içe), avuçlar aşağı;
    // vücut omuzdan topuğa düz, ayak parmakları yerde. Gövde eğimi ayak ucu (ayağın en alçak noktası, FOOT_HULL) matta olacak şekilde
    // çözülür; eskiden ayak bileği yerden 8 cm'ye konuyordu, aşağı bakan ayak ucu matın 7 cm içindeydi.
    // Ön kol kemik ekseni bilekten dirseğe ~12° dışa ve avuç yönüne kantlı (taşıma açısı): yön ona göre düzeltilir.
    const arms = bothArms(W([0.03, -1, 0], [-0.3, -0.22, 1]));
    // Ayak 40° bükük: modelin ayağı tek parça (parmaklar bükülmez), ayak ucu matta, bilek ~13,5 cm (gerçekte parmaklar bükülü, topuk
    // yukarıda; 25°'de bilek 16 cm'ye çıkıyordu).
    const mk = (tilt) => place(prone({ arms, legs: bodyLegs([40, 0, 0]) }, tilt), { at: ['forearm_L', 'forearm_R'], y: PLANK_ELBOW_Y, z: 0.35 });
    const hold0 = mk(solve((t) => hullLow(fk(mk(t)), 'foot_L', FOOT_HULL) - TOE_Y, 0, 30));
    return { keys: [hold0, hold0], effort: hold(0.65), camera: CAM.floor, props: [], plantHands: true };
  },

  side_plank(params = {}, id = '') {
    if (id === 'side_lying_lateral_crunch') return sideCrunch();
    if (id === 'lateral_hip_lift') return hipLift();
    // Sağ ön kol üstünde yan plank, durarak tutma: dirsek omzun altında, ön kol matta öne doğru, avuç aşağı; üstteki (sol) el
    // kalçada. Vücut omuzdan topuğa düz. Copenhagen: üstteki (sol) bacak iç bileğiyle sehpada, alttaki (sağ) bacak sehpanın
    // altında, yerden kalkık; alttaki bacak sehpaya doğru kalkıp iner (adduksiyon), gövde yerinde kalır.
    const cop = id === 'copenhagen_plank';
    // Ön kol kemik ekseni taşıma açısı kadar kantlı: dünya yönü ona göre düzeltilir (bkz. plank).
    const arms = pair(reach([0.17, -0.14, -0.01], [1, 0, -0.5]), { upper: [0, -1, 0], fore: SIDE_FORE, frame: 'world' });
    const body = (tilt, bottom) => {
      const a = (90 - tilt) * Math.PI / 180;
      const d = [Math.sin(a), -Math.cos(a), 0.03];
      const top = { ...straightLeg([d[0], d[1], 0.04]), footLocal: [10, 0, 0] };
      const low = cop ? { ...straightLeg(bottom), footLocal: [10, 0, 0] } : { ...straightLeg([d[0], d[1], 0.02]), footLocal: [10, 0, 0] };
      return place(sideLying('R', { arms, legs: { L: top, R: low } }, tilt), { at: ['forearm_R'], y: PLANK_ELBOW_Y, z: 0 });
    };
    const hands = { L: { shape: 'on_hips', palm: [-1, 0, 0] }, R: { shape: 'flat', palm: [0, -1, 0], frame: 'world' } };
    if (!cop) {
      // Eğim: alttaki ayağın kenarı matta (ayağın en alçak noktası; eskiden ayak bileği 6 cm'de: ayak kenarı matın 4 cm içindeydi).
      const tilt = solve((t) => hullLow(fk(body(t)), 'foot_R', FOOT_HULL) - TOE_Y, 0, 30);
      const k = body(tilt);
      return { keys: [k, k], effort: hold(0.65), camera: { azimuth: 5, elevation: 15, distance: 3.4, height: 0.45 }, props: [], hands };
    }
    // Copenhagen: gövde yatay (sehpa omuz hizasının biraz üstünde), alttaki bacak sehpanın altında.
    const tilt = -3;
    const up = body(tilt, [1, -0.12, 0.02]);
    const down = body(tilt, [0.94, -0.36, 0.02]);
    const f = fk(up).pos.foot_L;
    // Düz sehpa, altı boş (props.js open_bench): alttaki bacak minderin altından geçer.
    const props = [{ type: 'box', variant: 'open_bench', attach: 'fixed', pos: [f.x + 0.05, 0, f.z], size: [0.3, f.y - 0.06, 1.1] }];
    return { keys: [up, down], effort: hold(0.65), camera: { azimuth: 5, elevation: 15, distance: 3.4, height: 0.45 }, props, hands };
  },

  rotation(params = {}, id = '') {
    if (id === 'russian_twist') {
      // Plaka iki yan kenarından (hands.js RIM_PLATE), karnın önünde; dönüşün ucunda gövde o yana hafif eğilir, plaka kalçanın yanına
      // iner. Eskiden eller göğüs hizasında plakanın ön yüzünün ortasındaydı (denetim russian_twist #1–#2).
      const arms = bothArms(reach([0.16, 0.04, 0.22], [1, -1, 0]));
      const l = (side) => ({ thigh: dir(120, 8, side), shin: dir(52, 3, side), footLocal: [20, 0, 0] });
      // Kalça etiyle matta (kit.js restOn; eskiden kalça eklemi 10 cm'de, kalça eti matın 1,9 cm içindeydi).
      const mk = (t) => restOn(place(buildPose({ root: { rot: [-40, 0, 0] }, axial: { spine: [10, t / 2, t * -0.25], chest: [6, t, t * -0.25] }, arms, legs: { L: l('L'), R: l('R') } }), { at: ['thigh_L', 'thigh_R'], y: 0.1, z: 0 }));
      return { keys: [mk(-30), mk(30)], effort: (p) => 0.45 + 0.3 * Math.abs(Math.sin(2 * Math.PI * p)), camera: CAM.front, props: [{ type: 'plate', attach: 'hands' }] };
    }
    if (id === 'dumbbell_side_bend') {
      // Boştaki sol kol serbestçe yere sarkar (dünya dikeyi: gövde yana eğilince de aşağı bakar, gövdeyle birlikte yana açılmaz).
      // Eskiden el kulağın arkasındaydı.
      const mk = (b) => stand({ arms: pair(W([0.08, -1, 0.02]), W([0.06, -1, 0.02])), axial: { spine: [0, 0, b], chest: [0, 0, b * 0.8] } });
      // Boştaki elde de avuç uyluğa (nötr).
      return { keys: [mk(-10), mk(14)], effort: lift(0.25), camera: CAM.front, props: [{ type: 'dumbbell', attach: 'hand_R' }], hands: { L: { palm: [-1, 0, 0] } } };
    }
    if (id === 'band_torso_rotation' || id === 'machine_torso_rotation') {
      // Gövde döndürme (Vinstrup ve ark. 2015: 'soldan sağa', kalça sabit, kollar bükülmez): gövde sola dönük başlar,
      // sağa döner (bel ve sırt birlikte, toplam ~76°); leğen ve ayaklar yerinde. Lastikte ayakta, direk solda omuz hizasında,
      // kollar düz ve yatay, iki el lastiği göğsün önünde birlikte tutar. Makinede oturur, eller omuzların önündeki dikey
      // saplarda (dirsekler bükük, aşağı); sapların bağlı olduğu boyunduruk gövdeyle birlikte başın üstündeki eksende döner.
      const band = id === 'band_torso_rotation';
      const arms = band ? bothArms(reach([0.04, 0.26, 0.65], [1, -1, 0])) : bothArms(reach([0.19, 0.27, 0.34], [1, -1, -0.2]));
      const turn = (t) => ({ spine: [0, t * 0.45, 0], chest: [0, t * 0.55, 0] });
      const mk = (t) => (band ? stand({ legs: legs(4, -2, 'shoulder'), arms, axial: turn(t) }) : seated({ arms, axial: turn(t) }));
      const keys = [mk(TORSO_TURN), mk(-TORSO_TURN)];
      if (!band) return { keys, effort: lift(0.25), camera: CAM.front, props: [SEAT] };
      const F = fk(mk(0));
      const sh = F.pos.upperarm_L.clone().add(F.pos.upperarm_R).multiplyScalar(0.5);
      // Direk solda omuz hizasında, omuzların 0,95 m önünde (gövde sola dönük başlarken lastiğe bakar). Eskiden 0,35 m öndeydi: sağa
      // dönünce lastik sola-geriye çekiyor, sol ön kolun 2,8 cm içinden geçiyordu (çarpışma taraması 2026-12-19).
      const anchor = [sh.x + 1.1, sh.y, sh.z + 0.95].map((v) => Math.round(v * 1e3) / 1e3);
      return { keys, effort: lift(0.25), camera: CAM.front, props: [{ type: 'band', attach: 'hands', anchor }] };
    }
    if (id === 'pallof_press') {
      const mk = (a) => stand({ legs: legs(8, -4, 'wide'), arms: bothArms(a) });
      // Başlangıçta sap göğsün önünde, avuçlar ve sap (avuçtaki cep; D sapın çerçevesi ve kabloya giden halatlar avuçtan PALLOF_HANDLE
      // öteye uzanır) göğse yalnız değer: hedefin öne uzaklığı vücut
      // zarfından çözülür (zarf.js). Eskiden sabit 17 cm'ydi: sap göğsün 8 cm, eller 5 cm içindeydi (çarpışma taraması 2026-12-18).
      const near = (z) => reach([0.05, 0.17, z], [1, -1, -0.2]);
      const inChest = (z) => {
        const F = fk(mk(near(z))), pts = [];
        for (const s of ['L', 'R']) {
          for (const p of handPoints(F, s)) pts.push({ p });
          pts.push({ p: gripPoint(F, s, new THREE.Vector3()), r: PALLOF_HANDLE });
        }
        return zarfWorst(F, pts, ['chest', 'spine']).d - 0.005;
      };
      return {
        // Avuçlar sapın iki yanında (5 cm): eski hedefler (x 0,03–0,04) avuçları üst üste koyuyor, ara pozlarda eller çaprazlanıyordu.
        keys: [mk(near(inChest(0.17) > 0 ? solve(inChest, 0.17, 0.45) : 0.17)), mk(reach([0.05, 0.2, 0.6], [1, -1, 0]))],
        // Makara göğüs hizasında, uzanmış ellerle göğsün arasında (z 0,5): eskiden göğüs ekleminin hizasındaydı (z 0,15), kablo yana
        // giderken göğsün ve sağ ön kolun içinden geçiyordu.
        effort: lift(0.3, 0.35), camera: CAM.front, props: [{ type: 'cable', attach: 'hands', anchor: [-1.2, 1.25, 0.5] }],
      };
    }
    // Woodchopper: tek sap iki elde, kollar hep uzun (dirsek hafif bükük); eller sağ üstte makaraya doğru uzanmışken gövde dönerek
    // sol kalçanın önüne çapraz iner. Eskiden başlangıçta dirsekler 90° bükük, eller başın üstündeydi (lat pulldown gibi).
    // Yüksek makara sağ omzun dışında, 55 cm önde: altta kablo sol kalçadan sağ ön kolun önünden geçer (makara 20 cm öndeyken sağ ön
    // kolun 1,3 cm içinden geçiyordu; çarpışma taraması 2026-12-19).
    const body = (t, a) => stand({ legs: legs(10, -4, 'wide'), axial: { spine: [0, t * 0.6, 0], chest: [0, t, 0] }, arms: a });
    const mk = (t, mid, pole) => body(t, clasp((a) => body(t, a), mid, { L: pole, R: pole }));
    return {
      keys: [mk(-30, [-0.15, 0.62, 0.45], [1, -1, 0.3]), mk(25, [0.1, -0.18, 0.36], [1, -0.5, -0.5])],
      effort: lift(0.25), camera: CAM.front, props: [{ type: 'cable', attach: 'hands', grip: 'single', anchor: [-1.05, 2.1, 0.55] }],
    };
  },

  back_extension(params = {}, id = '') {
    if (id === 'bird_dog') {
      const armFwd = W([0.08, 0.05, 1]);
      const armDown = W([0.1, -1, 0.03], [0.08, -1, 0.03]);
      const back = (side) => ({ thigh: dir(-90, 4, side), shin: dir(-90, 2, side), footLocal: [20, 0, 0] });
      const down = (side) => kneeling(0)[side];
      const neutral = quadruped({});
      const a = quadruped({ arms: pair(armDown, armFwd), legs: { L: back('L'), R: down('R') } });
      const b = quadruped({ arms: pair(armFwd, armDown), legs: { L: down('L'), R: back('R') } });
      return {
        keys: [neutral, a, neutral, b], effort: (p) => 0.35 + 0.35 * Math.abs(Math.sin(2 * Math.PI * p)), camera: CAM.floor, props: [],
        // İlk yarıda sol bacak + sağ kol kalkar, ikinci yarıda sağ bacak + sol kol (kas boyaması o yarıda öbür yanı karartır).
        work: { phases: [{ from: 0, to: 0.5, legs: 'L', arms: 'R' }, { from: 0.5, to: 1, legs: 'R', arms: 'L' }] },
      };
    }
    // 45° sehpa: minder uylukların ön yüzünde, üst kenarı kalça ekleminin hemen altında (gövde minderin kenarından öne
    // katlanır); gövde aşağıdan bacaklarla aynı çizgiye kalkar. Minder uyluğa paralel (42°), yüzü uyluk ekseninden 7,5 cm.
    // Eskiden minder 25° yatık ve kalçanın 16 cm önündeydi: altta karın minderin içine giriyor, tepede uyluklar havada kalıyordu.
    const l = (side) => ({ ...straightLeg(dir(-45, 5, side)), footLocal: [-10, 0, 0] });
    // Eller başın arkasında, dirsekler yanda (Wu ve ark. EMG ölçümündeki kol duruşu). Kollar göğüste çaprazken üst kol kendi ekseninde
    // ~90° içe dönüyordu (avuç karşı omuza ancak böyle varır; dirsek yönüyle en az 86°): doğrusal deri bu dönmeyi deltoidde topluyor,
    // omuz "burgu gibi" görünüyordu (denetim back_extension #3). Bu duruşta üst kol neredeyse dönmeden (≤ 5°) kalkar.
    const arms = bothArms(reach([0.06, 0.42, -0.05], [1, 0, 0]));
    const mk = (flex) => place(buildPose({ root: { rot: [45, 0, 0] }, axial: { pelvis: [flex, 0, 0], neck: [-10, 0, 0] }, arms, legs: { L: l('L'), R: l('R') } }), { at: ['thigh_L', 'thigh_R'], y: 0.95, z: 0 });
    return {
      // Altta gövde minderin kenarından aşağı sarkar: kalça bacak çizgisinden ~92° bükülü (eskiden 67°: gövde yataya yalnız 24° eğikti).
      keys: [mk(97), mk(0)], effort: lift(0.45), camera: CAM.side,
      props: [{ type: 'hyper', attach: 'fixed', pos: [0, 0, -0.099], padY: 0.74, tilt: 42, ankle: [-0.62, 0.34] }, { type: 'roller', attach: 'ankles', side: 'back' }],
    };
  },

  carry(params = {}, id = '') {
    // Yürüyüş: adımlar sırayla; kollar yanda yükü taşır.
    const step = (a, b) => ({ [a]: leg(22, -2, a), [b]: leg(-18, -30, b, { foot: [25, 0, 0] }) });
    const arms = bothArms(ARMS.side);
    if (id === 'plate_pinch') {
      const mk = (p) => stand({ arms, axial: { pelvis: [p, 0, 0] } });
      return { keys: [mk(2), mk(3)], effort: hold(0.6), camera: CAM.front, props: [{ type: 'plate', attach: 'hand_L' }, { type: 'plate', attach: 'hand_R' }] };
    }
    const lean = params.unilateral ? { pelvis: [2, 0, 4], chest: [0, 0, 3] } : { pelvis: [2, 0, 0] };
    const mk = (a, b) => buildPose({ axial: lean, arms, legs: step(a, b) });
    const props = params.unilateral ? [{ type: 'dumbbell', attach: 'hand_R' }] : [{ type: 'dumbbell', attach: 'hand_L' }, { type: 'dumbbell', attach: 'hand_R' }];
    // Nötr tutuş: avuçlar gövdeye bakar, dambılın sapı öne doğru (yana değil).
    return { keys: [mk('L', 'R'), mk('R', 'L')], effort: hold(0.7), camera: CAM.side, props, palmDir: [[-1, 0, 0]] };
  },

  neck(params = {}, id = '') {
    // Boyun hareketleri gerçekteki gibi: sehpada yatarken minder omuzda biter, baş ve boyun boşta kalır; 5 kg'lık plaka
    // havluyla alına (öne bükme), enseye (arkaya açma) ya da şakağa (yana bükme) yaslanır ve elle tutulur.
    // Ayakta koşumda plaka başı saran kayıştan zincirle sarkar; eller dizlerde, sırt düz.
    const neckBend = (x, z = 0) => ({ neck: [x * 0.6, 0, z * 0.6], head: [x * 0.4, 0, z * 0.4] });
    if (id === 'band_neck_rotation') {
      const handsOnThighs = bothArms(reach([0.2, -0.28, 0.3], [1, 0, 0]));
      const mk = (t) => seated({ arms: handsOnThighs, axial: { neck: [0, t * 0.6, 0], head: [0, t * 0.4, 0] } });
      // Lastik yanda, alın hizasında bir direğe bağlı; baş lastiğin çektiği yandan öbür yana döner.
      const F = fk(mk(0));
      const strap = headPoint(F, STRAP.center);
      const anchor = [strap[0] + 0.85, strap[1], strap[2] + 0.1].map((v) => Math.round(v * 1e3) / 1e3);
      return { keys: [mk(30), mk(-40)], effort: lift(0.25), camera: { ...NECK_CAM, azimuth: 20, height: 1.0 }, props: [SEAT, { type: 'band', attach: 'head', anchor }] };
    }
    if (id === 'lateral_neck_flexion') {
      // Sağ yanına yatmış: sol el plakayı sol şakakta tutar, sağ kol sehpanın önünden aşağı sarkar.
      const legsSide = { L: { ...straightLeg([1, 0.02, 0.05]), footLocal: [10, 0, 0] }, R: { ...straightLeg([1, -0.02, 0.05]), footLocal: [10, 0, 0] } };
      const body = (z, arms) => place(sideLying('R', { arms, legs: legsSide, axial: neckBend(0, z), rhythm: false }), { at: ['pelvis', 'chest'], y: 0.62, z: 0 });
      const lower = reach([0.12, 0.05, 0.55], [1, -1, 0]);
      // Sol avuç plakanın dış yüzünde, üst yarısında (başın tepesine yakın): dirsek fazla kapanmaz.
      const g = HEAD_GEAR.side.pos;
      const onPlate = [g[0] + HEAD_PLATE.t / 2 + 0.012, g[1] + 0.06, g[2]];
      const mk = (z) => {
        const arms = handsOn((a) => body(z, a), (F) => ({ L: headWorld(F, onPlate) }), { L: [1, 0.3, 0.6] }, lower);
        return body(z, arms);
      };
      return {
        keys: [mk(15), mk(-35)], effort: lift(0.25), camera: { azimuth: 10, elevation: 16, distance: 2.8, height: 0.6 },
        props: [{ type: 'plate', attach: 'head', at: 'side' }, { type: 'pad', attach: 'under', side: 'right', end: 'shoulders' }],
        // Sol avuç başa (plakaya) bakar, baş eğildikçe onunla döner (orientPalm 'head'). Eskiden el yalnız konumlanıyordu (reach), avuç
        // yönü kolun kendi dönüşünde kalıyor, parmaklar plakanın 3,1 cm içine giriyordu (çarpışma taraması 2026-12-19).
        hands: { L: { palm: [-1, 0, 0], frame: 'head' } },
      };
    }
    // Plakayı iki elle tutma: avuçlar plakanın iki yanında, dış yüzünde; dirsekler yana açık. Omuz kuşağı ritmi kapalı
    // (rhythm: false): ritim omzu kaldırınca avuç plakadan 10 cm kayıyordu.
    const holdPlate = (body, at) => {
      const g = HEAD_GEAR[at].pos, out = at === 'front' ? 1 : -1, x = HEAD_PLATE.r - 0.025, z = g[2] + out * (HEAD_PLATE.t / 2 + 0.012);
      const pole = at === 'front' ? [1, 0, 0] : [1, 0.5, 0.5];
      return handsOn(body, (F) => ({ L: headWorld(F, [g[0] + x, g[1], z]), R: headWorld(F, [g[0] - x, g[1], z]) }), { L: pole, R: pole });
    };
    if (params.body === 'prone') {
      // Yüzüstü, minder omuzda biter: baş aşağı sarkar (öne bükük) ve enseden kalkar.
      const body = (f, arms) => place(prone({ legs: bodyLegs([20, 0, 0]), arms, axial: neckBend(f), rhythm: false }), { at: ['pelvis', 'chest'], y: 0.6, z: 0 });
      const mk = (f) => body(f, holdPlate((a) => body(f, a), 'back'));
      return {
        keys: [mk(40), mk(-30)], effort: lift(0.25), camera: { ...CAM.lying, azimuth: 70 },
        props: [{ type: 'plate', attach: 'head', at: 'back' }, { type: 'pad', attach: 'under', side: 'front', end: 'shoulders' }],
      };
    }
    if (params.body === 'supine') {
      // Sırtüstü, minder omuzda biter, ayaklar sehpada: baş geriye sarkar ve çene göğse gelir.
      const feetUp = legs(130, -15, 'narrow');
      const body = (f, arms) => supineBench({ legs: feetUp, arms, axial: neckBend(f), rhythm: false });
      const mk = (f) => body(f, holdPlate((a) => body(f, a), 'front'));
      return {
        keys: [mk(-35), mk(40)], effort: lift(0.25), camera: { ...CAM.lying, azimuth: 70 },
        props: [{ type: 'plate', attach: 'head', at: 'front' }, { type: 'pad', attach: 'under', side: 'back', end: 'shoulders' }],
      };
    }
    // Ayakta, boyun koşumu: dizler hafif bükük, kalçadan 45° öne eğik, sırt düz; eller dizlerin üstünde.
    const body = (f, arms) => buildPose({ legs: legs(22, -10, 'shoulder'), arms, axial: { pelvis: [45, 0, 0], ...neckBend(f) } });
    // Avuçlar diz kapağının hemen üstünde, uyluğun önünde.
    const onKnee = (F, s) => F.pos[`shin_${s}`].clone().lerp(F.pos[`thigh_${s}`], 0.15).add(new THREE.Vector3(0, 0.04, 0.07));
    const mk = (f) => body(f, handsOn((a) => body(f, a), (F) => ({ L: onKnee(F, 'L'), R: onKnee(F, 'R') }), { L: [1, 0, -0.4], R: [1, 0, -0.4] }));
    return { keys: [mk(30), mk(-40)], effort: lift(0.25), camera: NECK_CAM, props: [{ type: 'harness', attach: 'head' }] };
  },
};
