// Works out the named areas of every saved map. Runs after tools/fetch-maps.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import { calloutLabel, nearestCallout, toMap } from '../public/geometry.js';
import { pack, walkAreas } from '../src/areas.js';
import { readPng } from './png.mjs';

const dir = new URL('../public/maps/', import.meta.url);
const { maps } = JSON.parse(readFileSync(new URL('lists.json', dir)));
const out = {};
for (const map of maps) {
  const { data, width } = readPng(readFileSync(new URL(`${map.id}.png`, dir)));
  const areas = walkAreas(data, width, map.callouts.map((c) => ({ at: toMap(c.at, map.transform), name: calloutLabel(c) })));
  out[map.id] = pack(areas);
  const [xMul, xAdd, yMul, yAdd] = map.transform;
  let [floor, moved] = [0, 0];
  for (let i = 0; i < areas.label.length; i += 7) {
    if (!areas.label[i]) continue;
    floor += 1;
    const [u, v] = [(i % areas.size + 0.5) / areas.size, (Math.floor(i / areas.size) + 0.5) / areas.size];
    if (nearestCallout([(v - yAdd) / yMul, (u - xAdd) / xMul], map.callouts) !== areas.names[areas.label[i] - 1]) moved += 1;
  }
  console.log(map.name.padEnd(9), `${new Set(areas.label).size - 1} of ${areas.names.length} areas, ${Math.round(moved / floor * 100)}% of the floor named differently than by straight line, ${Math.round(out[map.id].runs.length / 1024)} KB`);
}
writeFileSync(new URL('../areas.json', dir), JSON.stringify(out));
