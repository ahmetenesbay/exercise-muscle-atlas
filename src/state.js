// Seçim ve gizleme durumu (three.js'ten bağımsız, test edilebilir).

/**
 * @param {string[]} keys modeldeki kas anahtarları
 */
export function createState(keys) {
  const known = new Set(keys);
  const listeners = [];
  const state = {
    selected: /** @type {string|null} */ (null),
    hidden: new Set(),
    /** Oynatılan hareketin kimliği (yoksa null). Gizleme/gösterme ve seçim oynatmayı durdurmaz. */
    playing: /** @type {string|null} */ (null),
    /** Hareketi oynatır; aynı hareket zaten oynuyorsa durdurur. */
    play(id) {
      state.playing = state.playing === id ? null : id;
      emit();
    },
    stop() {
      if (state.playing === null) return;
      state.playing = null;
      emit();
    },
    /** Escape: önce oynatmayı durdurur, oynatma yoksa seçimi kaldırır. */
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
    /** Gizliyse görünür yapar ve seçer (listeden seçim için); tek değişiklik bildirir. */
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
 * @param {string} name GLB node adı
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
