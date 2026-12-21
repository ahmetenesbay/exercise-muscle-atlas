// Boyun hareketlerinin baş aletleri: plaka, başı saran lastik, boyun koşumu. Ölçüler baş ekleminin çerçevesinde (metre),
// modelin kafatasından: alın 10 cm önde / 10 cm yukarıda, ense 9 cm geride / 7 cm yukarıda, şakaklar 7,7 cm yanda, tepe 16 cm yukarıda.

/** Boyun çalışmasında kullanılan 5 kg'lık plaka: 260 mm çap, 30 mm kalınlık. */
export const HEAD_PLATE = { r: 0.13, t: 0.03 };
const TOWEL = 0.015;
/** Plakanın merkezi ve yüzünün baktığı eksen: alına, enseye ya da şakağa havlu payıyla yaslanır. */
export const HEAD_GEAR = {
  front: { pos: [0, 0.1, 0.1 + TOWEL + HEAD_PLATE.t / 2], normal: 'z' },
  back: { pos: [0, 0.075, -0.09 - TOWEL - HEAD_PLATE.t / 2], normal: 'z' },
  side: { pos: [0.077 + TOWEL + HEAD_PLATE.t / 2, 0.08, 0.005], normal: 'x' },
};
/** Başı saran kayış / lastik: alın ile ense hizasında elips. */
export const STRAP = { center: [0, 0.085, 0.005], rx: 0.084, rz: 0.102 };
/** Boyun koşumunda kayıştan plakanın deliğine zincir boyu. */
export const HARNESS_DROP = 0.34;
