export const GRID = 256;

// Three box passes are a close match for a gaussian and cost the same at any radius.
function blur(source, radius) {
  let from = source;
  let to = new Float32Array(source.length);
  const width = radius * 2 + 1;
  for (let pass = 0; pass < 6; pass += 1) {
    const step = pass % 2 === 0 ? 1 : GRID;
    const line = pass % 2 === 0 ? GRID : 1;
    for (let row = 0; row < GRID; row += 1) {
      const base = row * line;
      let sum = 0;
      for (let i = 0; i <= radius; i += 1) sum += from[base + i * step];
      for (let i = 0; i < GRID; i += 1) {
        to[base + i * step] = sum / width;
        const add = i + radius + 1;
        const drop = i - radius;
        if (add < GRID) sum += from[base + add * step];
        if (drop >= 0) sum -= from[base + drop * step];
      }
    }
    [from, to] = [to, from];
  }
  return from;
}

export function density(points, radius = 5) {
  const grid = new Float32Array(GRID * GRID);
  for (const [u, v] of points) {
    const x = Math.floor(u * GRID);
    const y = Math.floor(v * GRID);
    if (x >= 0 && y >= 0 && x < GRID && y < GRID) grid[y * GRID + x] += 1;
  }
  return points.length ? blur(grid, radius) : grid;
}

export function peak(a, b) {
  let max = 0;
  for (let i = 0; i < a.length; i += 1) if (a[i] + b[i] > max) max = a[i] + b[i];
  return max;
}

// The same teal and red as the dots.
const KILL = [31, 163, 181];
const EVEN = [176, 182, 190];
const DEATH = [229, 83, 61];

// Hue is the kill/death balance, opacity is how much happened there.
export function paint(pixels, kills, deaths, max) {
  for (let i = 0; i < kills.length; i += 1) {
    const total = kills[i] + deaths[i];
    const strength = max > 0 ? Math.min(1, Math.sqrt(total / max)) : 0;
    const o = i * 4;
    if (strength < 0.04) { pixels[o + 3] = 0; continue; }
    const balance = (kills[i] - deaths[i]) / total;
    const end = balance >= 0 ? KILL : DEATH;
    const amount = Math.min(1, Math.abs(balance) * 1.4);
    for (let c = 0; c < 3; c += 1) pixels[o + c] = EVEN[c] + (end[c] - EVEN[c]) * amount;
    pixels[o + 3] = Math.min(1, (strength - 0.04) * 1.1) * 235;
  }
}
