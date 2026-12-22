import { Board } from './board.js';
import { areaAt, areaOf, areaPicture, unpack } from './areas.js';
import { hitChart } from './hits.js';
import { calloutLabel, metres, toMap } from './geometry.js';
import { answer, answerFor, compareNotes, recap } from './recap.js';
import { progressAnswer, progressView } from './progress.js';
import { el, headline, mapRecap, overviewTable, plural, shortList, spotName } from './recap-view.js';
import { isNarrowed, select } from './select.js';
import { loadRecent, suggest } from './suggest.js';

const $ = (id) => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(.22, 1, .36, 1)';
const ALL_MAPS = 'all';
const MODES = [['competitive', 'Competitive'], ['unrated', 'Unrated'], ['swiftplay', 'Swiftplay'], ['premier', 'Premier'], ['spikerush', 'Spike Rush'], ['deathmatch', 'Deathmatch']];
const FILTERS = { mode: 'competitive', act: '', limit: '30', agent: '', side: '', plant: '', weapon: '' };

const ui = { map: null, view: 'map', layer: 'both', group: 'map', ...FILTERS, style: 'dots', angle: 'flat', spot: null, all: false, sort: 'deaths', up: false, overviewSort: { key: 'matches', up: false } };
let maps = [];
let acts = {};
let matches = [];
let events = [];

// Who is being shown, and what the server last said about them.
const page = { id: null, visit: 0, player: null, job: null, reach: null, stamp: '', loaded: false, error: '' };

async function api(path, body) {
  let response;
  try {
    response = await fetch(path, body && { method: 'POST', body: JSON.stringify(body) });
  } catch {
    throw new Error('Kill map could not be reached. Check your internet connection, then try again.');
  }
  const value = await response.json().catch(() => ({ error: 'Something went wrong. Try again in a moment.' }));
  if (!response.ok) throw new Error(value.error);
  return value;
}

// ---- tooltip ----

const board = new Board($('canvas'), (hit) => {
  const tip = $('tip');
  tip.classList.toggle('on', Boolean(hit));
  if (!hit) return;
  tip.replaceChildren();
  if (hit.near) {
    tip.append(el('b', '', 'Around here'), el('span', '', `${plural(hit.near.kill, 'kill')}, ${plural(hit.near.death, 'death')}`));
  } else {
    const e = hit.point.event;
    const range = e.foe ? ` (${Math.round(metres(e.me, e.foe))} m)` : '';
    const side = { attack: 'Attack', defense: 'Defense' }[e.side];
    const rows = [
      [e.type === 'kill' ? 'Killed' : 'Killed by', e.versus ?? 'No opponent recorded'],
      ['Weapon', `${e.weapon}${range}`],
      ['Round', String(e.round + 1)],
      ['Played as', e.agent],
      ...(side ? [['Side', side]] : []),
    ];
    const list = el('dl', '', ...rows.map(([name, value]) => el('div', '', el('dt', '', name), el('dd', '', value))));
    list.querySelector('dt').prepend(el('i', `mark ${e.type}`));
    const chart = e.versus ? hitChart(e) : null;
    tip.append(list, ...(chart ? [chart] : []));
  }
  const canvas = $('canvas');
  const wrap = $('board');
  const x = canvas.offsetLeft + hit.x;
  const y = canvas.offsetTop + hit.y;
  const left = x + 18 + tip.offsetWidth > wrap.clientWidth ? x - 18 - tip.offsetWidth : x + 18;
  const top = Math.min(Math.max(0, y - tip.offsetHeight / 2), wrap.clientHeight - tip.offsetHeight);
  tip.style.transform = `translate(${Math.round(Math.max(0, left))}px, ${Math.round(top)}px)`;
});

// ---- sliding marker behind the chosen tab or option ----

function slide(group, target) {
  let thumb = group.querySelector('.thumb');
  const fresh = !thumb;
  if (fresh) { thumb = el('i', 'thumb'); group.append(thumb); }
  thumb.hidden = !target;
  if (!target) return;
  const from = thumb.getBoundingClientRect();
  if (!target.offsetWidth) return;
  const origin = group.getBoundingClientRect().left - group.scrollLeft;
  const next = { x: target.offsetLeft, w: target.offsetWidth };
  if (Number(thumb.dataset.x) === next.x && Number(thumb.dataset.w) === next.w) return;
  Object.assign(thumb.dataset, next);
  thumb.getAnimations().forEach((a) => a.cancel());
  thumb.style.width = `${next.w}px`;
  thumb.style.transform = `translateX(${next.x}px)`;
  if (fresh || reduced.matches || !from.width) return;
  thumb.animate([
    { transform: `translateX(${from.left - origin}px) scaleX(${from.width / next.w})` },
    { transform: `translateX(${next.x}px) scaleX(1)` },
  ], { duration: 280, easing: EASE });
}

function setUpRadios(id, key, changed) {
  const group = $(id);
  const buttons = [...group.querySelectorAll('button')];
  const choose = (button) => {
    ui[key] = button.dataset.value;
    for (const b of buttons) {
      b.setAttribute('aria-checked', b === button);
      b.tabIndex = b === button ? 0 : -1;
    }
    slide(group, button);
  };
  buttons.forEach((button, i) => {
    button.addEventListener('click', () => { choose(button); changed(); });
    button.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = buttons[(i + step + buttons.length) % buttons.length];
      next.focus();
      choose(next);
      changed();
    });
  });
  const current = () => buttons.find((b) => b.dataset.value === ui[key]);
  choose(current());
  new ResizeObserver(() => slide(group, current())).observe(group);
  return () => choose(current());
}

// ---- data ----

function prepare(data) {
  const byId = new Map(maps.map((m) => [m.id, m]));
  const byName = new Map(maps.map((m) => [m.name, m]));
  matches = data.matches
    .map((m) => ({ ...m, map: byId.get(m.mapId.toLowerCase()) ?? byName.get(m.mapName), act: m.actId || m.actShort || 'unknown' }))
    .filter((m) => m.map);
  const byMatch = new Map(matches.map((m) => [m.id, m]));
  const seen = new Map();
  events = data.events.filter((e) => byMatch.has(e.match)).map((e) => {
    const match = byMatch.get(e.match);
    const n = seen.get(e.match) ?? 0;
    seen.set(e.match, n + 1);
    const at = e.me && toMap(e.me, match.map.transform);
    return {
      ...e, id: `${e.match}/${n}`, map: match.map, agent: match.agent,
      at,
      foeAt: e.foe && toMap(e.foe, match.map.transform),
      area: at && areaOf(match.map, e.me, at),
    };
  });
}

const actName = (m) => acts[m.actId] ?? (m.actShort ? m.actShort.toUpperCase() : 'Unknown act');
const modeName = (mode) => MODES.find(([key]) => key === mode)?.[1] ?? matches.find((m) => m.queue === mode)?.queueName ?? mode;

// The matches the filters describe: the most recent ones of that mode and act, newest first.
function chosenMatches({ anyAct = false } = {}) {
  const fits = matches.filter((m) => (!ui.mode || m.queue === ui.mode) && (anyAct || !ui.act || m.act === ui.act));
  return fits.slice(0, Number(ui.limit)).filter((m) => !ui.agent || m.agent === ui.agent);
}

function eventsIn(list) {
  const ids = new Set(list.map((m) => m.id));
  return events.filter((e) => ids.has(e.match));
}

function count(items, key) {
  const totals = new Map();
  for (const item of items) totals.set(item[key], (totals.get(item[key]) ?? 0) + 1);
  return [...totals].sort((a, b) => b[1] - a[1]).map(([value]) => value);
}

function fillSelect(key, all, options) {
  const select = $(key);
  if (ui[key] && !options.some(([value]) => value === ui[key])) ui[key] = '';
  const wanted = [['', all], ...options];
  const signature = JSON.stringify(wanted);
  if (select.dataset.options !== signature) {
    select.dataset.options = signature;
    select.replaceChildren(...wanted.map(([value, label]) => new Option(label, value)));
  }
  select.value = ui[key] ?? '';
}

// ---- filters ----

function renderFilters(isMap, byAct = false) {
  const names = new Map([...MODES, ...matches.map((m) => [m.queue, m.queueName])]);
  fillSelect('mode', 'All modes', [...names]);
  // Matches arrive newest first, so acts do too.
  fillSelect('act', 'All acts', [...new Map(matches.map((m) => [m.act, actName(m)]))]);
  fillSelect('agent', 'All agents', count(matches, 'agent').map((a) => [a, a]));
  fillSelect('weapon', 'All weapons', count(events, 'weapon').map((w) => [w, w]));
  $('side').value = ui.side;
  $('plant').value = ui.plant;
  $('limit').value = ui.limit;
  for (const field of document.querySelectorAll('[data-map-only]')) field.hidden = !isMap;
  // Comparing acts always shows all of them.
  $('act').parentElement.hidden = byAct;

  const labels = {
    mode: ui.mode ? modeName(ui.mode) : 'All modes', limit: `Last ${ui.limit}`, act: $('act').selectedOptions[0]?.text,
    agent: ui.agent, side: { attack: 'Attack', defense: 'Defense' }[ui.side], plant: { before: 'Before the plant', after: 'After the plant' }[ui.plant], weapon: ui.weapon,
  };
  const onlyMap = new Set(['side', 'plant', 'weapon']);
  const chips = Object.keys(FILTERS).filter((key) => ui[key] !== FILTERS[key] && (isMap || !onlyMap.has(key)) && !(byAct && key === 'act'))
    .map((key) => [key, labels[key], () => setFilter(key, FILTERS[key])]);
  if (isMap && ui.spot) chips.unshift(['spot', spotName(ui.spot.area, ui.spot.side), () => pickSpot(null)]);
  const box = $('chips');
  const old = new Map([...box.children].map((chip) => [chip.dataset.key, chip]));
  box.replaceChildren(...chips.map(([key, label, clear]) => {
    const chip = old.get(key + label) ?? el('button', 'control chip', label);
    if (!chip.dataset.key) {
      chip.type = 'button';
      chip.dataset.key = key + label;
      chip.setAttribute('aria-label', `Clear ${label}`);
      chip.addEventListener('click', () => { clear(); $('filter-button').focus({ preventScroll: true }); });
      if (!reduced.matches) requestAnimationFrame(() => chip.animate([{ opacity: 0, transform: 'translateX(-8px)' }, {}], { duration: 220, easing: EASE }));
    }
    return chip;
  }));
}

function setFilter(key, value) {
  ui[key] = value;
  render();
  if (key === 'mode' || key === 'limit') fetchIfShort();
}

function togglePanel(open = $('filter-panel').hidden) {
  $('filter-panel').hidden = !open;
  $('filter-button').setAttribute('aria-expanded', open);
}

function pickSpot(area, side = null, fromMap = false) {
  const same = ui.spot?.area === area && ui.spot?.side === side;
  ui.spot = area && !same ? { area, side } : null;
  if (ui.spot) {
    if (side && ui.side && ui.side !== side) ui.side = '';
    if (ui.view !== 'map') { ui.view = 'map'; syncView(); saveLink(); }
    // On a phone the list sits below the map.
    if (innerWidth <= 940 && !fromMap) $('controls').scrollIntoView({ block: 'start', behavior: reduced.matches ? 'auto' : 'smooth' });
  }
  render();
}

// ---- drawing the page ----

function goToMap(map) {
  if (ui.map === map) return;
  ui.map = map;
  ui.spot = null;
  render();
  saveLink(true);
}

// Scrolls the tab row only, never the page.
let centred = null;
function centreTab(nav, tab) {
  if (centred === tab) return;
  const behavior = centred && !reduced.matches ? 'smooth' : 'auto';
  centred = tab;
  nav.scrollTo({ left: tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2, behavior });
}

function renderTabs(chosen) {
  const nav = $('maps');
  const played = new Set(matches.map((m) => m.map));
  const shown = [ALL_MAPS, ...maps.filter((m) => played.has(m))];
  if (wantedMap) {
    ui.map = wantedMap === ALL_MAPS ? ALL_MAPS : shown.find((m) => m !== ALL_MAPS && slug(m) === wantedMap) ?? null;
    if (ui.map) wantedMap = null;
  }
  if (!shown.includes(ui.map)) ui.map = count(chosen, 'map')[0] ?? count(matches, 'map')[0] ?? ALL_MAPS;
  const old = new Map([...nav.querySelectorAll('button')].map((b) => [b.dataset.map, b]));
  const buttons = shown.map((map) => {
    const key = map.id ?? ALL_MAPS;
    let button = old.get(key);
    if (!button) {
      button = el('button', '', map.name ?? 'All maps', el('span'));
      button.type = 'button';
      button.dataset.map = key;
      button.addEventListener('click', () => goToMap(map));
    }
    button.lastChild.textContent = map === ALL_MAPS ? chosen.length : chosen.filter((m) => m.map === map).length;
    if (map === ui.map) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
    return button;
  });
  const thumb = nav.querySelector('.thumb');
  nav.replaceChildren(...buttons, ...(thumb ? [thumb] : []));
  const current = buttons[shown.indexOf(ui.map)];
  slide(nav, current);
  centreTab(nav, current);
}

function countTo(id, value, digits = 0) {
  const node = $(id);
  const from = Number(node.dataset.value ?? value);
  node.dataset.value = value;
  const start = performance.now();
  const run = (node.countRun = (node.countRun ?? 0) + 1);
  const step = (now) => {
    if (node.countRun !== run) return;
    const t = reduced.matches ? 1 : Math.min(1, Math.max(0, (now - start) / 320));
    const shown = from + (value - from) * (1 - (1 - t) ** 3);
    node.textContent = shown.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    if (t < 1) requestAnimationFrame(step);
  };
  step(start);
}

function renderAreas(list) {
  const areas = new Map();
  for (const e of list) {
    if (!e.area) continue;
    const row = areas.get(e.area) ?? { name: e.area, kills: 0, deaths: 0 };
    row[e.type === 'kill' ? 'kills' : 'deaths'] += 1;
    areas.set(e.area, row);
  }
  const order = ui.up ? 1 : -1;
  const rows = [...areas.values()].sort((a, b) => (ui.sort === 'name'
    ? a.name.localeCompare(b.name) * order
    : (a[ui.sort] - b[ui.sort]) * order || (b.kills + b.deaths) - (a.kills + a.deaths) || a.name.localeCompare(b.name)));
  const max = Math.max(1, ...rows.map((r) => r.kills + r.deaths));

  const body = $('areas');
  const old = new Map([...body.children].map((tr) => [tr.dataset.area, tr]));
  const before = new Map([...old].map(([name, tr]) => [name, tr.getBoundingClientRect().top]));
  body.replaceChildren(...rows.map((row) => {
    let tr = old.get(row.name);
    if (!tr) {
      tr = el('tr');
      tr.dataset.area = row.name;
      const first = el('td');
      const button = el('button', 'area', row.name);
      button.type = 'button';
      const bar = el('span', 'balance');
      bar.append(el('i'), el('i'));
      button.append(bar);
      first.append(button);
      tr.append(first, el('td'), el('td'));
      tr.addEventListener('click', () => {
        pickSpot(row.name, null);
      });
    }
    const [first, kills, deaths] = tr.children;
    const [k, d] = first.querySelector('.balance').children;
    const total = row.kills + row.deaths;
    k.style.width = `${(row.kills / max) * 100}%`;
    d.style.width = `${(row.deaths / max) * 100}%`;
    k.hidden = !row.kills;
    d.hidden = !row.deaths;
    kills.textContent = row.kills;
    deaths.textContent = row.deaths;
    tr.classList.toggle('on', (ui.spot?.area === row.name));
    first.firstChild.setAttribute('aria-pressed', (ui.spot?.area === row.name));
    first.firstChild.title = `${row.name}: ${plural(total, 'event')}`;
    return tr;
  }));
  body.classList.toggle('picked', Boolean(ui.spot));
  if (!reduced.matches) {
    const after = [...body.children].map((tr) => [tr, tr.getBoundingClientRect().top]);
    for (const [tr, now] of after) {
      const top = before.get(tr.dataset.area);
      const move = top === undefined ? 0 : top - now;
      if (move) tr.animate([{ transform: `translateY(${move}px)` }, { transform: 'none' }], { duration: 300, easing: EASE });
      else if (top === undefined) tr.animate([{ opacity: 0 }, {}], { duration: 200 });
    }
  }
  for (const button of document.querySelectorAll('[data-sort]')) {
    button.parentElement.setAttribute('aria-sort', button.dataset.sort === ui.sort ? (ui.up ? 'ascending' : 'descending') : 'none');
  }
}

function renderLegend() {
  const legend = $('legend');
  legend.replaceChildren();
  const add = (...nodes) => { const span = el('span'); span.append(...nodes); legend.append(span); };
  if (ui.style === 'heat') {
    const [a, b] = { both: ['More kills', 'More deaths'], kill: ['Fewer kills', 'More kills'], death: ['Fewer deaths', 'More deaths'] }[ui.layer];
    add(a, el('i', `ramp ${ui.layer}`), b);
    if (ui.layer === 'both') add('Brighter means more happened there');
    return;
  }
  if (ui.layer !== 'death') add(el('i', 'mark kill'), 'Stood here for a kill');
  if (ui.layer !== 'kill') add(el('i', 'mark death'), 'Died here');
  if (ui.spot && ui.map.areas) add(el('i', 'lit'), ui.spot.area);
  if (ui.spot) add(el('i', 'duel'), 'Leads to the opponent');
  else if (ui.map.areas) add('Pick an area on the map to see its fights');
}

function reveal(node) {
  if (!reduced.matches) node.animate([{ opacity: 0, transform: 'translateY(6px)' }, {}], { duration: 260, easing: EASE });
}
function show(id, on) {
  const node = $(id);
  if (node.hidden === !on) return;
  node.hidden = !on;
  if (on && id !== 'board') reveal(node);
}

// The left column, the same for every view.
function renderSide(title, sentence, list, kills, deaths, pool, rounds = null) {
  $('map-name').textContent = title;
  $('answer').textContent = sentence;
  const decided = list.filter((m) => m.result);
  countTo('kills', kills);
  countTo('deaths', deaths);
  countTo('kd', deaths ? kills / deaths : kills, 2);
  // Matches cannot be split by side, weapon or position, so with those filters this counts rounds.
  $('won-label').textContent = rounds ? 'Rounds won' : 'Won';
  $('won').textContent = rounds ? `${rounds.won} of ${rounds.all}`
    : decided.length ? `${decided.filter((m) => m.result === 'win').length} of ${decided.length}` : '–';
  const kind = ui.mode ? `${modeName(ui.mode).toLowerCase()} ` : '';
  $('scope').textContent = list === pool
    ? `From ${pool.length} recent ${kind}${pool.length === 1 ? 'match' : 'matches'}.`
    : `${list.length} of ${pool.length} recent ${kind}matches were on this map.`;
}

let progressDrawn = '';
function renderProgress(chosen) {
  const body = $('overview');
  const list = [...chosen].reverse().filter((m) => m.rounds.length).map((m) => {
    const own = eventsIn([m]);
    const kills = own.filter((e) => e.type === 'kill').length;
    return { ...m, kills, deaths: own.length - kills };
  });
  const kills = list.reduce((sum, m) => sum + m.kills, 0);
  const deaths = list.reduce((sum, m) => sum + m.deaths, 0);
  renderSide('All maps', progressAnswer(list), chosen, kills, deaths, chosen);
  if (!list.length) {
    progressDrawn = '';
    body.replaceChildren(el('p', 'muted', 'No saved matches fit these filters.'));
    return;
  }
  const width = Math.min(1100, body.clientWidth - 12);
  const mark = `${width}/${list.length}/${list.map((m) => m.id).join()}`;
  if (mark === progressDrawn && body.querySelector('.charts')) return;
  const moving = !reduced.matches && progressDrawn.split('/').slice(1).join('/') !== mark.split('/').slice(1).join('/');
  progressDrawn = mark;
  body.replaceChildren(...progressView(list, width, moving));
}

function renderOverview(chosen) {
  if (ui.group === 'progress') { renderProgress(chosen); return; }
  progressDrawn = '';
  const byAct = ui.group === 'act';
  const pool = byAct ? chosenMatches({ anyAct: true }) : chosen;
  const keys = byAct ? [...new Set(pool.map((m) => m.act))] : maps.filter((map) => pool.some((m) => m.map === map));
  const rows = keys.map((key, i) => {
    const own = pool.filter((m) => (byAct ? m.act : m.map) === key);
    return { key: byAct ? key : key.id, name: byAct ? actName(own[0]) : key.name, order: -i, recap: recap(own, eventsIn(own)) };
  });
  const all = recap(pool, eventsIn(pool));
  const notes = compareNotes(rows);
  renderSide('All maps', notes.join(' ') || `Pick ${byAct ? 'an act' : 'a map'} to see where its fights were won and lost.`, pool, all.kills, all.deaths, pool);
  const body = $('overview');
  if (!rows.length) {
    body.replaceChildren(el('p', 'muted', 'No saved matches fit these filters.'));
    return;
  }
  const focused = body.contains(document.activeElement) ? document.activeElement.dataset.column : null;
  body.replaceChildren(
    headline(all),
    overviewTable(rows, byAct ? 'Act' : 'Map', ui.overviewSort, (key) => {
      const sort = ui.overviewSort;
      ui.overviewSort = { key, up: sort.key === key ? !sort.up : false };
      renderOverview(chosenMatches());
    }, (key) => {
      if (byAct) { ui.act = key; ui.group = 'map'; syncGroup(); render(); } else goToMap(maps.find((m) => m.id === key));
    }));
  if (focused) body.querySelector(`[data-column="${focused}"]`)?.focus();
}

let drawnMap = null;
const showArea = (map) => board.setArea(map.areas && ui.spot ? ui.spot.area : null, () => areaPicture(map.areas, ui.spot.area));
function drawMap(map, points) {
  if (drawnMap === map) { board.setPoints(points); showArea(map); return; }
  drawnMap = map;
  const sites = map.callouts.filter((c) => c.name === 'Site').map((c) => ({ label: calloutLabel(c).replace(/ Site$/, ''), at: toMap(c.at, map.transform) }));
  board.setMap(map, sites, points).then(() => { if (drawnMap === map) showArea(map); }).catch(() => {
    drawnMap = null;
    page.error = `The ${map.name} minimap could not be loaded. Check your internet connection, then reload.`;
    renderStatus();
  });
}

function render() {
  const ready = matches.length > 0;
  $('home').hidden = Boolean(page.id);
  $('start').hidden = !page.id || ready;
  $('summary').hidden = !ready;
  $('lookup').hidden = !page.id;
  $('maps').hidden = !ready;
  $('map-moves').hidden = !ready;
  $('controls').hidden = !page.id || (!ready && !page.loaded);
  renderStatus();
  if (!ready) {
    for (const id of ['legend', 'recap', 'overview', 'empty', 'view', 'layer', 'style', 'group']) $(id).hidden = true;
    $('board').hidden = false;
    $('canvas').setAttribute('aria-label', 'An empty minimap');
    renderFilters(false);
    drawMap(maps.find((m) => m.name === 'Ascent') ?? maps[0], []);
    if (page.id) renderStart();
    else renderRecent();
    document.title = 'Kill map';
    return;
  }
  const chosen = chosenMatches();
  renderTabs(chosen);
  const map = ui.map;
  const overview = map === ALL_MAPS;
  const isRecap = !overview && ui.view === 'recap';
  const isMap = !overview && !isRecap;
  renderFilters(isMap, overview && ui.group === 'act');
  $('view').hidden = overview;
  $('group').hidden = !overview;
  $('layer').hidden = !isMap;
  $('style').hidden = !isMap;
  $('lists').hidden = !isMap;
  $('positions').hidden = !isMap || !ui.all;
  $('legend').hidden = !isMap;
  show('board', isMap);
  show('recap', isRecap);
  show('overview', overview);
  document.title = `${overview ? 'All maps' : map.name}, ${page.id} | Kill map`;
  if (overview) {
    $('unplaced').textContent = '';
    for (const id of ['kills', 'deaths']) $(id).parentElement.classList.remove('off');
    renderOverview(chosen);
    return;
  }

  const own = chosen.filter((m) => m.map === map);
  const here = eventsIn(own);
  // The recap compares both sides, so the filters of the map do not apply to it, and are not shown with it.
  const filters = isRecap ? {} : ui;
  const narrowed = isNarrowed(filters);
  const cut = select(own, here, filters);
  const { fights: list, shown, kills, deaths } = cut;
  const summary = recap(cut.matches, list);
  const { spot } = ui;

  const sentence = !isRecap && spot ? answerFor(spotName(spot.area, spot.side), cut) : answer(summary, map.name, narrowed);
  renderSide(map.name, sentence, own, kills, deaths, chosen, narrowed ? { won: cut.roundsWon, all: cut.rounds } : null);
  $('work').replaceChildren(...shortList('Work on', summary.work, ui.spot, pickSpot));
  $('well').replaceChildren(...shortList('Going well', summary.well, ui.spot, pickSpot));
  $('more').textContent = ui.all ? 'Hide all positions' : 'Show all positions';
  $('more').setAttribute('aria-expanded', ui.all);
  if (ui.all) renderAreas(list);
  const unplaced = shown.filter((e) => !e.at).length;
  // With only one kind on the map, the other number steps back.
  $('kills').parentElement.classList.toggle('off', isMap && ui.layer === 'death');
  $('deaths').parentElement.classList.toggle('off', isMap && ui.layer === 'kill');
  $('unplaced').textContent = isMap && unplaced ? `${plural(unplaced, 'event')} counted but not drawn, because no position was recorded.` : '';
  if (isRecap) $('recap').replaceChildren(...(own.length ? mapRecap(summary, pickSpot) : [el('p', 'muted', `No saved matches on ${map.name} fit these filters.`)]));
  else renderLegend();

  const visible = new Set(list.map((e) => e.id));
  const points = events.filter((e) => e.map === map && e.at).map((e) => {
    const on = visible.has(e.id) && (ui.layer === 'both' || e.type === ui.layer);
    const picked = on && spot && e.area === spot.area && (!spot.side || e.side === spot.side);
    return { id: e.id, type: e.type, at: e.at, foe: e.foeAt, event: e, level: on && (!spot || picked) ? 1 : 0, duel: picked ? 1 : 0 };
  });
  $('canvas').setAttribute('aria-label',
    `${map.name} minimap with ${plural(kills, 'kill')} and ${plural(deaths, 'death')}. Show all positions lists them as a table.`);
  $('empty').hidden = points.some((p) => p.level === 1);
  $('empty').textContent = `${spot ? `No fights at ${spotName(spot.area, spot.side)}` : `Nothing on ${map.name}`} with these filters.`;
  drawMap(map, points);
}

function renderStart() {
  const [title, text] = page.job?.running || !page.loaded
    ? ['Getting matches', 'The map appears as soon as the first ones arrive.']
    : page.error || page.job?.error
      ? ['No luck', 'Check the message above, then try again.']
      : ['No matches found', `${page.id} has no recent ${ui.mode ? `${modeName(ui.mode).toLowerCase()} ` : ''}matches. Pick another mode under Filters.`];
  $('start-title').textContent = title;
  $('start-text').textContent = text;
}

function ago(iso) {
  const minutes = Math.round((Date.now() - new Date(iso)) / 60000);
  if (minutes < 1) return 'just now';
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (minutes < 60) return format.format(-minutes, 'minute');
  if (minutes < 1440) return format.format(-Math.round(minutes / 60), 'hour');
  return format.format(-Math.round(minutes / 1440), 'day');
}

function statusText() {
  const { job, player } = page;
  if (job?.running) {
    if (job.wait > 2) return `Busy, carries on in ${job.wait} s`;
    if (job.ahead) return `${plural(job.ahead, 'lookup')} ahead of this one`;
    if (job.stage === 'account') return 'Finding the player';
    if (job.stage === 'recent') return job.loaded ? 'Getting matches' : 'Checking for new matches';
    return job.left ? 'Getting older matches' : 'Looking for older matches';
  }
  return player?.pulledAt ? `Updated ${ago(player.pulledAt)}` : '';
}

// How much of what was asked for is saved and on the page. Null when that is not known yet.
function loadedShare() {
  const { job, reach } = page;
  const limit = Number(ui.limit);
  if (job && (job.loaded || !job.running)) return { loaded: job.loaded, total: job.total };
  if (job || !reach) return null;
  const loaded = Math.min(reach.depth, limit);
  return { loaded, total: reach.complete ? loaded : limit };
}

function renderLoaded() {
  const share = page.id ? loadedShare() : null;
  $('loaded').hidden = !share?.total;
  if (!share?.total) { $('loaded-bar').style.transform = 'scaleX(0)'; return; }
  const part = share.loaded / share.total;
  $('loaded-share').textContent = `${Math.floor(part * 100)}% loaded`;
  $('loaded-count').textContent = `${share.loaded} of ${plural(share.total, 'match', 'matches')}`;
  $('loaded-bar').style.transform = `scaleX(${part})`;
  $('loaded').classList.toggle('full', part === 1);
}

function renderStatus() {
  renderLoaded();
  const status = page.id ? statusText() : '';
  if ($('status').textContent !== status) $('status').textContent = status;
  $('copy').hidden = !matches.length;
  const message = page.error || page.job?.error || '';
  $('notice').hidden = !message;
  if ($('notice').textContent !== message) $('notice').textContent = message;
}

// ---- looking players up ----

const parse = (text) => {
  const parts = text.match(/^\s*([^#]{1,32}?)\s*#\s*([^\s#][^#]{0,9}?)\s*$/u);
  return parts ? `${parts[1]}#${parts[2]}` : null;
};
const request = () => ({ riotId: page.id, mode: ui.mode, limit: Number(ui.limit) });

let timer = 0;
async function poll(visit = page.visit) {
  clearTimeout(timer);
  try {
    const answer = await api(`/api/player?${new URLSearchParams({ ...request(), have: page.stamp })}`);
    if (visit !== page.visit) return;
    Object.assign(page, { job: answer.job, player: answer.player, reach: answer.reach ?? null, loaded: true });
    if (answer.player) {
      page.id = `${answer.player.name}#${answer.player.tag}`;
      remember(page.id);
    }
    if (answer.matches) {
      page.stamp = answer.stamp;
      prepare({ matches: answer.matches.map((m) => m.info), events: answer.matches.flatMap((m) => m.events.map((e) => ({ ...e, match: m.info.id }))) });
      render();
      saveLink();
    } else if (matches.length) renderStatus();
    else render();
  } catch (error) {
    if (visit !== page.visit) return;
    page.error = error.message;
    page.loaded = true;
    if (page.job) page.job.running = false;
    render();
  }
  if (page.job?.running) timer = setTimeout(poll, 1200);
  else prepareMaps();
}

// The other maps, one at a time while nothing else is happening.
async function prepareMaps(visit = page.visit) {
  for (const map of new Set(matches.map((m) => m.map))) {
    await new Promise((resolve) => { (window.requestIdleCallback ?? setTimeout)(resolve); });
    if (visit !== page.visit) return;
    await board.prepare(map).catch(() => {});
  }
}

const asked = new Set();
async function pull() {
  const { visit } = page;
  const wanted = request();
  asked.add(JSON.stringify(wanted));
  page.error = '';
  try {
    const { job } = await api('/api/pull', wanted);
    if (visit !== page.visit) return;
    page.job = job;
  } catch (error) {
    if (visit !== page.visit) return;
    page.error = error.message;
    page.loaded = true;
    render();
    return;
  }
  await poll();
}

// Asking for more matches than are saved fetches the rest, once per choice.
function fetchIfShort() {
  if (ui.act) return;
  const saved = matches.filter((m) => !ui.mode || m.queue === ui.mode).length;
  if (saved < Number(ui.limit) && !asked.has(JSON.stringify(request()))) pull();
  else poll();
}

async function openPlayer(id, { map = null, view = 'map', fetch: always = false } = {}) {
  Object.assign(ui, FILTERS, { map: null, view, spot: null, layer: 'both', style: 'dots' });
  Object.assign(page, { id, visit: page.visit + 1, player: null, job: null, reach: null, stamp: '', loaded: false, error: '' });
  const { visit } = page;
  clearTimeout(timer);
  asked.clear();
  matches = [];
  events = [];
  centred = null;
  board.setView('dots');
  syncView(); syncLayer(); syncStyle();
  togglePanel(false);
  $('lookup').elements.riotId.value = id;
  render();
  wantedMap = map;
  await poll();
  if (visit !== page.visit) return;
  // A shared link shows what is saved, unless that has gaps or is out of date; a search always asks for the newest.
  if (always || !page.reach || !matches.some((m) => m.queue === ui.mode)) await pull();
}

function goHome() {
  clearTimeout(timer);
  Object.assign(page, { id: null, visit: page.visit + 1, player: null, job: null, reach: null, stamp: '', loaded: false, error: '' });
  matches = [];
  events = [];
  togglePanel(false);
  render();
}

// ---- links ----

const slug = (map) => (map === ALL_MAPS ? ALL_MAPS : map.name.toLowerCase());
let wantedMap = null;

function saveLink(newPage = false) {
  if (!page.id || !matches.length) return;
  const [name, tag] = page.id.split('#');
  const link = `/p/${encodeURIComponent(name)}/${encodeURIComponent(tag)}/${slug(ui.map)}${ui.view === 'recap' && ui.map !== ALL_MAPS ? '?view=recap' : ''}`;
  if (link === location.pathname + location.search) return;
  history[newPage ? 'pushState' : 'replaceState'](null, '', link);
}

function readLink() {
  try {
    const [, p, name, tag, map] = location.pathname.split('/').map(decodeURIComponent);
    if (p !== 'p' || !name || !tag) return null;
    return { id: parse(`${name}#${tag}`), map, view: new URLSearchParams(location.search).get('view') === 'recap' ? 'recap' : 'map' };
  } catch {
    return null;
  }
}

function followLink() {
  const link = readLink();
  if (!link?.id) { goHome(); return; }
  if (link.id.toLowerCase() === page.id?.toLowerCase() && matches.length) {
    ui.map = maps.find((m) => slug(m) === link.map) ?? ALL_MAPS;
    ui.view = link.view;
    ui.spot = null;
    syncView();
    render();
  } else openPlayer(link.id, link);
}

function readRecent() {
  try { return JSON.parse(localStorage.getItem('recent')) ?? []; } catch { return []; }
}
function remember(id) {
  const others = readRecent().filter((other) => other.toLowerCase() !== id.toLowerCase());
  try { localStorage.setItem('recent', JSON.stringify([id, ...others].slice(0, 5))); } catch { /* private window */ }
}
function renderRecent() {
  const list = readRecent();
  $('recent').hidden = !list.length;
  $('recent-list').replaceChildren(...list.map((id) => {
    const button = el('button', '', id);
    button.type = 'button';
    button.addEventListener('click', () => search(id, false));
    return el('li', '', button);
  }));
}

function search(id, always = true) {
  const [name, tag] = id.split('#');
  const link = `/p/${encodeURIComponent(name)}/${encodeURIComponent(tag)}`;
  if (id.toLowerCase() !== page.id?.toLowerCase()) history.pushState(null, '', link);
  else if (matches.length) { pull(); return; }
  openPlayer(id, { fetch: always });
}

// ---- controls ----

for (const form of [$('lookup'), $('home-lookup')]) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const id = parse(form.elements.riotId.value);
    if (id) { document.activeElement?.blur(); search(id); return; }
    page.error = 'Type a full Riot ID: the name, then #, then the tag. For example Player#NA1.';
    renderStatus();
    form.elements.riotId.focus();
  });
  form.elements.riotId.addEventListener('focus', (e) => e.target.select());
  suggest(form, search);
}
loadRecent();
$('home-link').addEventListener('click', (event) => {
  if (event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  if (page.id) history.pushState(null, '', '/');
  goHome();
});
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    $('copy').textContent = 'Link copied';
  } catch {
    $('copy').textContent = 'Copy it from the address bar';
  }
  setTimeout(() => { $('copy').textContent = 'Copy link'; }, 2000);
});
addEventListener('popstate', followLink);

board.onView = ({ tilted, zoomed, most }) => {
  $('zoom-in').disabled = zoomed > most - 0.01;
  $('zoom-out').disabled = zoomed < 1.01;
  $('zoom-reset').disabled = zoomed < 1.01 && !tilted;
  $('canvas').classList.toggle('movable', tilted || zoomed > 1.01);
  if (ui.angle !== (tilted ? '3d' : 'flat')) { ui.angle = tilted ? '3d' : 'flat'; syncAngle(); }
};
board.onPick = (place) => {
  if (!page.id || !matches.length || !ui.map.areas) return;
  const area = areaAt(ui.map.areas, place, 2);
  // Picking the lit area again, or beside the map, clears it.
  pickSpot(area === ui.spot?.area ? null : area, null, true);
};
$('zoom-in').addEventListener('click', () => board.zoomBy(1.7));
$('zoom-out').addEventListener('click', () => board.zoomBy(1 / 1.7));
$('zoom-reset').addEventListener('click', () => board.reset());

$('filter-button').addEventListener('click', () => togglePanel());
document.addEventListener('pointerdown', (e) => { if (!$('filter-box').contains(e.target)) togglePanel(false); });
$('filter-box').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('filter-panel').hidden) { togglePanel(false); $('filter-button').focus(); }
});
for (const key of ['mode', 'act', 'limit', 'agent', 'side', 'plant', 'weapon']) {
  $(key).addEventListener('change', (e) => setFilter(key, e.target.value));
}
$('more').addEventListener('click', () => {
  ui.all = !ui.all;
  render();
  if (ui.all) reveal($('positions'));
});
for (const button of document.querySelectorAll('[data-sort]')) {
  button.addEventListener('click', () => {
    const key = button.dataset.sort;
    ui.up = ui.sort === key ? !ui.up : key === 'name';
    ui.sort = key;
    render();
  });
}
const syncView = setUpRadios('view', 'view', () => { ui.spot = null; render(); saveLink(); });
const syncLayer = setUpRadios('layer', 'layer', render);
const syncStyle = setUpRadios('style', 'style', () => { board.setView(ui.style); render(); });
const syncAngle = setUpRadios('angle', 'angle', () => board.setAngle(ui.angle === '3d'));
$('angle').hidden = !board.model;
const syncGroup = setUpRadios('group', 'group', () => {
  ui.overviewSort = { key: ui.group === 'act' ? 'name' : 'matches', up: false };
  render();
});
new ResizeObserver(() => { if (ui.map === ALL_MAPS && ui.group === 'progress' && matches.length) renderProgress(chosenMatches()); }).observe($('overview'));
new ResizeObserver(() => slide($('maps'), $('maps').querySelector('[aria-current]'))).observe($('maps'));

try {
  let areas;
  [{ maps, acts }, areas] = await Promise.all([api('/api/maps'), fetch('/areas.json').then((r) => r.json()).catch(() => ({}))]);
  // Each map's areas are unfolded when first needed.
  for (const map of maps) {
    let ready = null;
    Object.defineProperty(map, 'areas', { get: () => areas[map.id] && (ready ??= unpack(areas[map.id])) });
  }
  followLink();
} catch (error) {
  page.error = error.message;
  renderStatus();
}
