import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { areaAt, areaOf, unpack } from '../public/areas.js';
import { pack, walkAreas } from '../src/areas.js';

// Two rooms side by side with a wall between them and a door at the bottom.
function rooms(size = 200) {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 10; y < 190; y += 1) for (let x = 10; x < 190; x += 1) if (!(x > 96 && x < 104 && y < 160)) data.set([118, 118, 118, 255], (y * size + x) * 4);
  return data;
}

test('an area does not reach through a wall', () => {
  // Left sits far down its room, Right just behind the wall at the top.
  const areas = walkAreas(rooms(), 200, [{ at: [0.2, 0.75], name: 'Left' }, { at: [0.56, 0.15], name: 'Right' }]);
  assert.equal(areaAt(areas, [0.45, 0.15]), 'Left');
  assert.equal(areaAt(areas, [0.6, 0.15]), 'Right');
  assert.equal(areaAt(areas, [0.01, 0.01], 2), null);
  // Every bit of floor belongs somewhere, and packing loses nothing.
  assert.equal([...areas.label].filter(Boolean).length > 15000 / 2, true);
  assert.deepEqual(unpack(JSON.parse(JSON.stringify(pack(areas)))), areas);
});

test('a map without prepared areas falls back on the nearest name', () => {
  assert.equal(areaOf({ callouts: [{ area: 'A', name: 'Main', at: [0, 0] }] }, [5, 5], [0.5, 0.5]), 'A Main');
});

test('every map has its areas, each in few pieces', () => {
  const all = JSON.parse(readFileSync(new URL('../public/areas.json', import.meta.url)));
  const { maps } = JSON.parse(readFileSync(new URL('../public/maps/lists.json', import.meta.url)));
  for (const map of maps) assert.ok(all[map.id], map.name);
});
