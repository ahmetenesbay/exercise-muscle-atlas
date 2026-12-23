import { createScene } from './scene.js';
import { createState } from './state.js';
import { createPanel, fallbackName } from './ui/panel.js';
import { createList } from './ui/list.js';
import { createToolbar } from './ui/toolbar.js';
import { createPlaybar } from './ui/playbar.js';
import { createExerciseList } from './ui/exercises.js';
import { exerciseGroups } from './exercise-index.js';
import { createPlayer } from './motion/player.js';
import { PATTERNS } from './motion/patterns.js';
import { layoutInsets } from './layout.js';
import { rankExercises, exerciseRows, activationOf } from './catalog.js';
import { strainProfile } from './strain-profile.js';
import { readoutRows, unmeasuredRows } from './effort-readout.js';
import { TENDON_LABELS } from './tendons.js';
import { loadWorkingSetting, saveWorkingSetting, loadDeepSetting, saveDeepSetting, safeStorage, timingLevel } from './strain-view.js';
import content from './data/muscles.json';
import catalog from './data/exercises.json';

const $ = (id) => document.getElementById(id);
const tip = $('tip');
let state;

const panel = createPanel($('panel'), {
  onHide: (key) => state.hide(key),
  onClose: () => state.select(null),
  onShow: (id) => state.play(id),
});
let scene;
const store = safeStorage(window);
const playbar = createPlaybar($('playbar'), {
  onStop: () => state.stop(),
  working: loadWorkingSetting(store),
  onWorking: (on) => { saveWorkingSetting(store, on); scene?.setWorking(on); },
  deep: loadDeepSetting(store),
  onDeep: (on) => { saveDeepSetting(store, on); scene?.setDeep(on); },
});

// The displayed name is the English anatomical name; the Turkish name works in search.
const nameOf = (key) => content[key]?.en ?? fallbackName(key);

try {
  scene = await createScene($('view'), {
    modelUrl: './model/body.gltf.json',
    onPick: (key) => state.select(key),
    onHover: (key, x, y, kind) => {
      if (!key) { tip.hidden = true; return; }
      tip.textContent = kind === 'tendon' ? TENDON_LABELS[key] ?? key : nameOf(key);
      tip.style.transform = `translate(${x + 14}px, ${y + 14}px)`;
      tip.hidden = false;
    },
    onProgress: (p) => { $('bar').style.width = `${Math.round(p * 100)}%`; },
  });
  $('loading').hidden = true;
  scene.setWorking(loadWorkingSetting(store));
  scene.setDeep(loadDeepSetting(store));

  state = createState(scene.keys);
  const wideQuery = window.matchMedia('(min-width: 768px)');
  const entries = scene.keys.map((key) => ({
    key,
    en: nameOf(key),
    tr: content[key]?.tr ?? '',
    latin: content[key]?.latin ?? '',
    region: content[key]?.region ?? 'Other',
  }));

  const list = createList($('finder'), entries, {
    onPick: (key) => {
      state.reveal(key);
      scene.focus(key);
    },
  });
  // Exercise list on the right: open by default on wide screens; on mobile it opens from "Exercises" in the toolbar.
  // Selecting a muscle shows its panel in the same place; closing the muscle brings the list back.
  let exercisesOpen = wideQuery.matches;
  const exList = createExerciseList($('exercises'), (q) => exerciseGroups(catalog, content, q), {
    onShow: (id) => state.play(id),
    onClose: () => setExercisesOpen(false),
  });
  function setExercisesOpen(open) {
    exercisesOpen = open;
    if (open && state.selected) state.select(null); // the muscle panel covers the same place
    else syncExercises();
  }
  function syncExercises() {
    const visible = exercisesOpen && state.selected === null;
    exList.setVisible(visible);
    toolbar.setExercisesOpen(visible);
    document.body.classList.toggle('has-exercises', visible);
    applyLayout();
  }
  const toolbar = createToolbar($('toolbar'), {
    onView: (v) => scene.view(v),
    onBones: (v) => scene.setBonesVisible(v),
    onShowAll: () => state.showAll(),
    onExercises: () => setExercisesOpen(!(exercisesOpen && state.selected === null)),
  });

  // Exercise player: writes the pose to the scene, the strain to the muscle colours and the equipment to the scene.
  let profile = null;
  const player = createPlayer({
    applyPose: (p) => scene.setPose(p),
    setEffort: (e, phase, fade) => {
      scene.setStrain(player.playing || fade > 0 ? profile : null, phase, fade);
    },
    setProps: (specs) => scene.setProps(specs),
  });
  scene.onTick((dt) => player.update(dt));
  if (import.meta.env.DEV) {
    window.__dbg = { state, scene, player };
    // Visual review mode (dev only): ?qa=<exercise>&t=0,0.5[&fit=body] or from the console __qa('squat', [0, 0.5], { fit: 'body' }).
    // For each phase the exercise is drawn from 6 angles (front, back, left, right, top, front diagonal) on one sheet that covers the screen.
    const frames = (n) => new Promise((r) => { const step = () => (n-- > 0 ? requestAnimationFrame(step) : r()); step(); });
    window.__qa = async (id, phases = [0, 0.5], { fit = 'all' } = {}) => {
      const ex = catalog[id];
      if (!ex) throw new Error(`Unknown exercise: ${id}. List: __qa.ids()`);
      state.play(id);
      await frames(2);
      const sheets = [];
      for (const ph of phases) {
        player.paused = true;
        player.seek(ph);
        await frames(2);
        sheets.push(scene.snapshot({ fit, title: `${ex.en} (${id}) · phase ${ph}${fit === 'all' ? '' : ` · close-up: ${fit}`}` }));
      }
      let img = document.getElementById('qa-sheet');
      if (!img) {
        img = Object.assign(document.createElement('img'), { id: 'qa-sheet', alt: 'Visual review image' });
        img.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain;object-position:top;background:#0d1117;z-index:9999';
        img.addEventListener('click', () => img.remove());
        document.body.append(img);
      }
      const out = document.createElement('canvas');
      out.width = sheets[0].width; out.height = sheets.reduce((h, c) => h + c.height, 0);
      sheets.reduce((y, c) => (out.getContext('2d').drawImage(c, 0, y), y + c.height), 0);
      img.src = out.toDataURL('image/jpeg', 0.85);
      return { id, en: ex.en, phases, views: 6, keys: player.motion().keys.length };
    };
    window.__qa.ids = () => Object.keys(catalog);
    window.__qa.close = () => { document.getElementById('qa-sheet')?.remove(); player.paused = false; };
    const q = new URLSearchParams(location.search);
    // The scene event subscriptions are set up below: start one frame later.
    if (q.get('qa')) frames(1).then(() => window.__qa(q.get('qa'), (q.get('t') ?? '0,0.5').split(',').map(Number), { fit: q.get('fit') ?? 'all' }));
  }

  let prev = { selected: null, playing: null };
  let frameNext = false; // after the layout updates, frame the camera to the exercise
  state.onChange((s) => {
    if (s.playing !== prev.playing) {
      const ex = s.playing ? catalog[s.playing] : null;
      if (ex && player.play({ id: s.playing, ...ex })) {
        const m = player.motion();
        // Unmeasured primary muscles also glow orange with a load profile (no EMG, timing only); no brighter than the measured one (timingLevel).
        const missing = unmeasuredRows(ex, nameOf);
        profile = strainProfile(activationOf(ex), scene.anchors(), m.keys, m.effort, m.work, { timing: missing.map((r) => r.key), level: timingLevel(ex, s.playing) });
        scene.setCover(activationOf(ex));
        frameNext = true;
        playbar.show(ex.en);
        const rows = readoutRows(profile, ex, nameOf, { selected: s.selected }).map((r) => ({ ...r, tr: content[r.key]?.tr ?? '' }));
        playbar.setReadout(rows, ex.sources ?? [], missing);
        document.body.style.setProperty('--playbar-h', `${$('playbar').offsetHeight}px`);
      } else {
        player.stop();
        playbar.hide();
        if (s.playing) queueMicrotask(() => state.stop()); // this exercise has no animation
      }
      panel.setPlaying(player.playing);
      exList.setPlaying(player.playing);
      document.body.classList.toggle('is-playing', player.playing !== null);
    }
    const selectionChanged = s.selected !== prev.selected;
    prev = { selected: s.selected, playing: s.playing };
    scene.setSelected(s.selected);
    scene.setHidden(s.hidden);
    list.setSelected(s.selected);
    toolbar.setHiddenCount(s.hidden.size);
    $('hint').hidden = s.selected !== null;
    document.body.classList.toggle('has-selection', s.selected !== null);
    if (s.selected && selectionChanged) panel.show(s.selected, content[s.selected], exerciseRows(rankExercises(s.selected, catalog)).map((r) => ({ ...r, playable: Boolean(PATTERNS[catalog[r.id].pattern]) })));
    else if (!s.selected) panel.hide();
    syncExercises();
    if (frameNext) { frameNext = false; scene.frame(player.camera()); }
    // On mobile the panel covers the bottom of the screen: bring the selected muscle to the centre of the remaining area.
    if (selectionChanged && s.selected && !wideQuery.matches && !s.playing) scene.focus(s.selected);
  });

  // Links to an exercise or a muscle: ?exercise=barbell_back_squat, ?muscle=gluteus_maximus. One frame later, after the first layout.
  requestAnimationFrame(() => {
    const link = new URLSearchParams(location.search);
    if (Object.hasOwn(catalog, link.get('exercise') ?? '')) state.play(link.get('exercise'));
    else if (Object.hasOwn(content, link.get('muscle') ?? '')) {
      state.reveal(link.get('muscle'));
      scene.focus(link.get('muscle'));
    }
  });

  // Recompute the area covered by the panel: when the selection, window size or orientation changes.
  function applyLayout() {
    const exOpen = !$('exercises').hidden;
    const sheet = state.selected !== null ? $('panel').offsetHeight : exOpen ? $('exercises').offsetHeight : 0;
    const { right, bottom } = layoutInsets({
      selected: state.selected !== null,
      exercises: exOpen,
      wide: wideQuery.matches,
      // On mobile the playback bar sits right above the panel: the space it covers counts too.
      panelHeight: sheet + (state.playing && !wideQuery.matches ? $('playbar').offsetHeight + 8 : 0),
    });
    scene.setInsets(right, bottom);
    document.body.style.setProperty('--sheet', `${!wideQuery.matches ? sheet : 0}px`);
  }
  wideQuery.addEventListener('change', applyLayout);
  window.addEventListener('resize', applyLayout);
  syncExercises();

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.activeElement?.id !== 'search') state.escape();
  });
} catch (err) {
  console.error(err);
  $('loading').querySelector('p').textContent = 'The model could not be loaded. Refresh the page to try again.';
}
