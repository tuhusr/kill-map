import { el } from './recap-view.js';

// hits: [head, body, legs, damage] of one player on another in one round. The order of the shots is not known.
const PARTS = ['head', 'body', 'legs'];
const SHAPES = {
  head: 'M20 1c4 0 6.6 3 6.6 7.4S23.9 16.5 20 16.5 13.4 12.8 13.4 8.4 16 1 20 1z',
  body: 'M13.5 19h13c5 0 8.1 2.9 8.7 7.8l2.1 18.4c.4 3.4-4.2 3.9-4.8.6L30.5 32v16h-21V32L7.5 45.8c-.6 3.3-5.2 2.8-4.8-.6l2.1-18.4C5.4 21.9 8.5 19 13.5 19z',
  legs: 'M9.5 50.5h21l-1.3 29.3c-.2 3.2-6.2 3.2-6.5 0L20 59l-2.7 20.8c-.3 3.2-6.3 3.2-6.5 0z',
};
const SVG = 'http://www.w3.org/2000/svg';

const named = (n, part) => (n === 1 && part === 'legs' ? 'leg' : part);

export const landed = (hits) => (hits ? hits[0] + hits[1] + hits[2] : 0);

// The short answer: "1 shot to the head", "2 body, 1 head".
export function inWords(hits) {
  const found = PARTS.map((part, i) => [part, hits[i]]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  if (!found.length) return 'No shots landed';
  if (found.length > 1) return found.map(([part, n]) => `${n} ${named(n, part)}`).join(', ');
  const [[part, n]] = found;
  return `${n} ${n === 1 ? 'shot' : 'shots'} to the ${named(n, part)}`;
}

function figure(label, type, hits) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 40 83');
  svg.setAttribute('aria-hidden', 'true');
  for (const [i, part] of PARTS.entries()) {
    const shape = document.createElementNS(SVG, 'path');
    shape.setAttribute('d', SHAPES[part]);
    if (hits[i]) shape.setAttribute('class', type);
    svg.append(shape);
  }
  const counts = el('ul', '', ...PARTS.map((part, i) => el('li', hits[i] ? 'on' : '', el('b', '', hits[i]), ` ${named(hits[i], part)}`)));
  return el('div', 'hits-of', el('p', '', label), el('div', 'hits-body', svg, counts), el('p', '', `${hits[3]} damage`));
}

// What both players in a fight landed on each other in that round, or nothing when no shot did.
export function hitChart({ type, hits }) {
  if (!hits) return el('p', 'hits-none', 'No shot data yet. Get matches loads it.');
  const [given, taken] = hits;
  const deciding = type === 'kill' ? given : taken;
  if (!landed(given) && !landed(taken)) return null;
  const figures = [figure('Shots landed', 'kill', given), figure('Shots taken', 'death', taken)];
  return el('div', 'hits',
    landed(deciding) ? el('p', 'hits-say', `${type === 'kill' ? 'Won with' : 'Lost to'} ${inWords(deciding)}`) : null,
    el('div', 'hits-pair', ...(type === 'kill' ? figures : figures.reverse())));
}
