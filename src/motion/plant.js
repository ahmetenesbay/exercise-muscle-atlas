// Yerde duran ayaklar kaymaz. Eklem uzayında iki anahtar arasında dönen kalça, ayağı yolda yana savurur
// (çömelirken / sumo'da ayaklar 5–11 cm açılıp kapanır). Burada her ara pozda bacak (kalça 3 dönme + diz bükülmesi)
// ayağın yatay konumu ilk pozdakiyle aynı kalacak biçimde sayısal çözülür; ayağın dünyadaki duruşu (tabanı yere düz) korunur.
import * as THREE from 'three';
import { fk, unplant } from './fk.js';
import { samplePose, quat, euler } from './pose.js';
import { FOOT_HULL, hullLow } from './hulls.js';
import { kneePad, NORDIC_PAD } from './kit.js';

/** Ayakların yerde kaydığı (yürüme / koşu), yerden kalktığı ya da hareketin parçası olduğu hareketler: ayak sabitlemesi uygulanmaz. */
export const FEET_MOVE = new Set(['walking_lunge', 'sprint', 'step_up', 'jump_rope', 'mountain_climber', 'bicycle_crunch', 'dead_bug', 'bird_dog', 'bulgarian_split_squat', 'single_leg_romanian_deadlift', 'cable_knee_drive', 'cable_glute_kickback', 'lying_leg_raise', 'hanging_leg_raise', 'banded_lateral_walk', 'farmers_walk', 'suitcase_carry']);

const SIDES = ['L', 'R'];
const D2R = Math.PI / 180;
const _q = new THREE.Quaternion();
const DENSE = 24;

/** Bacak parametresi k: 0..2 uyluk yerel eksenleri etrafında dönme, 3 diz bükülmesi (radyan). */
function nudge(pose, s, k, a) {
  const joints = { ...pose.joints };
  if (k < 3) {
    const e = [0, 0, 0];
    e[k] = a / D2R;
    joints[`thigh_${s}`] = euler(quat(joints[`thigh_${s}`]).multiply(quat(e, _q)));
  } else {
    joints[`shin_${s}`] = euler(quat(joints[`shin_${s}`]).multiply(quat([a / D2R, 0, 0], _q)));
  }
  return { ...pose, joints };
}

/** n×n sistem (Gauss eleme). */
function linSolve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let m = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i];
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = b[i];
    for (let c = i + 1; c < n; c++) sum -= A[i][c] * x[c];
    x[i] = sum / A[i][i];
  }
  return x;
}

/** Ayak dünya duruşu korunur: ayak yerel dönüşü, yeni kaval dönüşüne göre yeniden hesaplanır. */
function keepFootWorld(oldPose, newPose) {
  const Fo = fk(oldPose), Fn = fk(newPose);
  const joints = { ...newPose.joints };
  for (const s of SIDES) joints[`foot_${s}`] = euler(Fn.quat[`shin_${s}`].clone().invert().multiply(Fo.quat[`foot_${s}`]));
  return { ...newPose, joints };
}

/**
 * Ayakların yatay konumu (x, z) hedefte kalacak biçimde bacakları çözer.
 * @param {import('./pose.js').Pose} pose @param {{L: THREE.Vector3, R: THREE.Vector3}} target dünya konumu
 */
export function solveFeet(pose, target) {
  const EPS = 0.02, LAMBDA = 0.05, MAXSTEP = 0.3;
  // Ayak sabitlemesi iki ayağı birlikte kaydırdığı için bacaklar birbirinden bağımsız çözülemez: kaydırma kök konumuna
  // sabitlenip çözülür, sonra sabitleme geri açılır (ayaklar hedefte olduğundan kaydırma değişmez).
  const base = unplant(pose);
  const at = (p) => { const F = fk(p); return { L: F.pos.foot_L, R: F.pos.foot_R }; };
  let p = base;
  for (let it = 0; it < 8; it++) {
    const g = at(p);
    const err = { L: [target.L.x - g.L.x, target.L.z - g.L.z], R: [target.R.x - g.R.x, target.R.z - g.R.z] };
    if (Math.max(Math.hypot(...err.L), Math.hypot(...err.R)) < 0.003) break;
    let next = p;
    for (const s of SIDES) {
      const cols = [0, 1, 2, 3].map((k) => { const g2 = at(nudge(p, s, k, EPS))[s]; return [(g2.x - g[s].x) / EPS, (g2.z - g[s].z) / EPS]; });
      const A = [0, 1].map((r) => [0, 1].map((c) => cols.reduce((sum, v) => sum + v[r] * v[c], 0) + (r === c ? LAMBDA * LAMBDA : 0)));
      const y = linSolve(A, err[s].slice());
      for (let k = 0; k < 4; k++) next = nudge(next, s, k, Math.max(-MAXSTEP, Math.min(MAXSTEP, cols[k][0] * y[0] + cols[k][1] * y[1])));
    }
    p = next;
  }
  return { ...keepFootWorld(base, p), root: pose.root, plant: pose.plant };
}

/**
 * Tüm anahtarlarda ayaklar yerdeyse ve ayak hareketi hareketin parçası değilse (feetMove: yürüyüş, topuk kaldırma…) ayak konumlarını
 * ilk pozdakine sabitler; anahtarlara ve yoğun örneklere (keys.dense) uygular.
 * @param {import('./patterns.js').Motion} motion
 */
export function plantFeet(motion) {
  if (!motion.keys.every((k) => k.plant === 'feet')) return motion;
  const F0 = fk(samplePose(motion.keys, 0));
  const target = { L: F0.pos.foot_L.clone(), R: F0.pos.foot_R.clone() };
  const keys = motion.keys.map((k) => solveFeet(k, target));
  keys.dense = Array.from({ length: DENSE }, (_, i) => solveFeet(samplePose(motion.keys, i / DENSE), target));
  return { ...motion, keys };
}

/**
 * Ayak zeminin içinden geçmez. Kalıp ayağı yere dayayarak yerleştirir (ayak sabitlemesi, ayak ucu / diz üstü çözümleri); havadaki ya da
 * yerde yatan ayak ise eklem uzayındaki ara pozlarda ya da sabit bir bilek açısıyla zemine girebiliyordu (adım atan / geri savrulan ayak:
 * kickback, diz sürüşü, tek bacak RDL, koşu; diz üstünde ayak). Burada her sık örnekte zeminin altına inen ayak, bilekten (yerel x)
 * en küçük açıyla döndürülüp zeminin üstüne alınır; ayak sabitlemeli pozlara dokunulmaz (fk.js plantShift tabanı yere oturtur).
 * Zemin: mat varsa üst yüzü (1 cm). Kural testi: floor-clearance.test.js.
 * @param {import('./patterns.js').Motion} motion
 */
export function clearFloor(motion) {
  const floor = (motion.props ?? []).some((p) => p.type === 'mat') ? 0.01 : 0;
  const samples = motion.keys.dense ?? Array.from({ length: DENSE }, (_, i) => samplePose(motion.keys, i / DENSE));
  const all = [...motion.keys, ...samples].filter((p) => p.plant !== 'feet');
  const turned = (p, j, a) => { const e = p.joints[j] ?? [0, 0, 0]; return { ...p, joints: { ...p.joints, [j]: [e[0] + a, e[1], e[2]] } }; };
  const gapOf = (p, s, a) => hullLow(fk(turned(p, `foot_${s}`, a)), `foot_${s}`, FOOT_HULL) - (floor + CLEAR_GAP);
  // Ayak bileği eklem sınırında kalır (anatomy.js ROM ankle_dorsi -55..45, 0,5° pay).
  const inRom = (p, s, a) => { const d = dorsi(turned(p, `foot_${s}`, a), s); return d >= -54.5 && d <= 44.5; };
  /** Ayağı `dir` yönünde zeminin üstüne alan en küçük açı; yoksa o yönde ayağın en yüksek kaldığı açı (ok: false). */
  const need = (p, s, dir) => {
    let top = gapOf(p, s, 0), at = 0;
    for (let a = 2; a <= 70; a += 2) {
      if (!inRom(p, s, dir * a)) break;
      const g = gapOf(p, s, dir * a);
      if (g >= 0) {
        let lo = dir * (a - 2), hi = dir * a;
        for (let k = 0; k < 14; k++) { const m = (lo + hi) / 2; if (gapOf(p, s, m) < 0) lo = m; else hi = m; }
        return { a: hi, ok: true };
      }
      if (g > top) { top = g; at = dir * a; }
    }
    return { a: at, ok: false, top };
  };
  const turn = {};
  for (const s of SIDES) {
    const bad = all.filter((p) => gapOf(p, s, 0) < -CLEAR_TOL - CLEAR_GAP);
    if (!bad.length) continue;
    // Yön bütün hareket için bir kez seçilir (örnekten örneğe yön değişirse ayak sıçrar): bütün evreleri temizleyen, en az dönen yön;
    // hiçbiri temizlemiyorsa ayağı en yüksekte tutan.
    const score = (dir) => {
      const r = bad.map((p) => need(p, s, dir));
      return { fails: r.filter((x) => !x.ok).length, worst: Math.max(...r.map((x) => Math.abs(x.a))), low: Math.min(...r.map((x) => (x.ok ? 0 : x.top))) };
    };
    const [u, d] = [score(1), score(-1)];
    turn[s] = u.fails !== d.fails ? (u.fails < d.fails ? 1 : -1) : u.fails ? (u.low >= d.low ? 1 : -1) : u.worst <= d.worst ? 1 : -1;
  }
  if (!Object.keys(turn).length) return motion;
  const fix = (p) => {
    if (p.plant === 'feet') return p;
    let q = p;
    for (const s of Object.keys(turn)) {
      if (gapOf(q, s, 0) >= -CLEAR_TOL - CLEAR_GAP) continue;
      q = turned(q, `foot_${s}`, need(q, s, turn[s]).a);
    }
    return q;
  };
  const keys = motion.keys.map(fix);
  keys.dense = samples.map(fix);
  return { ...motion, keys };
}
/** Ayak bileği dorsifleksiyonu (derece, ayak ucu yukarı +; anatomy.js measure ile aynı tanım). */
const dorsi = (p, s) => {
  const F = fk(p), f = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat[`shin_${s}`].clone().invert().multiply(F.quat[`foot_${s}`]));
  return Math.atan2(f.y, f.z) / D2R;
};
/** Zemin altı payı (m): bundan sığ temas düzeltilmez; düzeltilen ayak zeminin bu kadar üstüne alınır. */
const CLEAR_TOL = 0.003, CLEAR_GAP = 0.002;
/**
 * Diz üstü hareketlerde dizler ara pozlarda da matta kalır. Anahtarlar dizler matta yerleştirilir (core.js onKnees), ama kök konumu
 * ve dönmesi anahtarlar arasında ayrı ayrı ara değerlenince diz yayı çizer: ab wheel'de diz eklemi uzanışın ortasında matın 6 cm
 * altına iniyordu. Her anahtarda en alçak diz matta (3 cm içinde) ise her sık örnek, alçaktaki dizin altı ilk anahtardakiyle aynı
 * yükseklikte ve iki dizin ortası aynı yerde kalacak biçimde kaydırılır.
 * @param {import('./patterns.js').Motion} motion
 */
export function keepKnees(motion) {
  // Dizlerin dayandığı yüzey: mat (1 cm), nordic istasyonunun diz minderi (NORDIC_PAD) ya da yer.
  const props = motion.props ?? [];
  const floor = props.some((p) => p.type === 'mat') ? 0.01 : props.some((p) => p.variant === 'nordic') ? NORDIC_PAD : 0;
  const knees = (p) => { const F = fk({ ...p, plant: null }); return [kneePad(F, 'L'), kneePad(F, 'R')]; };
  const low = (k) => Math.min(k[0].y, k[1].y);
  if (!motion.keys.every((p) => p.plant !== 'feet' && low(knees(p)) < floor + 0.03)) return motion;
  const k0 = knees(motion.keys[0]), y0 = low(k0), x0 = (k0[0].x + k0[1].x) / 2, z0 = (k0[0].z + k0[1].z) / 2;
  const fix = (p) => {
    const k = knees(p), r = p.root.pos;
    return { ...p, root: { ...p.root, pos: [r[0] + x0 - (k[0].x + k[1].x) / 2, r[1] + y0 - low(k), r[2] + z0 - (k[0].z + k[1].z) / 2] } };
  };
  const samples = motion.keys.dense ?? Array.from({ length: DENSE }, (_, i) => samplePose(motion.keys, i / DENSE));
  const keys = motion.keys.map(fix);
  keys.dense = samples.map(fix);
  return { ...motion, keys };
}
