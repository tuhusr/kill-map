// Works out a map's geometry away from the page, so that nothing on screen waits for it.
import { buildMask, buildSolid, readRelief } from './relief.js';

onmessage = ({ data: { id, pixels, size, metre } }) => {
  const relief = readRelief(new Uint8ClampedArray(pixels), size, metre);
  const { sides, tops, slopes } = buildSolid(relief);
  const mask = buildMask(relief);
  const { ground, wallHeight } = relief;
  const tallest = ground.reduce((a, b) => Math.max(a, b), wallHeight);
  postMessage({ id, size, sides, tops, slopes, mask, ground, wallHeight, tallest },
    [sides.buffer, tops.buffer, slopes.buffer, mask.buffer, ground.buffer]);
};
