// İtme kalıpları: göğüs, omuz önü/yanı, triceps ağırlıklı.
import {
  buildPose, place, dir, legs, bothArms, pair, W, reach, bentArm, straight, ARMS, lift, CAM, stand, seated, supineBench, prone, SHOULDER_L, FOREARM, solve, toeTip, TOE_Y, HAND_Y,
} from '../kit.js';
import * as THREE from 'three';
import { fk } from '../fk.js';
import { gripDip, gripPoint } from '../hands.js';
import { DIP_BAR_HALF } from '../machine-geom.js';

/** Fly'da dirseğin sabit bükülmesi (derece): kaynaklarda "hafif bükük", 10–30°. */
const FLY_BEND = 22;

/** Dip barlarının ekseni yerden bu yükseklikte (paralel bar istasyonu ~1,15 m). */
const DIP_BAR_Y = 1.15;

const SEAT = { type: 'bench', attach: 'seat' };
const PAD = { type: 'pad', attach: 'under', side: 'back' };
const dumbbells = () => [{ type: 'dumbbell', attach: 'hand_L' }, { type: 'dumbbell', attach: 'hand_R' }];
const loadProps = (load) => (load === 'barbell' ? [{ type: 'barbell', attach: 'hands' }] : load === 'dumbbell' ? dumbbells() : []);

/**
 * Sehpada itişin alt noktası: avuç göğüs çerçevesinde `palm`da, ön kol dikey (yere dik; bar dirseğin üstünde). Dirsek, ön kolu
 * dikey tutan noktaya en yakın yere konur (kutup = dikey ön kolun dirseği); sehpanın eğimi dikeyi göğüs çerçevesinde başa
 * (incline) ya da ayaklara (decline) yatırır. reach avucu hedefe oturtur (eski kapalı form burada 12 cm ıskalayıp barı köprücüğe
 * çıkarıyordu; dirsekler "T" görünüyordu).
 */
function pressBottom(palm, incline) {
  const a = incline * (Math.PI / 180), up = [0, Math.sin(a), Math.cos(a)];
  return reach(palm, palm.map((v, i) => v - up[i] * FOREARM - SHOULDER_L[i]));
}

/**
 * Alt noktada avucun yeri (göğüs çerçevesi: +y başa, +z göğsün baktığı yön; omuz eklemi y 0,275, meme ucu hizası y ≈ 0,14,
 * göğüs yüzü z ≈ 0,17). Düz sehpa: bar meme ucu hizasının hemen altına (y 0,11), tutuş omuzun ~1,7 katı, dirsek gövdeyle ~45°.
 * Dar tutuş: alt göğüs, dirsek gövdeye yakın. Dambıl: göğsün yanında, meme hizasında. Incline: üst göğüs (y 0,19). Decline: alt
 * göğüs (y 0,095; z 0,19: 0,18'de bar göğsün 1,5 cm içindeydi, bar-chest.test.js). Dar tutuşta eller omuz genişliğinde (deltoidlerin dışı, ~0,46 m): 0,40 m'de dirsekler gövdeye 15° kalıyor,
 * avucu ayaklara çevirmek için ön kol anatomik pronasyonun 16° ötesine dönüyordu (2026-12-18 bilek dönmesi).
 */
function bottomPalm(load, narrow, incline) {
  if (load === 'dumbbell') return incline > 0 ? [0.32, 0.19, 0.15] : [0.34, 0.12, 0.15];
  if (narrow) return [0.23, 0.07, 0.19];
  return incline > 0 ? [0.3, 0.19, 0.2] : incline < 0 ? [0.32, 0.095, 0.19] : [0.28, 0.11, 0.2];
}

/** Sırtüstü press kollarının tepe noktası (göğüs çerçevesi). */
function benchTop(load, narrow) {
  if (load === 'dumbbell') return reach([0.2, 0.2, 0.6], [1, 0, -0.2]);
  if (narrow) return reach([0.16, 0.2, 0.6], [1, 0, -0.3]);
  return reach([0.26, 0.2, 0.6], [1, 0, -0.3]);
}

/**
 * Decline'da kol hedefleri göğüs çerçevesinde ayaklara doğru döndürülür (omuz çevresinde, yatık açı kadar): kilitte kollar yere
 * dik kalır (gövdeye dik değil; öyle olunca bar yüzün üstüne kayıyordu).
 */
function declineTarget(palm, incline) {
  const a = incline * (Math.PI / 180);
  const y = palm[1] - SHOULDER_L[1], z = palm[2] - SHOULDER_L[2];
  return [palm[0], SHOULDER_L[1] + y * Math.cos(a) + z * Math.sin(a), SHOULDER_L[2] - y * Math.sin(a) + z * Math.cos(a)];
}

function benchPress(params, incline) {
  const narrow = params.stance === 'narrow';
  const lo = pressBottom(bottomPalm(params.load, narrow, incline), incline);
  let hi = benchTop(params.load, narrow);
  // Barlı decline: kilit omuzların üstünde dik. Tepe tutuşu alt noktayla aynı genişlikte (bar genişliği anahtarların ortalaması;
  // dar kalırsa altta ön kol içe yatar).
  // Düz sehpa karşılığında avuç y 0,32 (omuz eklemi 0,275; tutma noktası avucun ~4 cm ayak yönünde): bar omuzların üstünde.
  if (incline < 0 && params.load !== 'dumbbell') hi = reach(declineTarget(narrow ? [0.14, 0.32, 0.6] : [0.31, 0.32, 0.6], incline), [1, 0, -0.3]);
  const mk = (a) => supineBench({ arms: bothArms(a) }, incline);
  // Decline sehpası: uyluk minderi + bacak tutucu (silindiri sehpanın gövdesine bağlayan dikme ve kol).
  // Incline sehpası: eğik sırt minderi + uyluk altında oturak (gerçek sehpalardaki gibi).
  const props = [...loadProps(params.load), incline < 0 ? { ...PAD, legHold: true } : incline > 0 ? { ...PAD, hipSeat: true } : PAD];
  if (incline < 0) props.push({ type: 'roller', attach: 'ankles' });
  // Dambıl: avuçlar ayaklara bakar (pronasyon).
  return { keys: [mk(lo), mk(hi)], effort: lift(0.08), camera: CAM.lying, props, ...(params.load === 'dumbbell' ? { palmDir: [[0, -1, 0]] } : {}) };
}

export const PUSH = {
  horizontal_press(params = {}) {
    if (params.body === 'seated') {
      const mk = (a) => seated({ axial: { pelvis: [-8, 0, 0] }, arms: bothArms(a) });
      return {
        keys: [mk(reach([0.30, 0.12, 0.34], [0.35, -0.5, -1])), mk(reach([0.24, 0.16, 0.6], [1, -0.5, 0]))],
        effort: lift(0.08), camera: CAM.side, props: [SEAT],
      };
    }
    if (params.body === 'standing') {
      // Serratus punch: sırtı kuleye dönük, makara omuz hizasında tam arkada (kule arkada, yüzü kişiye bakar; eskiden kule çapraz
      // arkada, kişi ona göre yamuk duruyordu). Sağ kol omuz hizasında öne tam düz (dirsek kilitli); kürek kemiği geriden
      // (retraksiyon) öne (protraksiyon) tam açıklıkta kayar. Kablo omzun dışından gelir (gövdeye / kafaya değmez).
      const arm = straight([0, 0.02, 1], [0, -1, 0], 0.629);
      const mk = (prot) => stand({ arms: pair(ARMS.rest, arm), axial: { clavicle_R: [0, prot, 0] } });
      return {
        keys: [mk(-14), mk(24)], effort: lift(0.25), camera: CAM.side,
        props: [{ type: 'cable', attach: 'hand_R', anchor: [-0.42, 1.38, -0.9], tower: [0, -1] }],
      };
    }
    return benchPress(params, 0);
  },

  incline_press(params = {}) { return benchPress(params, params.incline ?? 30); },
  decline_press(params = {}) { return benchPress(params, params.incline ?? -15); },

  push_up(params = {}) {
    // Standart şınav: avuçlar omuzların altında / hemen dışında (omuz genişliğinin ~1,3 katı), parmaklar öne, avuçlar yere düz.
    // Dirsekler inişte gövdeden ~40° açılır (T değil): dirsek kutbu ayaklara ve yukarı. Eller yerde sabit (plantHands: rigid.js
    // kolları her ara pozda ilk anahtardaki avuç noktalarına çözer; eskiden eller anahtarlar arasında 4 cm kayıyordu).
    const narrow = params.stance === 'narrow';
    const straightLegs = { L: { thigh: dir(0, 3, 'L'), shin: dir(0, 3, 'L'), frame: 'body', footLocal: [15, 0, 0] }, R: { thigh: dir(0, 3, 'R'), shin: dir(0, 3, 'R'), frame: 'body', footLocal: [15, 0, 0] } };
    const plant = (p) => place(p, { at: ['hand_L', 'hand_R'], y: HAND_Y, z: 0.35 });
    // reach() kapalı formu modelin eğik kolunda eli 5–10 cm dışa kaçırıyor: avuç hedefinin yanalı, bilek istenen yere
    // (omuz genişliğinin ~1,3 katı; dar tutuşta omuzların hemen içi) gelene dek düzeltilir.
    const want = narrow ? 0.15 : 0.22;
    const solveX = (mk) => {
      let x = want;
      for (let i = 0; i < 4; i++) x += want - fk(mk(x)).pos.hand_L.x;
      return x;
    };
    // Tepede kollar yere dik (gövdeye değil): gövde 15° eğik olduğundan avuç hedefi ayak yönüne kayar (omuz eklemi y 0,275).
    // Eski hedef y 0,07 kapalı formun ıskalamasına göre yazılmıştı (avuç 0,17'ye düşüyordu); tam oturunca bilek 100° bükülüyordu.
    const upArm = (x) => reach([x, 0.17, 0.62], [0.3, -1, -0.2]);
    const up = upArm(solveX((x) => plant(prone({ arms: bothArms(upArm(x)), legs: straightLegs }, 15))));
    // Gövde eğimi ayak uçlarından: eller yerde (plant), ayak uçları matta (TOE_Y). Eskiden sabitti (tepede 15°, altta 5°): tepede ayak
    // uçları matın 9–10 cm üstünde, scapular şınavda her evrede 8–13 cm havadaydı (kural testi floor-support.test.js).
    const onToes = (spec) => plant(prone(spec, solve((t) => toeTip(fk(plant(prone(spec, t))), 'L').y - TOE_Y, -10, 40)));
    if (params.depth === 'partial') {
      // Scapular push-up: kollar düz, yalnız kürek kemikleri açılıp kapanır.
      const mk = (c) => onToes({ arms: bothArms(up), legs: straightLegs, axial: { clavicle_L: [0, c, 0], clavicle_R: [0, -c, 0] } });
      return { keys: [mk(10), mk(-12)], effort: lift(0.25), camera: CAM.floor, props: [], plantHands: true, handRoll: 0 };
    }
    // Dar tutuşta avuçlar göğsün altına (alt göğüs hizası) iner ve parmaklar dışa döner (handTurnIn): aksi hâlde ön kol anatomik
    // pronasyon sınırını aşıyor.
    // Altta avuçlar omuzların hemen altında (y 0,25), dar tutuşta alt göğüs hizasında (0,08); eski hedefler (0,17 / 0,04) ıskalamaya göreydi.
    // Dar tutuşta dirsek kaburgaya yakın (üst kol gövdeyle ~10°; standartta ~34°). Eskiden (y 0,1, parmaklar 30° dışa) ön kol
    // pronasyon sınırına dayanıyor, sınırlayıcı yere basan elde dirseği 8 cm dışa döndürüyordu: dirsekler normal şınav kadar açıktı
    // (denetim close_grip_push_up #1). Avuç 2 cm ayak yönüne ve parmaklar 35° dışa: dönme sınırın içinde kalır, dirsek yerinde.
    // Standartta dirsek kutbu daha geride (gövdeyle ~35°): kutup [0,9, -0,55, -1] dirseği 48° açıyor, parmaklar öne bakarken ön kol
    // pronasyonu sınırı 16° aşıyordu; parmakları dışa çevirmek tek başına bileği 46° ulnar sapmaya itiyordu.
    const downArm = (x) => reach([x, narrow ? 0.08 : 0.25, 0.2], narrow ? [0.4, -0.6, -1] : [0.6, -0.3, -1.5]);
    const down = downArm(solveX((x) => plant(prone({ arms: bothArms(downArm(x)), legs: straightLegs }, 5))));
    return {
      keys: [onToes({ arms: bothArms(down), legs: straightLegs }), onToes({ arms: bothArms(up), legs: straightLegs })],
      // Parmaklar hafif dışa (standart 25°, dar 35°): avuç yere düz, parmaklar öne doğru kalırken ön kol pronasyonu anatomik aralıkta
      // (nötrden ≤ 90°) kalır; parmaklar tam öndeyken altta 106°'ydi (2026-12-18 bilek dönmesi).
      // El yatıklığı yok (handRoll 0): avuç noktaları sabit (rigid.js), yatıklık noktayı ~1 cm kaydırıyor, kol çözücüsü dirseği gövdeye
      // 17° yapıştırıyordu (dirsek açılması testi push-fixes.test.js).
      effort: lift(0.08), camera: CAM.floor, props: [], plantHands: true, handRoll: 0, handTurnIn: narrow ? -35 : -25,
    };
  },

  dip(params = {}) {
    // Paralel bar: eller barda sabit, vücut aşağı-yukarı. Göğüs dip'te gövde öne eğik.
    // Avuçlar barın üstünde (hands.js gripDip); her anahtar tutma noktaları aynı yere (bar ekseni) gelecek biçimde yerleşir,
    // ara pozlarda kollar bu noktalara çözülür (rigid.js). Barlar bu noktalardan geçer, vücudun ön yönüne paralel.
    const lean = params.direction === 'forward' ? 22 : 4;
    // Avuç hedefinin yanal konumu, tutma noktaları barların ekseni olacak biçimde çözülür (machine-geom.js DIP_BAR_HALF).
    const mk = (palm, d) => {
      let x = palm[0], p, F;
      for (let k = 0; k < 5; k++) {
        p = gripDip(buildPose({
          axial: { pelvis: [lean, 0, 0] }, arms: bothArms(reach([x, palm[1], palm[2]], d)),
          legs: { L: { thigh: dir(8, 3, 'L'), shin: dir(-75, 2, 'L'), footLocal: [30, 0, 0] }, R: { thigh: dir(8, 3, 'R'), shin: dir(-75, 2, 'R'), footLocal: [30, 0, 0] } },
        }));
        F = fk({ ...p, plant: null });
        const half = (gripPoint(F, 'L', new THREE.Vector3()).x - gripPoint(F, 'R', new THREE.Vector3()).x) / 2;
        if (Math.abs(half - DIP_BAR_HALF) < 5e-4) break;
        x += DIP_BAR_HALF - half;
      }
      const g = gripPoint(F, 'L', new THREE.Vector3()).add(gripPoint(F, 'R', new THREE.Vector3())).multiplyScalar(0.5);
      const r = p.root.pos;
      return { ...p, root: { pos: [r[0] - g.x, r[1] + DIP_BAR_Y - g.y, r[2] - g.z], rot: p.root.rot }, plant: null };
    };
    return {
      keys: [mk([0.27, -0.1, 0.05], [0.05, 0.2, -1]), mk([0.26, -0.36, 0.02], [0.05, 0, -1])],
      effort: lift(0.08), camera: CAM.hang, props: [{ type: 'dip_bars', attach: 'dip' }],
    };
  },

  fly(params = {}, id = '') {
    if (params.body === 'supine') {
      // Dirsek hareket boyunca aynı açıda hafif bükük (FLY_BEND): kol omuzdan geniş bir yay çizer. Altta kollar yanda, gövde
      // düzleminin biraz altında, ön kol tavana doğru bükük; tepede dambıllar göğsün ortasının üstünde, dirsekler dışa bakar.
      // Eskiden dirsek altta 75° (üst kol yatay, ön kol dik: "kapı direği"), tepede 44° idi; hareket press'e dönüyordu.
      const mk = (a) => supineBench({ arms: bothArms(a) });
      return {
        keys: [mk(bentArm([0.95, -0.1, -0.22], [0, 0, 1], FLY_BEND)), mk(bentArm([0.22, -0.35, 1], [-1, 0, 0], FLY_BEND))],
        effort: lift(0.08), camera: CAM.lying, props: [...dumbbells(), PAD],
      };
    }
    if (params.body === 'seated') {
      const mk = (a) => seated({ arms: bothArms(a) });
      return { keys: [mk(reach([0.62, 0.3, 0.05], [0, -1, -0.2])), mk(reach([0.12, 0.3, 0.45], [0, -1, 0]))], effort: lift(0.25), camera: CAM.front, props: [SEAT] };
    }
    // Kablo: yukarıdan aşağı (crossover) ya da aşağıdan yukarı.
    const low = id === 'low_to_high_cable_fly';
    const mk = (a) => stand({ axial: { pelvis: [12, 0, 0] }, arms: bothArms(a) });
    const [a, b] = low
      // Aşağıdan yukarı: dirsek sabit hafif bükük (FLY_BEND), kollar uyluk yanından öne-yukarı geniş yayla göğüs üstü ile çene arasında
      // (omzun ~5 cm üstü, köprücüğün 6 cm üstü, çenenin 2 cm altı) birleşir. Eskiden avuç hedefine uzanıyordu: dirsek 26° → 85° bükülüyor,
      // el omuzun yalnız 41 cm önünde kalıyordu (denetim low_to_high_cable_fly #1); sonra tutuşlar çenenin 4,5 cm üstündeydi (#2).
      ? [bentArm([0.5, -0.85, 0.12], [0, 0.3, 1], FLY_BEND), bentArm([0.06, 0.0, 1], [-1, 0.4, 0], FLY_BEND)]
      : [bentArm([0.97, -0.1, -0.08], [0, 0, 1], FLY_BEND), bentArm([0.08, -0.7, 0.7], [-1, 0, 0.3], FLY_BEND)];
    const y = low ? 0.25 : 2.1;
    return {
      keys: [mk(a), mk(b)], effort: lift(0.25), camera: CAM.front,
      props: [{ type: 'cable', attach: 'hand_L', anchor: [1.3, y, -0.1] }, { type: 'cable', attach: 'hand_R', anchor: [-1.3, y, -0.1] }],
    };
  },

  lateral_raise(params = {}, id = '') {
    const down = reach([0.21, -0.33, 0.06], [0, 0, -1]);
    // Avuç yönü (göğüs çerçevesi, x yana): altta uyluklara, tepede yere (sap öne-arkaya yatay).
    let palmDir = [[-1, 0, 0], [0, -1, 0]];
    let up = reach([0.74, 0.2, 0.08], [0, -0.4, -1]);
    if (id === 'full_can_raise') {
      // Full can: kollar kürek kemiği düzleminde (yandan 35° önde), omuz hizasında, dirsek düz; başparmak yukarı (avuç öne-içe),
      // alttaki nötr tutuştan ön kol dönmeden kalkar.
      const a = 37 * (Math.PI / 180);
      up = straight([Math.cos(a), 0.03, Math.sin(a)], [0, -1, 0], 0.625);
      palmDir = [[-1, 0, 0], [-Math.sin(a), 0, Math.cos(a)]];
    }
    if (params.unilateral) {
      // Tek kol kablo: kişi sol yanı kuleye dönük durur; alçak makara kulenin ön yüzünde, sol ayağın yanında. Kablo uyluklarının
      // önünden çapraz geçip sağ eldeki D sapa gelir. Sol el kuleyi tutar gibi yanda durur. Makara ayak bileklerinin 20 cm önünde: 12 cm'de
      // altta kablo sağ uyluğun 1,2 cm içinden geçiyordu; 25 cm'de kulenin tabanı sol ayağa giriyor (çarpışma taraması 2026-12-19).
      const mk = (a) => stand({ arms: pair(ARMS.rest, a) });
      // Kablolu tekte el altta uyluğun önünde-dışında: kablo uyluklarının önünden geçer. Hedef, eski kapalı formun avucu gerçekte koyduğu (testle doğrulanmış) yer: eski hedef ıskalamaya göre yazılmıştı.
      return {
        keys: [mk(reach([0.32, -0.28, 0.11], [0, 0, -1])), mk(up)], effort: lift(0.45), camera: { ...CAM.front, azimuth: -35 }, palmDir, wristExtension: 0,
        props: [{ type: 'cable', attach: 'hand_R', anchor: [0.42, 0.1, 0.2], tower: [1, 0] }],
      };
    }
    const mk = (a) => stand({ arms: bothArms(a) });
    return { keys: [mk(down), mk(up)], effort: lift(0.45), camera: CAM.front, palmDir, wristExtension: 0, props: dumbbells() };
  },

  front_raise(params = {}) {
    if (params.body === 'prone') {
      // Eğimli sehpada yüzüstü Y kaldırma: kollar yerden baş üstüne Y şeklinde.
      // Bacaklar gövdenin arkasında aşağı sarkar, dizler hafif bükük (kaval uyluktan daha yatık). Eskiden kaval uyluktan daha dikti:
      // diz ters bükülüyor, çözücü bunu bacağı 180° çevirerek gideriyordu.
      // Göğüs destekli: gövde eğimli sehpanın minderinde yüzüstü (yerle 45°), ayaklar sehpanın arkasında yerde, oturak bacakların
      // arasında (bacaklar hafif açık); kalça ve dizler hafif bükük. Kollar önce yere sarkar, sonra baş üstüne Y (baş çizgisinden
      // ~30° açık), başparmaklar yukarı. Eskiden gövde 60° dönük tahta gibi düz duruyor, ayaklar havada kalıyordu.
      const legsBack = { L: { thigh: dir(-15, 13, 'L'), shin: dir(-30, 10, 'L') }, R: { thigh: dir(-15, 13, 'R'), shin: dir(-30, 10, 'R') } };
      const mk = (arms) => place(buildPose({ root: { rot: [45, 0, 0] }, legs: legsBack, arms }), { at: ['foot_L', 'foot_R'], y: 0.057, z: -0.5 });
      return {
        keys: [mk(bothArms(W([0.1, -1, 0.05], [0.08, -1, 0.05]))), mk(bothArms(straight([0.5, 0.85, 0.0], [0, -1, 0], 0.62)))],
        effort: lift(0.45), camera: CAM.side, props: [...dumbbells(), { type: 'pad', attach: 'under', side: 'front', seat: true }],
        palmDir: [[-1, 0, 0], [-0.87, 0.5, 0]], wristExtension: 0,
      };
    }
    // Üst tutuş: altta avuçlar uyluklara (dambıllar uyluğun önünde, saplar yan yana), tepede omuz hizasında avuçlar yere.
    const mk = (a) => stand({ arms: bothArms(a) });
    return {
      keys: [mk(reach([0.18, -0.32, 0.12], [1, 0, -0.3])), mk(reach([0.2, 0.29, 0.6], [1, -0.4, 0]))], effort: lift(0.45), camera: CAM.side, props: dumbbells(),
      palmDir: [[0, 0, -1], [0, -1, 0]], wristExtension: 0,
    };
  },
};

export { legs };
