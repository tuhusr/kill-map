import { percent } from './recap.js';

export function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter((c) => c !== null && c !== undefined).map((c) => (typeof c === 'number' ? String(c) : c)));
  return node;
}
export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

const share = (part, whole) => (whole ? part / whole : null);
const fixed = (n, digits) => (n === null ? '–' : n.toFixed(digits));

export function headline(r) {
  const item = (label, value, detail) => el('div', '', el('dt', '', label), el('dd', '', value), detail && el('dd', 'detail', detail));
  return el('dl', 'figures',
    item('Match wins', percent(share(r.wins, r.decided)), `${r.wins} of ${r.decided}`),
    r.rank && item('Rank', r.rank, 'in the latest ranked match'),
    item('Damage per round', fixed(r.damagePerRound, 0)),
    item('Combat score', fixed(r.score, 0), 'per round'),
    item('Headshots', percent(r.headshots), 'of shots that hit'),
    item('Rounds they helped the team', percent(r.kast), 'got a kill or assist, survived, or were avenged'),
    item('Rounds with 3 or more kills', String(r.bigRounds), r.rounds ? `of ${plural(r.rounds, 'round')}` : null));
}

export function notes(list) {
  if (!list.length) return el('p', 'muted notes', 'Not enough matches here for clear patterns yet.');
  return el('ul', 'notes', ...list.map((note) => el('li', '', note)));
}

function comparison(a, d) {
  // better: 1 when higher is better, -1 when lower is better.
  const row = (label, better, score, show) => {
    const [x, y] = [score(a), score(d)];
    const lead = x === null || y === null || x === y ? 0 : (x > y ? 1 : -1) * better;
    return el('tr', '', Object.assign(el('th', '', label), { scope: 'row' }),
      el('td', lead > 0 ? 'better' : lead < 0 ? 'worse' : '', show(a, x)), el('td', lead < 0 ? 'better' : lead > 0 ? 'worse' : '', show(d, y)));
  };
  const of = (part, whole) => (s, n) => (n === null ? '–' : `${percent(n)} (${part(s)} of ${whole(s)})`);
  const duels = (s) => s.openKills + s.openDeaths;
  return el('table', 'table',
    el('thead', '', el('tr', '', el('td'), ...['Attack', 'Defense'].map((t) => Object.assign(el('th', '', t), { scope: 'col' })))),
    el('tbody', '',
      row('Rounds won', 1, (s) => share(s.roundsWon, s.rounds), of((s) => s.roundsWon, (s) => s.rounds)),
      row('Kills and deaths', 1, (s) => (s.kills + s.deaths ? s.kills / Math.max(1, s.deaths) : null), (s) => `${s.kills} and ${s.deaths}`),
      row('Kills per round', 1, (s) => share(s.kills, s.rounds), (_, n) => fixed(n, 2)),
      row('Deaths per round', -1, (s) => share(s.deaths, s.rounds), (_, n) => fixed(n, 2)),
      row('First fight of the round won', 1, (s) => share(s.openKills, duels(s)), of((s) => s.openKills, duels)),
      row('Deaths a teammate avenged', 1, (s) => share(s.traded, s.deaths), of((s) => s.traded, (s) => s.deaths)),
      row('Teammates they avenged', 1, (s) => share(s.avenged, s.lost), of((s) => s.avenged, (s) => s.lost))));
}

function spotButton(spot, label, onSpot, pressed) {
  const button = el('button', '', el('span', '', label), el('span', 'score',
    el('i', 'mark kill'), spot.kills, el('i', 'mark death'), spot.deaths));
  button.type = 'button';
  if (pressed !== undefined) button.setAttribute('aria-pressed', pressed);
  button.setAttribute('aria-label', `${label}: ${plural(spot.kills, 'kill')}, ${plural(spot.deaths, 'death')}. Show on the map.`);
  button.addEventListener('click', () => onSpot(spot.name, spot.side));
  return el('li', '', button);
}

export const spotName = (name, side) => (side ? `${name} on ${side}` : name);

// A short list for the left column; nothing at all when there is nothing clear to say.
export function shortList(title, list, picked, onSpot) {
  if (!list.length) return [];
  return [el('h3', 'label', title), el('ul', 'rows', ...list.map((spot) =>
    spotButton(spot, spotName(spot.name, spot.side), onSpot, picked?.area === spot.name && picked.side === spot.side)))];
}

function spotList(title, side, list, onSpot) {
  return el('div', '', el('h4', '', title), list.length
    ? el('ul', 'rows', ...list.map((spot) => spotButton({ ...spot, side }, spot.name, onSpot)))
    : el('p', 'muted', 'No clear ones yet.'));
}

function fights(title, rows, note) {
  if (!rows.length) return null;
  const most = Math.max(...rows.map((row) => row.kills + row.deaths));
  const col = (text) => Object.assign(el('th', '', text), { scope: 'col' });
  return el('table', 'table fights', el('thead', '', el('tr', '', col(title), col('Kills'), col('Deaths'))),
    el('tbody', '', ...rows.map((row) => {
      const [k, d] = [el('i', ''), el('i', '')];
      k.style.width = `${(row.kills / most) * 100}%`;
      d.style.width = `${(row.deaths / most) * 100}%`;
      k.hidden = !row.kills;
      d.hidden = !row.deaths;
      return el('tr', '', Object.assign(el('th', '', row.name, note ? el('span', 'muted small', note(row)) : null, el('span', 'balance', k, d)), { scope: 'row' }),
        el('td', '', row.kills), el('td', '', row.deaths));
    })));
}

function lastAliveTable({ rows, played, won }) {
  if (!played) return null;
  const col = (text) => Object.assign(el('th', '', text), { scope: 'col' });
  const line = (row) => el('tr', '', Object.assign(el('th', '', row.name), { scope: 'row' }), el('td', '', row.won), el('td', '', row.played));
  return el('table', 'table fights', el('thead', '', el('tr', '', col('Last one alive on the team'), col('Won'), col('Rounds'))),
    el('tbody', '', ...rows.map(line), line({ name: 'All of them', won, played })));
}

function breakdownView(b, lastAlive) {
  return el('div', 'break-down', ...[
    fights('Around the plant', b.plants),
    fights('Money', b.money, (row) => ` ${row.won} of ${plural(row.rounds, 'round')} won`),
    fights('When in the round', b.times),
    fights('How far away', b.ranges),
    fights('Weapon used by the killer', b.weapons),
    fights('Opponent\'s agent', b.versus),
    lastAliveTable(lastAlive),
    fights('Own agent', b.agents, (row) => ` ${row.wins} of ${row.matches} won`),
  ].filter(Boolean));
}

export function mapRecap(r, onSpot) {
  const side = (title, key) => el('section', '', el('h3', '', title),
    spotList('Work on', key, r[key].costly, onSpot), spotList('Going well', key, r[key].strong, onSpot));
  const hasSides = r.attack.rounds + r.defense.rounds > 0;
  return [
    headline(r),
    el('h3', '', 'What stands out'),
    notes(r.notes),
    ...(hasSides ? [comparison(r.attack, r.defense), el('div', 'sides', side('Attack', 'attack'), side('Defense', 'defense'))] : []),
    el('h3', '', 'How the fights go'),
    breakdownView(r.breakdown, r.lastAlive),
    el('p', 'muted small', 'A death counts as avenged when a teammate kills the killer within 5 seconds. Money is what weapons, armor and abilities were worth that round. Positions are named after the area that is nearest on foot, so they are approximate near borders.'),
  ];
}

const COLUMNS = [
  ['matches', 'Matches', (r) => r.matches, (r) => r.matches],
  ['wins', 'Match wins', (r) => share(r.wins, r.decided), (_, n) => percent(n)],
  ['kd', 'K/D', (r) => r.kd, (_, n) => fixed(n, 2)],
  ['damage', 'Damage per round', (r) => r.damagePerRound, (_, n) => fixed(n, 0)],
  ['attack', 'Attack rounds won', (r) => share(r.attack.roundsWon, r.attack.rounds), (_, n) => percent(n)],
  ['defense', 'Defense rounds won', (r) => share(r.defense.roundsWon, r.defense.rounds), (_, n) => percent(n)],
];

// rows: [{ key, name, order, recap }]
export function overviewTable(rows, nameLabel, sort, onSort, onPick) {
  const column = COLUMNS.find(([key]) => key === sort.key);
  const value = (row) => (column ? column[2](row.recap) ?? -1 : row.order);
  const sorted = [...rows].sort((a, b) => (value(a) - value(b)) * (sort.up ? 1 : -1) || b.recap.matches - a.recap.matches);
  const head = (key, label) => {
    const button = el('button', '', label);
    button.type = 'button';
    button.dataset.column = key;
    button.addEventListener('click', () => onSort(key));
    const th = el('th', '', button);
    th.scope = 'col';
    th.setAttribute('aria-sort', key !== sort.key ? 'none' : sort.up ? 'ascending' : 'descending');
    return th;
  };
  return el('div', 'scroller', el('table', 'table pick',
    el('thead', '', el('tr', '', head('name', nameLabel), ...COLUMNS.map(([key, label]) => head(key, label)))),
    el('tbody', '', ...sorted.map((row) => {
      const button = el('button', '', row.name);
      button.type = 'button';
      const tr = el('tr', '', Object.assign(el('th', '', button), { scope: 'row' }),
        ...COLUMNS.map(([, , get, show]) => el('td', '', show(row.recap, get(row.recap)))));
      tr.dataset.key = row.key;
      tr.addEventListener('click', () => onPick(row.key));
      return tr;
    }))));
}
