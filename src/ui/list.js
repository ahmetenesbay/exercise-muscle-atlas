import { el } from './dom.js';
import { searchMuscles } from '../search.js';
import { REGION_ORDER } from './regions.js';

/**
 * Search box and muscle list grouped by region.
 * @param {HTMLElement} root
 * @param {Array<{key: string, en: string, tr: string, latin: string, region: string}>} entries
 * @param {{ onPick: (key: string) => void }} handlers
 */
/** If the Latin name equals the English one (Soleus / Soleus) the second line is redundant. */
const sameName = (a, b) => a.toLowerCase().replace(/\W/g, '') === b.toLowerCase().replace(/\W/g, '');

export function createList(root, entries, { onPick }) {
  const input = el('input', { type: 'search', id: 'search', placeholder: 'e.g. biceps, glutes, latissimus', autocomplete: 'off' });
  const label = el('label', { for: 'search', class: 'sr' }, 'Search muscles');
  const toggle = el('button', { type: 'button', class: 'btn', 'aria-expanded': 'false', 'aria-controls': 'muscle-list' }, 'Muscle list');
  const results = el('div', { class: 'list', id: 'muscle-list', hidden: true });
  let selected = null;

  function render() {
    const keys = new Set(searchMuscles(input.value, entries));
    const groups = REGION_ORDER.map((region) => {
      const items = entries.filter((e) => e.region === region && keys.has(e.key)).sort((a, b) => a.en.localeCompare(b.en, 'en'));
      if (!items.length) return null;
      return el('div', { class: 'group' },
        el('h4', {}, region),
        items.map((e) => el('button', {
          type: 'button', class: e.key === selected ? 'item active' : 'item', 'data-key': e.key,
          onclick: () => { onPick(e.key); if (window.matchMedia('(max-width: 767px)').matches) setOpen(false); },
        }, el('span', {}, e.en), sameName(e.en, e.latin) ? null : el('small', {}, e.latin))));
    }).filter(Boolean);
    results.replaceChildren(...(groups.length ? groups : [el('p', { class: 'empty' }, 'No matching muscles. Try another name.')]));
  }

  function setOpen(open) {
    results.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    // Clicking the search box already opens the list; let the button say what it will do.
    toggle.textContent = open ? 'Close list' : 'Muscle list';
  }

  toggle.addEventListener('click', () => setOpen(results.hidden));
  input.addEventListener('input', () => { setOpen(true); render(); });
  input.addEventListener('focus', () => { setOpen(true); render(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { input.value = ''; setOpen(false); input.blur(); } });

  root.append(el('div', { class: 'searchrow' }, label, input, toggle), results);
  render();

  return {
    // Mark without redrawing: keyboard focus in the list stays put.
    setSelected(key) {
      selected = key;
      for (const b of results.querySelectorAll('.item')) b.classList.toggle('active', b.dataset.key === key);
    },
  };
}
