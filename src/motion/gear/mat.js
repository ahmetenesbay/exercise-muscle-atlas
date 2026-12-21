// Equipment materials: shared at module level (all equipment uses the same instances; the scene does not dispose them).
// PBR: brushed / chrome steel, black powder-coated frame, rubber plate, upholstery (roughness ~0.85). No textures are downloaded;
// knurling is shown only by a roughness difference.
import * as THREE from 'three';

const std = (o) => new THREE.MeshStandardMaterial(o);

/** Bright chrome: sleeves, smooth part of handles, screws. */
export const CHROME = std({ color: '#d5dae0', metalness: 1, roughness: 0.14 });
/** Brushed steel: bar shaft, guide rods, pulley. */
export const STEEL = std({ color: '#a9b0b9', metalness: 0.9, roughness: 0.32 });
/** Knurled grip zone: same steel, rougher (scatters light). */
export const KNURL = std({ color: '#8f969f', metalness: 0.75, roughness: 0.62 });
/** Black powder-coated frame. */
export const FRAME = std({ color: '#262a30', metalness: 0.55, roughness: 0.5 });
/** Moving arms: dark graphite powder coat (one shade lighter than the frame; not blue, and not confused with muscles). */
export const ARM = std({ color: '#3a3f47', metalness: 0.6, roughness: 0.42 });
/** Upholstery: matte vinyl. */
export const UPHOLSTERY = std({ color: '#2b3038', roughness: 0.85, metalness: 0 });
/** Rubber: grip, foot, cap. */
export const RUBBER = std({ color: '#15171a', roughness: 0.92, metalness: 0 });
/** Cast iron plate / dumbbell head. */
export const IRON = std({ color: '#353a42', metalness: 0.6, roughness: 0.42 });
/** Kettlebell: painted casting. */
export const KETTLE = std({ color: '#1d2025', metalness: 0.45, roughness: 0.55 });
/** Weight stack plates. */
export const SLAB = std({ color: '#3b4048', metalness: 0.75, roughness: 0.42 });
/** Selector pin and warning color. */
export const PIN = std({ color: '#c0392b', metalness: 0.4, roughness: 0.45 });
/** Steel cable. */
export const CABLE_MAT = std({ color: '#8b9199', metalness: 0.8, roughness: 0.4 });
/** Plyo box: wood. */
export const WOOD = std({ color: '#9b7849', roughness: 0.75, metalness: 0 });
/** Mini band (loop around both legs): blue, both sides visible. */
export const LOOP_BAND = std({ color: '#2f6fd6', roughness: 0.6, metalness: 0, side: THREE.DoubleSide });
/** Resistance band. */
export const BAND = std({ color: '#c0392b', roughness: 0.7, metalness: 0 });
