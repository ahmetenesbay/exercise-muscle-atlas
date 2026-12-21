// Hareket kalıpları: katalogdaki pattern + params → döngü anahtar pozları, zorlanma eğrisi, kamera, aletler.
// Bir tekrar REP_SECONDS sürer; evre 0..1. Anahtarlar eşit aralıklı (bkz. samplePose).
import * as THREE from 'three';
import { buildPose, legs, bothArms, pair, reach, ARMS, RACK, bell, lift, CAM } from './kit.js';
import { LEGS, hackSquat } from './patterns/legs.js';
import { PUSH } from './patterns/push.js';
import { PULL } from './patterns/pull.js';
import { ARMS_PATTERNS } from './patterns/arms.js';
import { CORE } from './patterns/core.js';
import { fitHands, handFitter, cableAligner, gripPoint } from './hands.js';
import { CRATE_RUBBER } from './props.js';
import { samplePose } from './pose.js';
import { addEquipment, MACHINE_OF, seatMachinePads, seatFixedPads } from './equipment.js';
import { rigidify } from './rigid.js';
import { plantFeet, FEET_MOVE, clearFloor, keepKnees } from './plant.js';
import { clearBody } from './clear-body.js';
import { fk } from './fk.js';

export { dir, reach, BACK_BAR, SHOULDER_L, UPPER_ARM, FOREARM } from './kit.js';

/**
 * Aletler: type barbell|ez_bar|dumbbell|kettlebell|plate|bench|pad|box|pullup_bar|dip_bars|roller|platform|cable|band;
 * attach: back|hands|hand_L|hand_R|seat|under|fixed|dip|ankles|knees|feet|head|foot_R (+ anchor: kablo/lastik ucu, dünya).
 * @typedef {{ type: string, attach: string, side?: 'back'|'front', anchor?: number[], pos?: number[], size?: number[] }} PropSpec
 * @typedef {{ keys: import('./pose.js').Pose[], effort: (phase: number) => number,
 *             camera: { azimuth: number, elevation: number, distance: number, height: number }, props: PropSpec[] }} Motion
 */

/** Her kalıp (ayarlar, hareket kimliği) → döngü. Kimlik aynı ayarlı hareketleri ayırt eder (ör. RDL / deadlift). */
/** @type {Record<string, (params: Record<string, any>, id?: string) => Motion>} */
const RAW = {
  squat(params = {}, id = '') {
    const stance = params.stance ?? 'shoulder';
    const full = params.depth !== 'partial';
    const load = params.load ?? 'bodyweight';
    const camera = { azimuth: 55, elevation: 6, distance: 3.6, height: 0.8 };
    if (id === 'sissy_squat') {
      // Sissy squat: dizler çok öne gider, topuklar kalkar; gövde uyluklarla aynı çizgide geriye yatar.
      const arms = bothArms(ARMS.reach);
      const top = buildPose({ axial: { pelvis: [2, 0, 0] }, legs: legs(0, 0, 'narrow'), arms });
      const footUp = (l) => ({ ...l, L: { ...l.L, foot: [45, 5, 0] }, R: { ...l.R, foot: [45, -5, 0] } });
      const bottom = buildPose({ axial: { pelvis: [-40, 0, 0], neck: [10, 0, 0] }, legs: footUp(legs(48, -72, 'narrow')), arms });
      return { keys: [top, bottom], effort: (p) => Math.max(0.15 + 0.3 * Math.sin(Math.PI * p), 0.15 + 0.85 * bell(p, 0.56, 0.15)), camera, props: [] };
    }
    // Hack squat makinesi: gövde sabit açıyla sırt pedinde, leğen kızak boyunca iner (legs.js hackSquat).
    if (load === 'machine') return hackSquat();
    const front = id === 'front_squat';
    const lean = front ? 0.45 : load === 'barbell' ? 1 : 0.7; // sırtta bar gövdeyi daha çok öne eğdirir; ön squat dik
    const arms = front ? ARMS.frontRack : load === 'machine' ? ARMS.padGrip : load === 'barbell' ? ARMS.backRack
      : load === 'dumbbell' || load === 'kettlebell' ? ARMS.hang : ARMS.reach;
    const head = { neck: [-12, 0, 0], head: [-8, 0, 0] };
    const shrug = front ? { clavicle_L: [0, -RACK.clav[0], RACK.clav[1]], clavicle_R: [0, RACK.clav[0], -RACK.clav[1]] } : {};
    // Ön rafta bilek geriye açılır (RACK.wrist); sırttaki barda el duruşu hands.js onBackBar'da (bara üstten oturur).
    const grip = front ? { hand_L: [RACK.wrist, 0, 0], hand_R: [RACK.wrist, 0, 0] } : {};
    const top = buildPose({ axial: { pelvis: [4, 0, 0], ...head, ...shrug }, legs: legs(0, 0, stance), arms: bothArms(arms), joints: grip });
    const bottom = buildPose({
      axial: { pelvis: [30 * lean, 0, 0], spine: [8 * lean, 0, 0], chest: [6 * lean, 0, 0], neck: [-22, 0, 0], head: [-14, 0, 0], ...shrug },
      legs: full ? legs(front ? 105 : 98, front ? -32 : -28, stance, 4) : legs(62, -18, stance, 2),
      arms: bothArms(arms),
      joints: grip,
    });
    const props = front ? [{ type: 'barbell', attach: 'hands' }]
      : load === 'barbell' ? [{ type: 'barbell', attach: 'back' }]
      : load === 'dumbbell' || load === 'kettlebell' ? [{ type: 'dumbbell', attach: 'hands' }] : [];
    return {
      keys: [top, bottom],
      // İnişte orta, kalkışın ilk yarısında en yüksek, tepede düşük.
      effort: (p) => Math.max(0.15 + 0.3 * Math.sin(Math.PI * p), 0.15 + 0.85 * bell(p, 0.56, 0.15)),
      camera,
      props,
    };
  },

  overhead_press(params = {}, id = '') {
    const seated = params.body === 'seated';
    const load = params.load ?? 'barbell';
    const dumbbell = load === 'dumbbell' || load === 'kettlebell';
    const lower = seated ? legs(88, 0, 'seat') : legs(0, 0, 'shoulder');
    const axial = { pelvis: seated ? [-4, 0, 0] : [2, 0, 0], chest: [-4, 0, 0] };
    if (params.unilateral) {
      // Landmine press: sağ el barın ucunu omuz önünden çapraz yukarı-öne iter; sol el kalçada.
      const pose = (a) => buildPose({ axial: { pelvis: [8, 0, 0], chest: [0, 8, 0] }, legs: legs(6, -3, 'shoulder'), arms: pair(ARMS.hip, a) });
      return {
        keys: [pose(reach([0.2, 0.26, 0.16], [1, -1, -0.2])), pose(reach([0.12, 0.6, 0.5], [1, -0.5, 0]))],
        effort: lift(0.22), camera: CAM.side, props: [{ type: 'landmine', attach: 'hand_R', anchor: [0.1, 0.03, 1.5] }],
      };
    }
    const pose = (a, head = {}) => buildPose({ axial: { ...axial, ...head }, legs: lower, arms: bothArms(a) });
    const arnold = id === 'arnold_press';
    const bottom = pose(dumbbell ? (arnold ? ARMS.arnoldBottom : ARMS.dbBottom) : ARMS.pressRack);
    // Bar yüzün önünden geçer: ortada avuçlar çenenin önünde, baş hafif geriye çekilir (eskiden bar yüzün içinden geçiyordu).
    const mid = dumbbell ? pose(ARMS.pressMid) : pose(reach([0.25, 0.4, 0.27], [0.5, -1, 0.3]), { neck: [-10, 0, 0], head: [-8, 0, 0] });
    const top = pose(dumbbell ? ARMS.dbTop : ARMS.pressTop);
    // Avuç yönü (göğüs çerçevesi, x yan): pres boyunca öne; Arnold'da yüze bakıştan öne doğru dönerek.
    // Arnold: altta avuçlar yüze (geriye), yükselirken içe dönerek öne (eskiden altta avuçlar içe bakıyordu, dönüş 90°'de kalıyordu).
    const palmDir = !dumbbell ? undefined : arnold ? [[-0.15, 0, -1], [-1, 0, 0.3], [0, 0, 1], [-1, 0, 0.3]] : [[0, 0, 1]];
    const props = [];
    if (load === 'barbell' && !params.unilateral) props.push({ type: 'barbell', attach: 'hands' });
    if (dumbbell) props.push({ type: 'dumbbell', attach: 'hand_L' }, { type: 'dumbbell', attach: 'hand_R' });
    // Oturarak dambıl presi dik ayarlı sehpada: sırt minderi + uyluk altında oturak (eskiden sırtsız tabure; 2026-12-18 omuz denetimi D4).
    if (seated) props.push(dumbbell ? { type: 'pad', attach: 'under', side: 'back', hipSeat: true } : { type: 'bench', attach: 'seat' });
    return {
      keys: [bottom, mid, top, mid],
      palmDir,
      // İtiş (0→0.5) başında en zor, kilitte azalır; indirişte orta.
      effort: (p) => Math.max(0.2 + 0.35 * Math.sin(Math.PI * p), 0.2 + 0.8 * bell(p, 0.18, 0.12)),
      camera: { azimuth: 35, elevation: 4, distance: 3.7, height: seated ? 0.95 : 1.1 },
      props,
    };
  },
  ...LEGS,
  ...PUSH,
  ...PULL,
  ...ARMS_PATTERNS,
  ...CORE,
};

/** Kalıplar + aletler (kule, makine) + el duruşları (tutma, yere basma). */
/** Yerde (her anahtarda göğüs yere yakın ya da dizler yerde; altında sehpa / minder yok) yapılan hareketlerin altına mat serilir. */
const SUPPORTS = new Set(['pad', 'bench', 'box', 'ball', 'machine', 'seat', 'mat']);
function withMat(m) {
  if ((m.props ?? []).some((p) => SUPPORTS.has(p.type) || p.variant === 'nordic')) return m;
  const low = m.keys.every((k) => { const F = fk(k); return F.pos.chest.y < 0.75 || (F.pos.shin_L.y < 0.12 && F.pos.shin_R.y < 0.12); });
  return low ? { ...m, props: [...(m.props ?? []), matUnder(m.keys)] } : m;
}

/**
 * Minderin yeri ve yönü hareketin kendi pozlarından: uzun kenar ilk pozdaki leğen→boyun yönünde, merkez vücudun bu eksen ve
 * yan eksen boyunca kapladığı aralığın ortasında. Oynatıcı önceki hareketten geçerken ilk yerleştirme başka bir pozda olur;
 * minder eskiden o poza kilitleniyordu (yan yatışta minder çapraz ya da vücudun dışında kalıyordu).
 */
function matUnder(keys) {
  const F0 = fk(keys[0]);
  const d = F0.pos.neck.clone().sub(F0.pos.pelvis).setY(0);
  const yaw = d.lengthSq() > 0.01 ? Math.atan2(d.x, d.z) : 0;
  const along = { x: Math.sin(yaw), z: Math.cos(yaw) }, across = { x: Math.cos(yaw), z: -Math.sin(yaw) };
  const span = (u) => { let lo = Infinity, hi = -Infinity; for (const k of keys) for (const j of ['pelvis', 'neck', 'head', 'shin_L', 'shin_R', 'foot_L', 'foot_R', 'chest']) { const p = fk(k).pos[j]; const t = p.x * u.x + p.z * u.z; lo = Math.min(lo, t); hi = Math.max(hi, t); } return (lo + hi) / 2; };
  const a = span(along), c = span(across);
  const r = (v) => Math.round(v * 1e3) / 1e3;
  return { type: 'mat', attach: 'floor', pos: [r(a * along.x + c * across.x), r(a * along.z + c * across.z)], yaw: r((yaw * 180) / Math.PI) };
}

/**
 * Tek taraflı harekette çalışan uzuv (kas boyaması dinlenen yanı karartır: strain-profile.js). Kalıp `work` yazmışsa o geçerli
 * (ör. tek bacak RDL: yere basan sol bacak, dambıl sağ elde); yazmamışsa yük tek elde ya da tek ayaktaysa o uzuv.
 * @param {Motion & { work?: { arms?: 'L'|'R', legs?: 'L'|'R' } }} m
 */
function workingLimbs(m) {
  const at = new Set((m.props ?? []).map((p) => p.attach));
  const one = (L, R, both) => (both.some((b) => at.has(b)) ? undefined : at.has(R) && !at.has(L) ? 'R' : at.has(L) && !at.has(R) ? 'L' : undefined);
  const work = { arms: one('hand_L', 'hand_R', ['hands']), legs: one('foot_L', 'foot_R', ['feet', 'ankles']), ...m.work };
  for (const k of Object.keys(work)) if (!work[k]) delete work[k];
  return Object.keys(work).length ? work : undefined;
}

export const PATTERNS = Object.fromEntries(Object.entries(RAW).map(([name, fn]) => [name, (params, id) => {
  const made = fn(params, id);
  const work = workingLimbs(made);
  const raw = addEquipment(withMat(work ? { ...made, work } : made), id);
  const m = fitHands(raw, id);
  // Sert aletler (bar genişliği, makine kolu) el duruşları oturduktan sonra tutma noktalarına göre düzeltilir.
  const rigid = rigidify(m, raw, MACHINE_OF[id], handFitter(raw, id));
  // Yerde duran ayaklar kaymaz (ayak hareketi kalıbın parçası olan hareketler hariç).
  const out = FEET_MOVE.has(id) ? rigid : plantFeet(rigid);
  // Kablo sapı kabloya dik: anahtarlara ve sık örneklere (ara pozlar) uygulanır.
  const align = cableAligner(out);
  if (!align) return finish(out, id);
  const dense = align(Array.from({ length: 24 }, (_, i) => samplePose(out.keys, i / 24)));
  const n = out.keys.length;
  // Anahtarlar: kendi evrelerine en yakın sık örneğin duruşunu alır (aynı çözüm kolu → sıçrama yok).
  const keys = out.keys.map((k, i) => ({ ...k, joints: { ...dense[Math.round((i / n) * 24) % 24].joints } }));
  keys.dense = dense;
  return finish({ ...out, keys }, id);
}]));
/**
 * Son adım: diz üstünde dizler matta, ayaklar zeminin üstünde (plant.js); kol ve eldeki yük vücudun dışında (clear-body.js; makineler
 * hariç); makinenin sırt / göğüs pedi vücuda yaslı (equipment.js).
 */
const finish = (m, id) => { const f = seatFixedPads(barBlocks(clearFloor(keepKnees(m)))); return clearBody(MACHINE_OF[id] ? seatMachinePads(f) : f); };

/** Olimpik barın büyük plakası: yarıçap ve bar merkezinden uzaklık (m; props.js barbell). */
const PLATE_R = 0.225, PLATE_X = 0.723;
/**
 * `blocks: true` barbell (rack pull): bar ilk pozda iki bloğun üstünde; plakalar blokların kauçuk yüzüne oturur. Bloklar ellerin son
 * yerinden (eller rigidify'da yerleşir; kalıptaki poz barı 6 cm başka yerde gösteriyordu). Kural testi: form.test.js rack pull.
 */
function barBlocks(m) {
  if (!(m.props ?? []).some((p) => p.type === 'barbell' && p.blocks)) return m;
  const F = fk(m.keys[0]);
  const bar = gripPoint(F, 'L', new THREE.Vector3()).add(gripPoint(F, 'R', new THREE.Vector3())).multiplyScalar(0.5);
  const h = bar.y - PLATE_R - CRATE_RUBBER;
  const blocks = [-1, 1].map((k) => ({ type: 'box', attach: 'fixed', pos: [bar.x + k * PLATE_X, 0, bar.z], size: [0.2, h, 0.36] }));
  return { ...m, props: [...m.props, ...blocks] };
}
