// Kızaklı makinelerin sabit geometrisi: hareket pozu (patterns) ile makine (equipment.js / machines.js) aynı değerleri kullanır.
// Eskiden kızak yönü hareketin ayak / kalça yolundan türetiliyordu: aynı leg press iki harekette 53° ve 40°, hack squat'ın kızağı
// 59° ve ters yönde (öne doğru yükselen) çıkıyordu (denetim makine kıyası B, M1). Gerçek makinelerde kızak açısı sabittir.

const S = Math.SQRT1_2;
/** 45° leg press: kızak öne-yukarı 45° (sırt pedine dik: kişi kızak doğrultusunda iter). */
export const LEG_PRESS_RAIL = Object.freeze([0, S, S]);
/**
 * 45° hack squat (Hammer Strength "45-degree pressing angle"): kızak kişinin arkasına doğru yükselir; sırt pedi kızağa paralel,
 * gövde pede yaslı (sabit 45° geride). İnişte kalça kızak boyunca aşağı-öne iner, dizler öne çıkar; ayaklar öndeki eğimli platformda.
 */
export const HACK = Object.freeze({
  /** Kızak yönü (yukarı uç): yukarı ve geriye. */
  rail: Object.freeze([0, S, -S]),
  /** Gövdenin dikeyden geriye yatıklığı (°): kızakla aynı. */
  lean: 45,
  /** Ayak platformunun eğimi (°): parmak ucu tarafı yukarıda (Hammer 8° ayarlı). */
  plate: 8,
  /** Platformun topuk kenarının yerden yüksekliği (m). */
  plateY: 0.1,
  /** Leğenin kızak boyunca inişi (m): tepede diz ~20°, altta ~105° bükük. */
  travel: 0.3,
});

/**
 * Oturarak calf makinesinin basamağı: ayağın ön tabanı (metatars başları) basamakta, topuk basamağın arka kenarının gerisinde boşta
 * sarkar (eskiden yerde düz alçak plaka: topuk inemiyordu).
 */
export const CALF_STEP = Object.freeze({
  /** Basamağın üst yüzünün yerden yüksekliği (m). */
  top: 0.1,
  /** Basamağın arka kenarı: ayağın yerel z'sinde (bilekten öne, m) tabanın bu noktasının 1 cm gerisi. */
  edge: 0.08,
});

/**
 * Oturarak tibialis makinesinin topuk plakası: çerçeve 3 cm + kauçuk 0,8 cm; topuklar bu yüzde durur, ön ayak kalkar (eskiden topuk
 * zemindeydi, plaka ayağın içinden geçiyordu: denetim seated_tibialis_raise #1).
 */
export const TIB_HEEL_Y = 0.036;

/**
 * Dips istasyonu: barlar arası 0,55 m (ProsourceFit 0,50–0,67 m; ev / ticari dips barları 0,50–0,60 m). Eller barlara göre konur;
 * eskiden barlar elin x'inden türüyordu (0,29 m, omuzların içinde: kollar gövdeye yapışık, ayaklar arka dikmelere giriyordu).
 */
export const DIP_BAR_HALF = 0.275;
