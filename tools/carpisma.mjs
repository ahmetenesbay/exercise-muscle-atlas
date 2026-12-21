#!/usr/bin/env node
// Çarpışma tarayıcısı: katalogdaki her hareketin her evresinde vücudun kendi içinden (uzuv uzva), aletin / makinenin içinden ve
// zeminin altından geçtiği yerleri sayıyla bulur. Yalnız tespit: hiçbir dosyayı düzeltmez.
//
//   node tools/carpisma.mjs                 → raporlar/carpisma.md (+ carpisma.json)
//   node tools/carpisma.mjs push_up plank   → yalnız bu hareketler, rapor yazılmaz, konsola özet
//
// Yöntem
// - Vücut hacmi: her kemik (21 ana eklem) için bağlama duruşundaki deri ağırlıklı model köşelerinden (kas + tendon + kemik; sahnedeki
//   ağırlık düzeltmeleri uygulanmış) "eksen çevresi zarf": kemiğe baskın bağlı köşeler kemik ekseni boyunca 1 cm'lik dilimlere ve
//   10°'lik açılara bölünür, her bölmede en dıştaki köşenin eksene uzaklığı zarfın yarıçapıdır. Bir nokta kemiğin o evredeki çerçevesine
//   taşınır; gömülme = zarf yarıçapı − noktanın eksene uzaklığı (artı: içeride). Ön kol çerçevesi pronasyonun yarısını taşıyan
//   yardımcı kemikten (twist-bones.js) alınır.
// - Vücut noktaları: aynı köşeler 1 cm'lik ızgarada seyreltilip (kemik başına) sahnedeki gibi doğrusal deriyle pozlanır.
// - Alet: her evrede aletler oynatıcıdaki gibi kurulur ve yerleştirilir (createProp / placeProp); görünür her üçgenin yüzeyi dünyada
//   1 cm aralıkla örneklenir. Örnek noktası bir kemik zarfının içindeyse gömülmedir. Minder kutuları (userData.box) için ters yön de
//   sınanır: vücut noktası kutunun içindeyse (uzuv minderin içinde kalmış olabilir).
// - Zemin: vücut noktasının y'si zeminin (mat varsa mat üstü, 1 cm) altındaysa.
// - Vücut–vücut: A kemiğinin vücut noktaları B kemiğinin zarfında; komşu eklemler (ve omuz / kalça kökleri) hariç.
// Eşikler ve yanlış alarm ayıklaması: raporlar/carpisma.md.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { PATTERNS } from '../src/motion/patterns.js';
import { samplePose } from '../src/motion/pose.js';
import { fk, BIND_POS, PARENT } from '../src/motion/fk.js';
import { createProp, placeProp } from '../src/motion/props.js';
import { gripFrom } from '../src/motion/hands.js';
import { withTwist, baseJoint } from '../src/twist-bones.js';
import { fixMuscleWeights } from '../src/skin-weights.js';
import { loadBody, skinMatrices } from '../src/tests/helpers/body-model.js';
import * as MAT from '../src/motion/gear/mat.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const catalog = JSON.parse(readFileSync(new URL('../src/data/exercises.json', import.meta.url), 'utf8'));

/** Evre sayısı (0, 1/16 … 15/16). */
export const PHASES = 16;
/**
 * Hata eşikleri (m). gear: sert alet (minder, bar, makine) — oturulan / yaslanılan yüzeyde yumuşak doku bu kadar ezilebilir.
 * line: ince çizgi (kablo, lastik, halat): bundan derin giren çizgi uzvun içinden geçiyordur. body: uzuv uzva. floor: zemin altı.
 */
export const LIMITS = { gear: 0.015, line: 0.01, body: 0.02, floor: 0.015 };
/** El / parmak zarfında, o elin avuç tutma noktasına bu kadar yakın alet noktası tutulan sap sayılır (avuç–tutamak teması hata değil). */
export const GRIP_FREE = 0.08;
/**
 * Kök bölgeleri: üst kolun omuzdan, uyluğun kalçadan bu uzaklık içindeki kısmı gövdeyle (ve uyluk karşı uylukla) sınanmaz
 * (koltuk altı, kasık: zarflar burada doğal olarak örtüşür).
 */
export const ROOT_FREE = { upperarm: 0.12, thigh: 0.15 };
/** Yakın zamanda başka bir modelcinin dokunduğu hareketler (rapor işaretler). */
export const IN_PROGRESS = Object.fromEntries([
  ['mountain_climber', 'zemin desteği a63bb02\'de düzeltildi; kalan olay yeni'],
  ['barbell_upright_row', 'upright row tepesi a63bb02\'de düzeltildi'],
  ...['wrist_curl', 'reverse_wrist_curl', 'band_finger_extension', 'dumbbell_pronation', 'dumbbell_supination'].map((id) => [id, 'dayalı ön kol a63bb02\'de düzeltildi']),
  ...['plank', 'push_up', 'close_grip_push_up', 'scapular_push_up', 'bird_dog', 'stomach_vacuum', 'side_plank', 'ab_wheel_rollout'].map((id) => [id, 'zemin desteği a63bb02\'de ayarlandı (değme); gömülme sınanmamıştı']),
]);

const SIDES = ['L', 'R'];
export const BONES = ['pelvis', 'spine', 'chest', 'neck', 'head',
  ...SIDES.flatMap((s) => ['clavicle', 'upperarm', 'forearm', 'hand', 'fingers', 'thigh', 'shin', 'foot'].map((b) => `${b}_${s}`))];
const BI = Object.fromEntries(BONES.map((b, i) => [b, i]));
const kindOf = (b) => b.replace(/_[LR]$/, '');
const sideOf = (b) => (/_([LR])$/.exec(b) ?? [])[1] ?? null;
const TR = { pelvis: 'leğen/kalça', spine: 'bel/karın', chest: 'göğüs/sırt', neck: 'boyun', head: 'baş', clavicle: 'omuz kuşağı', upperarm: 'üst kol', forearm: 'ön kol', hand: 'el', fingers: 'parmaklar', thigh: 'uyluk', shin: 'baldır/kaval', foot: 'ayak' };
/** Kemiğin okunur adı: "sağ ön kol". */
export const boneName = (b) => (sideOf(b) ? `${sideOf(b) === 'L' ? 'sol' : 'sağ'} ` : '') + TR[kindOf(b)];

const DT = 0.01, NTH = 36, VOX = 0.01, SAMPLE = 0.01, CELL = 0.08;
const TORSO = new Set(['pelvis', 'spine', 'chest', 'neck', 'head']);

// ---------- Vücut ----------

/** Zarf ekseni yönü (bağlama uzayı). */
function axisOf(b, verts) {
  const k = kindOf(b), s = sideOf(b);
  const v = (j) => new THREE.Vector3(...BIND_POS[j]);
  const child = { pelvis: 'spine', spine: 'chest', chest: 'neck', neck: 'head', clavicle: 'upperarm', upperarm: 'forearm', forearm: 'hand', hand: 'fingers', thigh: 'shin', shin: 'foot' }[k];
  if (child) return v(s ? `${child}_${s}` : child).sub(v(b)).normalize();
  if (k === 'head') return new THREE.Vector3(0, 1, 0);
  if (k === 'fingers') return v(`fingers_${s}`).sub(v(`hand_${s}`)).normalize();
  // Ayak: köşelerin ana ekseni (topuktan parmak ucuna), öne bakan yönde.
  const c = verts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / verts.length);
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of verts) { const d = [p.x - c.x, p.y - c.y, p.z - c.z]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += d[i] * d[j]; }
  let a = new THREE.Vector3(0, 0, 1);
  for (let it = 0; it < 50; it++) a = new THREE.Vector3(C[0][0] * a.x + C[0][1] * a.y + C[0][2] * a.z, C[1][0] * a.x + C[1][1] * a.y + C[1][2] * a.z, C[2][0] * a.x + C[2][1] * a.y + C[2][2] * a.z).normalize();
  return a.z < 0 ? a.negate() : a;
}

/** Boş açı bölmesi en çok bu kadar bölmelik boşlukta komşularından doldurulur; daha geniş boşlukta o yönde doku yok (0). */
const MAX_GAP = 3;
/** Bölmeleri boş kalan açıları komşulardan doldurur (dairesel doğrusal ara değer, dar boşlukta); boş iç dilimi komşu dilimden. */
function fillProfile(r, nT) {
  const empty = [];
  for (let i = 0; i < nT; i++) {
    const row = r.subarray(i * NTH, (i + 1) * NTH);
    const full = [];
    for (let j = 0; j < NTH; j++) if (row[j] > 0) full.push(j);
    if (full.length === 0) { empty.push(i); continue; }
    const out = row.slice();
    for (let j = 0; j < NTH; j++) {
      if (row[j] > 0) continue;
      let lo = j, hi = j;
      while (!(row[((lo % NTH) + NTH) % NTH] > 0)) lo--;
      while (!(row[hi % NTH] > 0)) hi++;
      if (hi - lo - 1 > MAX_GAP) continue;
      const a = row[((lo % NTH) + NTH) % NTH], b = row[hi % NTH];
      out[j] = a + (b - a) * ((j - lo) / (hi - lo));
    }
    row.set(out);
  }
  // Boş iç dilim (iki dolu dilim arasında): komşu dilimlerin bölme bölme küçüğü.
  for (const i of empty) {
    let lo = i - 1, hi = i + 1;
    while (lo >= 0 && empty.includes(lo)) lo--;
    while (hi < nT && empty.includes(hi)) hi++;
    if (lo < 0 || hi >= nT) continue;
    for (let j = 0; j < NTH; j++) r[i * NTH + j] = Math.min(r[lo * NTH + j], r[hi * NTH + j]);
  }
}

let BODY = null;
/** Model bir kez okunur: kemik zarfları ve seyreltilmiş vücut noktaları. */
export async function prepareBody() {
  if (BODY) return BODY;
  const body = await loadBody();
  const jointOf = body.jointOf;
  const baseIdx = jointOf.map((j) => BI[baseJoint(j)]);
  const byBone = BONES.map(() => []);
  const probe = { bind: [], si: [], sw: [], bone: [] };
  const seen = new Set();
  const w = new Float32Array(BONES.length);
  for (const m0 of body.meshes) {
    const si = m0.skinIndex.slice(), sw = m0.skinWeight.slice();
    if (m0.kind !== 'bone') fixMuscleWeights(m0.name, m0.positions, si, sw, jointOf);
    const p = m0.positions;
    for (let i = 0; i < p.length / 3; i++) {
      w.fill(0);
      for (let c = 0; c < 4; c++) w[baseIdx[si[i * 4 + c]]] += sw[i * 4 + c];
      let b = 0;
      for (let k = 1; k < w.length; k++) if (w[k] > w[b]) b = k;
      const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
      byBone[b].push(x, y, z);
      const key = `${b}:${Math.floor(x / VOX)}:${Math.floor(y / VOX)}:${Math.floor(z / VOX)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      probe.bind.push(x, y, z);
      for (let c = 0; c < 4; c++) { probe.si.push(si[i * 4 + c]); probe.sw.push(sw[i * 4 + c]); }
      probe.bone.push(b);
    }
  }
  const vols = BONES.map((b, bi) => {
    const arr = byBone[bi];
    const verts = [];
    for (let i = 0; i < arr.length; i += 3) verts.push(new THREE.Vector3(arr[i], arr[i + 1], arr[i + 2]));
    const a = axisOf(b, verts);
    const c = verts.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / verts.length);
    const u = new THREE.Vector3(1, 0, 0);
    if (Math.abs(u.dot(a)) > 0.9) u.set(0, 0, 1);
    u.addScaledVector(a, -u.dot(a)).normalize();
    const v = new THREE.Vector3().crossVectors(a, u);
    let t0 = Infinity, t1 = -Infinity;
    const tl = verts.map((p) => { const t = p.clone().sub(c).dot(a); t0 = Math.min(t0, t); t1 = Math.max(t1, t); return t; });
    const nT = Math.max(1, Math.ceil((t1 - t0) / DT));
    const r = new Float32Array(nT * NTH);
    verts.forEach((p, k) => {
      const q = p.clone().sub(c);
      const x = q.dot(u), y = q.dot(v);
      const i = Math.min(nT - 1, Math.floor((tl[k] - t0) / DT));
      const j = Math.floor((((Math.atan2(y, x) / (2 * Math.PI)) + 1) % 1) * NTH) % NTH;
      const rho = Math.hypot(x, y);
      if (rho > r[i * NTH + j]) r[i * NTH + j] = rho;
    });
    fillProfile(r, nT);
    let rmax = 0;
    for (const x of r) rmax = Math.max(rmax, x);
    // Kemiğin kendi ekleminin eksen üstündeki yeri (kök bölgesi kuralı için).
    const tJoint = new THREE.Vector3(...BIND_POS[b]).sub(c).dot(a);
    const frame = kindOf(b) === 'forearm' ? `forearm_${sideOf(b)}_tw5` : b;
    return { bone: b, a, u, v, c, t0, nT, r, rmax, tJoint, frame };
  });
  const n = probe.bone.length;
  BODY = {
    jointOf, vols,
    probe: { n, bind: Float32Array.from(probe.bind), si: Uint16Array.from(probe.si), sw: Float32Array.from(probe.sw), bone: Uint8Array.from(probe.bone),
      // Noktanın kendi kemiğinin eklemine uzaklığı (bağlama duruşu): kök bölgesi kuralı.
      dRoot: Float32Array.from({ length: n }, (_, i) => { const j = BIND_POS[BONES[probe.bone[i]]]; return Math.hypot(probe.bind[i * 3] - j[0], probe.bind[i * 3 + 1] - j[1], probe.bind[i * 3 + 2] - j[2]); }) },
  };
  return BODY;
}

/** Bir evrede kemik çerçeveleri: dünya noktası → (t, x, y) satırları ve kaba kapsül (ızgara için). */
function framesOf(F, T) {
  return BODY.vols.map((V) => {
    const R = T.quat[V.frame], P = T.pos[V.frame], O = new THREE.Vector3(...BIND_POS[V.bone]);
    const rows = [V.a, V.u, V.v].map((d) => {
      const w = d.clone().applyQuaternion(R); // a·R⁻¹(p−P) = (R a)·(p−P)
      return [w.x, w.y, w.z, -w.dot(P) + d.dot(O.clone().sub(V.c))];
    }).flat();
    const toWorld = (t) => V.c.clone().addScaledVector(V.a, t).sub(O).applyQuaternion(R).add(P);
    return { rows: Float64Array.from(rows), p0: toWorld(V.t0), p1: toWorld(V.t0 + V.nT * DT), V };
  });
}

/** Noktanın kemik zarfına gömülmesi (m; artı içeride) ve eksen boyu konumu; zarfın boyu dışında null. */
function depthIn(fr, x, y, z) {
  const R = fr.rows, V = fr.V;
  const t = R[0] * x + R[1] * y + R[2] * z + R[3];
  const s = (t - V.t0) / DT - 0.5;
  if (s < -0.5 || s > V.nT - 0.5) return null;
  const px = R[4] * x + R[5] * y + R[6] * z + R[7], py = R[8] * x + R[9] * y + R[10] * z + R[11];
  const rho = Math.hypot(px, py);
  if (rho > V.rmax) return null;
  const i0 = Math.max(0, Math.min(V.nT - 1, Math.floor(s))), i1 = Math.min(V.nT - 1, i0 + 1), fi = Math.max(0, Math.min(1, s - i0));
  const th = ((((Math.atan2(py, px) / (2 * Math.PI)) + 1) % 1) * NTH) - 0.5;
  const j0 = ((Math.floor(th) % NTH) + NTH) % NTH, j1 = (j0 + 1) % NTH, fj = th - Math.floor(th);
  const r = V.r;
  const a = r[i0 * NTH + j0] * (1 - fj) + r[i0 * NTH + j1] * fj, b = r[i1 * NTH + j0] * (1 - fj) + r[i1 * NTH + j1] * fj;
  return { d: a * (1 - fi) + b * fi - rho, t };
}

/** Kemik kapsüllerinin kaba ızgarası: hücre → aday kemikler. */
function gridOf(frames) {
  const g = new Map();
  const ab = new THREE.Vector3(), cp = new THREE.Vector3();
  frames.forEach((fr, bi) => {
    const r = fr.V.rmax, lo = fr.p0.clone().min(fr.p1).subScalar(r), hi = fr.p0.clone().max(fr.p1).addScalar(r);
    ab.subVectors(fr.p1, fr.p0);
    const L2 = ab.lengthSq();
    for (let ix = Math.floor(lo.x / CELL); ix <= Math.floor(hi.x / CELL); ix++)
      for (let iy = Math.floor(lo.y / CELL); iy <= Math.floor(hi.y / CELL); iy++)
        for (let iz = Math.floor(lo.z / CELL); iz <= Math.floor(hi.z / CELL); iz++) {
          cp.set((ix + 0.5) * CELL, (iy + 0.5) * CELL, (iz + 0.5) * CELL);
          const t = Math.max(0, Math.min(1, cp.clone().sub(fr.p0).dot(ab) / (L2 || 1)));
          if (cp.distanceTo(fr.p0.clone().addScaledVector(ab, t)) > r + CELL * 0.87) continue;
          const k = key(ix, iy, iz);
          const l = g.get(k);
          if (l) l.push(bi); else g.set(k, [bi]);
        }
  });
  return g;
}
const key = (ix, iy, iz) => ((ix + 512) * 1024 + (iy + 512)) * 1024 + (iz + 512);
const cellOf = (g, x, y, z) => g.get(key(Math.floor(x / CELL), Math.floor(y / CELL), Math.floor(z / CELL)));

/** Pozlanmış vücut noktaları (sahnedeki doğrusal deri). */
function skinProbe(F) {
  const { probe, jointOf } = BODY;
  const e = skinMatrices(F, jointOf).map((m) => m.elements);
  const out = new Float32Array(probe.n * 3);
  for (let i = 0; i < probe.n; i++) {
    const x = probe.bind[i * 3], y = probe.bind[i * 3 + 1], z = probe.bind[i * 3 + 2];
    let ox = 0, oy = 0, oz = 0;
    for (let c = 0; c < 4; c++) {
      const w = probe.sw[i * 4 + c];
      if (!w) continue;
      const m = e[probe.si[i * 4 + c]];
      ox += w * (m[0] * x + m[4] * y + m[8] * z + m[12]);
      oy += w * (m[1] * x + m[5] * y + m[9] * z + m[13]);
      oz += w * (m[2] * x + m[6] * y + m[10] * z + m[14]);
    }
    out[i * 3] = ox; out[i * 3 + 1] = oy; out[i * 3 + 2] = oz;
  }
  return out;
}

// ---------- Vücut–vücut kuralları ----------

/** Hiç sınanmayan kemik çiftleri: eklem komşuları ve doğal olarak örtüşen bölgeler. */
const SKIP = new Set();
const skip = (a, b) => { SKIP.add(`${a}|${b}`); SKIP.add(`${b}|${a}`); };
for (const b of BONES) if (PARENT[b]) skip(b, PARENT[b]);
for (const [a, b] of [['pelvis', 'chest'], ['spine', 'neck'], ['clavicle_L', 'clavicle_R'], ['neck', 'head']]) skip(a, b);
for (const s of SIDES) {
  for (const t of ['spine', 'neck', 'head', `upperarm_${s}`, `clavicle_${s === 'L' ? 'R' : 'L'}`]) skip(`clavicle_${s}`, t);
  skip(`upperarm_${s}`, 'chest'); // omuz: koltuk altı ve göğüs kası humerusa yapışır
  skip(`thigh_${s}`, 'pelvis'); // kalça
}
/** Kök bölgesi: bu kemiğin eklemine yakın kısmı bu kemiklerle sınanmaz (her iki yönde). */
const ROOT_NEAR = {
  upperarm: (o) => ['spine', 'pelvis', 'neck'].includes(o) || kindOf(o) === 'clavicle',
  thigh: (o) => ['pelvis', 'spine'].includes(o) || kindOf(o) === 'thigh',
};

// ---------- Alet ----------

const MAT_NAME = new Map([[MAT.CHROME, 'krom'], [MAT.STEEL, 'çelik'], [MAT.KNURL, 'tırtıl'], [MAT.FRAME, 'çerçeve'], [MAT.ARM, 'kol'], [MAT.UPHOLSTERY, 'minder'],
  [MAT.RUBBER, 'kauçuk'], [MAT.IRON, 'plaka'], [MAT.KETTLE, 'çan'], [MAT.SLAB, 'ağırlık yığını'], [MAT.PIN, 'pin'], [MAT.CABLE_MAT, 'halat'], [MAT.WOOD, 'kutu'],
  [MAT.LOOP_BAND, 'mini bant'], [MAT.BAND, 'lastik']]);
/** İnce çizgi (kablo, lastik, halat): malzemesinden ya da parça adından. Sap, kıskaç, çerçeve sert alettir. */
const LINE_MATS = new Set([MAT.CABLE_MAT, MAT.BAND, MAT.LOOP_BAND]);
const LINE_NAMES = new Set(['line', 'rope_L', 'rope_R', 'loop', 'rope']);

function visibleChain(o) { for (let x = o; x; x = x.parent) if (x.visible === false) return false; return true; }
function partName(o, root) {
  for (let x = o; x && x !== root; x = x.parent) if (x.name) return x.name;
  return null;
}
/** Aletin okunur parça adı: "cable:line", "machine[hack_squat]:minder". */
function gearLabel(o, root) {
  const s = root.userData.spec;
  const head = s.kind ? `${s.type}[${s.kind}]` : s.type;
  return `${head}:${partName(o, root) ?? MAT_NAME.get(o.material) ?? 'gövde'}`;
}

const _t = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
/**
 * Görünür üçgenlerin dünya yüzeyinde ~SAMPLE aralıklı noktalar (köşeler dahil); yalnız kutunun (vücudun çevresi) içindekiler.
 * @param {(x: number, y: number, z: number) => void} visit
 */
function sampleMesh(mesh, box, visit) {
  const g = mesh.geometry, P = g.attributes.position;
  if (!P || P.count === 0) return;
  if (!g.boundingSphere) g.computeBoundingSphere();
  const sph = g.boundingSphere.clone().applyMatrix4(mesh.matrixWorld);
  if (!box.intersectsSphere(sph)) return;
  const M = mesh.matrixWorld, idx = g.index;
  const nTri = (idx ? idx.count : P.count) / 3;
  const [A, B, C] = _t;
  for (let f = 0; f < nTri; f++) {
    const ia = idx ? idx.getX(f * 3) : f * 3, ib = idx ? idx.getX(f * 3 + 1) : f * 3 + 1, ic = idx ? idx.getX(f * 3 + 2) : f * 3 + 2;
    A.fromBufferAttribute(P, ia).applyMatrix4(M); B.fromBufferAttribute(P, ib).applyMatrix4(M); C.fromBufferAttribute(P, ic).applyMatrix4(M);
    const lo = Math.min(A.x, B.x, C.x), hi = Math.max(A.x, B.x, C.x);
    if (hi < box.min.x || lo > box.max.x) continue;
    if (Math.max(A.y, B.y, C.y) < box.min.y || Math.min(A.y, B.y, C.y) > box.max.y) continue;
    if (Math.max(A.z, B.z, C.z) < box.min.z || Math.min(A.z, B.z, C.z) > box.max.z) continue;
    const e1x = B.x - A.x, e1y = B.y - A.y, e1z = B.z - A.z, e2x = C.x - A.x, e2y = C.y - A.y, e2z = C.z - A.z;
    const k1 = Math.max(1, Math.ceil(Math.hypot(e1x, e1y, e1z) / SAMPLE)), k2 = Math.max(1, Math.ceil(Math.hypot(e2x, e2y, e2z) / SAMPLE));
    for (let i = 0; i <= k1; i++) for (let j = 0; j <= k2; j++) {
      const a = i / k1, b = j / k2;
      if (a + b > 1 + 1e-9) continue;
      visit(A.x + a * e1x + b * e2x, A.y + a * e1y + b * e2y, A.z + a * e1z + b * e2z);
    }
  }
}

// ---------- Doğrulama: nokta vücudun içinde mi ----------

/** Zarf bir eksen çevresinde yıldız biçimli: iç bükey boşlukları (kasık, koltuk altı, parmak arası) doldurur. Zarfın içinde bulunan
 *  nokta, pozlanmış vücut noktalarıyla her yönde çevriliyse içeride sayılır: 26 yönde (küpün yüz, kenar, köşe yönleri) ince ışın
 *  (yarıçap max(0,8 cm, uzaklık × tan 8°)) ENCLOSE_R içinde bir vücut noktasına çarpmalı; en çok MISS yön boş kalabilir. */
export const ENCLOSE_R = 0.2, MISS = 2;
const TOPK = 4, SEP = 0.02, PC = 0.05;
const DIRS = [];
for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (i || j || k) { const n = Math.hypot(i, j, k); DIRS.push([i / n, j / n, k / n]); }
/** Vücut–vücut doğrulamasında çevreleyen sayılmayan kemikler: A'nın kendisi ve A ile sınanmayan (komşu) kemikler. */
const EXCLUDE = BONES.map((A) => Uint8Array.from(BONES, (B) => (B === A || SKIP.has(`${A}|${B}`) ? 1 : 0)));

function pointGrid(pts) {
  const g = new Map();
  for (let i = 0; i < pts.length / 3; i++) {
    const k = key(Math.floor(pts[i * 3] / PC), Math.floor(pts[i * 3 + 1] / PC), Math.floor(pts[i * 3 + 2] / PC));
    const l = g.get(k);
    if (l) l.push(i); else g.set(k, [i]);
  }
  return g;
}

/** Noktanın çevresinde vücut noktasına çarpan ışın sayısı (0..26). */
function enclosed(pts, g, x, y, z, excl) {
  const bone = BODY.probe.bone, hit = new Uint8Array(DIRS.length), R2 = ENCLOSE_R * ENCLOSE_R, n = Math.ceil(ENCLOSE_R / PC);
  const cx = Math.floor(x / PC), cy = Math.floor(y / PC), cz = Math.floor(z / PC);
  let count = 0;
  for (let ix = cx - n; ix <= cx + n; ix++) for (let iy = cy - n; iy <= cy + n; iy++) for (let iz = cz - n; iz <= cz + n; iz++) {
    const l = g.get(key(ix, iy, iz));
    if (!l) continue;
    for (const i of l) {
      if (excl && excl[bone[i]]) continue;
      const dx = pts[i * 3] - x, dy = pts[i * 3 + 1] - y, dz = pts[i * 3 + 2] - z;
      const L2 = dx * dx + dy * dy + dz * dz;
      if (L2 > R2 || L2 < 1e-8) continue;
      for (let k = 0; k < DIRS.length; k++) {
        if (hit[k]) continue;
        const D = DIRS[k], c = dx * D[0] + dy * D[1] + dz * D[2];
        if (c <= 0) continue;
        const tol = Math.max(0.008, c * 0.14);
        if (L2 - c * c < tol * tol) { hit[k] = 1; if (++count === DIRS.length) return count; }
      }
    }
  }
  return count;
}

// ---------- Tarama ----------

/** Hareketin döngüsü (oynatıcıdaki hat). */
export const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params ?? {}, id);

/**
 * Bir hareketi tarar.
 * @returns {{ id: string, error?: string, events: { kind: 'gear'|'line'|'body'|'floor', a: string, b: string, depth: number, phase: number, phases: number, at: number[] }[] }}
 */
export async function scanMotion(id, { phases = PHASES, motion, limits = LIMITS } = {}) {
  await prepareBody();
  let m = motion;
  if (!m) try { m = motionOf(id); } catch (e) { return { id, error: `kalıp üretilemedi: ${e.message}`, events: [] }; }
  const props = (m.props ?? []).map((spec) => { try { return createProp(spec); } catch { return null; } }).filter(Boolean);
  const hasMat = props.some((p) => p.userData.spec.type === 'mat');
  const floorY = hasMat ? 0.01 : 0;
  // İki el aynı aleti kavrıyorsa (dambıl, kettlebell, plaka, tek sap) iki elin parmakları üst üste biner: el–el çifti sınanmaz.
  const clasped = props.some((p) => p.userData.spec.attach === 'hands');
  const HANDS = new Set(['hand', 'fingers']);
  const pairs = new Map(); // anahtar → { kind, a, b, worst, phase, at, hits: Set }
  const note = (kind, a, b, depth, ph, x, y, z) => {
    const k = `${kind}|${a}|${b}`;
    let e = pairs.get(k);
    if (!e) pairs.set(k, (e = { kind, a, b, depth: -Infinity, phase: 0, at: null, hits: new Set() }));
    if (depth > limits[kind]) e.hits.add(ph);
    if (depth > e.depth) { e.depth = depth; e.phase = ph; e.at = [x, y, z]; }
  };
  const { probe } = BODY;
  const stats = { tried: 0, kept: 0 };
  for (let pi = 0; pi < phases; pi++) {
    const ph = pi / phases;
    const F = fk(samplePose(m.keys, ph));
    const T = withTwist(F);
    const frames = framesOf(F, T);
    const grid = gridOf(frames);
    const pts = skinProbe(F);
    // Vücudun çevresi (alet örneklemesini daraltır).
    const box = new THREE.Box3();
    for (let i = 0; i < probe.n; i++) box.expandByPoint(_t[0].set(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]));
    box.expandByScalar(0.02);
    // Zemin ve vücut–vücut.
    // Bu evrede çift başına adaylar: kesin ölçü (zemin, minder kutusu) en derini; zarf ölçüsü birbirinden 2 cm ayrık en derin TOPK nokta.
    const local = new Map();
    const keep = (kind, a, b, d, x, y, z, exact = false) => {
      if (d <= limits[kind]) return;
      const k = `${kind}|${a}|${b}`;
      let l = local.get(k);
      if (!l) local.set(k, (l = { kind, a, b, ex: null, cand: [] }));
      if (exact) { if (!l.ex || d > l.ex[0]) l.ex = [d, x, y, z]; return; }
      const c = l.cand;
      const near = c.findIndex((q) => (q[1] - x) ** 2 + (q[2] - y) ** 2 + (q[3] - z) ** 2 < SEP * SEP);
      if (near >= 0) { if (d > c[near][0]) c[near] = [d, x, y, z]; else return; }
      else if (c.length < TOPK) c.push([d, x, y, z]);
      else if (d > c[c.length - 1][0]) c[c.length - 1] = [d, x, y, z];
      else return;
      c.sort((p, q) => q[0] - p[0]);
    };
    for (let i = 0; i < probe.n; i++) {
      const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2];
      const A = BONES[probe.bone[i]];
      if (floorY - y > 0) keep('floor', A, 'zemin', floorY - y, x, y, z, true);
      const cands = cellOf(grid, x, y, z);
      if (!cands) continue;
      for (const bi of cands) {
        const B = BONES[bi];
        if (B === A || SKIP.has(`${A}|${B}`)) continue;
        const ka = kindOf(A), kb = kindOf(B);
        if (clasped && HANDS.has(ka) && HANDS.has(kb)) continue;
        if (ROOT_NEAR[ka]?.(B) && probe.dRoot[i] < ROOT_FREE[ka]) continue;
        const r = depthIn(frames[bi], x, y, z);
        if (!r || r.d <= 0) continue;
        if (ROOT_NEAR[kb]?.(A) && r.t - frames[bi].V.tJoint < ROOT_FREE[kb]) continue;
        keep('body', A, B, r.d, x, y, z);
      }
    }
    // Alet.
    const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
    const grips = Object.fromEntries(SIDES.map((s) => [s, gripFrom(J, s, new THREE.Vector3())]));
    for (const obj of props) {
      try { placeProp(obj, J); } catch { continue; }
      obj.updateMatrixWorld(true);
      const spec = obj.userData.spec;
      if (spec.type === 'mat') continue; // zemin olarak sınanır
      obj.traverse((o) => {
        if (!o.isMesh || !visibleChain(o)) return;
        const label = gearLabel(o, obj);
        const kind = LINE_MATS.has(o.material) || LINE_NAMES.has(partName(o, obj)) ? 'line' : 'gear';
        sampleMesh(o, box, (x, y, z) => {
          const cands = cellOf(grid, x, y, z);
          if (!cands) return;
          for (const bi of cands) {
            const B = BONES[bi], kb = kindOf(B);
            const r = depthIn(frames[bi], x, y, z);
            if (!r || r.d <= 0) continue;
            if ((kb === 'hand' || kb === 'fingers') && grips[sideOf(B)].distanceTo(_t[1].set(x, y, z)) < GRIP_FREE) continue;
            keep(kind, B, label, r.d, x, y, z);
          }
        });
      });
      // Minder kutuları: vücut noktası kutunun içinde mi (uzuv minderin içinde kalmış olabilir).
      obj.traverse((o) => {
        if (!o.userData.box || !visibleChain(o)) return;
        const { size, center } = o.userData.box;
        const inv = o.matrixWorld.clone().invert();
        const label = `${spec.type}:${o.name || 'kutu'}`;
        for (let i = 0; i < probe.n; i++) {
          const l = _t[2].set(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]).applyMatrix4(inv);
          let d = Infinity;
          for (let c = 0; c < 3; c++) d = Math.min(d, size[c] / 2 - Math.abs(l.getComponent(c) - center[c]));
          if (d <= 0) continue;
          const B = BONES[probe.bone[i]];
          if ((kindOf(B) === 'hand' || kindOf(B) === 'fingers') && grips[sideOf(B)].distanceTo(_t[1].set(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2])) < GRIP_FREE) continue;
          keep('gear', B, label, d, pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2], true);
        }
      });
    }
    // Zarf adayları gerçek vücut noktalarıyla doğrulanır: nokta vücudun içinde kalıyor mu (çevresi her yönde kapalı mı).
    const pgrid = pointGrid(pts);
    for (const l of local.values()) {
      const excl = l.kind === 'body' ? EXCLUDE[BI[l.a]] : null;
      let best = l.ex;
      for (const q of l.cand) {
        stats.tried++;
        if (best && best[0] >= q[0]) break;
        if (enclosed(pts, pgrid, q[1], q[2], q[3], excl) >= DIRS.length - MISS) { best = q; stats.kept++; break; }
      }
      if (best) note(l.kind, l.a, l.b, best[0], ph, best[1], best[2], best[3]);
    }
  }
  const events = [...pairs.values()].filter((e) => e.hits.size > 0)
    .map((e) => ({ kind: e.kind, a: e.a, b: e.b, depth: e.depth, phase: e.phase, phases: e.hits.size, at: e.at.map((v) => Math.round(v * 1000) / 1000) }))
    .sort((p, q) => q.depth - p.depth);
  return { id, events, checked: stats };
}

/** Yakın plan bölgesi (qa fit) kemikten. */
export function fitOf(a, b) {
  const k = kindOf(a);
  if (b === 'zemin') return { hand: 'eller', fingers: 'eller', foot: 'ayaklar', shin: 'ayaklar', head: 'bas', neck: 'bas' }[k] ?? 'body';
  return { hand: 'eller', fingers: 'eller', forearm: 'kollar', upperarm: 'kollar', clavicle: 'kollar', foot: 'ayaklar', shin: 'ayaklar', head: 'bas', neck: 'bas', pelvis: 'govde', spine: 'govde', chest: 'govde', thigh: 'body' }[k] ?? 'body';
}
export const qaUrl = (id, e) => `http://localhost:5173/?qa=${id}&t=${+e.phase.toFixed(4)}&fit=${fitOf(e.a, e.b)}`;
const KIND_TR = { gear: 'vücut–alet', line: 'vücut–kablo/lastik', body: 'vücut–vücut', floor: 'zemin altı' };
const pairText = (e) => (e.kind === 'body' ? `${boneName(e.a)} → ${boneName(e.b)}` : `${boneName(e.a)} ↔ ${e.b}`);
const cm = (d) => (d * 100).toFixed(1);
/** Önem: derin (≥ 4 cm, görünür biçimde içinden geçer), orta (2,5–4 cm), sığ (< 2,5 cm; zarf payı ve doku ezilmesi olabilir). */
export const severity = (d) => (d >= 0.04 ? 'derin' : d >= 0.025 ? 'orta' : 'sığ');

/** Bütün katalog. */
export async function scanAll({ ids = Object.keys(catalog), phases = PHASES, log = () => {} } = {}) {
  await prepareBody();
  const out = [];
  for (const id of ids) {
    const t = Date.now();
    out.push(await scanMotion(id, { phases }));
    log(`${id} ${Date.now() - t} ms`);
  }
  return out;
}

/** Markdown rapor. */
export function report(results, { phases = PHASES, seconds } = {}) {
  const bad = results.filter((r) => r.events.length);
  const ranked = bad.map((r) => ({ ...r, worst: r.events[0] })).sort((p, q) => q.worst.depth - p.worst.depth);
  const L = [];
  L.push('# Çarpışma taraması (vücut–alet, vücut–vücut, zemin)', '');
  L.push(`Üreten: \`node tools/carpisma.mjs\` (deterministik; ${phases} evre: 0, 1/${phases} … ${phases - 1}/${phases}${seconds ? `; süre ${seconds} sn` : ''}). Elle düzenleme: yeniden üretilince silinir.`, '');
  L.push(`Taranan hareket: **${results.length}** · hata çıkan: **${bad.length}** · kalıbı üretilemeyen: ${results.filter((r) => r.error).length}`, '');
  L.push('## Ölçü ve eşikler', '');
  L.push('- **Vücut hacmi**: her kemik için modelin deri ağırlıklı köşelerinden eksen çevresi zarf (1 cm dilim × 10° açı, en dıştaki köşe). Gömülme = zarf yarıçapı − noktanın eksene uzaklığı. Zarf iç bükey yerleri (ör. koltuk altı, avuç içi) biraz doldurur: küçük değerler yumuşak doku teması olabilir.');
  L.push(`- **Vücut–alet**: aletin görünür yüzeyi 1 cm aralıkla örneklenir; nokta bir zarfın içindeyse gömülme. Minder kutularında ters yön de sınanır. Hata eşiği sert alette **> ${cm(LIMITS.gear)} cm** (oturma / yaslanmada doku ezilmesi), kablo / lastik / halatta **> ${cm(LIMITS.line)} cm**.`);
  L.push(`- **Avuç–tutamak**: el ve parmak zarfında, o elin avuç tutma noktasına ${cm(GRIP_FREE)} cm'den yakın alet noktası sayılmaz (tutulan sap).`);
  L.push(`- **Zemin**: vücut noktası zeminin (mat varsa mat üstü, y = 1 cm) **> ${cm(LIMITS.floor)} cm** altında.`);
  L.push(`- **Vücut–vücut**: A kemiğinin pozlanmış köşesi B'nin zarfında **> ${cm(LIMITS.body)} cm**. Sınanmayan çiftler: eklem komşuları (ör. ön kol–üst kol, uyluk–kaval), gövde içi (leğen–bel–göğüs–boyun–baş, baş–göğüs hariç), omuz kuşağı–gövde/üst kol, üst kol–göğüs, uyluk–leğen. Kök bölgesi: üst kolun omuzdan ${cm(ROOT_FREE.upperarm)} cm'lik, uyluğun kalçadan ${cm(ROOT_FREE.thigh)} cm'lik kısmı bel/leğen/boyun (uylukta karşı uyluk) ile sınanmaz.`);
  L.push('- **Çift sayımı**: bir çiftin "evre" sütunu eşiği aştığı evre sayısı / toplam evre; derinlik en kötü evredeki.', '');
  const tried = results.reduce((n, r) => n + (r.checked?.tried ?? 0), 0), kept = results.reduce((n, r) => n + (r.checked?.kept ?? 0), 0);
  L.push('## Yanlış alarm ayıklaması', '');
  L.push(`- **İçeride mi doğrulaması**: zarf iç bükey boşlukları (kasık, koltuk altı, parmak arası) doldurduğu için zarftaki her aday nokta pozlanmış vücut noktalarıyla sınanır: 26 yönde ince ışın (yarıçap max(0,8 cm, uzaklık × tan 8°)) ${cm(ENCLOSE_R)} cm içinde vücuda çarpmalı, en çok ${MISS} yön boş kalabilir (vücut–vücutta A'nın kendisi ve komşuları sayılmaz). Bu taramada ${tried} aday sınandı, ${kept} doğrulandı; doğrulanmayan çift evresi sayılmadı. Zemin ve minder kutusu kesin geometri: doğrulamasız.`);
  L.push('- **Öz denetim**: bağlama duruşunda (kollar yanda) hiç olay yok (yalnız taban 0,2 cm); iki elle tutulan dambıl bağlama duruşunda kasığın içinden geçer ve yakalanır (tools/tests/carpisma.test.mjs).');
  L.push('- **Bakılan örnekler** (sayıyla): dumbbell_sumo_squat evre 0,5 — dambıl başı leğen ekleminin 5 cm yakınında, 26 yönün 25\'inde 3–10 cm içinde vücut (gerçek); hack_squat sırt minderi ve preacher minderi göğüs ekleminin 2–3 cm yakınından geçiyor (gerçek); sissy_squat topuk 45° kalkıyor ama ayak bileği bağlama yüksekliğinde kalıyor: parmak ucu 10 cm zeminin altında (gerçek); walking_lunge arka ayak ucu 12 cm altında (gerçek). Elenen kurallar: iki elin aynı aleti kavraması (parmaklar üst üste: el–el çifti sınanmaz), kablo D sapının çerçevesi (sert alet, eşik 1,5 cm; ilk sürümde kablo sayılıp yanlış alarm veriyordu), avuç–tutamak.');
  L.push('- **Sığ (< 2,5 cm) olaylar**: çoğu sırt minderi / oturak / ayak plakası teması (omuz kuşağı ↔ minder 2,0 cm, leğen ↔ oturak 2,0 cm, taban ↔ kauçuk 2,0 cm). Zarf bölmenin en dış köşesini aldığı için ~0,5 cm fazla ölçer; bunlar düzeltme önceliği değil.');
  L.push('- **Makineler**: src/motion/machines.js ayrı bir değişiklikte; `machine[...]` satırları sonraki taramada değişebilir.', '');
  L.push('Adres: `?qa=<id>&t=<evre>&fit=<bölge>` 6 açılı denetim görüntüsü (yönetici bakar).', '');
  L.push('## Sıralı liste (hareket başına en kötü olay, en derinden)', '');
  const sev = (k) => ranked.filter((r) => severity(r.worst.depth) === k).length;
  L.push(`Önem (hareketin en kötü olayına göre): derin ≥ 4 cm: **${sev('derin')}** · orta 2,5–4 cm: **${sev('orta')}** · sığ < 2,5 cm: **${sev('sığ')}** (sığlar çoğunlukla oturma / yaslanma teması ya da zarf payı; önce derinlere bakın).`, '');
  L.push('| # | hareket | önem | tür | çift | cm | evre | sürdüğü evre | diğer çift | not | adres |', '|---|---|---|---|---|---|---|---|---|---|---|');
  ranked.forEach((r, i) => {
    const w = r.worst;
    L.push(`| ${i + 1} | \`${r.id}\` | ${severity(w.depth)} | ${KIND_TR[w.kind]} | ${pairText(w)} | ${cm(w.depth)} | ${+w.phase.toFixed(4)} | ${w.phases}/${phases} | ${r.events.length - 1} | ${IN_PROGRESS[r.id] ?? ''} | ${qaUrl(r.id, w)} |`);
  });
  L.push('', '## Hareket başına bütün çiftler', '');
  for (const r of ranked) {
    L.push(`### ${r.id}${IN_PROGRESS[r.id] ? ` — ${IN_PROGRESS[r.id]}` : ''}`, '');
    for (const e of r.events.slice(0, 12)) L.push(`- ${KIND_TR[e.kind]}: ${pairText(e)} — **${cm(e.depth)} cm**, evre ${+e.phase.toFixed(4)}, ${e.phases}/${phases} evrede · ${qaUrl(r.id, e)}`);
    if (r.events.length > 12) L.push(`- … ${r.events.length - 12} çift daha (carpisma.json)`);
    L.push('');
  }
  const errs = results.filter((r) => r.error);
  if (errs.length) { L.push('## Kalıbı üretilemeyenler', ''); for (const r of errs) L.push(`- \`${r.id}\`: ${r.error}`); L.push(''); }
  L.push('## Temiz çıkanlar', '', results.filter((r) => !r.events.length && !r.error).map((r) => `\`${r.id}\``).join(', '), '');
  return L.join('\n');
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === (await import('node:path')).resolve(process.argv[1]);
if (isMain) {
  process.chdir(ROOT);
  const only = process.argv.slice(2);
  const t0 = Date.now();
  const results = await scanAll({ ids: only.length ? only : undefined, log: only.length ? console.log : () => {} });
  const seconds = Math.round((Date.now() - t0) / 1000);
  if (only.length) {
    for (const r of results) {
      console.log(`\n${r.id}${r.error ? ` HATA ${r.error}` : ''}`);
      for (const e of r.events) console.log(`  ${KIND_TR[e.kind].padEnd(19)} ${pairText(e).padEnd(48)} ${cm(e.depth).padStart(5)} cm  evre ${e.phase.toFixed(3)}  ${e.phases}/${PHASES}  @${e.at.join(',')}`);
    }
  } else {
    mkdirSync('raporlar', { recursive: true });
    writeFileSync('raporlar/carpisma.md', report(results, { seconds }));
    writeFileSync('raporlar/carpisma.json', JSON.stringify(results.map((r) => ({ id: r.id, error: r.error, events: r.events.map((e) => ({ ...e, depth: Math.round(e.depth * 1000) / 1000 })) })), null, 1));
    const bad = results.filter((r) => r.events.length).length;
    console.log(`${results.length} hareket tarandı, ${bad} harekette çarpışma; ${seconds} sn → raporlar/carpisma.md`);
  }
}
