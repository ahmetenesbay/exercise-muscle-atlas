// Selection and hiding state (independent of three.js, testable).

/**
 * @param {string[]} keys muscle keys in the model
 */
export function createState(keys) {
  const known = new Set(keys);
  const listeners = [];
  const state = {
    selected: /** @type {string|null} */ (null),
    hidden: new Set(),
    /** Id of the playing exercise (null if none). Hiding/showing and selection don't stop playback. */
    playing: /** @type {string|null} */ (null),
    /** Plays the exercise; stops it if the same one is already playing. */
    play(id) {
      state.playing = state.playing === id ? null : id;
      emit();
    },
    stop() {
      if (state.playing === null) return;
      state.playing = null;
      emit();
    },
    /** Escape: stops playback first; if nothing plays, clears the selection. */
    escape() {
      if (state.playing !== null) state.stop();
      else state.select(null);
    },
    select(key) {
      const next = key && known.has(key) && !state.hidden.has(key) ? key : null;
      if (key && next === null) return;
      if (next === state.selected) return;
      state.selected = next;
      emit();
    },
    hide(key) {
      if (!known.has(key) || state.hidden.has(key)) return;
      state.hidden.add(key);
      if (state.selected === key) state.selected = null;
      emit();
    },
    showAll() {
      if (state.hidden.size === 0) return;
      state.hidden.clear();
      emit();
    },
    /** If hidden, makes it visible and selects it (for selecting from the list); reports a single change. */
    reveal(key) {
      if (!known.has(key)) return;
      if (state.hidden.has(key)) {
        state.hidden.delete(key);
        state.selected = key;
        emit();
        return;
      }
      state.select(key);
    },
    isHidden(key) {
      return state.hidden.has(key);
    },
    onChange(fn) {
      listeners.push(fn);
    },
  };
  function emit() {
    for (const fn of listeners) fn(state);
  }
  return state;
}

/**
 * @param {string} name GLB node name
 * @returns {{kind:'muscle', key:string, side:'L'|'R'|'C'} | {kind:'bone', id:string} | null}
 */
export function parseMeshName(name) {
  const m = /^m__([a-z0-9_]+)__(L|R|C)$/.exec(name);
  if (m) return { kind: 'muscle', key: m[1], side: /** @type {'L'|'R'|'C'} */ (m[2]) };
  const t = /^t__([a-z0-9_]+)__(L|R)$/.exec(name);
  if (t) return { kind: 'tendon', key: t[1], side: /** @type {'L'|'R'} */ (t[2]) };
  const b = /^b__(.+)$/.exec(name);
  if (b) return { kind: 'bone', id: b[1] };
  return null;
}
