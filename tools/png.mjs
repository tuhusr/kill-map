import { inflateSync } from 'node:zlib';

// Reads an 8-bit RGBA PNG, which is what every minimap is.
export function readPng(png) {
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20), parts = [];
  for (let at = 8; at < png.length;) { const n = png.readUInt32BE(at); if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + n)); at += n + 12; }
  const d = inflateSync(Buffer.concat(parts)), s = w * 4, out = new Uint8Array(s * h); let up = new Uint8Array(s);
  for (let y = 0; y < h; y++) { const f = d[y * (s + 1)], row = d.subarray(y * (s + 1) + 1, y * (s + 1) + 1 + s);
    for (let i = 0; i < s; i++) { const a = i > 3 ? row[i - 4] : 0, b = up[i], c = i > 3 ? up[i - 4] : 0; let g = 0; if (f === 1) g = a; else if (f === 2) g = b; else if (f === 3) g = (a + b) >> 1; else if (f === 4) { const p = a + b - c, x = Math.abs(p - a), y2 = Math.abs(p - b), z = Math.abs(p - c); g = x <= y2 && x <= z ? a : y2 <= z ? b : c; } row[i] += g; }
    out.set(row, y * s); up = row; }
  return { width: w, height: h, data: out };
}
