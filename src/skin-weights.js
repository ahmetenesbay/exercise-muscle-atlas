// Model yüklenince her kas ve tendon mesh'inin deri ağırlıklarına uygulanan düzeltmelerin tamamı, sırasıyla.
// Sahne (scene.js) ve model üstünde çalışan testler aynı fonksiyonu kullanır: testin ölçtüğü ağırlık sahnedekidir.
import { thighOwnsBelowHip, ownSideLeg } from './hip-weights.js';
import { allowedJoints } from './muscle-joints.js';
import { restrictWeights, boneSegments, cervicalWeights, CERVICAL, trunkWeights, TRUNK, elbowWeights, kneeWeights } from './muscle-weights.js';
import { BIND_POS } from './motion/fk.js';
import { twistWeights } from './twist-bones.js';

const SEGMENTS = boneSegments(BIND_POS);

/**
 * Köşe ağırlıklarını yerinde düzeltir.
 * @param {string} name mesh adı (`m__<kas>__L|R|C` ya da `t__<tendon>__L|R`)
 * @param {ArrayLike<number>} positions bağlama duruşu, metre, xyz
 * @param {Uint16Array|number[]} skinIndex köşe başına 4 kemik indeksi
 * @param {Float32Array|number[]} skinWeight köşe başına 4 ağırlık
 * @param {(string|null)[]} jointOf kemik indeksi → eklem adı
 * @returns {number} değişiklik sayısı (0: dokunulmadı)
 */
export function fixMuscleWeights(name, positions, skinIndex, skinWeight, jointOf) {
  const side = /__([LR])$/.exec(name)?.[1];
  // Kalçanın altındaki köşeler uyluğa, karşı bacağa verilmiş ağırlık kendi bacağına.
  const below = thighOwnsBelowHip(positions, skinIndex, skinWeight, jointOf, BIND_POS.thigh_L[1], side);
  const own = ownSideLeg(skinIndex, skinWeight, jointOf, side);
  // Kas yalnız anatomik olarak üzerinde durduğu kemiklere bağlı kalır (muscle-joints.js).
  const mm = /^[mt]__(.+?)(?:__([LRC]))?$/.exec(name);
  const allowed = mm && allowedJoints(mm[1], mm[2], name.startsWith('t__'));
  const kept = allowed ? restrictWeights(positions, skinIndex, skinWeight, jointOf, allowed, SEGMENTS) : 0;
  // Boyun arkası kasları boyun ve kafayla birlikte hareket eder (eskiden göğüse bağlı kalıp yerinde duruyordu).
  const neck = mm && mm[1] in CERVICAL ? cervicalWeights(positions, skinIndex, skinWeight, jointOf, { neck: BIND_POS.neck[1], head: BIND_POS.head[1] }, CERVICAL[mm[1]]) : 0;
  // Karın duvarı kaburgayla leğen arasında bel omurlarıyla bükülür (eskiden bel hizasında göğüs/leğen sınırında yırtılıyordu).
  const trunk = mm && TRUNK.has(mm[1]) ? trunkWeights(positions, skinIndex, skinWeight, jointOf, { spine: BIND_POS.spine[1], chest: BIND_POS.chest[1] }) : 0;
  // Dirseği geçen kaslar bükülmenin iç yüzünde kendi kemiklerine yaslanır (eskiden dirsek çukurunda yarık açılıyordu). Yardımcı
  // kemiklerden önce: humerus payı henüz tek eklemde.
  const elbow = side && !name.startsWith('t__') ? elbowWeights(positions, skinIndex, skinWeight, jointOf, side, BIND_POS) : 0;
  // Diz arkasında da aynısı (eskiden bükülen dizin arka-iç yanında femur/tibia kondilleri kas yüzeyinden dışarı çıkıyordu).
  const knee = side && !name.startsWith('t__') ? kneeWeights(positions, skinIndex, skinWeight, jointOf, side, BIND_POS) : 0;
  // Üst kolun eksen dönmesi omuzdan dirseğe dağılır (twist-bones.js): iskelette yardımcı kemikler varsa humerus payı onlara bölünür.
  const twist = twistWeights(positions, skinIndex, skinWeight, jointOf);
  return own + below + kept + neck + trunk + elbow + knee + twist;
}
