// Alet malzemeleri: modül düzeyinde paylaşılır (her alet aynı örnekleri kullanır, sahne bırakmaz).
// PBR: fırçalı / krom çelik, siyah toz boya çerçeve, kauçuk plaka, döşeme (roughness ~0.85). Doku indirilmez;
// tırtıl (knurl) yalnızca pürüzlülük farkıyla verilir.
import * as THREE from 'three';

const std = (o) => new THREE.MeshStandardMaterial(o);

/** Parlak krom: kollar, sapların düz kısmı, vidalar. */
export const CHROME = std({ color: '#d5dae0', metalness: 1, roughness: 0.14 });
/** Fırçalı çelik: bar mili, kılavuz çubukları, makara. */
export const STEEL = std({ color: '#a9b0b9', metalness: 0.9, roughness: 0.32 });
/** Tırtıllı kavrama bölgesi: aynı çelik, daha pürüzlü (ışığı dağıtır). */
export const KNURL = std({ color: '#8f969f', metalness: 0.75, roughness: 0.62 });
/** Siyah toz boya çerçeve. */
export const FRAME = std({ color: '#262a30', metalness: 0.55, roughness: 0.5 });
/** Hareketli kollar: koyu grafit toz boya (çerçeveden bir ton açık; mavi değil, kaslarla da karışmaz). */
export const ARM = std({ color: '#3a3f47', metalness: 0.6, roughness: 0.42 });
/** Döşeme: mat vinil. */
export const UPHOLSTERY = std({ color: '#2b3038', roughness: 0.85, metalness: 0 });
/** Kauçuk: tutacak, ayak, kapak. */
export const RUBBER = std({ color: '#15171a', roughness: 0.92, metalness: 0 });
/** Dökme demir plaka / dambıl başı. */
export const IRON = std({ color: '#353a42', metalness: 0.6, roughness: 0.42 });
/** Kettlebell: boyalı döküm. */
export const KETTLE = std({ color: '#1d2025', metalness: 0.45, roughness: 0.55 });
/** Ağırlık yığını levhaları. */
export const SLAB = std({ color: '#3b4048', metalness: 0.75, roughness: 0.42 });
/** Seçici pin ve uyarı rengi. */
export const PIN = std({ color: '#c0392b', metalness: 0.4, roughness: 0.45 });
/** Çelik halat. */
export const CABLE_MAT = std({ color: '#8b9199', metalness: 0.8, roughness: 0.4 });
/** Plyo kutusu: ahşap. */
export const WOOD = std({ color: '#9b7849', roughness: 0.75, metalness: 0 });
/** Mini bant (iki bacağı saran halka): mavi, iki yüzü de görünür. */
export const LOOP_BAND = std({ color: '#2f6fd6', roughness: 0.6, metalness: 0, side: THREE.DoubleSide });
/** Direnç lastiği. */
export const BAND = std({ color: '#c0392b', roughness: 0.7, metalness: 0 });
