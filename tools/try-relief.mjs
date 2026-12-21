// What the relief reader finds in each map. Run after changing its rules.
import { readFileSync } from 'node:fs';
import { buildMask, buildSolid, readRelief } from '../public/relief.js';
import { readPng } from './png.mjs';

const { maps } = JSON.parse(readFileSync(new URL('../public/maps/lists.json', import.meta.url)));
for (const map of maps) {
  const { data, width } = readPng(readFileSync(new URL(`../public/maps/${map.id}.png`, import.meta.url)));
  const start = performance.now();
  const relief = readRelief(data, width, Math.abs(map.transform[0]) * 100);
  const solid = buildSolid(relief);
  buildMask(relief);
  const raised = relief.platform.reduce((n, p) => n + p, 0) / relief.floor.filter((a) => a > 128).length;
  console.log(map.name.padEnd(9), `${relief.shapes.length} objects, ${Math.round(raised * 100)}% raised, corners ${relief.shapes.map((s) => s.outline.length).sort((a, b) => b - a).slice(0, 4)}, ${Math.round((solid.sides.length + solid.tops.length + solid.slopes.length) / 18000)}k triangles, ${Math.round(performance.now() - start)} ms`);
}
