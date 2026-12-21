// Sert aletler: iki elle tutulan çubuk elde kaymaz (el aralığı sabit), makine kolu sert (pivottan sapa uzaklık sabit).
// Kalıplar kollarını sabit hedeflerle kurar; ara pozlarda ya da farklı anahtarlarda hedefler farklı genişlikte kalırsa
// "çubuk uzar-kısalır" gibi görünür. Burada anahtarların avuç hedefleri alete uydurulur ve kollar yeniden çözülür.
import * as THREE from 'three';
import { fk } from './fk.js';
import { gripPoint, thumbAxis, RIM_PLATE } from './hands.js';
import { samplePose, quat, euler } from './pose.js';
import { wristDeviation } from './anatomy.js';
import { GRIP_SPAN, HAND_HALF, backBarAt } from './props.js';

const HAND_JOINTS = ['hand_L', 'hand_R', 'fingers_L', 'fingers_R'];
const RIGID_BARS = new Set(['barbell', 'ez_bar', 'pullup_bar', 'handle_bar', 'roller']);
const SIDES = ['L', 'R'];
/** Pres kolunun pivotu elin bu kadar (m) dışında: kol ön kolun yanından geçer. */
const LEVER_OUTSET = 0.16;

/** Tutma noktaları (dünya). */
const gripsAt = (pose) => { const F = fk(pose); return { L: gripPoint(F, 'L', new THREE.Vector3()), R: gripPoint(F, 'R', new THREE.Vector3()) }; };

const D2R = Math.PI / 180;
const _qa = new THREE.Quaternion();
/** Üst kolun yerel eksenleri etrafında küçük dönüş (0,1,2) ya da dirsek bükülmesi (3): parametre k, miktar a (radyan). */
function nudge(pose, s, k, a) {
  const joints = { ...pose.joints };
  if (k < 3) {
    const e = [0, 0, 0];
    e[k] = a / D2R;
    joints[`upperarm_${s}`] = euler(quat(joints[`upperarm_${s}`]).multiply(quat(e, _qa)));
  } else {
    const f = quat(joints[`forearm_${s}`]).multiply(quat([-a / D2R, 0, 0], _qa)); // dirsek bükülmesi: yerel -x
    joints[`forearm_${s}`] = euler(f);
  }
  return { ...pose, joints };
}

/** n×n doğrusal sistem A x = b (Gauss eleme, kısmi pivot); A, b değişir. */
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

/**
 * Bilek sapmasının (radyal/ulnar) dördüncü artık olarak cezalandırılma ağırlığı (m/rad). Kapalı (0): 0,02–0,12 ile denendi, çözücüyü
 * kararsızlaştırıp dirsek bükülmesini ve ön kol dönmesini bozdu; bar tutan bilekteki 35–55° sapma bu yüzden muafiyet listesinde (motion-sanity.test.js).
 */
const DEV_WEIGHT = 0;

/**
 * Kolları (omuz: 3 dönme, dirsek: 1 bükülme) tutma noktaları hedefe gelecek biçimde
 * sayısal çözer. Modelin kolu bağlama duruşunda dikten ~9° eğik ve dirsek-bilek-el çizgisi kırık olduğundan çözümü kapalı
 * formda (reach) kurmak 4–5 cm kaçırıyor; burada gerçek ileri kinematik üzerinde sönümlü en küçük kareler
 * (Levenberg–Marquardt). Sönüm, fazla serbestliği (dirsek yüzme açısı) şimdiki duruşa yakın tutar;

 * @param {(pose: any) => any} fit pozun el duruşunu kurar (tutma noktası ona bağlı)
 * @param {(g: {L: THREE.Vector3, R: THREE.Vector3}) => {L: THREE.Vector3, R: THREE.Vector3}} want
 */
export function solveArms(pose, fit, want, iters = 10) {
  // TOL: el başına kalan hata (m). İki el ters yöne kaçınca aralık 2×TOL oynar; sert alette sınır 1 cm (rigid-hold.test.js).
  // 3 mm'de ön kol dönmesi sınırlayıcısının (hands.js limitForearm) birkaç mm'lik tutma noktası kayması aralığı 1,1 cm oynatıyordu.
  const EPS = 0.02, LAMBDA = 0.05, MAXSTEP = 0.35, TOL = 0.0015;
  const state = (p) => {
    const q = fit(p), F = fk(q);
    return { L: gripPoint(F, 'L', new THREE.Vector3()), R: gripPoint(F, 'R', new THREE.Vector3()), dL: wristDeviation(F, 'L') * D2R, dR: wristDeviation(F, 'R') * D2R };
  };
  let p = pose;
  for (let it = 0; it < iters; it++) {
    const g = state(p), t = want(g);
    const res = (s, st, tg) => { const v = tg[s].clone().sub(st[s]); return [v.x, v.y, v.z, -DEV_WEIGHT * st[`d${s}`]]; };
    const e = { L: res('L', g, t), R: res('R', g, t) };
    const worst = Math.max(Math.hypot(e.L[0], e.L[1], e.L[2]), Math.hypot(e.R[0], e.R[1], e.R[2]));
    if (worst < TOL && Math.abs(e.L[3]) + Math.abs(e.R[3]) < 0.01) break;
    let next = p;
    for (const s of SIDES) {
      // J sütunları: parametre başına artıkların değişimi (4 artık × 4 parametre).
      const cols = [0, 1, 2, 3].map((k) => {
        const g2 = state(nudge(p, s, k, EPS));
        const v = g2[s].clone().sub(g[s]);
        return [v.x / EPS, v.y / EPS, v.z / EPS, (-DEV_WEIGHT * (g2[`d${s}`] - g[`d${s}`])) / EPS];
      });
      // dq = Jt (J Jt + λ² I)^-1 e  (4×4)
      const A = [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => cols.reduce((sum, v) => sum + v[r] * v[c], 0) + (r === c ? LAMBDA * LAMBDA : 0)));
      const y = linSolve(A, e[s].slice());
      for (let k = 0; k < 4; k++) {
        const dq = Math.max(-MAXSTEP, Math.min(MAXSTEP, cols[k].reduce((sum, v, r) => sum + v * y[r], 0)));
        next = nudge(next, s, k, dq);
      }
    }
    p = next;
  }
  return p;
}

/**
 * Kısıtı (want: tutma noktaları → hedef tutma noktaları) anahtar pozlara ve aralarını örnekleyen yoğun anahtarlara uygular.
 * Yoğun anahtarlar doğrusal örneklenir (pose.js samplePose: keys.dense); böylece tekrarın her anında kısıt geçerlidir
 * ve çalışırken ek hesap yoktur.
 * @param {import('./patterns.js').Motion} raw el duruşu eklenmemiş hareket (bilek/parmak değerleri buradan)
 */
function constrain(motion, raw, fit, want) {
  const handsFromRaw = (pose, phase) => {
    const r = samplePose(raw.keys, phase);
    const joints = { ...pose.joints };
    for (const j of HAND_JOINTS) { if (r.joints[j]) joints[j] = r.joints[j]; else delete joints[j]; }
    return { ...pose, joints };
  };
  const solve = (pose, phase) => {
    const f = (q) => fit(handsFromRaw(q, phase));
    const start = handsFromRaw(pose, phase);
    // want ikinci argüman olarak çözümden önceki tutma noktalarını alır (hedef çözüm sırasında kaymasın diye); üçüncü argüman
    // pozun gövdesi (kollar dışında çözüm değiştirmez): gövdeye bağlı alet (sırttaki bar) için.
    const g0 = gripsAt(f(start));
    const F0 = fk(start);
    return f(solveArms(start, f, (g) => want(g, g0, F0)));
  };
  const n = motion.keys.length;
  const keys = motion.keys.map((k, i) => solve(k, i / n));
  keys.dense = Array.from({ length: DENSE }, (_, i) => solve(samplePose(motion.keys, i / DENSE), i / DENSE));
  return { ...motion, keys };
}
/** Yoğun anahtar sayısı: 2,5 s'lik döngüde 104 ms aralık; ara pozlar doğrusal. */
const DENSE = 24;

/**
 * İki elin birlikte tuttuğu kısa aletlerde el aralığı (avuç ortaları arası, m): tek dambıl (avuçlar üst plakayı alttan kavrar),
 * kettlebell kulpu (iki avuç yan yana), kablonun iki sapı (row V sapı: nötr tutuş, paralel saplar ~15 cm arayla; pallof: kenetli eller ~10 cm). Eskiden bunlar sert sayılmıyordu:
 * el aralığı tekrar boyunca 6–13 cm oynuyor (dambıl avuçlardan kayıyor, V sapının biçimi evreye göre değişiyordu), baş üstü
 * triceps uzatmasında eller tek dambılı 52–58 cm arayla "tutuyordu".
 */
const HOLD_WIDTH = { dumbbell: [0.05, 0.08], kettlebell: [2 * HAND_HALF, 0.1], plate: [2 * RIM_PLATE.r, 2 * RIM_PLATE.r], v: [0.09, 0.16] };

/**
 * İki elle tutulan sert çubuk: tüm anahtarlarda aynı el aralığı (anahtarların ortalaması). Kısa saplı alette (ab wheel) aralık,
 * elin tamamı sapın tutulabilir bölümüne (props.js GRIP_SPAN) sığacak biçimde sınırlanır.
 */
function fixBarWidth(motion, raw, fit, type) {
  const gs = motion.keys.map(gripsAt);
  const mean = gs.reduce((a, g) => a + g.L.distanceTo(g.R), 0) / gs.length;
  let w = Math.min(1, Math.max(0.2, mean));
  const span = GRIP_SPAN[type], hold = HOLD_WIDTH[type];
  if (span) w = Math.min(2 * (span[1] - HAND_HALF), Math.max(2 * (span[0] + HAND_HALF), w));
  if (hold) w = Math.min(hold[1], Math.max(hold[0], mean));
  // Sol el aletin sol ucunda kalır: anahtarlardaki sağ→sol yönünün ortalaması. Eller yan yana olan kısa aletlerde ara pozlar elleri
  // çaprazlayabiliyordu (pallof); hedef o zaman da çapraz kalıyordu.
  const side = gs.reduce((a, g) => a.add(g.L.clone().sub(g.R).normalize()), new THREE.Vector3());
  return constrain(motion, raw, fit, (g) => {
    const mid = g.L.clone().add(g.R).multiplyScalar(0.5);
    const a = g.L.clone().sub(g.R).normalize().multiplyScalar(w / 2);
    if (a.dot(side) < 0) a.negate();
    return { L: mid.clone().add(a), R: mid.clone().sub(a) };
  });
}

/**
 * Dünyada sabit bar (barfiks / chin-up): avuçlar tekrarın her anında aynı yerde (anahtarların ortalaması, sabit el aralığı);
 * kollar buna göre çözülür, gövde anahtarlar arasında kök ötelemesiyle yükselip iner.
 */
function fixBarPlace(motion, raw, fit) {
  const gs = motion.keys.map(gripsAt);
  const avg = (s) => gs.reduce((a, g) => a.add(g[s]), new THREE.Vector3()).divideScalar(gs.length);
  const L = avg('L'), R = avg('R');
  const m = constrain(motion, raw, fit, () => ({ L: L.clone(), R: R.clone() }));
  // İskelet (dikmeler, üst kiriş) barın son yerinde; üst kiriş tekrarın hiçbir anında başa yaklaşmaz. Eskiden iskelet ilk ham pozdan
  // kuruluyordu (barın 7 cm gerisinde) ve kiriş barın 8 cm üstündeydi: çene bara çıkınca kafatası kirişe giriyordu (chin_up #2).
  const c = L.clone().add(R).multiplyScalar(0.5);
  // Yalnız kafatası kirişin altından geçebilecek kadar (ileri-geri 20 cm içinde) yakınken (inverted row'da baş barın çok gerisinde).
  const head = Math.max(-Infinity, ...[...m.keys, ...(m.keys.dense ?? [])].map((k) => skullTop(fk(k), c.z)));
  const top = Math.round(Math.max(c.y + 0.08, head + BEAM_CLEAR + 0.025) * 1e4) / 1e4;
  const r = (v) => Math.round(v * 1e4) / 1e4;
  return { ...m, props: m.props.map((p) => (p.type === 'rig' && p.kind === 'pullup' ? { ...p, center: [r(c.x), r(c.y), r(c.z)], top } : p)) };
}

/** Kafatası, baş ekleminin çerçevesinde elipsoit (modelin iskeletinden: tepe ekleminin 15,5 cm üstünde). */
const SKULL = { center: new THREE.Vector3(0, 0.05, 0.012), axes: [0.077, 0.105, 0.1] };
/** Barfiks üst kirişinin alt yüzü ile kafatası tepesi arasındaki en az boşluk (m). */
const BEAM_CLEAR = 0.05;
/** Kafatasının en yüksek noktası (dünya y); kafatası ortası kirişin düşey düzleminden (z) 20 cm'den uzaksa -∞ (kafatası yarı derinliği 10 cm + kiriş + boşluk). */
function skullTop(F, z) {
  const q = F.quat.head;
  const mid = SKULL.center.clone().applyQuaternion(q).add(F.pos.head);
  if (Math.abs(mid.z - z) > 0.2) return -Infinity;
  const e = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].map((v) => v.applyQuaternion(q).y);
  return mid.y + Math.hypot(...e.map((u, i) => u * SKULL.axes[i]));
}

/**
 * Sırttaki bar: tutma cepleri barın ekseninde (her el kendi yerinde, bar boyunca kaymadan izdüşümüne çekilir). Eskiden kollar
 * yalnız avuç hedefiyle kuruluyordu; el bara üstten oturunca (hands.js onBackBar) cep bardan 4–6 cm uzak kalıyordu.
 */
function holdBackBar(motion, raw, fit) {
  return constrain(motion, raw, fit, (g, g0, F) => {
    const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
    const q = new THREE.Quaternion(), c = backBarAt(J, new THREE.Vector3(), q);
    const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const on = (p) => c.clone().addScaledVector(ax, p.clone().sub(c).dot(ax));
    return { L: on(g0.L), R: on(g0.R) };
  });
}

/** Lat pulldown üst makarasının yüksekliği (m): makine ~2,25 m (Hammer 2,26, Cybex 2,29 m; eskiden 2,45: makine 2,59 m, denetim makine kıyası C D). */
export const PULLEY_Y = 2.15;

/**
 * Lat pulldown: kablo üst makaradan bara dikey iner. Barın ortası tekrar boyunca aynı dikey doğruda (vücudun orta düzleminde,
 * alt pozda göğsün ~20 cm önünde: bar yüzün önünden geçip göğsün üstüne iner); el aralığı sabit. Makara bu doğrunun üstünde;
 * kablonun bağlantı noktası ve makinenin makarası buna göre yazılır.
 */
function fitPulldown(motion, raw, fit) {
  const gs = motion.keys.map(gripsAt);
  const w = gs.reduce((a, g) => a + g.L.distanceTo(g.R), 0) / gs.length;
  const mids = gs.map((g) => g.L.clone().add(g.R).multiplyScalar(0.5));
  const lo = mids.reduce((a, m, i) => (m.y < mids[a].y ? i : a), 0);
  const F = fk(motion.keys[lo]);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.pelvis).setY(0).normalize();
  const line = F.pos.chest.clone().addScaledVector(fwd, 0.2).setY(0);
  line.x = F.pos.pelvis.x;
  const side = new THREE.Vector3(0, 1, 0).cross(fwd).normalize();
  const m = constrain(motion, raw, fit, (g, g0) => {
    const mid = line.clone().setY((g0.L.y + g0.R.y) / 2);
    return { L: mid.clone().addScaledVector(side, w / 2), R: mid.clone().addScaledVector(side, -w / 2) };
  });
  const pulley = [line.x, PULLEY_Y, line.z];
  return {
    ...m,
    props: m.props.map((p) => (p.type === 'cable' && p.attach === 'hands' && p.anchor ? { ...p, anchor: pulley } : p.type === 'machine' ? { ...p, pulley } : p)),
  };
}

/** T-bar row: pivot yüksekliği (yerdeki landmine mafsalı), V sapının el aralığı (m). */
export const TBAR = { pivotY: 0.04, grip: 0.12 };

/**
 * T-bar row: bar sert, arka ucu yerdeki pivotta döner; avuçların ortası pivottan sabit uzaklıkta (bar boyu) bir yayda,
 * eller V sapında yan yana (sabit dar aralık). Pivot, anahtarlardaki avuç ortalarına eşit uzaklıkta, vücudun orta düzleminde,
 * yerde (gövdenin arkasında) seçilir.
 */
function fitTBar(motion, raw, fit) {
  const F = fk(motion.keys[0]);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.pelvis).setY(0).normalize();
  const side = new THREE.Vector3(0, 1, 0).cross(fwd).normalize();
  const mids = motion.keys.map(gripsAt).map((g) => g.L.clone().add(g.R).multiplyScalar(0.5));
  let a = mids[0], b = mids[0], best = 0;
  for (const p of mids) for (const q of mids) if (p.distanceTo(q) > best) { best = p.distanceTo(q); a = p; b = q; }
  // Orta düzlem (x = leğen) ve yerde: a ve b'ye eşit uzaklık → fwd doğrultusunda tek bilinmeyen.
  const base = F.pos.pelvis.clone().setY(TBAR.pivotY);
  const u = (p) => p.clone().sub(base).dot(fwd), h = (p) => p.y - TBAR.pivotY;
  const ua = u(a), ub = u(b);
  const t = Math.abs(ua - ub) < 1e-3 ? Math.min(ua, ub) - 0.9 : (ua * ua - ub * ub + h(a) ** 2 - h(b) ** 2) / (2 * (ua - ub));
  // Bar en az ~0,75 m geride pivotlanır (yatık bar: tepede plakalar göğse değmez); avuçlar ortalama boyda yaya çekilir.
  const pivot = base.clone().addScaledVector(fwd, Math.min(t, -0.75));
  const len = mids.reduce((s2, m) => s2 + m.distanceTo(pivot), 0) / mids.length;
  const m = constrain(motion, raw, fit, (g, g0) => {
    const mid = g0.L.clone().add(g0.R).multiplyScalar(0.5).sub(pivot).setLength(len).add(pivot);
    return { L: mid.clone().addScaledVector(side, TBAR.grip / 2), R: mid.clone().addScaledVector(side, -TBAR.grip / 2) };
  });
  return { motion: m, pivot, len };
}

/**
 * Pres kolu (göğüs / omuz presi): sert kol, pivotun yatay yan ekseni (dünya x) etrafında döner. Her el kendi pivotunun etrafında
 * sagital düzlemde sabit yarıçaplı bir yay çizer; elin yan konumu (x) sabittir. Pivot, elin en uzak iki konumunu birleştiren doğrunun
 * orta dikmesinde (yukarı-geride) seçilir ve elin dışına kaydırılır (kol ön kolun yanından geçer); tutma noktaları bu yaya çekilir.
 */
function fitLever(motion, raw, fit, minR) {
  const gs = motion.keys.map(gripsAt);
  const pivots = {}, radius = {}, axial = {};
  const AX = new THREE.Vector3(1, 0, 0);
  for (const s of SIDES) {
    const pts = gs.map((g) => g[s]);
    let a = pts[0], b = pts[0], best = 0;
    for (const p of pts) for (const q of pts) if (p.distanceTo(q) > best) { best = p.distanceTo(q); a = p; b = q; }
    const t = b.clone().sub(a).setX(0), c = t.length();
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const n = new THREE.Vector3().crossVectors(AX, t.clone().normalize());
    if (n.lengthSq() < 1e-6) n.set(0, 1, 0);
    n.normalize();
    // Pivot yukarı-geride.
    if (n.dot(new THREE.Vector3(0, 1, -1)) < 0) n.negate();
    radius[s] = Math.max(minR, c * 0.9);
    axial[s] = mid.x;
    const dx = LEVER_OUTSET * (s === 'L' ? 1 : -1);
    pivots[s] = mid.clone().addScaledVector(n, Math.sqrt(Math.max(0, radius[s] ** 2 - (c / 2) ** 2))).add(new THREE.Vector3(dx, 0, 0));
  }
  const onArc = (s, g) => {
    const v = g.clone().sub(pivots[s]).setX(0);
    if (v.lengthSq() < 1e-8) v.set(0, 1, 0);
    return pivots[s].clone().add(v.setLength(radius[s])).setX(axial[s]);
  };
  const m = constrain(motion, raw, fit, (g) => ({ L: onArc('L', g.L), R: onArc('R', g.R) }));
  const g0 = gripsAt(m.keys[0]);
  const end = {}, handle = {};
  for (const s of SIDES) {
    end[s] = onArc(s, g0[s]).sub(pivots[s]);
    // Sapın kol üzerindeki yönü: avucun başparmak ekseninin, kolun dinlenme konumuna döndürülmüş ortalaması (açılı sap).
    // Ön kol yana açıldığında başparmak yan eksene tam oturamaz; sap kolla birlikte döndüğünden her evrede avucun içinden geçer.
    const sum = new THREE.Vector3();
    for (const q of m.keys.dense) {
      const F = fk(q), t = thumbAxis(F, s, new THREE.Vector3());
      const v = gripPoint(F, s, new THREE.Vector3()).sub(pivots[s]).setX(0);
      const ang = Math.atan2(new THREE.Vector3().crossVectors(end[s].clone().setX(0), v).x, end[s].clone().setX(0).dot(v));
      t.applyAxisAngle(AX, -ang);
      sum.add(t.dot(sum) < 0 ? t.negate() : t);
    }
    handle[s] = sum.normalize().toArray();
    end[s] = end[s].toArray();
  }
  return { motion: m, pivots, lever: { axis: [1, 0, 0], style: 'axle', end, handle } };
}

/** Pres kollarının en küçük yarıçapı (m). */
const LEVER_KINDS = { chest_press: 0.5, shoulder_press: 0.55 };

/**
 * Dip barları yerde sabit: tutma noktaları her anda ilk anahtardakinde kalır (iskelet de ilk anahtardan kurulur, bkz. equipment.js
 * rigSpec; kalıp her anahtarı aynı yüksekliğe yerleştirir). Ara pozlarda kök doğrusal iner-çıkar, eklemler küresel karışır;
 * kollar bu sabit noktalara yeniden çözülür (avuç barda kaymaz, bar aralığı değişmez). Yere basan eller de (motion.plantHands:
 * şınav) aynı biçimde yerinde kalır.
 */
function fixDipGrips(motion, raw, fit) {
  const t = gripsAt(motion.keys[0]);
  return constrain(motion, raw, fit, () => t);
}

/**
 * Pec deck / ters pec deck kolu: omzun üstündeki dikey eksen etrafında dönen sert L kol; ucundaki dikey sap avuçta.
 * Yay omuz merkezlidir (kol şekli sabit kalırken yalnız yatay açı değişir): avuç omuzdan biraz aşağıda, sabit yükseklikte
 * ve pivottan sabit yatay uzaklıkta. Açı: 0 = yana (omuz hizası), 90° = tam öne; açık pozda hafif geride, kapalıda eller göğsün önünde buluşur.
 */
export const DECK = {
  /** Pivot omuzun bu kadar (m) üstünde ve gerisinde: başın ~35 cm yukarısında, kollar yandan sarkar (gerçek pec deck). Eskiden 0,32:
   *  pivot baş tepesi hizasındaydı, yatay kol kafanın yanından geçiyordu (denetim makine kıyası M1). */
  rise: 0.7, back: 0.02,
  /** Avucun (tutma noktası) pivot eksenine yatay uzaklığı ve omuzdan aşağılığı: dirsek ~30° bükük. */
  radius: 0.6, drop: 0.04,
  /** Açık / kapalı açı (derece). */
  open: -6, closed: 100,
};

function fitDeck(motion, raw, fit) {
  const F = fk(motion.keys[0]);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.chest).setY(0).normalize();
  const side = new THREE.Vector3(0, 1, 0).cross(fwd).normalize(); // vücudun solu
  const sg = { L: 1, R: -1 };
  const pivots = {}, height = {};
  for (const s of SIDES) {
    const sh = F.pos[`upperarm_${s}`];
    pivots[s] = sh.clone().addScaledVector(fwd, -DECK.back).setY(sh.y + DECK.rise);
    height[s] = sh.y - DECK.drop;
  }
  const angle = (s, p) => {
    const d = p.clone().sub(pivots[s]);
    return Math.atan2(d.dot(fwd), d.dot(side) * sg[s]);
  };
  // Kalıbın avuç açıları (anahtarlar) gerçek pec deck açı aralığına doğrusal eşlenir: hareketin zamanlaması korunur.
  const gs = motion.keys.map(gripsAt);
  const raw0 = {}, raw1 = {};
  for (const s of SIDES) {
    const a = gs.map((g) => angle(s, g[s]));
    raw0[s] = Math.min(...a); raw1[s] = Math.max(...a);
  }
  const D2 = Math.PI / 180;
  const at = (s, th) => pivots[s].clone().addScaledVector(side, sg[s] * Math.cos(th) * DECK.radius).addScaledVector(fwd, Math.sin(th) * DECK.radius).setY(height[s]);
  const m = constrain(motion, raw, fit, (g, g0) => {
    const o = {};
    for (const s of SIDES) {
      const t = (angle(s, g0[s]) - raw0[s]) / Math.max(1e-3, raw1[s] - raw0[s]);
      o[s] = at(s, (DECK.open + (DECK.closed - DECK.open) * Math.min(1, Math.max(0, t))) * D2);
    }
    return o;
  });
  const end = {};
  for (const s of SIDES) end[s] = at(s, DECK.open * D2).sub(pivots[s]).toArray();
  return { motion: m, pivots, lever: { axis: [0, 1, 0], style: 'drop', radius: DECK.radius, drop: height.L - pivots.L.y, end } };
}

/**
 * Sert alet düzeltmesi (el duruşları oturduktan sonra): bar genişliği sabit, makine kolu sabit uzunlukta.
 * @param {import('./patterns.js').Motion} motion el duruşlu hareket
 * @param {import('./patterns.js').Motion} raw el duruşsuz hareket
 * @param {string|undefined} machineKind
 * @param {(pose: any) => any} fit tek pozun el duruşunu kuran işlev (hands.js handFitter)
 */
export function rigidify(motion, raw, machineKind, fit) {
  if (machineKind === 'pulldown') return fitPulldown(motion, raw, fit);
  const bar = motion.props.find((p) => p.attach === 'hands' && (RIGID_BARS.has(p.type) || (p.type === 'cable' && p.grip === 'single')));
  if (bar?.fixed) return fixBarPlace(motion, raw, fit);
  if (motion.props.some((p) => p.type === 'barbell' && p.attach === 'back')) return holdBackBar(motion, raw, fit);
  if (bar) return fixBarWidth(motion, raw, fit, bar.type === 'cable' ? 'single' : bar.type);
  // Kısa alet iki elde (tek dambıl, kettlebell, plaka, kablonun V sapı): o da sert, el aralığı sabit.
  const held = motion.props.find((p) => p.attach === 'hands' && (HOLD_WIDTH[p.type] || (p.type === 'cable' && !p.toBar && !p.grip)));
  if (held) return fixBarWidth(motion, raw, fit, held.type === 'cable' ? 'v' : held.type);
  if (motion.props.some((p) => p.type === 'dip_bars') || motion.plantHands) return fixDipGrips(motion, raw, fit);
  const spec = motion.props.find((p) => p.type === 'machine');
  if (spec?.sideHandles) {
    // Elleri boşta kalan makine: avuçlar tekrar boyunca yan tutamaklarda sabit (yatarak curl'de benchin önündeki tutamaklarda,
    // ötekilerde ilk pozdaki yerlerinde); tutamak avucun başparmak ekseni boyunca.
    // handleFrame 'chest': tutamak gövdeyle birlikte kayan pedde (hack squat, ayakta calf): yeri ve ekseni göğüs çerçevesinde.
    const g0 = gripsAt(motion.keys[0]);
    const chest = spec.handleFrame === 'chest';
    const F0 = fk(motion.keys[0]), inv0 = F0.quat.chest.clone().invert();
    const toChest = (p) => p.clone().sub(F0.pos.chest).applyQuaternion(inv0);
    const at = { L: spec.handleAt ? new THREE.Vector3(...spec.handleAt.L) : g0.L, R: spec.handleAt ? new THREE.Vector3(...spec.handleAt.R) : g0.R };
    if (chest) for (const s of SIDES) at[s] = toChest(at[s]);
    const m = constrain(motion, raw, fit, (g, gp, F) => {
      if (!chest) return { L: at.L.clone(), R: at.R.clone() };
      const w = (s) => at[s].clone().applyQuaternion(F.quat.chest).add(F.pos.chest);
      return { L: w('L'), R: w('R') };
    });
    const F = fk(m.keys[0]);
    const axis = (s) => {
      if (spec.handleAxis) return spec.handleAxis;
      if (spec.handleAt) return [1, 0, 0];
      const a = thumbAxis(F, s, new THREE.Vector3());
      return (chest ? a.applyQuaternion(F.quat.chest.clone().invert()) : a).toArray();
    };
    const side = (s) => ({ at: at[s].toArray(), axis: axis(s), ...(chest ? { frame: 'chest' } : {}) });
    const handles = { L: side('L'), R: side('R') };
    return { ...m, props: m.props.map((p) => (p === spec ? { ...p, sideHandles: handles } : p)) };
  }
  if (machineKind === 't_bar') {
    const { motion: m, pivot, len } = fitTBar(motion, raw, fit);
    return { ...m, props: m.props.map((p) => (p.type === 'machine' ? { ...p, barPivot: pivot.toArray(), barLen: len } : p)) };
  }
  // Elle tutulan makine kolları (equipment.js HANDLED): hepsi sert, sabit pivot ekseni etrafında döner (machines.js rigidLever).
  const fitted = machineKind === 'pec_deck' || machineKind === 'rear_delt' ? fitDeck(motion, raw, fit)
    : LEVER_KINDS[machineKind] ? fitLever(motion, raw, fit, LEVER_KINDS[machineKind]) : null;
  if (fitted) {
    const { motion: m, pivots, lever } = fitted;
    return { ...m, props: m.props.map((p) => (p.type === 'machine' && p.pivots ? { ...p, pivots: { L: pivots.L.toArray(), R: pivots.R.toArray() }, lever } : p)) };
  }
  return motion;
}
