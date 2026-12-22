import { el } from './recap-view.js';

// Always listed under the search bar, whatever is typed.
export const PINNED = ['Shelfd iOS App#app', 'Rabbit Pulser#716', 'SavageTones#4444', 'Hunner#1007', 'MADISSIMO#716', 'ShyJoyo#Y157'];
const MOST = 8;

const plain = (text) => text.normalize('NFC').toLowerCase().replace(/\s*#\s*/, '#').trim();
const pinned = new Set(PINNED.map(plain));

// Everyone's latest lookups that fit what is typed, without the pinned names.
export function matching(typed, recent) {
  const wanted = plain(typed);
  return recent.filter((id) => !pinned.has(plain(id)) && plain(id).includes(wanted)).slice(0, MOST);
}

let recent = [];
export async function loadRecent() {
  try {
    const response = await fetch('/api/recent');
    if (response.ok) recent = (await response.json()).players;
  } catch { /* the pinned names still show */ }
}

export function suggest(form, pick) {
  const input = form.elements.riotId;
  const list = el('div', 'suggest');
  list.id = `${form.id}-list`;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Players');
  input.after(list);
  for (const [name, value] of [['role', 'combobox'], ['aria-autocomplete', 'list'], ['aria-expanded', 'false'], ['aria-controls', list.id]]) input.setAttribute(name, value);

  let typed = '';
  let active = null;
  const isOpen = () => list.classList.contains('on');
  const options = () => [...list.querySelectorAll('[role="option"]')];

  function mark(id) {
    active = null;
    input.removeAttribute('aria-activedescendant');
    for (const option of options()) {
      const on = option.textContent === id;
      option.setAttribute('aria-selected', on);
      if (!on) continue;
      active = id;
      input.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({ block: 'nearest' });
    }
  }

  function draw() {
    let count = 0;
    const group = (label, ids) => {
      const box = el('div');
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', label);
      const title = el('p', 'label', label);
      title.setAttribute('aria-hidden', 'true');
      box.append(title, ...ids.map((id) => {
        const option = el('div', 'option', id);
        option.id = `${list.id}-${count++}`;
        option.setAttribute('role', 'option');
        return option;
      }));
      return box;
    };
    const found = matching(typed, recent);
    list.replaceChildren(group('Pinned', PINNED), ...(found.length ? [group('Recent searches', found)] : []));
    mark(active);
  }

  function show(on) {
    if (on && !isOpen()) { active = null; list.scrollTop = 0; }
    if (on) draw();
    list.classList.toggle('on', on);
    input.setAttribute('aria-expanded', on);
    if (!on) input.removeAttribute('aria-activedescendant');
  }

  function choose(id) {
    input.value = id;
    input.blur();
    show(false);
    pick(id);
  }

  async function open() {
    // The name already in the box is the player on show, not something being looked for.
    typed = '';
    show(true);
    const before = recent.join('\n');
    await loadRecent();
    if (isOpen() && recent.join('\n') !== before) draw();
  }

  input.addEventListener('focus', open);
  input.addEventListener('click', () => { if (!isOpen()) open(); });
  input.addEventListener('blur', () => show(false));
  input.addEventListener('input', () => { typed = input.value; active = null; show(true); });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape' && isOpen()) { event.preventDefault(); show(false); }
    if (event.key === 'Enter' && isOpen() && active) { event.preventDefault(); choose(active); }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (!isOpen()) show(true);
    const ids = options().map((option) => option.textContent);
    const at = ids.indexOf(active);
    const down = event.key === 'ArrowDown';
    mark(ids[at < 0 ? (down ? 0 : ids.length - 1) : (at + (down ? 1 : -1) + ids.length) % ids.length]);
  });
  // Keeps the box focused, so the list is still there when the press ends.
  list.addEventListener('mousedown', (event) => event.preventDefault());
  list.addEventListener('click', (event) => {
    const option = event.target.closest('[role="option"]');
    if (option) choose(option.textContent);
  });
}
