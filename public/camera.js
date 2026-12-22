// Where the map is seen from. Tilt 0 looks straight down, which is the flat map.
// Positions are image positions (0 to 1) with a height; screen positions are pixels from the centre.
export const LENS = 2.6;
export const [NEAR, FAR] = [0.05, 8];
export const MOST_ZOOM = 6;
export const MOST_TILT = 1.15;

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

export const makeCamera = (over) => ({ x: 0.5, y: 0.5, zoom: 1, turn: 0, tilt: 0, ...over });

// size: pixels that one whole crop takes up on screen at zoom 1.
export function project(cam, size, u, v, height = 0) {
  const [dx, dy] = [u - cam.x, v - cam.y];
  const [cos, sin] = [Math.cos(cam.turn), Math.sin(cam.turn)];
  const across = (dx * cos - dy * sin) * cam.zoom;
  const along = (dx * sin + dy * cos) * cam.zoom;
  const up = height * cam.zoom;
  const depth = along * Math.sin(cam.tilt) + up * Math.cos(cam.tilt);
  const scale = LENS / Math.max(0.15, LENS - depth);
  return [across * scale * size, (along * Math.cos(cam.tilt) - up * Math.sin(cam.tilt)) * scale * size, depth, scale];
}

// The map position under a screen position, at the given height.
export function unproject(cam, size, sx, sy, height = 0) {
  const [px, py] = [sx / size, sy / size];
  const up = height * cam.zoom;
  const [cos, sin] = [Math.cos(cam.tilt), Math.sin(cam.tilt)];
  const along = (py * (LENS - up * cos) + LENS * up * sin) / (LENS * cos + py * sin);
  const across = px * (LENS - along * sin - up * cos) / LENS;
  const [a, b] = [across / cam.zoom, along / cam.zoom];
  const [ct, st] = [Math.cos(cam.turn), Math.sin(cam.turn)];
  return [cam.x + a * ct + b * st, cam.y - a * st + b * ct];
}

// Where the eye is: map position and height.
export function eye(cam) {
  const back = (LENS * Math.sin(cam.tilt)) / cam.zoom;
  return [cam.x + back * Math.sin(cam.turn), cam.y + back * Math.cos(cam.turn), (LENS * Math.cos(cam.tilt)) / cam.zoom];
}

// Whether something stands between a place and the eye. heightAt: how high the map is there. tallest: its highest point.
export function isHidden(cam, [u, v, height], heightAt, tallest, step, skip = step) {
  const [eu, ev, top] = eye(cam);
  const [du, dv, up] = [eu - u, ev - v, top - height];
  const flat = Math.hypot(du, dv);
  if (flat < step) return false;
  for (let gone = skip; gone < flat; gone += step) {
    const t = gone / flat;
    const now = height + up * t;
    if (now > tallest) return false;
    if (heightAt(u + du * t, v + dv * t) > now) return true;
  }
  return false;
}

// Moves the camera so that a map position sits under a screen position.
export function hold(cam, size, [u, v], sx, sy, height = 0) {
  const [nowU, nowV] = unproject(cam, size, sx, sy, height);
  cam.x += u - nowU;
  cam.y += v - nowV;
}

export function limit(cam, box) {
  cam.zoom = clamp(cam.zoom, 1, MOST_ZOOM * box.zoom) ;
  cam.tilt = clamp(cam.tilt, 0, MOST_TILT);
  cam.x = clamp(cam.x, box.x, box.x + 1 / box.zoom);
  cam.y = clamp(cam.y, box.y, box.y + 1 / box.zoom);
  return cam;
}

// The same view as a matrix for the graphics card, column by column. half: half the canvas in units of size.
export function matrix(cam, halfWidth, halfHeight) {
  const [ct, st, c, s, z] = [Math.cos(cam.turn), Math.sin(cam.turn), Math.cos(cam.tilt), Math.sin(cam.tilt), cam.zoom];
  // Rows for across, down, depth from (u, v, height, 1).
  const across = [ct * z, -st * z, 0, (-cam.x * ct + cam.y * st) * z];
  const along = [st * z, ct * z, 0, (-cam.x * st - cam.y * ct) * z];
  const down = along.map((n, i) => n * c - (i === 2 ? z * s : 0));
  const depth = along.map((n, i) => n * s + (i === 2 ? z * c : 0));
  const w = depth.map((n, i) => (i === 3 ? 1 : 0) - n / LENS);
  const deep = w.map((n, i) => n * ((FAR + NEAR) / (FAR - NEAR)) - (i === 3 ? (2 * FAR * NEAR) / (FAR - NEAR) : 0));
  const rows = [across.map((n) => n / halfWidth), down.map((n) => -n / halfHeight), deep, w];
  return new Float32Array([0, 1, 2, 3].flatMap((col) => rows.map((row) => row[col])));
}
