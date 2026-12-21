// Reads the level geometry out of a minimap: raised areas and ramps are shaded lighter, and every object
// (crate, pillar, ledge) is drawn as its own outlined shape. Positions and outlines are the map's own.
// Heights are estimated from the shading and from each object's size, because no source gives them.
export const HEIGHT = 0.028;
export const KINDS = { slab: 0, platform: 1, object: 2, wall: 3 };

const FLOOR_GREY = 118;
const RAISED_GREY = 125;
// How much brighter than the fill beside it a pixel must be to count as a drawn line.
const LINE = 8;
// A soft glow painted on the floor never gets brighter than this; real raised areas do.
const LEAST_RAISED = 128;
const METRES_PER_GREY = 0.14;
const MOST_RAISED = 4.5;
const WALL = 1.7;
const WALL_WIDTH = 4;
const TALLER = 1.25;
const EDGE = 128;

// ---- outlines ----

// Closed outlines around everything above the edge value, in pixels, floor on a constant side.
export function outlines(value, width, height) {
  const at = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : value[y * width + x]);
  const next = new Map();
  const add = (p, q) => {
    const key = `${p[0]},${p[1]}`;
    if (next.has(key)) next.get(key).push([p, q]); else next.set(key, [[p, q]]);
  };
  for (let y = -1; y < height; y += 1) {
    for (let x = -1; x < width; x += 1) {
      const [a, b, c, d] = [at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)];
      const kind = (a > EDGE ? 1 : 0) | (b > EDGE ? 2 : 0) | (c > EDGE ? 4 : 0) | (d > EDGE ? 8 : 0);
      if (kind === 0 || kind === 15) continue;
      const cut = (from, to) => (EDGE - from) / (to - from);
      const top = () => [x + cut(a, b), y];
      const right = () => [x + 1, y + cut(b, c)];
      const bottom = () => [x + cut(d, c), y + 1];
      const left = () => [x, y + cut(a, d)];
      switch (kind) {
        case 1: add(left(), top()); break;
        case 2: add(top(), right()); break;
        case 3: add(left(), right()); break;
        case 4: add(right(), bottom()); break;
        case 5: add(left(), top()); add(right(), bottom()); break;
        case 6: add(top(), bottom()); break;
        case 7: add(left(), bottom()); break;
        case 8: add(bottom(), left()); break;
        case 9: add(bottom(), top()); break;
        case 10: add(top(), right()); add(bottom(), left()); break;
        case 11: add(bottom(), right()); break;
        case 12: add(right(), left()); break;
        case 13: add(right(), top()); break;
        default: add(top(), left());
      }
    }
  }
  const loops = [];
  for (const [key, list] of next) {
    while (list.length) {
      const loop = [];
      let here = key;
      while (next.get(here)?.length) {
        const [p, q] = next.get(here).pop();
        loop.push(p);
        here = `${q[0]},${q[1]}`;
      }
      if (loop.length > 2) loops.push(loop);
    }
  }
  return loops;
}

// Fewer corners, straight sides. by: how far a dropped corner may be from the new side, in pixels.
export function simplify(loop, by) {
  if (loop.length < 5) return loop;
  let far = 0;
  let most = -1;
  loop.forEach(([x, y], i) => { const d = Math.hypot(x - loop[0][0], y - loop[0][1]); if (d > most) { most = d; far = i; } });
  const walk = (from, to) => {
    const [ax, ay] = loop[from];
    const [bx, by2] = loop[to % loop.length];
    const long = Math.hypot(bx - ax, by2 - ay) || 1;
    let worst = by;
    let split = -1;
    for (let i = from + 1; i < to; i += 1) {
      const d = Math.abs((loop[i][0] - ax) * (by2 - ay) - (loop[i][1] - ay) * (bx - ax)) / long;
      if (d > worst) { worst = d; split = i; }
    }
    return split < 0 ? [loop[from]] : [...walk(from, split), ...walk(split, to)];
  };
  return [...walk(0, far), ...walk(far, loop.length)];
}

const areaOf = (loop) => loop.reduce((sum, [x, y], i) => { const [nx, ny] = loop[(i + 1) % loop.length]; return sum + x * ny - nx * y; }, 0) / 2;

// Cuts a simple outline into triangles.
export function triangles(outline) {
  const points = areaOf(outline) < 0 ? [...outline].reverse() : [...outline];
  const out = [];
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let guard = points.length ** 2;
  while (points.length > 3 && guard > 0) {
    guard -= 1;
    const [a, b, c] = points;
    const ear = cross(a, b, c) > 0 && !points.slice(3).some((p) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0);
    if (ear) { out.push([a, b, c]); points.splice(1, 1); } else points.push(points.shift());
  }
  if (points.length === 3) out.push([...points]);
  return out;
}

// ---- reading the picture ----

function grow(mask, size, by) {
  let from = mask;
  for (let pass = 0; pass < by; pass += 1) {
    const to = from.slice();
    for (let y = 1; y < size - 1; y += 1) {
      for (let x = 1; x < size - 1; x += 1) {
        const i = y * size + x;
        // Every second pass skips the corners, which keeps the growth round.
        if (!from[i] && (from[i - 1] || from[i + 1] || from[i - size] || from[i + size]
          || (pass % 2 && (from[i - size - 1] || from[i - size + 1] || from[i + size - 1] || from[i + size + 1])))) to[i] = 1;
      }
    }
    from = to;
  }
  return from;
}

// Turns a stepped edge into a smooth one, as values from 0 to 255.
function soften(mask, size) {
  let from = Float32Array.from(mask, (n) => n * 255);
  for (const step of [1, size, 1, size]) {
    const to = from.slice();
    for (let i = step * 2; i < from.length - step * 2; i += 1) to[i] = (from[i - step * 2] + from[i - step] + from[i] + from[i + step] + from[i + step * 2]) / 5;
    from = to;
  }
  return Uint8Array.from(from);
}

// The shade of the filled areas with every thin line taken out. Brightness means height only in a fill:
// an outline is brighter still, and reading it as height would build a jagged wall around the shape.
// This takes the darkest shade in each 5 by 5 square, then the brightest of those: a line narrower than
// the square disappears, and anything wider keeps its exact shade.
function fills(data, size) {
  const shade = new Uint8Array(size * size);
  for (let i = 0; i < shade.length; i += 1) {
    const [r, g, b, a] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]];
    // The yellow of a bomb site is paint on the ordinary floor.
    shade[i] = a <= 200 ? 0 : r - b >= 12 ? FLOOR_GREY : g;
  }
  const slide = (from, pick) => {
    let now = from;
    for (const step of [1, size]) {
      const to = now.slice();
      for (let i = step * 2; i < now.length - step * 2; i += 1) to[i] = pick(now[i - step * 2], now[i - step], now[i], now[i + step], now[i + step * 2]);
      now = to;
    }
    return now;
  };
  const fill = slide(slide(shade, Math.min), Math.max);
  const line = new Uint8Array(size * size);
  for (let i = 0; i < line.length; i += 1) if (shade[i] && shade[i] - fill[i] >= LINE) line[i] = 1;
  return { fill, line };
}

// Makes one clean surface of a raised area. Its outermost pixels are blended with whatever lies beside them,
// so they take their height from just inside. Ramps are drawn in coarse bands, which are joined into a slope.
function settle(ground, platform, size) {
  const around = [-1, 1, -size, size];
  const core = platform.slice();
  for (let pass = 0; pass < 2; pass += 1) {
    const before = core.slice();
    for (let i = size; i < core.length - size; i += 1) if (before[i] && around.some((d) => !before[i + d])) core[i] = 0;
  }
  for (let pass = 0; pass < 4; pass += 1) {
    const before = core.slice();
    for (let i = size; i < core.length - size; i += 1) {
      if (before[i] || !platform[i]) continue;
      const inside = around.filter((d) => before[i + d]);
      if (!inside.length) continue;
      ground[i] = inside.reduce((sum, d) => sum + ground[i + d], 0) / inside.length;
      core[i] = 1;
    }
  }
  // An average over 9 pixels each way, twice, that never looks outside the raised area.
  for (const step of [1, size, 1, size]) {
    const from = ground.slice();
    for (let i = step * 4; i < from.length - step * 4; i += 1) {
      if (!platform[i]) continue;
      let [sum, count] = [from[i], 1];
      for (const way of [-step, step]) {
        for (let n = 1; n <= 4 && platform[i + way * n]; n += 1) { sum += from[i + way * n]; count += 1; }
      }
      ground[i] = sum / count;
    }
  }
}

// A dark line drawn across a raised area is ink too. Gaps up to 6 pixels wide between two raised sides are
// bridged from one side to the other.
function bridge(ground, platform, solid, size) {
  const before = platform.slice();
  for (const step of [1, size]) {
    for (let i = step * 7; i < platform.length - step * 7; i += 1) {
      if (!before[i] || before[i + step] || !solid[i + step]) continue;
      let gap = 1;
      while (gap <= 6 && !before[i + step * gap] && solid[i + step * gap]) gap += 1;
      if (gap > 6 || !before[i + step * (gap + 1)] || !before[i + step * gap]) continue;
      const [from, to] = [ground[i], ground[i + step * gap]];
      for (let n = 1; n < gap; n += 1) {
        platform[i + step * n] = 1;
        ground[i + step * n] = from + (to - from) * (n / gap);
      }
    }
  }
}

function regions({ fill, line }, size) {
  const lit = new Uint8Array(size * size);
  for (let i = 0; i < lit.length; i += 1) if (fill[i] >= RAISED_GREY && !line[i]) lit[i] = 1;
  const seen = new Uint8Array(size * size);
  const found = [];
  for (let start = 0; start < lit.length; start += 1) {
    if (!lit[start] || seen[start]) continue;
    const pixels = [start];
    seen[start] = 1;
    let [sum, squares, open, border, brightest] = [0, 0, 0, 0, 0];
    let [left, top, right, bottom] = [size, size, 0, 0];
    for (let n = 0; n < pixels.length; n += 1) {
      const i = pixels[n];
      const [x, y] = [i % size, (i / size) | 0];
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      const g = fill[i];
      brightest = Math.max(brightest, g);
      sum += g; squares += g * g;
      for (const j of [i - 1, i + 1, i - size, i + size]) {
        if (lit[j]) { if (!seen[j]) { seen[j] = 1; pixels.push(j); } continue; }
        border += 1;
        // A line or the edge of the map closes a shape; plain floor beside it leaves it open.
        if (fill[j] && !line[j]) open += 1;
      }
    }
    const inside = new Set(pixels);
    const solid = pixels.some((i) => [-2, -1, 1, 2].every((d) => inside.has(i + d) && inside.has(i + d * size)));
    if (!solid || brightest < LEAST_RAISED) continue;
    const mean = sum / pixels.length;
    found.push({ pixels, left, top, right, bottom, mean, spread: Math.sqrt(Math.max(0, squares / pixels.length - mean * mean)), open: open / border });
  }
  return found;
}

// data: the minimap's pixels, size by size. metre: one metre as a share of the map's width.
export function readRelief(data, size, metre) {
  const floor = new Uint8Array(size * size);
  for (let i = 0; i < floor.length; i += 1) floor[i] = data[i * 4 + 3];
  const solid = floor.map((a) => (a > EDGE ? 1 : 0));
  const tall = (metres) => metres * metre * TALLER;
  const pixelMetres = 1 / (size * metre);

  const ground = new Float32Array(size * size);
  const platform = new Uint8Array(size * size);
  const objects = [];
  const picture = fills(data, size);
  const { fill, line } = picture;
  for (const region of regions(picture, size)) {
    const { pixels, left, top, right, bottom } = region;
    const metres = pixels.length * pixelMetres ** 2;
    const isObject = region.open < 0.35 && region.spread < 5 && metres < 95 && Math.min(right - left, bottom - top) * pixelMetres < 9;
    if (isObject) { objects.push(region); continue; }
    for (const i of pixels) {
      platform[i] = 1;
      ground[i] = tall(Math.min(MOST_RAISED, Math.max(0, fill[i] - FLOOR_GREY) * METRES_PER_GREY));
    }
  }

  // Platforms take in the outline around them, at the height next to it.
  for (let pass = 0; pass < 3; pass += 1) {
    const before = platform.slice();
    for (let i = size + 1; i < platform.length - size - 1; i += 1) {
      if (before[i] || !solid[i] || !line[i]) continue;
      const near = [i - 1, i + 1, i - size, i + size].filter((j) => before[j]);
      if (near.length) { platform[i] = 1; ground[i] = Math.max(...near.map((j) => ground[j])); }
    }
  }
  bridge(ground, platform, solid, size);
  settle(ground, platform, size);
  const raised = ground.slice();

  const shapes = objects.map(({ pixels, left, top, right, bottom }) => {
    const [w, h] = [right - left + 7, bottom - top + 7];
    const mask = new Uint8Array(w * h);
    for (const i of pixels) mask[(((i / size) | 0) - top + 3) * w + (i % size) - left + 3] = 1;
    // One pixel more, to stand on the middle of its own outline.
    const wide = mask.slice();
    for (let i = w; i < wide.length - w; i += 1) if (!mask[i] && (mask[i - 1] || mask[i + 1] || mask[i - w] || mask[i + w])) wide[i] = 1;
    const loop = outlines(wide.map((n) => n * 255), w, h).sort((a, b) => Math.abs(areaOf(b)) - Math.abs(areaOf(a)))[0];
    const outline = simplify(loop, 1.3).map(([x, y]) => [x + left - 3, y + top - 3]);
    const narrow = Math.min(right - left, bottom - top) * pixelMetres;
    // Riot sets many crates at head height, and every character is 2 m tall. Smaller things are lower,
    // bigger ones are containers and structures.
    const metres = narrow < 1.4 ? Math.max(0.9, narrow) : Math.min(2.8, 1.75 + Math.max(0, narrow - 2.6) * 0.35);
    // It stands on whatever is around it.
    let base = 0;
    for (let y = Math.max(0, top - 4); y <= Math.min(size - 1, bottom + 4); y += 2) {
      for (let x = Math.max(0, left - 4); x <= Math.min(size - 1, right + 4); x += 2) base = Math.max(base, raised[y * size + x]);
    }
    const height = base + tall(metres);
    for (const i of pixels) ground[i] = height;
    return { outline, base, height };
  });

  const wide = soften(grow(solid, size, WALL_WIDTH), size);
  const wall = wide.map((n, i) => Math.max(0, n - floor[i]));
  return { size, floor, platform, ground, raised, shapes, wall, wide, wallHeight: tall(WALL) };
}

// ---- building the solid ----

// Each corner: x, y, height, facing x, facing y, kind.
export function buildSolid(relief) {
  const { size, floor, platform, raised, shapes, wall, wide, wallHeight } = relief;
  const sides = [];
  const place = (n) => (n + 0.5) / size;
  const side = (p, q, low, high, kind) => {
    const [x1, y1, x2, y2] = [place(p[0]), place(p[1]), place(q[0]), place(q[1])];
    const [nx, ny] = [y1 - y2, x2 - x1];
    const [h1, h2] = Array.isArray(high) ? high : [high, high];
    const corner = (x, y, z) => sides.push(x, y, z, nx, ny, kind);
    corner(x1, y1, h1); corner(x2, y2, h2); corner(x1, y1, low);
    corner(x1, y1, low); corner(x2, y2, h2); corner(x2, y2, low);
  };
  const around = (loops, by, draw) => {
    for (const loop of loops) {
      const line = simplify(loop, by);
      if (line.length > 2) line.forEach((p, i) => draw(p, line[(i + 1) % line.length]));
    }
  };

  around(outlines(floor, size, size), 0.7, (p, q) => side(p, q, 0, HEIGHT, KINDS.slab));
  around(outlines(wide, size, size), 0.5, (p, q) => side(p, q, HEIGHT, HEIGHT + wallHeight, KINDS.wall));
  // The inside of the wall faces the floor.
  around(outlines(floor, size, size), 0.7, (p, q) => side(q, p, HEIGHT, HEIGHT + wallHeight, KINDS.wall));

  const heightNear = (x, y) => {
    let best = 0;
    for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) best = Math.max(best, raised[(Math.round(y) + dy) * size + Math.round(x) + dx] || 0);
    return best;
  };
  const platformEdge = platform.map((n) => n * 255);
  for (const loop of outlines(platformEdge, size, size)) {
    const line = simplify(loop, 0.8);
    line.forEach((p, i) => {
      const q = line[(i + 1) % line.length];
      // Long sides are cut up so that they can follow a ramp.
      const parts = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 8));
      for (let n = 0; n < parts; n += 1) {
        const at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        const [a, b] = [at(n / parts), at((n + 1) / parts)];
        side(a, b, HEIGHT, [HEIGHT + heightNear(...a), HEIGHT + heightNear(...b)], KINDS.platform);
      }
    });
  }

  const tops = [];
  for (const { outline, base, height } of shapes) {
    outline.forEach((p, i) => side(p, outline[(i + 1) % outline.length], HEIGHT + base, HEIGHT + height, KINDS.object));
    for (const corners of triangles(outline)) for (const [x, y] of corners) tops.push(place(x), place(y), HEIGHT + height, 0, 0, KINDS.object);
  }

  // The tops of raised areas follow their ramps; the exact edge comes from the mask.
  const slopes = [];
  const step = 8;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      let used = false;
      for (let dy = 0; dy < step && !used; dy += 1) for (let dx = 0; dx < step; dx += 1) if (platform[(y + dy) * size + x + dx]) { used = true; break; }
      if (!used) continue;
      const corner = (cx, cy) => slopes.push(cx / size, cy / size, HEIGHT + slopeAt(relief, cx, cy, x, y, step), 0, 0, KINDS.platform);
      corner(x, y); corner(x + step, y); corner(x, y + step);
      corner(x, y + step); corner(x + step, y); corner(x + step, y + step);
    }
  }
  return { sides: new Float32Array(sides), tops: new Float32Array(tops), slopes: new Float32Array(slopes), wall, wallHeight };
}

// The height of a raised area at a grid corner; past its edge, the nearest height inside the same cell.
function slopeAt({ platform, raised, size }, cx, cy, x, y, step) {
  let sum = 0;
  let weight = 0;
  for (let py = Math.max(0, cy - step); py < Math.min(size, cy + step); py += 2) {
    for (let px = Math.max(0, cx - step); px < Math.min(size, cx + step); px += 2) {
      const i = py * size + px;
      if (!platform[i]) continue;
      const w = 1 / (1 + (px - cx) ** 2 + (py - cy) ** 2);
      sum += raised[i] * w;
      weight += w;
    }
  }
  if (weight) return sum / weight;
  for (let dy = 0; dy < step; dy += 1) for (let dx = 0; dx < step; dx += 1) { const i = (y + dy) * size + x + dx; if (platform[i]) return raised[i]; }
  return 0;
}

// Red: raised area. Green: wall. Blue: shadow.
export function buildMask({ size, platform, ground, wall, wallHeight }) {
  const out = new Uint8Array(size * size * 4);
  const high = (i) => (wall[i] > EDGE ? wallHeight : ground[i]);
  // Light falls from the lower left at the start angle, so shadows run to the upper right.
  const [sx, sy] = [0.55, -0.83];
  const slope = 1 / size / 1.1;
  const shade = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = y * size + x;
      const own = high(i);
      for (let n = 2; n <= 26; n += 2) {
        const [px, py] = [Math.round(x - sx * n), Math.round(y - sy * n)];
        if (px < 0 || py < 0 || px >= size || py >= size) break;
        if (high(py * size + px) > own + n * slope + 0.0006) { shade[i] = 255; break; }
      }
    }
  }
  for (let i = 0; i < shade.length; i += 1) {
    out[i * 4] = platform[i] * 255;
    out[i * 4 + 1] = wall[i];
    out[i * 4 + 2] = i > size * 2 && i < shade.length - size * 2
      ? (shade[i] * 2 + shade[i - 1] + shade[i + 1] + shade[i - size] + shade[i + size] + shade[i - 2] + shade[i + 2] + shade[i - size * 2] + shade[i + size * 2]) / 10 : 0;
    out[i * 4 + 3] = 255;
  }
  return out;
}
