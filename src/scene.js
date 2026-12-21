// three.js scene: model loading, materials, camera, click and hover.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { parseMeshName } from './state.js';
import { loadEmbeddedGltf } from './model-loader.js';
import { contactGraph, assignShades, MUSCLE_SHADES } from './shades.js';
import { JOINT_NAMES, EULER_ORDER, BIND, quat } from './motion/pose.js';
import { createProp, placeProp } from './motion/props.js';
import { plantShift } from './motion/fk.js';
import { fiberAttributes, fiberOverride } from './muscle-fibers.js';
import { createMuscleMaterial } from './muscle-material.js';
import { createAoGovernor, useComposer, composerTarget } from './render-quality.js';
import { dequantMatrix } from './bind-space.js';
import { buildBvh, rayBvh } from './pick-bvh.js';
import { tendonVisible, pickTarget } from './tendons.js';
import { muscleLook, participates, COVER_OPACITY, levelOf } from './strain-view.js';
import { coverFades } from './cover.js';
import COVER_TABLE from './data/cover.json';
import { muscleAnchors, loadAt } from './strain-profile.js';
import { abdominalCut, splitIndexByHeight } from './split-abs.js';
import { fixMuscleWeights } from './skin-weights.js';
import { addTwistBones, poseTwistBones, baseJoint } from './twist-bones.js';
import { QA_VIEWS, QA_REGIONS, qaCamera } from './qa-views.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/** Splits the rectus abdominis (left, right, linea alba) at the navel into two meshes, upper and lower abs (see split-abs.js). */
function splitAbdominals(root) {
  root.updateMatrixWorld(true);
  const ra = [];
  root.traverse((o) => { if (o.isMesh && /^m__rectus_abdominis__[LRC]$/.test(o.name)) ra.push(o); });
  if (!ra.length) return;
  // Vertices may be compressed (normalized integers): decode with getX/Y/Z and convert to world height.
  const v = new THREE.Vector3();
  const heights = new Map(ra.map((m) => {
    const P = m.geometry.attributes.position, M = m.isSkinnedMesh ? dequantMatrix(m) : m.matrixWorld;
    const h = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) h[i * 3 + 1] = v.fromBufferAttribute(P, i).applyMatrix4(M).y;
    return [m, h];
  }));
  const cut = abdominalCut(ra.filter((m) => !m.name.endsWith('__C')).map((m) => heights.get(m)), (p, i) => p[i + 1]);
  for (const m of ra) {
    const g = m.geometry, side = m.name.slice(-1);
    const { upper, lower } = splitIndexByHeight(g.index.array, heights.get(m), cut, (x, y) => y);
    const low = m.clone();
    low.geometry = g.clone();
    low.geometry.setIndex(new THREE.BufferAttribute(lower, 1));
    g.setIndex(new THREE.BufferAttribute(upper, 1));
    m.name = `m__rectus_abdominis_upper__${side}`;
    low.name = `m__rectus_abdominis_lower__${side}`;
    if (m.isSkinnedMesh) low.bind(m.skeleton, m.bindMatrix);
    m.parent.add(low);
  }
}

/** Fixes vertex weights using positions in metres (skin-weights.js) and writes them back to the mesh. */
function fixHipWeights(mesh, dequant) {
  const g = mesh.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  if (!si || !sw) return;
  const n = pos.count, p = new Float32Array(n * 3), idx = new Uint16Array(n * 4), w = new Float32Array(n * 4);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(dequant).toArray(p, i * 3);
    for (let c = 0; c < 4; c++) { idx[i * 4 + c] = si.getComponent(i, c); w[i * 4 + c] = sw.getComponent(i, c); }
  }
  const jointOf = mesh.skeleton.bones.map((b) => (b.name.startsWith('j__') ? b.name.slice(3) : null));
  if (!fixMuscleWeights(mesh.name, p, idx, w, jointOf)) return;
  for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) { si.setComponent(i, c, idx[i * 4 + c]); sw.setComponent(i, c, w[i * 4 + c]); }
  si.needsUpdate = true;
  sw.needsUpdate = true;
}

const SHADE_COLORS = MUSCLE_SHADES.map((c) => new THREE.Color(c));
const CLICK_SLOP_PX = 5;
const TARGET = new THREE.Vector3(0, 0.9, 0);
const HOME_DISTANCE = 3.2;

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ modelUrl: string, onPick: (key: string|null) => void, onHover: (key: string|null, x: number, y: number, kind: 'muscle'|'tendon'|null) => void, onProgress: (p: number) => void }} opts
 */
export async function createScene(canvas, { modelUrl, onPick, onHover, onProgress }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 50);
  camera.position.set(0, TARGET.y, HOME_DISTANCE);

  scene.add(new THREE.HemisphereLight('#fff4ec', '#3a2a2a', 1.6));
  const key = new THREE.DirectionalLight('#ffffff', 2.2);
  key.position.set(1.5, 3, 2.5);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#ffffff', 1.2);
  rim.position.set(-2, 2, -2.5);
  scene.add(rim);

  // Environment reflection + shading in the crevices between muscles (GTAO). On a slow device AO turns itself off.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;
  pmrem.dispose();
  const composer = new EffectComposer(renderer, composerTarget(canvas.clientWidth || 1, canvas.clientHeight || 1));
  composer.addPass(new RenderPass(scene, camera));
  const gtao = new GTAOPass(scene, camera, 1, 1);
  gtao.updateGtaoMaterial({ radius: 0.04, distanceExponent: 1, thickness: 1, scale: 1.2 });
  composer.addPass(gtao);
  // Keep transparent covering muscles (cover.js) out of AO's depth/normal pass: otherwise the cover's surface casts a dirty shadow onto the
  // coloured muscle showing below. GTAOPass hides lines and points in that pass; we add the transparent muscles to the same list.
  const aoHide = gtao._overrideVisibility.bind(gtao);
  gtao._overrideVisibility = () => {
    aoHide();
    for (const m of faded) if (m.visible) { m.visible = false; gtao._visibilityCache.push(m); }
  };
  composer.addPass(new OutputPass());
  const ao = createAoGovernor();

  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(TARGET);
  controls.enableDamping = true;
  controls.minDistance = 0.6;
  controls.maxDistance = 4;
  controls.update();

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loadEmbeddedGltf(loader, modelUrl, onProgress);
  onProgress(1);

  /** @type {Map<string, THREE.Mesh[]>} */
  const byKey = new Map();
  /** @type {THREE.Mesh[]} */
  const muscleMeshes = [];
  /** @type {THREE.Mesh|null} */
  let skeleton = null;
  /** Tendons and sheets: not clickable, fade with the other muscles when a muscle is selected. @type {THREE.Mesh[]} */
  const tendonMeshes = [];

  splitAbdominals(gltf.scene);

  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const info = parseMeshName(o.name);
    o.geometry.computeVertexNormals();
    if (info?.kind === 'muscle') {
      const { fiber, tendon } = fiberAttributes(o.geometry.attributes.position.array, { override: fiberOverride(info.key, info.side) });
      o.geometry.setAttribute('fiber', new THREE.BufferAttribute(fiber, 3));
      o.geometry.setAttribute('tendon', new THREE.BufferAttribute(tendon, 1));
      o.material = createMuscleMaterial(SHADE_COLORS[0].clone());
      o.userData.key = info.key;
      o.userData.id = `${info.key}__${info.side}`;
      muscleMeshes.push(o);
      if (!byKey.has(info.key)) byKey.set(info.key, []);
      byKey.get(info.key).push(o);
    } else if (info?.kind === 'tendon') {
      o.material = new THREE.MeshPhysicalMaterial({ color: '#cdc3b2', roughness: 0.35, clearcoat: 0.4, clearcoatRoughness: 0.3 });
      o.userData.key = info.key;
      o.userData.id = `${info.key}__${info.side}`;
      o.userData.tendon = true;
      tendonMeshes.push(o);
    } else if (info?.kind === 'bone') {
      o.material = new THREE.MeshStandardMaterial({ color: '#cfcac0', roughness: 0.8, transparent: true, opacity: 0.35, depthWrite: false });
      o.renderOrder = -1;
      skeleton = o;
    }
  });
  scene.add(gltf.scene);
  if (import.meta.env.DEV) window.__three = { scene, camera, root: gltf.scene, renderer, controls, ao };
  gltf.scene.updateMatrixWorld(true);
  // Compressed vertex → metre (bind pose, not posed yet): fiber texture and adjacency work in metres.
  for (const m of muscleMeshes) {
    m.userData.dequant = m.isSkinnedMesh ? dequantMatrix(m) : m.matrixWorld.clone();
    m.material.userData.scale = new THREE.Vector3().setFromMatrixScale(m.userData.dequant).x;
  }
  // Helper bones that spread the upper arm's axial rotation from shoulder to elbow (twist-bones.js); fixMuscleWeights splits their weights.
  const twistChains = addTwistBones(gltf.scene, [...muscleMeshes, ...tendonMeshes]);
  // Bind muscle vertices below the hip to the thigh: so they don't bulge out behind the hip when the torso leans forward.
  for (const m of [...muscleMeshes, ...tendonMeshes]) {
    if (m.isSkinnedMesh) fixHipWeights(m, m.userData.dequant ?? dequantMatrix(m));
  }

  // Skeleton: joint name → bone. Bind pose = standing (no rotation).
  /** @type {Map<string, THREE.Bone>} */
  const bones = new Map();
  gltf.scene.traverse((o) => { if (o.isBone && o.name.startsWith('j__')) bones.set(o.name.slice(3), o); });
  for (const b of bones.values()) { b.rotation.order = EULER_ORDER; b.userData.bindPos = b.position.clone(); }
  // Bounds computed for the bind pose are wrong once bones move: culling is off.
  gltf.scene.traverse((o) => { if (o.isSkinnedMesh) o.frustumCulled = false; });
  const _v = new THREE.Vector3(), _q = new THREE.Quaternion();

  // Different shades for neighbouring muscles: muscles whose surfaces really touch get different shades.
  const t0 = performance.now();
  const v = new THREE.Vector3();
  const shadeOf = assignShades(contactGraph(muscleMeshes.map((m) => {
    const attr = m.geometry.attributes.position;
    const out = new Float32Array(attr.count * 3);
    for (let i = 0; i < attr.count; i++) {
      v.fromBufferAttribute(attr, i).applyMatrix4(m.userData.dequant); // metres, bind pose
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
    return { key: m.userData.key, positions: out };
  })));
  console.debug(`muscle shades ${Math.round(performance.now() - t0)} ms`);
  for (const m of muscleMeshes) {
    const base = SHADE_COLORS[shadeOf.get(m.userData.key) ?? 0];
    m.userData.base = base;
  }

  // The cover table is precomputed (tools/cover-table.mjs): at load only the mesh ids are collected.
  const coverIds = [...muscleMeshes, ...tendonMeshes].map((m) => ({ id: m.userData.id, key: m.userData.key, side: m.userData.id.slice(-1) }));

  let selected = null;
  let hovered = null;
  /** Per-mesh load profile of the playing exercise (strain-profile.js; null if none), rep phase and transition ratio. */
  let strain = null;
  let phase = 0;
  let fade = 0;
  /** "Working muscles" setting: on, all muscles working in the exercise are coloured; off, only the selected muscle. */
  let working = true;
  /** "Show deep muscles" setting: on, the resting muscle covering a working deep muscle is semi-transparent while playing (cover.js). Off by default. */
  let deep = false;
  let anchorCache = null;
  /** Measured activation of the playing exercise (muscle → 0..1): used to choose the covering muscles (cover.js). */
  let activation = null;
  /** Cover meshes currently drawn semi-transparent; which inputs they were computed from. */
  let faded = [];
  let fadedFor = null;
  /** Whether the model is in a pose other than standing (bounds must be recomputed for the ray test). */
  let posed = false;
  let boundsStale = false;

  /** Resting muscles that cover a working deep muscle (cover.js). Recomputed when exercise, activation, selection or setting changes. */
  function coverSet() {
    const key = strain && `${working}|${selected}|${deep}`;
    if (fadedFor && fadedFor.strain === strain && fadedFor.activation === activation && fadedFor.key === key) return fadedFor.ids;
    const ids = coverFades(COVER_TABLE, coverIds, activation, strain, { deep, only: working ? null : new Set(selected ? [selected] : []) });
    // The selected muscle stays solid (muscleLook): AO and clicking see it too.
    faded = [...muscleMeshes, ...tendonMeshes].filter((m) => ids.has(m.userData.id) && m.userData.key !== selected);
    fadedFor = { strain, activation, key, ids };
    return ids;
  }

  function paint() {
    const playing = strain !== null;
    const covers = coverSet();
    for (const t of tendonMeshes) {
      const see = playing && covers.has(t.userData.id), mat = t.material;
      if (mat.transparent === see) continue;
      mat.transparent = see; mat.depthWrite = !see; mat.opacity = see ? COVER_OPACITY : 1; mat.needsUpdate = true;
    }
    for (const m of muscleMeshes) {
      const k = m.userData.key;
      const mat = m.material;
      const isSel = k === selected;
      const prof = strain?.get(m.userData.id);
      // In a one-arm exercise the resting arm looks like a non-working muscle. Unmeasured primary muscle (prof.timing): orange, at most medium brightness.
      const participating = !!prof && prof.kind !== 'rest' && participates(k, { working, selected });
      const load = participating ? loadAt(prof, phase) * fade : 0;
      // The contraction definition of an unmeasured muscle also stays at the unmeasured level (magnitude unknown; not brighter than the primary).
      const level = levelOf(prof);
      mat.userData.contract = prof?.timing ? load * level : load;
      const wasSeeThrough = mat.transparent;
      muscleLook({ playing, participating, selected: isSel, hovered: k === hovered, base: m.userData.base, load, timing: Boolean(prof?.timing), level, covering: covers.has(m.userData.id) }, mat);
      if (mat.transparent !== wasSeeThrough) mat.needsUpdate = true;
    }
  }

  // Equipment
  /** @type {THREE.Object3D[]} */
  let props = [];
  const J = {
    pos: (name, out) => bones.get(name).getWorldPosition(out),
    quat: (name, out) => bones.get(name).getWorldQuaternion(out),
  };
  function placeProps() { for (const p of props) placeProp(p, J); }

  function setPose(pose) {
    for (const name of JOINT_NAMES) {
      const b = bones.get(name);
      if (!b) continue;
      quat(pose.joints[name], b.quaternion);
      b.position.copy(b.userData.bindPos);
    }
    poseTwistBones(twistChains);
    const pelvis = bones.get('pelvis');
    pelvis.quaternion.premultiply(quat(pose.root.rot, _q));
    if (pose.plant === 'feet') {
      // Keep the feet in place: move the body opposite to how far the feet slid; the lowest foot point stays on the floor (fk.js plantShift).
      gltf.scene.updateMatrixWorld(true);
      const foot = (j) => bones.get(j);
      pelvis.position.add(plantShift({
        pos: { foot_L: foot('foot_L').getWorldPosition(new THREE.Vector3()), foot_R: foot('foot_R').getWorldPosition(new THREE.Vector3()) },
        quat: { foot_L: foot('foot_L').getWorldQuaternion(new THREE.Quaternion()), foot_R: foot('foot_R').getWorldQuaternion(new THREE.Quaternion()) },
      }));
    }
    // Root offset last: applied also when the feet are fixed (e.g. heel rises in a calf raise). fk.js follows the same order.
    pelvis.position.add(_v.fromArray(pose.root.pos));
    gltf.scene.updateMatrixWorld(true);
    posed = pose !== BIND;
    boundsStale = true;
    placeProps();
  }

  // Click and hover
  const raycaster = new THREE.Raycaster();
  /**
   * If the pose changed, delete the skinned bounds (sphere and box). three.js recomputes what was deleted, when needed, with the current pose:
   * the ray only for the muscles it tests, focus only for the muscle it focuses on.
   * So clicking and the camera use the muscle's bent position even while playing.
   */
  function freshBounds() {
    if (!boundsStale) return;
    for (const m of [...muscleMeshes, ...tendonMeshes, skeleton]) {
      if (!m?.isSkinnedMesh) continue;
      m.boundingSphere = null;
      m.boundingBox = null;
    }
    boundsStale = false;
  }

  /**
   * Per-mesh triangle tree (BVH) for ray tests while standing, with bind-pose world positions.
   * three.js's skinned raycast applies bone transforms to every triangle and tests all of them (~180 ms).
   */
  const bvhOf = new Map();
  function bvhFor(m) {
    let b = bvhOf.get(m);
    if (!b) {
      const mat = m.isSkinnedMesh ? (m.userData.dequant ?? dequantMatrix(m)) : m.matrixWorld;
      const attr = m.geometry.attributes.position;
      const p = new Float32Array(attr.count * 3);
      for (let i = 0; i < attr.count; i++) _v.fromBufferAttribute(attr, i).applyMatrix4(mat).toArray(p, i * 3);
      b = buildBvh(p, m.geometry.index?.array ?? null);
      bvhOf.set(m, b);
    }
    return b;
  }
  // Build the trees ahead of time when idle: so the first hover is smooth too.
  {
    const queue = [...muscleMeshes, ...tendonMeshes, skeleton].filter(Boolean);
    const idle = window.requestIdleCallback ?? ((fn) => setTimeout(() => fn({ timeRemaining: () => 8 }), 16));
    const step = (dl) => {
      while (queue.length && dl.timeRemaining() > 2) bvhFor(queue.shift());
      if (queue.length) idle(step);
    };
    idle(step);
  }
  function bindHits(targets) {
    const { origin, direction } = raycaster.ray;
    const o = origin.toArray(), d = direction.toArray();
    const hits = [];
    for (const m of targets) {
      const t = rayBvh(bvhFor(m), o, d);
      if (t < Infinity) hits.push({ t, o: m });
    }
    return hits.sort((a, c) => a.t - c.t).map((h) => h.o);
  }

  const ndc = new THREE.Vector2();
  function pickAt(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    // A semi-transparent cover muscle is not clickable while playing: the coloured muscle visible below is selected.
    const targets = [...muscleMeshes, ...tendonMeshes].filter((m) => m.visible && !(strain && faded.includes(m)));
    // The visible skeleton stops the ray: clicking at the spine does not select the muscle on the far side of the body.
    if (skeleton?.visible) targets.push(skeleton);
    let objs;
    if (posed) {
      freshBounds();
      objs = raycaster.intersectObjects(targets, false).map((h) => h.object);
    } else {
      objs = bindHits(targets);
    }
    const hits = objs.map((o) =>
      (o === skeleton ? { kind: 'bone' } : { kind: o.userData.tendon ? 'tendon' : 'muscle', key: o.userData.key }));
    return pickTarget(hits);
  }

  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > CLICK_SLOP_PX) return;
    onPick(pickAt(e.clientX, e.clientY).click);
  });
  let hoverQueued = null;
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || e.buttons) return;
    hoverQueued = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('pointerleave', () => {
    hoverQueued = null;
    if (hovered !== null) { hovered = null; paint(); }
    onHover(null, 0, 0);
  });

  // Camera transitions
  let anim = null;
  function flyTo(position, target, ms = 600) {
    anim = { t0: performance.now(), ms, p0: camera.position.clone(), p1: position, q0: controls.target.clone(), q1: target };
  }
  function boundsOf(key) {
    freshBounds();
    const box = new THREE.Box3();
    for (const m of byKey.get(key) ?? []) box.expandByObject(m);
    return box;
  }

  let rightInset = 0;
  let bottomInset = 0;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    camera.aspect = w / h;
    // With the right panel open, shift the model to the centre of the remaining area.
    if (rightInset > 0 || bottomInset > 0) camera.setViewOffset(w, h, rightInset / 2, bottomInset / 2, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  let tick = null;
  let last = 0;
  renderer.setAnimationLoop((now) => {
    const frameMs = last ? now - last : 0;
    const dt = Math.min(0.1, frameMs / 1000);
    last = now;
    tick?.(dt);
    if (anim) {
      const t = Math.min(1, (now - anim.t0) / anim.ms);
      const s = t * t * (3 - 2 * t);
      camera.position.lerpVectors(anim.p0, anim.p1, s);
      controls.target.lerpVectors(anim.q0, anim.q1, s);
      if (t === 1) anim = null;
    }
    controls.update();
    // Hover is off while an exercise plays: ray tests on deforming muscles every frame are expensive.
    if (hoverQueued && posed) { hoverQueued = null; if (hovered !== null) { hovered = null; paint(); } onHover(null, 0, 0); }
    if (hoverQueued) {
      const { x, y } = hoverQueued;
      hoverQueued = null;
      const { hover } = pickAt(x, y);
      const k = hover?.kind === 'muscle' ? hover.key : null;
      if (k !== hovered) { hovered = k; paint(); }
      onHover(hover?.key ?? null, x, y, hover?.kind ?? null);
    }
    const useAo = document.hidden || !frameMs ? ao.enabled : ao.sample(frameMs);
    if (useComposer({ ao: useAo, selected, strain })) composer.render(); else renderer.render(scene, camera);
  });

  paint();

  return {
    keys: [...byKey.keys()],
    setSelected(key) { selected = key; paint(); },
    setHidden(hidden) {
      for (const m of muscleMeshes) m.visible = !hidden.has(m.userData.key);
      for (const t of tendonMeshes) t.visible = tendonVisible(t.userData.key, hidden);
    },
    setBonesVisible(v) { if (skeleton) skeleton.visible = v; },
    /** Called every frame (with elapsed time in seconds), before drawing. */
    onTick(fn) { tick = fn; },
    /**
     * Visual review image: draws the current pose from the given angles (default 6) as square frames and returns a single 3-column canvas.
     * Framing follows the box of body (joints) + equipment (fit: 'body' → body only; 'hands' | 'feet' | 'head' | 'torso' | 'arms' → close-up of that region); the on-screen camera does not change.
     */
    snapshot({ views = QA_VIEWS, cell = 420, title = '', fit = 'all' } = {}) {
      gltf.scene.updateMatrixWorld(true);
      const box = new THREE.Box3(), v = new THREE.Vector3();
      const only = QA_REGIONS[fit] ? new Set(QA_REGIONS[fit].map((j) => `j__${j}`)) : null;
      gltf.scene.traverse((o) => { if (o.name.startsWith('j__') && (!only || only.has(o.name))) box.expandByPoint(o.getWorldPosition(v)); });
      box.expandByScalar(only ? 0.12 : 0.15);
      if (fit === 'all') for (const p of props) box.expandByObject(p);
      const cols = 3, rows = Math.ceil(views.length / cols), head = title ? 28 : 0;
      const out = document.createElement('canvas');
      out.width = cols * cell; out.height = rows * cell + head;
      const g = out.getContext('2d');
      g.fillStyle = '#0d1117'; g.fillRect(0, 0, out.width, out.height);
      g.font = '600 18px system-ui, sans-serif'; g.fillStyle = '#e6edf3';
      if (title) g.fillText(title, 10, 20);
      const cam = new THREE.PerspectiveCamera(35, 1, 0.05, 50);
      const ratio = renderer.getPixelRatio();
      renderer.setPixelRatio(1);
      renderer.setSize(cell, cell, false);
      views.forEach((view, i) => {
        const { position, target } = qaCamera(box, view, cam.fov);
        cam.position.copy(position); cam.lookAt(target);
        renderer.render(scene, cam);
        const x = (i % cols) * cell, y = head + Math.floor(i / cols) * cell;
        g.drawImage(renderer.domElement, x, y);
        g.strokeStyle = '#30363d'; g.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
        g.fillStyle = '#e6edf3'; g.fillText(view.label, x + 10, y + 24);
      });
      renderer.setPixelRatio(ratio);
      resize();
      return out;
    },
    setPose,
    /**
     * Exercise colours. profile: output of strainProfile (null → no exercise), p: rep phase 0..1,
     * f: transition ratio 0..1 (the glow fades in/out as the exercise starts/ends).
     */
    setStrain(profile, p = 0, f = 1) { strain = profile; phase = p; fade = profile ? f : 0; paint(); },
    /** The two (or more) ends of each muscle mesh: in the bind pose, the weighted centre per attached bone. */
    anchors() {
      if (anchorCache) return anchorCache;
      anchorCache = new Map();
      const v = new THREE.Vector3();
      for (const m of muscleMeshes) {
        const g = m.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
        if (!si || !sw || !m.skeleton) continue;
        const p = new Float32Array(pos.count * 3), idx = new Uint16Array(pos.count * 4), w = new Float32Array(pos.count * 4);
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(m.userData.dequant).toArray(p, i * 3);
          for (let c = 0; c < 4; c++) { idx[i * 4 + c] = si.getComponent(i, c); w[i * 4 + c] = sw.getComponent(i, c); }
        }
        // Upper arm helper bones count as humerus: the muscle ends as before.
        const jointOf = m.skeleton.bones.map((b) => (b.name.startsWith('j__') ? baseJoint(b.name.slice(3)) : null));
        anchorCache.set(m.userData.id, { key: m.userData.key, anchors: muscleAnchors(p, idx, w, jointOf) });
      }
      return anchorCache;
    },
    setWorking(on) { working = on; paint(); },
    /** "Show deep muscles": when on, resting muscles covering a working deep muscle turn semi-transparent while playing. */
    setDeep(on) { deep = on; paint(); },
    /** Measured activation of the playing exercise (activationOf): selects the muscles covering working deep muscles (when "Show deep muscles" is on). */
    setCover(act) { activation = act; paint(); },
    setProps(specs) {
      for (const p of props) {
        scene.remove(p);
        // Materials are shared at module level; each piece of equipment creates its own geometry, dispose of that.
        p.traverse((o) => o.geometry?.dispose());
      }
      props = specs.map(createProp);
      for (const p of props) scene.add(p);
      placeProps();
    },
    /** Turn to the angle that shows the exercise best. */
    frame(c) {
      if (!c) return;
      const a = THREE.MathUtils.degToRad(c.azimuth), e = THREE.MathUtils.degToRad(c.elevation);
      const target = new THREE.Vector3(0, c.height, 0);
      // Move back by the area the panel covers: so the model fits in the remaining area.
      const h = canvas.clientHeight || 1;
      const dist = c.distance / Math.max(0.35, Math.min(1, (h - bottomInset) / h));
      controls.maxDistance = Math.max(4, dist);
      const pos = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(dist).add(target);
      flyTo(pos, target, 800);
    },
    /** Area covered by the panel (px): the model shifts to the centre of the remaining area. */
    setInsets(right, bottom) {
      if (right === rightInset && bottom === bottomInset) return;
      rightInset = right;
      bottomInset = bottom;
      resize();
    },
    view(which) {
      const z = which === 'back' ? -HOME_DISTANCE : HOME_DISTANCE;
      flyTo(new THREE.Vector3(0, TARGET.y, z), TARGET.clone());
    },
    focus(key) {
      const box = boundsOf(key);
      if (box.isEmpty()) return;
      const c = box.getCenter(new THREE.Vector3());
      const dir = new THREE.Vector3(c.x * 0.6, 0, c.z);
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
      dir.normalize();
      // Look from far enough that the whole muscle fits in the area not covered by the panel.
      const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
      const fit = Math.min(camera.aspect * (w - rightInset) / w, (h - bottomInset) / h);
      const radius = box.getSize(new THREE.Vector3()).length() / 2;
      const dist = THREE.MathUtils.clamp((radius * 1.3) / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * fit), 0.7, 3.5);
      flyTo(c.clone().addScaledVector(dir, dist), c);
    },
  };
}
