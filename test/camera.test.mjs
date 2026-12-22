import test from 'node:test';
import assert from 'node:assert/strict';
import { eye, hold, isHidden, LENS, makeCamera, matrix, project, unproject } from '../public/camera.js';
import { outlines, simplify, triangles, readRelief, buildSolid, buildMask } from '../public/relief.js';

const cams = [makeCamera(), makeCamera({ zoom: 3, x: 0.4, y: 0.7 }), makeCamera({ zoom: 2, turn: 0.8, tilt: 0.9, x: 0.6 })];
const close = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);

test('screen and map positions lead back to each other, flat and tilted', () => {
  for (const cam of cams) {
    const [sx, sy] = project(cam, 800, 0.55, 0.62, 0.03);
    const [u, v] = unproject(cam, 800, sx, sy, 0.03);
    close(u, 0.55); close(v, 0.62);
  }
});

test('the graphics card puts a position exactly where the marks go', () => {
  for (const cam of cams) {
    const m = matrix(cam, 0.8, 0.5);
    const point = [0.55, 0.62, 0.03, 1];
    const [x, y, , w] = [0, 1, 2, 3].map((row) => point.reduce((sum, n, col) => sum + n * m[col * 4 + row], 0));
    const [sx, sy] = project(cam, 1, 0.55, 0.62, 0.03);
    close(x / w * 0.8, sx, 1e-5); close(-y / w * 0.5, sy, 1e-5);
  }
});

test('a figure is hidden behind a box, and seen beside it, above it or from the other side', () => {
  for (const cam of cams) close(project(cam, 800, ...eye(cam))[2], LENS);
  // The eye is towards larger v; the box lies between v 0.5 and 0.55.
  const cam = makeCamera({ tilt: 0.9 });
  const box = (u, v) => (u > 0.4 && u < 0.6 && v > 0.5 && v < 0.55 ? 0.05 : 0);
  const hidden = (view, ...place) => isHidden(view, place, box, 0.05, 1 / 1024);
  assert.equal(hidden(cam, 0.5, 0.49, 0.01), true);
  assert.equal(hidden(cam, 0.5, 0.49, 0.06), false);
  assert.equal(hidden(cam, 0.7, 0.49, 0.01), false);
  assert.equal(hidden(cam, 0.5, 0.56, 0.01), false);
  assert.equal(hidden({ ...cam, turn: Math.PI }, 0.5, 0.49, 0.01), false);
  assert.equal(hidden({ ...cam, tilt: 0 }, 0.5, 0.49, 0.01), false);
});

test('zooming keeps the held position under the pointer', () => {
  const cam = makeCamera({ turn: 0.4, tilt: 0.7 });
  const place = unproject(cam, 800, 120, -60, 0.03);
  cam.zoom = 2.5;
  hold(cam, 800, place, 120, -60, 0.03);
  const [sx, sy] = project(cam, 800, ...place, 0.03);
  close(sx, 120, 0.01); close(sy, -60, 0.01);
});

const area = (loop) => Math.abs(loop.reduce((sum, [x, y], i) => { const [nx, ny] = loop[(i + 1) % loop.length]; return sum + x * ny - nx * y; }, 0) / 2);

test('outlines are closed, with holes, and straight sides need few corners', () => {
  const n = 40;
  const value = new Uint8Array(n * n);
  for (let y = 5; y < 35; y += 1) for (let x = 5; x < 30; x += 1) if (!(x > 12 && x < 20 && y > 12 && y < 20)) value[y * n + x] = 255;
  const loops = outlines(value, n, n);
  assert.equal(loops.length, 2);
  const outer = simplify(loops.sort((a, b) => area(b) - area(a))[0], 1);
  assert.ok(outer.length <= 8 && Math.abs(area(outer) - 750) < 30, `${outer.length} corners, ${area(outer)}`);
});

test('triangles cover a shape with a notch exactly', () => {
  const shape = [[0, 0], [10, 0], [10, 10], [6, 10], [6, 4], [4, 4], [4, 10], [0, 10]];
  const pieces = triangles(shape);
  assert.equal(pieces.length, 6);
  assert.ok(Math.abs(pieces.reduce((sum, t) => sum + area(t), 0) - area(shape)) < 1e-9);
});

// A small minimap: floor, an outlined crate, and a ramp up to a raised area.
function picture(size = 128) {
  const data = new Uint8ClampedArray(size * size * 4);
  const paint = (x0, y0, x1, y1, grey) => { for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) data.set([grey(x), grey(x), grey(x), 255], (y * size + x) * 4); };
  paint(10, 10, 118, 118, () => 118);
  paint(20, 20, 34, 34, () => 230);
  paint(21, 21, 33, 33, () => 131);
  paint(60, 60, 110, 90, (x) => Math.min(144, 118 + (x - 60)));
  return data;
}

test('finds a crate as an object and a raised area with its ramp', () => {
  const size = 128;
  const relief = readRelief(picture(size), size, 0.06);
  assert.equal(relief.shapes.length, 1);
  assert.ok(relief.shapes[0].outline.length <= 8);
  assert.ok(relief.ground[27 * size + 27] > 0, 'the crate has a height');
  assert.equal(relief.ground[100 * size + 20], 0);
  const at = (x) => relief.ground[75 * size + x];
  assert.ok(at(70) > 0 && at(70) < at(78) && at(78) < at(100), 'the ramp climbs');
  const solid = buildSolid(relief);
  for (const part of ['sides', 'tops', 'slopes']) assert.ok(solid[part].length > 0 && solid[part].length % 18 === 0 && solid[part].every(Number.isFinite), part);
  assert.equal(buildMask(relief).length, size * size * 4);
});
