// Çekme kalıpları: sırt, arka omuz, trapez.
import * as THREE from 'three';
import { fk, BIND_POS } from '../fk.js';
import {
  buildPose, place, dir, legs, bothArms, pair, W, reach, straight, ARMS, lift, hold, CAM, stand, hinge, seated, supineBench, solve, ANKLE_Y, hangFrom, bracedForearm,
} from '../kit.js';
import { zarfLowest, PAD_SINK } from '../zarf.js';

/**
 * Upright row: alt ve ara anahtarın avuç hedefinin yanal uzaklığı (m, göğüs çerçevesi; bar tutuşu ~55 cm verir) ve tepe (uprightTop).
 */
const UPRIGHT = { grip: 0.24, top: { wx: 0.275, wz: 0.13, dy: 0.02, drop: 0.06 } };

/**
 * Upright row tepesinde kollar: bilek eklemi orta çizgiden `wx` (m) dışta, omuz ekleminin `wz` (m) önünde; dirsek eklemi omuz
 * ekleminin `dy` (m) üstünde ve bileğin `drop` (m) üstünde, omuzdan yana-öne: öne açısı ön kol boyundan çözülür. Ön kol yönü buradan
 * çıkar (bracedForearm).
 */
function uprightTop(wx, wz, dy, drop) {
  const spec = { legs: legs(0, 0, 'shoulder'), axial: { pelvis: [2, 0, 0] } };
  const F = fk(stand({}));
  const bone = (a, b) => new THREE.Vector3(...BIND_POS[a]).distanceTo(new THREE.Vector3(...BIND_POS[b]));
  const up = bone('forearm_L', 'upperarm_L'), fore = bone('hand_L', 'forearm_L');
  const arm = (s) => {
    const sg = s === 'L' ? 1 : -1, S = F.pos[`upperarm_${s}`];
    const h = Math.sqrt(up * up - dy * dy);
    const Wr = new THREE.Vector3(sg * wx, S.y + dy - drop, S.z + wz);
    const elbow = (phi) => new THREE.Vector3(S.x + sg * h * Math.cos(phi), S.y + dy, S.z + h * Math.sin(phi));
    const phi = solve((r) => elbow(r).distanceTo(Wr) - fore, -0.6, 1.2);
    const E = elbow(phi);
    return bracedForearm(spec, s, E.toArray(), Wr.clone().sub(E).toArray());
  };
  return { L: arm('L'), R: arm('R') };
}

const SEAT = { type: 'bench', attach: 'seat' };
const dumbbells = () => [{ type: 'dumbbell', attach: 'hand_L' }, { type: 'dumbbell', attach: 'hand_R' }];
const hanging = { L: { thigh: dir(12, 3, 'L'), shin: dir(-35, 2, 'L'), footLocal: [25, 0, 0] }, R: { thigh: dir(12, 3, 'R'), shin: dir(-35, 2, 'R'), footLocal: [25, 0, 0] } };

/**
 * Alçak oturakta, ayaklar öndeki ayak plakasında (kablo row). Bacaklar dünya yönünde yazılır: gövde öne-arkaya yatarken ayaklar
 * yerinde kalır. Dizler ~22° bükük, kaval 62° öne yatık: taban plakaya ~28° geriye yatık oturur. Eskiden dizler düz (4°), ayaklar
 * yerden ~20 cm yukarıda boşluktaydı, plaka yoktu (denetim single_arm_cable_row #1, seated_cable_row #1, wide_grip #2).
 */
function floorSeat(spec) {
  const l = (side) => ({ thigh: dir(84, 10, side), shin: dir(62, 4, side), footLocal: [0, 0, 0] });
  return place(buildPose({ ...spec, legs: { L: l('L'), R: l('R') } }), { at: ['pelvis'], y: 0.42, z: 0 });
}

/** Taban: ayak ekleminin 5,7 cm altında (modelin ayak kemikleri), ortası ekleminin 4,5 cm önünde. */
const SOLE = [0, -0.057, 0.045];
/** Ayak plakası tabanların altında, taban düzleminde (yüzü ayaklara bakar), yerde duran ayaklı çerçevesiyle (props.js footPlateStand). */
function footPlateUnder(pose) {
  const F = fk(pose);
  const c = new THREE.Vector3(), n = new THREE.Vector3();
  for (const s of ['L', 'R']) {
    c.add(new THREE.Vector3(...SOLE).applyQuaternion(F.quat[`foot_${s}`]).add(F.pos[`foot_${s}`]));
    n.add(new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat[`foot_${s}`]));
  }
  const r = (v) => Math.round(v * 1e4) / 1e4;
  n.setX(0).normalize();
  return { type: 'foot_plate', attach: 'fixed', pos: c.multiplyScalar(0.5).toArray().map(r), normal: n.toArray().map(r), size: [0.6, 0.4] };
}

export const PULL = {
  row(params = {}, id = '') {
    if (params.body === 'seated') {
      // Geniş tutuş: düz kablo barı (avuçlar aşağı, omuzdan geniş). Nötr tutuş: V sapı (paralel iki sap ~15 cm arayla, rigid.js
      // HOLD_WIDTH), çekişin sonunda sap üst karnın önünde. Eskiden geniş tutuşta da iki ayrı sap vardı (kabloya "Y"), V sapında
      // eller 19–33 cm arasında açılıp kapanıyordu.
      const wide = params.grip === 'pronated';
      // Geniş tutuşta çekiş sonu: bar alt göğsün / üst karnın ~4 cm önünde. Eski hedef (avuç göğüs ekseninin 5 cm önünde) sabit bar
      // genişliğiyle (rigid.js) barı karnın 14 cm içine sokuyordu; kural testi collision.test.js (bar gövdenin ön yüzüne gömülmez).
      const start = reach([wide ? 0.33 : 0.075, 0.15, 0.6], [0.5, -1, 0]);
      const end = wide ? reach([0.33, 0.06, 0.225], [1, 0.3, -0.6]) : reach([0.075, -0.02, 0.26], [1, -0.2, -0.8]);
      if (params.unilateral) {
        const rest = reach([0.2, -0.3, 0.3], [1, 0, 0]);
        const mk = (a, lean) => floorSeat({ axial: { pelvis: [lean, 0, 0], chest: [0, lean > 0 ? -8 : 10, 0] }, arms: pair(rest, a) });
        // Tek kolda D sapı kabloya dik döner (cableAligner); bu hedeflerle el evreler arasında 80° savruluyordu. Hedef, eski kapalı formun avucu gerçekte koyduğu (testle doğrulanmış) yer: eski hedef ıskalamaya göre yazılmıştı.
        const one = [reach([0.2, 0.25, 0.585], [0.5, -1, 0]), reach([0.275, 0.09, 0.12], [0.2, 0, -1])];
        const keys = [mk(one[0], 14), mk(one[1], -4)];
        return { keys, effort: lift(0.45), camera: CAM.side, props: [SEAT, footPlateUnder(keys[0]), { type: 'cable', attach: 'hand_R', anchor: [0, 0.4, 1.4] }] };
      }
      const mk = (a, lean) => floorSeat({ axial: { pelvis: [lean, 0, 0] }, arms: bothArms(a) });
      const cable = { type: 'cable', attach: 'hands', anchor: [0, 0.4, 1.4] };
      const keys = [mk(start, 14), mk(end, -4)];
      const base = [SEAT, footPlateUnder(keys[0])];
      return { keys, effort: lift(0.45), camera: CAM.side, props: wide ? [...base, { type: 'handle_bar', attach: 'hands' }, cable] : [...base, cable] };
    }
    if (params.body === 'prone') {
      // Göğüs destekli: eğimli sehpada (45°) yüzüstü; ayaklar sehpanın arkasında yerde, oturak bacakların arasında, kalça ve
      // dizler hafif bükük (Y kaldırmayla aynı duruş). Eskiden gövde 30°'de neredeyse yataydı, bacaklar arkada havada uzanıyor,
      // yalnız göğüs bir minderde duruyordu.
      const legsBack = { L: { thigh: dir(-15, 13, 'L'), shin: dir(-30, 10, 'L') }, R: { thigh: dir(-15, 13, 'R'), shin: dir(-30, 10, 'R') } };
      const mk = (arms) => place(buildPose({ root: { rot: [45, 0, 0] }, legs: legsBack, arms }), { at: ['foot_L', 'foot_R'], y: 0.057, z: -0.5 });
      return {
        // Tepede dambıllar gövdenin yanında, kaburganın hizasında (eski hedef z 0 omuzu 66° geriye zorluyordu, sınır 65°).
        keys: [mk(bothArms(W([0.12, -1, 0.05], [0.1, -1, 0.05]))), mk(bothArms(reach([0.26, 0.0, 0.05], [0.2, 0.3, -1])))],
        effort: lift(0.45), camera: CAM.side, props: [...dumbbells(), { type: 'pad', attach: 'under', side: 'front', seat: true }],
      };
    }
    if (params.body === 'supine') {
      // Inverted row: barın altında sırtüstü, topuklar yerde; göğüs bara çekilir.
      const straightLegs = { L: { thigh: dir(0, 4, 'L'), shin: dir(0, 4, 'L'), frame: 'body', footLocal: [-5, 0, 0] }, R: { thigh: dir(0, 4, 'R'), shin: dir(0, 4, 'R'), frame: 'body', footLocal: [-5, 0, 0] } };
      const mk = (rot, a) => place(buildPose({ root: { rot: [rot, 0, 0] }, legs: straightLegs, arms: bothArms(a) }), { at: ['hand_L', 'hand_R'], y: 1.0, z: -0.3 });
      // Eller barda sabit; gövde açısı topuklar yere değecek şekilde çözülür.
      const grounded = (a) => mk(solve((rot) => fk(mk(rot, a)).pos.foot_L.y - ANKLE_Y, -85, -20), a);
      // Eller barda, topuklar yerde sabit; vücut topukların etrafında döner. Bunun için el–topuk uzaklığı iki pozda aynı olmalı:
      // alttaki düz kolun yönü (göğüs çerçevesinde, ayaklara doğru θ kadar yatık) bu uzaklığı tutturacak biçimde çözülür.
      // Eskiden alt kol göğse dikti: topuklar tekrar boyunca 26 cm kayıyor, bar ellerle birlikte 10 cm oynuyordu.
      // Tepede bar orta göğüste (meme hizasının biraz üstü), tutuş omuzdan geniş. Avuç artık tam oturuyor (eskiden y 0,29'a, köprücüğe düşüyordu).
      // Bar göğse yalnız değer (z 0,185; 0,17'de göğüs barın 2,8 cm içindeydi, kural testi bar-chest.test.js).
      const top = grounded(reach([0.3, 0.18, 0.185], [0.3, -0.6, -1]));
      const span = (p) => { const F = fk(p); return F.pos.hand_L.distanceTo(F.pos.foot_L); };
      const D = span(top);
      const lowArm = (t) => straight([0.42, -Math.sin(t), Math.cos(t)], [1, 0, -0.3], 0.6);
      const t = solve((x) => span(grounded(lowArm(x))) - D, -0.2, 1.2);
      return {
        keys: [grounded(lowArm(t)), top],
        effort: lift(0.45), camera: CAM.side, props: [{ type: 'pullup_bar', attach: 'hands', fixed: true }],
      };
    }
    if (params.unilateral) {
      // Tek kol dambıl row: sol el sehpaya dayalı, sağ kol çeker.
      const arms = (r) => pair(W([0.04, -1, 0.12], [0.03, -1, 0.1]), r);
      const mk = (r) => hinge(62, { arms: arms(r), legs: legs(16, -8, 'wide') });
      const bottom = mk(W([0.08, -1, 0.05], [0.06, -1, 0.05]));
      const F0 = fk(bottom), hand = F0.pos.hand_L;
      // Sehpanın üstü dayanan elin zarfının en alçak noktasında (0,5 cm ezilir): bilek ekleminin 5 cm altında parmaklar minderin 3,2 cm
      // içindeydi (çarpışma taraması 2026-12-19).
      const top = zarfLowest(F0, ['hand_L', 'fingers_L']) + PAD_SINK;
      return {
        // Tepede dambıl kalçanın yanında, gövdeden 26 cm dışta: 20 cm'de çekişin ortasında dambılın arka başı sağ uyluğun / kalçanın
        // 1,5 cm içinden geçiyordu (çarpışma taraması 2026-12-19).
        keys: [bottom, mk(reach([0.26, -0.08, 0.05], [0.2, 0.3, -1]))], effort: lift(0.45), camera: CAM.side,
        props: [{ type: 'dumbbell', attach: 'hand_R' }, { type: 'box', variant: 'bench', attach: 'fixed', pos: [hand.x, 0, hand.z], size: [0.35, Math.max(0.1, top), 0.5] }],
      };
    }
    // Eğilerek bar row.
    const mk = (a) => hinge(46, { arms: bothArms(a), legs: legs(24, -12, 'shoulder') });
    if (id === 't_bar_row') {
      // T-bar row: bar bacakların arasından vücudun ön eksenince uzanır, arka ucu arkadaki yerdeki pivotta (landmine),
      // plakalar ön uçta; eller plakaların hemen gerisinde V sapı nötr ve dar tutar. Bar ve sap makine olarak çizilir
      // (equipment.js 't_bar'); avuçlar rigid.js'te barın pivot etrafındaki yayına oturtulur.
      return {
        // Tepede sap üst karnın önünde; avuçları rigid.js V sapına oturtur. Hedef, eski kapalı formun avucu gerçekte koyduğu yer: eski
        // hedef ([0.08, -0.1, 0.22]) tam oturunca bar göğse/boyuna giriyor, altta dirsek ters bükülüyordu.
        keys: [mk(W([-0.14, -1, 0.06], [-0.1, -1, 0.35])), mk(reach([0.18, -0.017, 0.265], [0.5, 0.2, -1]))],
        effort: lift(0.45), camera: CAM.side, props: [],
      };
    }
    return {
      // Tepede bar alt göğse / üst karna değer, gövdenin içine girmez (z 0,185; 0,175'te bar göğsün 2 cm içindeydi, bar-chest.test.js).
      // Hedef, eski kapalı formun avucu gerçekte koyduğu (testle doğrulanmış) yer: eski hedef ıskalamaya göre yazılmıştı.
      keys: [mk(W([0.12, -1, 0.05], [0.09, -1, 0.05])), mk(reach([0.3, 0.055, 0.185], [0.25, 0.2, -1]))],
      effort: lift(0.45), camera: CAM.side, props: [{ type: 'barbell', attach: 'hands' }],
    };
  },

  pulldown(params = {}) {
    const narrow = params.grip === 'supinated';
    // Alt tutuşta (avuç geriye) omuz kuşağı daha az yükselir: tam ritimde ön kol supinasyon sınırını aşıyordu.
    const mk = (a, lean, clav) => seated({ axial: { pelvis: [lean, 0, 0], ...(clav != null && { clavicle_L: [0, 0, clav], clavicle_R: [0, 0, -clav] }) }, arms: bothArms(a) });
    return {
      keys: [
        // Alt tutuşta (avuç geriye) dirsekler tepede tam önde, tutuş omuz genişliğinde: kutup yana açıkken ön kol supinasyon sınırını
        // (20°) aşıyordu.
        mk(reach([narrow ? 0.22 : 0.34, 0.86, 0.06], narrow ? [0, 0, 1] : [0.3, 0, 1]), -2, narrow ? 8 : null),
        // Altta bar üst göğsün önünde (göğüs yüzü z ≈ 0,17; kablo makaradan dikey iner, rigid.js fitPulldown). Eski geniş tutuş hedefi
        // z 0,1 göğsün içindeydi (kapalı formun ıskalamasına göre yazılmıştı).
        mk(reach([narrow ? 0.28 : 0.3, narrow ? 0.22 : 0.26, narrow ? 0.22 : 0.2], narrow ? [0.3, -1, 0.4] : [0.8, -1, -0.3]), -12),
      ],
      effort: lift(0.25), camera: CAM.front,
      props: [SEAT, { type: 'pullup_bar', attach: 'hands' }, { type: 'cable', attach: 'hands', anchor: [0, 2.5, 0.1] }],
    };
  },

  pull_up(params = {}, id = '') {
    // Bar dünyada sabittir (fixed: rigid.js tutma noktalarını her evrede aynı yere çeker); kalkan ve inen gövdedir:
    // her anahtarda eller barın hizasına (y ve z) oturtulur, gövde kök ötelemesiyle yükselir.
    const plant = hangFrom;
    const bar = [{ type: 'pullup_bar', attach: 'hands', fixed: true }];
    if (id === 'dead_hang') {
      const arm = reach([0.27, 0.9, 0.03], [1, 0, 0]);
      const mk = (c) => plant(buildPose({ arms: bothArms(arm), legs: hanging, axial: { clavicle_L: [0, 0, c], clavicle_R: [0, 0, -c] } }));
      return { keys: [mk(10), mk(-4)], effort: hold(0.55), camera: CAM.hang, props: bar };
    }
    const chin = params.grip === 'supinated';
    const x = chin ? 0.17 : 0.23;
    const mk = (a) => plant(buildPose({ arms: bothArms(a), legs: hanging, axial: { neck: [-8, 0, 0] } }));
    return {
      // Tepede çene barın 2–3 cm üstünde, bar boğazın önünde: gövde barın biraz gerisinde asılı, baş hiçbir evrede barın içinden
      // geçmez. Avuç hedefleri: altta başın üstünde, alnın hizasında (z 0,14); tepede omuzun ~10 cm üstünde, yüzün hemen önünde.
      // Eski tepe (avuç göğüs ekleminin 0,46–0,5 m üstünde) çeneyi barın 5–10 cm altında bırakıyordu (denetim pull_up #1, chin_up #1).
      keys: [mk(reach([x, 0.87, 0.14], [0, 0, 1])), mk(reach([x + 0.02, chin ? 0.38 : 0.37, chin ? 0.19 : 0.18], chin ? [0.3, -1, 0.5] : [0.6, -1, 0]))],
      effort: lift(0.22), camera: CAM.hang, props: bar,
    };
  },

  pullover(params = {}) {
    if (params.body === 'supine') {
      // Dambıl iki elle, dirsekler hareket boyunca ~20° bükük (avuç omuza aynı uzaklıkta: dirsek açısı sabit). Altta kollar
      // başın arkasında gövde çizgisinin altına iner (lat / göğüs gerilir), dambıl sehpanın ucunun ötesinde kalır; tepede göğsün
      // üstünde. Eskiden tepede dirsekler 50° bükük ("lir"), altta dambıl sehpanın ucuna giriyordu.
      // Dirsek bükülme düzlemi boy düzleminde: altta dirsek tavana, tepede ayaklara bakar (kol yay çizerken aynı dönme). Dirseği yana
      // iten kutup ([1, 0, 0]) dar dambıl sapında dirsekleri omuzun dışına taşıyordu ("O" kollar, denetim dumbbell_pullover #3).
      const mk = (a) => supineBench({ arms: bothArms(a) });
      return {
        // Tepede avuçlar 2 cm başa doğru (y 0,22): y 0,2'de tepeden dönüşte sağ parmaklar dambılın başının 1,7 cm içindeydi
        // (çarpışma taraması 2026-12-19).
        // Dambıl ön kollarla döner (props.js; eskiden hep dikti): avuçlar 12 cm aralıklı plakayı kavrar (6 cm'de altta plaka ön
        // kollara 2,3 cm giriyordu); minder başın tepesinde biter (end: 'head'), altta ön kol doğrultusundaki dambıl sehpanın ucuna girmez.
        keys: [mk(reach([0.06, 0.885, -0.145], [0.3, 0, 1])), mk(reach([0.06, 0.22, 0.59], [0.3, -1, 0]))],
        effort: lift(0.08), camera: CAM.lying, props: [{ type: 'dumbbell', attach: 'hands' }, { type: 'pad', attach: 'under', side: 'back', end: 'head' }],
      };
    }
    const mk = (a) => hinge(24, { arms: bothArms(a), legs: legs(10, -4, 'shoulder') });
    return {
      keys: [mk(straight([0.25, 0.6, 0.75])), mk(straight([0.2, -0.9, 0.35]))], effort: lift(0.25), camera: CAM.side,
      props: [{ type: 'handle_bar', attach: 'hands' }, { type: 'cable', attach: 'hands', anchor: [0, 2.2, 1.1] }],
    };
  },

  shrug(params = {}, id = '') {
    const bar = params.load === 'barbell' ? [{ type: 'barbell', attach: 'hands' }] : dumbbells();
    if (id === 'barbell_upright_row') {
      const mk = (a) => stand({ arms: bothArms(a) });
      // Omuz genişliğinde üst tutuş (eller arası ~55 cm); bar gövdeye yakın yükselir (ara anahtar: barın öne savrulmasını önler), tepede
      // üst göğüste, köprücüklerin ~8 cm altında; dirsekler yana açık, omuz hizasında (2 cm üstü) ve bileklerin 6 cm üstünde, omzun hemen
      // gerisinde. Avuç hedefleri göğüs çerçevesinde, uyluk ve gövde yüzünün önünde; eski hedefler (z 0,1) kapalı formun ıskalamasına göre
      // yazılmıştı, avuç bunların 10–13 cm önüne düşüyordu.
      // Tepe eskiden bir avuç hedefiydi (y 0,05): bar köprücüğün 25 cm altında (alt kaburga / üst karın), ön kollar dikeye yakın
      // sarkıyordu (denetim barbell_upright_row #1, #2). Avuç hedefi ve dirsek kutbuyla bar yükselince dirsek ya omzun üstüne ya da
      // gerisine kaçıyordu; tepe artık dirsek ve bilek noktasından kurulur (uprightTop). Bar yükselince ön kol bara eğik düşer, bilek
      // ulnar sapar: sapmayı tutuş genişliği belirler (50 cm'de −46°, sınır −40°; 55 cm'de −38°). Kural testi: upright-row.test.js,
      // pull-gear.test.js.
      const { grip, top: T } = UPRIGHT;
      const bottom = mk(reach([grip, -0.24, 0.21], [1, 0, -0.2]));
      const mid = mk(reach([grip - 0.01, -0.04, 0.2], [1, -0.5, 0.2]));
      const top = stand({ arms: uprightTop(T.wx, T.wz, T.dy, T.drop) });
      return { keys: [bottom, mid, top, mid], effort: lift(0.25), camera: CAM.front, props: bar };
    }
    const arms = bothArms(params.load === 'barbell' ? W([0.06, -1, 0.1], [0.04, -1, 0.1]) : ARMS.side);
    const mk = (c) => stand({ arms, axial: { clavicle_L: [0, 0, c], clavicle_R: [0, 0, -c] } });
    // Tepede köprücük 20° kalkar: akromiyon ~4,5 cm yükselir (gerçek shrug 4–6 cm). Eski 13° yalnız 3 cm kaldırıyordu
    // (denetim barbell_shrug #1, dumbbell_shrug #2). Trapezin dış yarısı köprücüğe bağlı (%80–95), iç yarısı boyuna: kas kısalır.
    return { keys: [mk(0), mk(20)], effort: lift(0.25), camera: CAM.front, props: bar };
  },

  face_pull() {
    const mk = (a, c) => stand({ legs: legs(4, -2, 'shoulder'), arms: bothArms(a), axial: { clavicle_L: [0, c, 0], clavicle_R: [0, -c, 0] } });
    return {
      // Bitişte eller göz hizasında, kulakların hemen önünde, başın iki yanında (eller arası baş genişliğinin ~1,5 katı); dirsekler
      // dışta ve ellerin altında, ön kollar yukarı döner; halatın düğümü yüzün önünde durur. Eski hedef ([0.26, 0.42, 0.17]) tam
      // oturunca çekiş çenede bitiyor, eller geniş kalıyordu (face_pull Ö1, D2).
      keys: [mk(reach([0.1, 0.32, 0.6], [1, -0.5, 0]), -4), mk(reach([0.14, 0.5, 0.1], [1, -0.6, -0.4]), 10)],
      effort: lift(0.45), camera: CAM.side, props: [{ type: 'cable', attach: 'hands', grip: 'rope', anchor: [0, 1.65, 1.4] }],
    };
  },

  reverse_fly(params = {}) {
    if (params.body === 'seated') {
      const mk = (a) => seated({ arms: bothArms(a) });
      return { keys: [mk(reach([0.13, 0.3, 0.55], [1, 0, 0])), mk(reach([0.7, 0.3, 0.05], [0, -0.4, -1]))], effort: lift(0.45), camera: CAM.back, props: [SEAT] };
    }
    const mk = (a) => hinge(62, { arms: bothArms(a), legs: legs(20, -10, 'shoulder') });
    return {
      keys: [mk(W([0.1, -1, 0.05], [0.06, -1, 0.05])), mk(reach([0.74, 0.24, 0.05], [0, 0.2, -1]))],
      // Nötr tutuş: altta avuçlar birbirine bakar; kol yana açılırken ön kol dönmez (tepede avuç yere bakar, ön kol dönmesi ~5°).
      palmDir: [[-1, 0, 0], [0, -1, 0]],
      effort: lift(0.45), camera: CAM.back, props: dumbbells(),
    };
  },
};
