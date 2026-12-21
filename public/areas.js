// The named areas of a map, worked out in advance (see src/areas.js).
import { nearestCallout } from './geometry.js';

export function unpack({ size, names, runs }) {
  const label = new Uint8Array(size * size);
  let at = 0;
  for (const run of runs.split(' ')) {
    const [name, length] = run.split('.').map((n) => parseInt(n, 36));
    label.fill(name, at, at + length);
    at += length;
  }
  return { size, names, label };
}

// The area at an image position (0 to 1), or null when there is no floor within a few steps.
export function areaAt({ size, names, label }, [u, v], reach = 8) {
  const [cx, cy] = [Math.floor(u * size), Math.floor(v * size)];
  let best = 0;
  let nearest = reach + 0.5;
  for (let y = Math.max(0, cy - reach); y <= Math.min(size - 1, cy + reach); y += 1) {
    for (let x = Math.max(0, cx - reach); x <= Math.min(size - 1, cx + reach); x += 1) {
      const d = Math.hypot(x - cx, y - cy);
      if (label[y * size + x] && d < nearest) { best = label[y * size + x]; nearest = d; }
    }
  }
  return best ? names[best - 1] : null;
}

// A picture of one area, softened so that its edge can be drawn as a smooth line: 255 well inside, about 128
// on the edge, 0 outside.
export function areaPicture({ size, names, label }, name) {
  const wanted = names.indexOf(name) + 1;
  let cover = Float32Array.from(label, (n) => (wanted && n === wanted ? 255 : 0));
  for (const step of [1, size, 1, size]) {
    const next = cover.slice();
    for (let i = step * 2; i < cover.length - step * 2; i += 1) {
      next[i] = (cover[i - step * 2] + cover[i - step] + cover[i] + cover[i + step] + cover[i + step * 2]) / 5;
    }
    cover = next;
  }
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < cover.length; i += 1) { pixels[i * 4] = cover[i]; pixels[i * 4 + 3] = 255; }
  return new ImageData(pixels, size, size);
}

// The area of a fight. A map newer than the prepared areas falls back on the nearest name.
export const areaOf = (map, at, place) => (map.areas && areaAt(map.areas, place)) ?? nearestCallout(at, map.callouts);
