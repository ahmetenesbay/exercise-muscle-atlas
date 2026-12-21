// Kol kalıpları: biceps, triceps, ön kol, rotator cuff.
import { fk, BIND_POS } from '../fk.js';
import * as THREE from 'three';
import { euler } from '../pose.js';
import { buildPose, place, dir, bothArms, pair, W, reach, ARMS, lift, CAM, stand, seated, supineBench, sideLying, SIDE_Y, legs, solve, bracedArm, bracedForearm } from '../kit.js';

const SEAT = { type: 'bench', attach: 'seat' };
const PAD = { type: 'pad', attach: 'under', side: 'back' };
const dumbbells = () => [{ type: 'dumbbell', attach: 'hand_L' }, { type: 'dumbbell', attach: 'hand_R' }];
const CLOSE = { azimuth: 40, elevation: 12, distance: 2.6, height: 1.0 };
/** Dirseğin açısını belirleyen kol: üst kol + ön kol yönü (göğüs çerçevesi), dirsek öne bükülür. */
const arm = (upper, fore, frame) => ({ upper, fore, hint: [0, 0, 1], ...(frame ? { frame } : {}) });
// Yan yatışta dizler bükülü: kalça ~55° fleksiyonda (uyluk öne), diz ~90° (kaval geriye). Eski değer kalçayı 80° geriye (ekstansiyon) bırakıyordu.
const bentLegs = (side) => ({ thigh: dir(55, 6, side), shin: dir(-35, 3, side), frame: 'body', footLocal: [10, 0, 0] });

/**
 * Concentration curl: sehpada oturur, ayaklar omuzdan geniş açık (diz arası omuz ekleminin ~1,5 katı), gövde öne eğik. Sağ kolun
 * dirseğinin arka yüzü sağ uyluğun iç yüzüne, dize yakın dayanır; ön kol iki dizin arasında dikeye yakın sarkar (~17° içe), dambıl iki ayağın arasında.
 * Ön kol içe-öne bükülür (avuç öbür bacağa bakar), tepede dambıl omzun önüne gelir. Sol avuç sol dizde. Eskiden bacaklar kalça
 * genişliğindeydi, kol omzun önünden sarkıyor, dirsek uyluğun 8–13 cm üstünde/dışında havada duruyordu (denetim concentration_curl #1).
 * Kural testi: braced-elbow.test.js.
 */
function concentration() {
  const base = {
    legs: legs(88, -4, 'wide', 8),
    axial: { pelvis: [38, 0, 0], spine: [14, 0, 0], chest: [10, 0, 0], neck: [-30, 0, 0], head: [-18, 0, 0] },
  };
  const F = fk(buildPose(base));
  const medial = new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.pelvis); // sağ uyluğun içi (orta hat) +x
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.pelvis).setY(0).normalize();
  // Dirsek: sağ uyluk ekseninin dize yakın noktasının iç yanında (eksenden BRACE_GAP), omuzdan üst kol boyu uzakta (yükseklik çözülür).
  const knee = F.pos.thigh_R.clone().lerp(F.pos.shin_R, BRACE_AT).addScaledVector(medial, BRACE_GAP);
  const sh = F.pos.upperarm_R;
  const h = solve((y) => sh.distanceTo(knee.clone().setY(knee.y + y)) - UPPER_BONE, -0.1, 0.2);
  const working = bracedArm(base, 'R', knee.clone().setY(knee.y + h).toArray(), medial.clone().multiplyScalar(0.6).addScaledVector(fwd, 0.8).toArray());
  // Sol avuç sol dizin üst yüzünde; dirsek uyluğun ortasına doğru (gövdenin yanına) itilir. Gövde öne eğikken omuz dizin hemen üstünde
  // (~27 cm): kol bükülü kalır, üst kol gövdenin yanında, ön kol dize iner.
  const chest = (v) => v.clone().sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert());
  const onThighL = (k, up) => F.pos.thigh_L.clone().lerp(F.pos.shin_L, k).add(new THREE.Vector3(0, up, 0));
  const free = reach(chest(onThighL(FREE_PALM[0], FREE_PALM[1])).toArray(), chest(onThighL(0.45, 0.07)).sub(chest(F.pos.upperarm_L)).toArray());
  // Boştaki elin parmakları avuçla düz (bağlama duruşunda ~19° avuca bükük): bükükken dizkapağının önünden kavala, kaval kemiğinin
  // 2,7 cm içine iniyordu (çarpışma taraması 2026-12-19).
  const mk = (deg) => buildPose({ ...base, arms: { L: free, R: working(deg) }, joints: { fingers_L: [FREE_FINGERS, 0, 0] } });
  return {
    // Tepede dirsek 112° bükük, baş ve boyun dambıla bakacak kadar öne eğik (−30° / −18°): dambıl yüzden ≥ 10 cm uzakta. Eskiden
    // 128°'de (baş −14°, boyun −24°) dambılın iç plakası çenenin altına, yüze 3,7 cm geliyordu (yeniden denetim; tool-head.test.js).
    // 140°'de dambıl omzun önünde göğse / köprücüğe giriyordu (gövde 62° öne eğik, çene omuz hizasında). Dirseğin büküm düzlemi
    // değişmez: dümdüz öne bükülünce dirseğin ön yüzü uyluğa değiyor, dambıl altta kavala giriyordu (braced-elbow.test.js).
    keys: [mk(10), mk(112)], effort: lift(0.22), camera: CLOSE, props: [SEAT, { type: 'dumbbell', attach: 'hand_R' }],
    // Dirsek ve boştaki avuç uyluğa dayalı (kasıtlı temas): kol vücuttan dışarı itilmez (clear-body.js).
    hands: { L: { palm: [0, -1, 0], frame: 'world' } }, braced: ['L', 'R'],
  };
}
/** Concentration curl: dirseğin uyluk ekseni boyunca yeri (0 kalça, 1 diz) ve eksenden içe uzaklığı (m; uyluk + dirsek yarıçapı). */
const BRACE_AT = 0.85, BRACE_GAP = 0.088;
/** Omuz ekleminden dirsek eklemine (modelin üst kol kemiği, bağlama duruşu). */
const UPPER_BONE = 0.301;
/** Boştaki avucun yeri: sol uyluk ekseninde (0 kalça, 1 diz) ve eksenin üstünde (m). */
const FREE_PALM = [0.97, 0.075];
/** Boştaki elin parmak eklemi (derece, + açılma): parmaklar avuçla aynı düzlemde dizin üstüne uzanır. */
const FREE_FINGERS = 20;

/**
 * Ön kolu uyluğa dayalı oturuş (bilek curl'leri, parmak açma, pronasyon / supinasyon): sehpada oturur, dizler açık, gövde öne eğik;
 * her ön kol aynı taraftaki uyluğun üstünde, uyluk ekseni boyunca yatar, bilek dizin hemen ötesinde boşta (yalnız el hareket eder).
 * Ön kolun yeri uyluktan kurulur: bilek eklemi diz ekleminin uyluk ekseni boyunca FOREARM_BRACE.past ötesinde, eksenin
 * FOREARM_BRACE.lift üstünde; dirsek bir ön kol boyu geride (`tilt` > 0: dirsek o kadar derece yukarıda, ön kol uyluğa bilek ucuyla dayanır),
 * ön kolun ortası uyluk ekseninin tam üstünde. Gövde eğimi dirseğe omuzdan tam üst kol boyu kalacak kadar çözülür.
 * Dizler açık (uyluk 24° dışa, concentration curl'deki gibi): dirsek omzun altına gelir. Dirsek omzun içinde kalınca (kalça
 * genişliğinde oturuş) üst kol içe eğik iner, bükülme düzlemi yatar ve avuç-yukarı ön kol 19–33° dışa döner; ters tutuşta (avuç aşağı)
 * el ön kol dönme sınırına dayanıyor, bilek büküldükçe farklı açıyla dönüyor, bar el aralığını sabit tutmak için kolları 2 cm çekiyordu.
 * Eskiden ön kol göğüs çerçevesinde bir yöndü (aşağı-öne, dışa), uyluğa göre ölçülmüyordu: kas yüzeyi uyluktan 16 cm yukarıdaydı.
 * Kural testi: braced-forearm.test.js.
 * @returns {{ base: object, arms: Record<'L'|'R', object> }} kolsuz duruş ve iki dayalı ön kol (dünya çerçevesi)
 */
function forearmsOnThighs(pronated = false, brace = {}) {
  const { past, lift, spine, chest, splay, tilt = 0 } = { ...FOREARM_BRACE, ...brace };
  // Dizler omuz genişliğinde (uyluk 14° dışa), ön kollar uyluk üstünde öne paralele yakın (denetim wrist_curl #1, 2026-12-19: ayaklar
  // omuz genişliğinin 1,7 katıydı). Ters tutuşta (avuç aşağı, bar) geniş oturuş kalır: dar oturuşta bar başparmak ekseninden 31° sapıyor,
  // bilek 1 cm kayıyordu (aşağıdaki ön kol dönme sınırı).
  const baseOf = (p) => ({ legs: pronated ? legs(88, 0, 'wide', 8) : legs(88, 0, 'shoulder', 6), axial: { pelvis: [p, 0, 0], spine: [spine, 0, 0], chest: [chest, 0, 0], neck: [-22, 0, 0], head: [-12, 0, 0] } });
  const targets = (F, s) => {
    const H = F.pos[`thigh_${s}`], K = F.pos[`shin_${s}`], a = K.clone().sub(H).normalize();
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(a, -a.y).normalize();
    // Ön kol uyluğun açısının yalnız `splay` kadarıyla dışa açılır (bar ön kollara dike yakın); ortası uyluk ekseninin üstünde.
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.pelvis);
    const f = a.clone().addScaledVector(side, (splay - 1) * a.dot(side)).normalize();
    const wrist = K.clone().addScaledVector(a, past).addScaledVector(up, lift);
    const t = (tilt * Math.PI) / 180;
    const elbow = wrist.clone().addScaledVector(f, -FORE_BONE * Math.cos(t)).addScaledVector(up, FORE_BONE * Math.sin(t));
    const mid = wrist.clone().lerp(elbow, 0.5), onAxis = H.clone().addScaledVector(a, mid.clone().sub(H).dot(a));
    return { elbow: elbow.addScaledVector(side, -mid.clone().sub(onAxis).dot(side)), along: tilt ? wrist.clone().sub(elbow).normalize() : f };
  };
  // Gövde eğimi (leğen açısı): sağ dirsek omuzdan üst kol boyu uzakta (iki yan simetrik).
  const p = solve((x) => { const F = fk(buildPose(baseOf(x))); return F.pos.upperarm_R.distanceTo(targets(F, 'R').elbow) - UPPER_BONE; }, 0, 60);
  const base = baseOf(p);
  const F = fk(buildPose(base));
  const arms = {};
  for (const s of ['L', 'R']) { const t = targets(F, s); arms[s] = bracedForearm(base, s, t.elbow.toArray(), t.along.toArray()); }
  return { base, arms };
}
/**
 * Dayalı ön kolun yeri: bilek eklemi diz ekleminin uyluk ekseni boyunca `past` ötesinde (m; dizkapağının hemen önü, el boşta),
 * ön kol ekseni uyluk ekseninin `lift` üstünde (uyluğun üst yarıçapı + ön kolun yarı kalınlığı); gövdenin bel ve göğüs eğimi (derece;
 * öne eğilmeyi leğen tek başına taşırsa kalça fleksiyonu 130° sınırına dayanıyordu). `splay`: ön kol uyluğun dışa açısının bu kadarıyla
 * açılır (24° yerine 12°): ön kollar uyluk boyunca ıraksayınca bar ön kola çapraz kalıyor, ters tutuşta bilek 36° yana sapıyordu.
 */
const FOREARM_BRACE = { past: 0.06, lift: 0.1, spine: 16, chest: 12, splay: 0.5 };
/**
 * Parmak açmada ön kol uyluğa yalnız bilek ucundaki üçte biriyle dayanır, dirseğe doğru `tilt` derece yükselir; bilek uyluğa biraz daha
 * yakın (`lift`), ön kollar daha paralel (`splay`): gövde dikleşir (dikeyden 46° → 29°). Ön kol uyluk boyunca yatınca omuz dirseğe ancak
 * gövde uyluklara yatınca yetişiyordu (kullanıcı, 2026-12-19). Kural testi: finger-band.test.js, braced-forearm.test.js.
 */
const FINGER_BRACE = { tilt: 24, splay: 0.3, lift: 0.06 };
/** Dirsek ekleminden bilek eklemine (modelin ön kol kemiği, bağlama duruşu). */
const FORE_BONE = new THREE.Vector3(...BIND_POS.hand_L).distanceTo(new THREE.Vector3(...BIND_POS.forearm_L));

/**
 * Preacher curl duruşu (derece / dünya yönleri). Gövde hafif öne (leğen 16°, bel 4°; dikeyden ~18°), baş kalkık (boyun −12°, baş −6°:
 * göz bara bakar, yüz pedin üstüne sarkmaz). Üst kollar 47° aşağı-öne minderde; altta kol neredeyse düz (32°), tepede ön kol dikeyin
 * ~15° önünde durur (dirsek iç açısı ~61°): bar çene hizasının biraz altında, çenenin ~10 cm önünde (gözden ≥ 12 cm aşağıda). Tepe
 * yönü dirseğin menteşe düzlemine izdüşer: eski [0.02, 0.966, 0.259] ön kolu dikeye (öne 2°) getiriyor, bar çenenin 2 cm önünde
 * kalıyordu (2026-12-19 boyama-yüz; kural testi tool-head.test.js). Eskiden gövde
 * 25–31° öne eğikti, kollar 33° aşağıdaydı, ön kol tepede 26° öndeydi: baş pedin üstüne iniyor, bar göz hizasında yüzün 5 cm önünde
 * kalıyordu (yeniden denetim preacher_curl 2026-12-19). Dirsekler omzun 47°'den daha dik altına inince (54°) minder karna giriyor;
 * 40°'de tepede bar göz hizasına yaklaşıyor. Kural testi: curl-top.test.js.
 */
const PREACHER = { pelvis: 16, spine: 4, neck: -12, head: -6, upper: [0.1, -0.731, 0.682], bottom: [0.1, -0.53, 0.848], top: [-0.06, 0.88, 0.47] };

export const ARMS_PATTERNS = {
  curl(params = {}, id = '') {
    const load = params.load ?? 'dumbbell';
    if (id === 'incline_dumbbell_curl') {
      const mk = (f) => supineBench({ arms: bothArms(arm([0.08, -1, 0], f, 'world')) }, 45);
      return { keys: [mk([0.06, -1, 0.05]), mk([0.0, 0.55, 0.83])], effort: lift(0.22), camera: CAM.side, props: [...dumbbells(), PAD] };
    }
    if (id === 'preacher_curl') {
      // Göğüs minderin üst ucuna dayanır, üst kollar minderde (PREACHER). Daha önce gövde dik (6°) ve kollar göğsün önünde dik iniyordu:
      // dirsekler karnın yalnız 9 cm önündeydi, minder (7 cm) kolla gövde arasına sığmıyor, koltuk altı ucu göğsün 16 cm içindeydi.
      const P = PREACHER;
      const mk = (f) => seated({ axial: { pelvis: [P.pelvis, 0, 0], spine: [P.spine, 0, 0], neck: [P.neck, 0, 0], head: [P.head, 0, 0] }, arms: bothArms(arm(P.upper, f, 'world')) });
      const bottom = mk(P.bottom);
      const Fb = fk(bottom), sh = Fb.pos.upperarm_L, e = Fb.pos.forearm_L;
      // Eğimli minder kolların altında: koltuk altından dirseğin biraz ötesine.
      return {
        keys: [bottom, mk(P.top)], effort: lift(0.22), camera: CLOSE,
        props: [SEAT, { type: 'ez_bar', attach: 'hands' }, { type: 'preacher', attach: 'fixed', a: [0, sh.y - 0.04, sh.z + 0.03], b: [0, e.y, e.z] }],
      };
    }
    if (id === 'concentration_curl') return concentration();
    if (params.unilateral) {
      // Bayesian: sağ kol gövdenin arkasında, kablo arkadan. Makara kalça hizasında, sağ omzun 28 cm dışında, 1,1 m geride: tepede
      // kablo ön kolun dışından geçer. Eskiden makara diz altında, omzun hemen gerisindeydi (x −0,2): kablo yukarı kıvrılan ön kolun
      // ve üst kolun 1,4–2,9 cm içinden geçiyordu (çarpışma taraması 2026-12-19).
      const mk = (f) => stand({ arms: pair(ARMS.rest, arm([0.1, -1, -0.45], f)) });
      return { keys: [mk([0.1, -1, -0.55]), mk([0.05, 0.45, 0.75])], effort: lift(0.22), camera: CAM.side, props: [{ type: 'cable', attach: 'hand_R', anchor: [-0.45, 0.9, -1.1] }] };
    }
    const mk = (f) => stand({ arms: bothArms(arm([0.1, -1, 0.06], f)) });
    const props = load === 'barbell' ? [{ type: 'barbell', attach: 'hands' }] : load === 'ez_bar' ? [{ type: 'ez_bar', attach: 'hands' }] : dumbbells();
    // Dambıl avuç yönü: supinasyonda alt konumda avuç öne, üstte omuza; çekiç (nötr) tutuşta avuç içe bakar.
    const palmDir = load === 'dumbbell' ? (params.grip === 'neutral' ? [[-1, 0, 0]] : [[0, 0, 1], [-0.3, 0.3, -1]]) : undefined;
    // Düz barda tepede ön kollar hafif içe (bar omuzların önüne gelir): ön kol üst kolun dışına yazılınca üst kol 16° dışa dönük kalıyor,
    // başparmak bar boyunca kaldıkça el anatomik supinasyonun 16° ötesine dönüyordu (2026-12-18 bilek dönmesi; EZ bar ve dambıl aynı).
    const top = load === 'barbell' ? [-0.04, 0.78, 0.6] : [0.04, 0.78, 0.6];
    return { keys: [mk([0.1, -1, 0.2]), mk(top)], effort: lift(0.22), camera: CLOSE, props, palmDir };
  },

  triceps_extension(params = {}) {
    if (params.body === 'supine') {
      // Skull crusher: üst kollar dik, ön kollar alına iner.
      const mk = (f) => supineBench({ arms: bothArms({ upper: [0.1, 0.35, 0.94], fore: f, hint: [0, 1, 0] }) });
      return { keys: [mk([0.02, 0.9, -0.35]), mk([0.1, 0.35, 0.94])], effort: lift(0.22), camera: CAM.lying, props: [{ type: 'ez_bar', attach: 'hands' }, PAD] };
    }
    // Baş üstü: tek dambıl iki elde (avuçlar üst plakayı kavrar, yan yana); altta dirsekler yukarıda başın iki yanında, ön kollar başın
    // arkasına iner; tepede kollar düz, eller başın üstünde birleşik. Eskiden üst kollar paralel dikti, eller omuz genişliğinde
    // (52–58 cm) kalıyor, dambıl ellerin ortasında havada (başın içinde) duruyordu.
    // Dambıl ön kollarla döner (props.js); altta avuçlar 12 cm aralıklı, başın 3 cm daha gerisinde ve 2 cm yukarıda: ön kol
    // doğrultusundaki dambılın alt plakası eski hedefte ([0.04, 0.43, -0.2]) başın arkasına 2,5 cm giriyordu.
    const mk = (a) => stand({ arms: bothArms(a) });
    return {
      keys: [mk(reach([0.06, 0.45, -0.23], [0.15, 1, 0.45])), mk(reach([0.04, 0.95, 0.06], [0.3, 0, 1]))],
      effort: lift(0.22), camera: CAM.side, props: [{ type: 'dumbbell', attach: 'hands' }],
    };
  },

  triceps_pushdown() {
    // Altta bar uylukların önünde, değmeden (eskiden kablo barı uyluğa 0,5 cm gömülüyordu: ön kol 0,12 → 0,17 öne).
    const mk = (f) => stand({ axial: { pelvis: [8, 0, 0] }, arms: bothArms(arm([0.06, -1, 0.12], f)) });
    return {
      // Kamera yandan (75°): kule kişinin önünde (equipment.js stationSpec), çapraz açıdan vücudu örtüyordu.
      keys: [mk([0.06, 0.35, 0.94]), mk([0.05, -1, 0.17])], effort: lift(0.22), camera: { ...CAM.side, azimuth: 75 },
      props: [{ type: 'handle_bar', attach: 'hands' }, { type: 'cable', attach: 'hands', anchor: [0, 2.2, 0.5] }],
    };
  },

  wrist_curl(params = {}, id = '') {
    if (id === 'dumbbell_radial_deviation') {
      const mk = (z) => stand({ arms: pair(ARMS.rest, W([-0.03, -1, 0.03], [-0.08, -1, 0.06])), joints: { hand_R: [0, 0, z] } });
      // Ön kol nötr (avuç içe, başparmak öne) ve dönmez: el yalnız bilekten başparmak yönünde eğilir (el ekseninin z'si = avuç yönü
      // etrafında). Tutuşun 30° bilek açılması kapalı (wristExtension 0): açılmayla birleşince avuç yönü her evrede başka döndürülüyor,
      // ön kol 45–60° dönüyor gibi görünüyordu (denetim dumbbell_radial_deviation #1). Dambıl bir ucundan yüklü (ağırlık başparmağın önünde).
      return { keys: [mk(15), mk(-25)], effort: lift(0.25), camera: CLOSE, props: [{ type: 'dumbbell', attach: 'hand_R', end: true }], wristExtension: 0 };
    }
    if (id === 'hand_gripper') {
      // El sıkacağı (gripper): iki saplı yaylı alet; parmaklar kapanıp açılır, oynayan sap onlarla kapanır (props.js placeGripper).
      // Dirsek yanda 90°, ön kol öne (dirsekteki taşıma açısı kadar içe yazılır; ön kol ve el gövdenin önünden ≤ 10° dışa), avuç içe
      // (başparmak yukarı, nötr), bilek düz ve yana sapmaz (wristStraight). Eskiden elde 1 kg dambıl vardı, avuç yukarı bakıyor,
      // ön kol dışa 30° açıktı (denetim hand_gripper #1–#3, 2026-12-19).
      const mk = (curl) => stand({ arms: pair(ARMS.rest, arm([0.04, -1, 0.04], [-0.12, 0, 1])), joints: { fingers_R: [curl, 0, 0] } });
      return { keys: [mk(-25), mk(-100)], effort: lift(0.3), camera: CLOSE, props: [{ type: 'gripper', attach: 'hand_R' }], thumbUp: true, wristExtension: 0, wristStraight: ['R'] };
    }
    // Ön kollar uyluklarda (oturarak), bilekler dizlerin hemen ötesinde; hareket yalnız elde.
    const { base, arms } = forearmsOnThighs(id === 'reverse_wrist_curl', id === 'band_finger_extension' ? FINGER_BRACE : {});
    if (params.unilateral) {
      // Pronasyon / supinasyon: sağ ön kol kendi ekseninde döner. Dambıl başparmak yukarıda (nötr) başlar; tam supinasyonun ötesine
      // (avuç dışa) ya da pronasyonun ötesine geçmez: sağ elde hand y +90° nötr, +15° supinasyon, +165° pronasyon. Sol ön kol da
      // kendi uyluğunda dinlenir, avuç aşağı-içe.
      const mk = (y) => buildPose({ ...base, arms, joints: { hand_R: [0, y, 0] } });
      return {
        keys: [mk(90), mk(id === 'dumbbell_supination' ? 15 : 165)], effort: lift(0.25), camera: CLOSE, props: [SEAT, { type: 'dumbbell', attach: 'hand_R', end: true }],
        hands: { L: { palm: [-0.5, -0.87, 0], frame: 'world' } },
      };
    }
    if (id === 'band_finger_extension') {
      // Parmak ekstansiyonu: bilek nötr ve sabit, avuçlar aşağı; parmaklar bükülü başlar, orta–uç boğumlarını saran lastik halkaya karşı
      // açılır (fingers eklemi; lastik açıldıkça gerilir, props.js FINGER_BAND). Gövde dik, ön kollar uyluğa bilek ucuyla dayalı (FINGER_BRACE). Eskiden avuç yukarı bakıyor, lastik çizilmiyor, görünen hareket bileğin 20° sallanmasıydı (denetim
      // band_finger_extension #1–#3, 2026-12-19). Parmak ekleminin deride etkisi küçük: hareket az görünür, bilek sallanmaz.
      const mk = (f) => buildPose({ ...base, arms, joints: { hand_L: [0, 0, 0], hand_R: [0, 0, 0], fingers_L: [f, 0, 0], fingers_R: [f, 0, 0] } });
      const down = { palm: [0, -1, 0], frame: 'world' };
      return { keys: [mk(-60), mk(10)], effort: lift(0.25), camera: CLOSE, props: [SEAT, { type: 'finger_band', attach: 'fingers' }], hands: { L: down, R: down }, wristStraight: true };
    }
    const range = id === 'reverse_wrist_curl' ? [35, -40] : [-40, 35];
    const mk = (x) => buildPose({ ...base, arms, joints: { hand_L: [x, 0, 0], hand_R: [x, 0, 0] } });
    return { keys: [mk(range[0]), mk(range[1])], effort: lift(0.25), camera: CLOSE, props: params.load === 'barbell' ? [SEAT, { type: 'barbell', attach: 'hands' }] : [SEAT] };
  },

  rotation_cuff(params = {}, id = '') {
    if (id === 'side_lying_internal_rotation') {
      // Sol yanına yatmış; ALTTAKİ sol kol çalışır: üst kol yerde gövdenin önünde (ayak yönüne, aşağı ve öne), dirsek yere yakın 90°
      // bükük; ön kol yerde öne bakarak başlar (dış rotasyon), üst kolun ekseni etrafında 58° dönerek karna doğru yukarı kalkar
      // (65°'de, üst kol ayak yönüne 30° iken dambılın plakası göğse 1,7 cm giriyordu; çarpışma taraması 2026-12-19). Üstteki
      // sağ kol gövdenin yanında dinlenir. Eskiden üstteki kol çalışıyor, dambıl yer çekimi yönünde iniyordu (denetim #1, 2026-12-19).
      // Dünya çerçevesinde (baş +x, yer -y, ön +z): üst kol yere yakın, hafif yukarı, ayak yönüne ve öne (dirsek gövdenin önünde, altında
      // değil). Dönüş üst kolun omuz→dirsek çizgisi etrafında (dirsek yerinde kalır): ön kol başta yerde yatay, öne ve baş yönüne bakar.
      // Üst kol ayak yönüne 30° (eskiden 21°): ön kol üst kola dik olduğundan başta baş yönüne daha az döner; dambıl yüzün önünde
      // 8,1 cm'ye geliyordu (yeniden denetim (b), tool-head.test.js), şimdi ≥ 11 cm.
      const u = new THREE.Vector3(-0.5, 0.35, 0.8).normalize(), f0 = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), u).normalize();
      // Üstteki sağ kol gövdenin yanında yatar, el kalçada: kol gövdeye doğru yazılır, clear-body.js yüzeye değene dek dışarı iter.
      // Eskiden kol gövde boyunca "aşağı" yazılmıştı; omuzdaki 9° taşıma açısıyla 13° yukarı kalkık, el kalçanın 14 cm üstünde havada
      // kalıyordu (yeniden denetim side_lying_internal_rotation (a), 2026-12-19).
      const top = arm([-0.15, -1, 0.05], [-0.1, -1, 0.15]);
      const base = place(sideLying('L', { arms: pair(W(u.toArray(), f0.toArray()), top), legs: { L: bentLegs('L'), R: bentLegs('R') } }), { at: ['pelvis', 'chest'], y: SIDE_Y + 0.006, z: 0 });
      const F = fk(base), axis = F.pos.forearm_L.clone().sub(F.pos.upperarm_L).normalize();
      const turned = (deg) => {
        const w = new THREE.Quaternion().setFromAxisAngle(axis, (deg * Math.PI) / 180).multiply(F.quat.upperarm_L);
        return { ...base, joints: { ...base.joints, upperarm_L: euler(F.quat.clavicle_L.clone().invert().multiply(w)) } };
      };
      // Başlangıç: ön kol yatay (el dirsek yüksekliğinde), baş yönünde; dönüş yukarı, karna doğru.
      const handY = (deg) => fk(turned(deg)).pos.hand_L.y - F.pos.forearm_L.y;
      const start = solve((d) => handY(d), -60, 40);
      const mk = (deg) => turned(start + deg);
      return { keys: [mk(0), mk(29), mk(58), mk(29)], effort: lift(0.25), camera: { azimuth: 8, elevation: 25, distance: 3, height: 0.35 }, props: [{ type: 'dumbbell', attach: 'hand_L', kg: 3 }] };
    }
    if (params.body === 'side_lying') {
      // Sol yanına yatmış; üstteki sağ kol: ön kol karından yukarı döner.
      const under = reach([0.15, 0.85, 0.05], [0, 0, -1]);
      const mk = (f) => place(sideLying('L', { arms: pair(under, arm([0.08, -1, 0.05], f)), legs: { L: bentLegs('L'), R: bentLegs('R') } }), { at: ['pelvis', 'chest'], y: SIDE_Y, z: 0 });
      // Dış rotasyon: ön kol karından yukarı. Üst kol gövde yanında, dirsek 90°.
      const across = mk([-0.6, 0, 0.8]), out = mk([0.75, 0, 0.66]);
      return { keys: [across, out], effort: lift(0.25), camera: { azimuth: 8, elevation: 25, distance: 3, height: 0.35 }, props: [{ type: 'dumbbell', attach: 'hand_R' }] };
    }
    // Ayakta kablo: dirsek yanda 90°, ön kol dışa (ER) ya da içe (IR) döner.
    const out = [0.75, 0, 0.66], inward = [-0.55, 0, 0.83];
    const ext = id === 'cable_external_rotation';
    const mk = (f) => stand({ arms: pair(ARMS.rest, arm([0.08, -1, 0.02], f)) });
    return {
      keys: ext ? [mk(inward), mk(out)] : [mk(out), mk(inward)], effort: lift(0.25), camera: CAM.front, thumbUp: true,
      // Kablo yatay, sap dikey (başparmak yukarı): sap zaten kabloya dik; kabloya göre çevirme (grips: false) avucu yukarı döndürüyordu.
      props: [{ type: 'cable', attach: 'hand_R', anchor: ext ? [0.6, 1.05, 0.4] : [-0.9, 1.05, 0.4], grips: false }],
    };
  },
};

export { buildPose };
