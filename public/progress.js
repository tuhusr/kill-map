// How a player changes from match to match.
import { el } from './recap-view.js';

const WINDOW = 5;
const LEAST = 5;
const EASE = 'cubic-bezier(.22, 1, .36, 1)';
const share = (n) => `${Math.round(n * 100)}%`;

// Each measure as a part and a whole, so that averages count every round and shot equally.
export const MEASURES = [
  { key: 'kd', name: 'K/D', of: (m) => [m.kills, m.deaths], show: (n) => n.toFixed(2) },
  { key: 'damage', name: 'Damage per round', of: (m) => [m.damage, m.rounds.length], show: (n) => n.toFixed(0) },
  { key: 'heads', name: 'Headshots', of: (m) => [m.heads, m.hits], show: share },
  { key: 'score', name: 'Combat score', of: (m) => [m.score, m.rounds.length], show: (n) => n.toFixed(0) },
];

export function pooled(list, of) {
  let [part, whole] = [0, 0];
  for (const m of list) {
    const [a, b] = of(m);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    part += a;
    whole += b;
  }
  return whole ? part / whole : part ? part : null;
}

// The latest matches against the same number before them. Null when there are too few to say.
export function change(list, of) {
  const n = Math.min(10, Math.floor(list.length / 2));
  if (n < LEAST) return null;
  const [now, before] = [pooled(list.slice(-n), of), pooled(list.slice(-n * 2, -n), of)];
  if (now === null || !before) return null;
  const by = now / before - 1;
  return { n, now, before, way: by >= 0.05 ? 'up' : by <= -0.05 ? 'down' : 'steady' };
}

// The average of each match and the four before it.
export const smooth = (list, of) => list.map((_, i) => (i < WINDOW - 1 ? null : pooled(list.slice(i - WINDOW + 1, i + 1), of)));

export function progressAnswer(list) {
  const [kd] = MEASURES;
  const c = change(list, kd.of);
  if (!c) return 'Ten or more matches are needed to see a direction.';
  if (c.way === 'steady') return `K/D is steady: ${kd.show(c.now)} over the last ${c.n} matches, ${kd.show(c.before)} in the ${c.n} before.`;
  return `K/D is going ${c.way}: ${kd.show(c.now)} over the last ${c.n} matches, from ${kd.show(c.before)} in the ${c.n} before.`;
}

const SVG = 'http://www.w3.org/2000/svg';
function draw(tag, attributes, text) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text) node.textContent = text;
  return node;
}

function steps(low, high) {
  const raw = (high - low) / 3 || 1;
  const size = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((n) => n >= raw);
  const out = [];
  for (let n = Math.floor(low / step) * step; n < high + step * 0.999; n += step) out.push(n);
  return out;
}

const day = (iso) => new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short' });
const outcome = { win: 'won', loss: 'lost', draw: 'drawn' };

function chart(measure, list, width, point) {
  const height = 168;
  const [left, right, top, bottom] = [38, 8, 10, 24];
  const values = list.map((m) => pooled([m], measure.of));
  const line = smooth(list, measure.of);
  const known = values.filter((n) => n !== null);
  if (!known.length) return null;
  const ticks = steps(Math.min(...known), Math.max(...known));
  const [low, high] = [ticks[0], ticks.at(-1)];
  const x = (i) => left + (list.length === 1 ? 0.5 : i / (list.length - 1)) * (width - left - right);
  const y = (n) => top + (1 - (n - low) / (high - low || 1)) * (height - top - bottom);

  const c = change(list, measure.of);
  const all = pooled(list, measure.of);
  const calm = c ? `${measure.show(c.now)} in the last ${c.n}, ${c.way === 'steady' ? 'steady from' : `${c.way} from`} ${measure.show(c.before)}` : `${measure.show(all)} overall`;
  const say = el('p', 'chart-say', calm);

  const svg = draw('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', tabindex: 0, 'aria-label': `${measure.name}, match by match: ${calm}. The table below lists every match.` });
  for (const n of ticks) {
    svg.append(draw('line', { x1: left, x2: width - right, y1: y(n), y2: y(n), class: 'grid' }));
    svg.append(draw('text', { x: left - 8, y: y(n) + 4, class: 'tick', 'text-anchor': 'end' }, measure.show(n)));
  }
  svg.append(draw('text', { x: left, y: height - 4, class: 'tick' }, day(list[0].startedAt)));
  if (list.length > 1) svg.append(draw('text', { x: width - right, y: height - 4, class: 'tick', 'text-anchor': 'end' }, day(list.at(-1).startedAt)));
  const cursor = draw('line', { y1: top, y2: height - bottom, class: 'cursor', visibility: 'hidden' });
  svg.append(cursor);
  const dots = values.map((n, i) => (n === null ? null : draw('circle', { cx: x(i), cy: y(n), r: list.length > 60 ? 3 : 4, class: 'dot' })));
  svg.append(...dots.filter(Boolean));
  const path = line.map((n, i) => (n === null ? '' : `${line[i - 1] === null || i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(n).toFixed(1)}`)).join('');
  const average = path && draw('path', { d: path, class: 'average', pathLength: 1 });
  if (average) svg.append(average);

  const near = (event) => {
    const px = event.clientX - svg.getBoundingClientRect().left;
    return Math.max(0, Math.min(list.length - 1, Math.round(((px - left) / (width - left - right)) * (list.length - 1))));
  };
  let at = list.length;
  svg.addEventListener('pointermove', (e) => point(near(e)));
  svg.addEventListener('pointerdown', (e) => point(near(e)));
  svg.addEventListener('pointerleave', () => point(null));
  svg.addEventListener('blur', () => { at = list.length; point(null); });
  svg.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    at = Math.max(0, Math.min(list.length - 1, at + step));
    point(at);
  });

  let marked = null;
  return {
    node: el('section', 'chart', el('h3', '', measure.name), say, svg),
    average,
    mark(i) {
      marked?.classList.remove('on');
      marked = i === null ? null : dots[i];
      marked?.classList.add('on');
      cursor.setAttribute('visibility', i === null ? 'hidden' : 'visible');
      if (i !== null) { cursor.setAttribute('x1', x(i)); cursor.setAttribute('x2', x(i)); }
      const m = list[i];
      say.textContent = i === null ? calm
        : `${values[i] === null ? 'No value' : measure.show(values[i])} on ${day(m.startedAt)}, ${m.map.name} as ${m.agent}${m.result ? `, ${outcome[m.result]}` : ''}`;
    },
  };
}

// list: matches from oldest to newest, each with its kills and deaths.
export function progressView(list, width, moving) {
  const two = width >= 720;
  const each = Math.floor(two ? (width - 40) / 2 : width);
  const charts = MEASURES.map((measure) => chart(measure, list, each, (i) => charts.forEach((c) => c.mark(i)))).filter(Boolean);
  if (moving) {
    for (const { average } of charts) average?.animate([{ strokeDasharray: '1 1', strokeDashoffset: 1 }, { strokeDasharray: '1 1', strokeDashoffset: 0 }], { duration: 700, easing: EASE });
  }
  const head = ['Date', 'Map', 'Agent', 'Result', 'Rank', 'K/D', 'Damage', 'Headshots', 'Score'];
  const cell = (m, { of, show }) => { const n = pooled([m], of); return el('td', '', n === null ? '–' : show(n)); };
  return [
    el('div', 'charts', ...charts.map((c) => c.node)),
    el('p', 'muted small', 'Each dot is a match. The line is the average of the last 5.'),
    el('div', 'scroller', el('table', 'table history',
      el('thead', '', el('tr', '', ...head.map((text) => Object.assign(el('th', '', text), { scope: 'col' })))),
      el('tbody', '', ...[...list].reverse().map((m) => el('tr', '',
        Object.assign(el('th', '', day(m.startedAt)), { scope: 'row' }), el('td', '', m.map.name), el('td', '', m.agent),
        el('td', '', m.result ? outcome[m.result][0].toUpperCase() + outcome[m.result].slice(1) : '–'), el('td', '', m.rank?.name ?? '–'),
        ...MEASURES.map((measure) => cell(m, measure))))))),
  ];
}
