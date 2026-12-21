// World position to image position (0 to 1). The game's axes are swapped on the minimap.
export function toMap([x, y], [xMul, xAdd, yMul, yAdd]) {
  return [y * xMul + xAdd, x * yMul + yAdd];
}

export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// World units are centimetres.
export const metres = (a, b) => distance(a, b) / 100;

export function calloutLabel(c) {
  if (c.area === c.name) return c.name;
  if (/^(attacker|defender) side$/i.test(c.area)) return c.name === 'Spawn' ? `${c.area.split(' ')[0]} Spawn` : c.name;
  return `${c.area} ${c.name}`;
}

export function nearestCallout(at, callouts) {
  let best = null;
  let bestDistance = Infinity;
  for (const c of callouts) {
    const d = distance(at, c.at);
    if (d < bestDistance) { best = c; bestDistance = d; }
  }
  return best ? calloutLabel(best) : 'Unnamed area';
}
