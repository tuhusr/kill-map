import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readRelief } from '../public/relief.js';
import { readPng } from '../tools/png.mjs';

const METRE = 0.0072;
const inMetres = (height, metre) => height / metre / 1.25;

// Pairs of neighbouring pixels on a raised area whose heights differ by more than 0.3 m, as a share.
function torn({ platform, raised, size }, metre) {
  let [pairs, jumps] = [0, 0];
  for (let i = 0; i < size * size - size; i += 1) {
    if (!platform[i]) continue;
    for (const j of [i + 1, i + size]) {
      if (!platform[j]) continue;
      pairs += 1;
      if (Math.abs(inMetres(raised[i] - raised[j], metre)) > 0.3) jumps += 1;
    }
  }
  return pairs ? jumps / pairs : 0;
}

function drawing(size, shade) {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) { const g = shade(x, y); data.set([g, g, g, 255], (y * size + x) * 4); }
  return data;
}

test('a pale outline is ink, not a wall: a flat rock has a flat top', () => {
  // The shades of the rock on Lotus: floor 118, soft edge 126, line 171, soft edge 144, rock 133.
  const relief = readRelief(drawing(200, (x, y) => {
    const d = Math.hypot(x - 100, y - 100);
    return d > 72 ? 118 : d > 71 ? 126 : d > 70 ? 171 : d > 69 ? 144 : 133;
  }), 200, METRE);
  const middle = relief.ground[100 * 200 + 100];
  assert.ok(middle > 0, 'the rock is raised');
  assert.ok(Math.max(...relief.ground) <= middle * 1.01, `its rim is ${inMetres(Math.max(...relief.ground), METRE).toFixed(1)} m, its top ${inMetres(middle, METRE).toFixed(1)} m`);
});

test('a circle with a glow painted on the floor is not an object', () => {
  // The B site circle on Lotus.
  const relief = readRelief(drawing(200, (x, y) => {
    const d = Math.abs(Math.hypot(x - 100, y - 100) - 40);
    return d < 1 ? 155 : d < 2 ? 135 : 118 + Math.max(0, 7 - d * 0.4);
  }), 200, METRE);
  assert.equal(relief.shapes.length, 0);
  assert.equal(Math.max(...relief.ground), 0);
});

test('a ramp drawn in bands becomes a slope, and its edge has no lip', () => {
  const relief = readRelief(drawing(200, (x, y) => {
    if (y < 60 || y > 140 || x < 40 || x > 160) return 118;
    // The last pixel is blended with the floor beside it.
    if (y === 60 || y === 140) return 126;
    return Math.min(138, 118 + 4 * Math.floor((x - 40) / 5));
  }), 200, METRE);
  assert.ok(torn(relief, METRE) === 0);
  const at = (x, y) => relief.raised[y * 200 + x];
  assert.ok(at(62, 100) < at(75, 100), 'it climbs');
  assert.ok(Math.abs(inMetres(at(130, 62) - at(130, 100), METRE)) < 0.1, 'the edge is level with the middle');
});

test('a thin dark line across a raised area does not cut it in two', () => {
  const relief = readRelief(drawing(200, (x, y) => (x < 40 || x > 160 || y < 60 || y > 140 ? 118 : y > 98 && y < 102 ? 100 : 138)), 200, METRE);
  const at = (x, y) => relief.raised[y * 200 + x];
  for (const y of [98, 99, 100, 101, 102]) assert.ok(Math.abs(inMetres(at(100, y) - at(100, 80), METRE)) < 0.1, `a slit at ${y}`);
  assert.equal(at(100, 150), 0);
});

const { maps } = JSON.parse(readFileSync(new URL('../public/maps/lists.json', import.meta.url)));
for (const map of maps) {
  test(`no torn surfaces on ${map.name}`, () => {
    const { data, width } = readPng(readFileSync(new URL(`../public/maps/${map.id}.png`, import.meta.url)));
    const metre = Math.abs(map.transform[0]) * 100;
    const share = torn(readRelief(data, width, metre), metre);
    assert.ok(share < 0.005, `${(share * 100).toFixed(1)}% of raised surface is torn`);
  });
}
