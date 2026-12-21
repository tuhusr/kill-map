// Which named area each part of a map's floor belongs to: the one that is nearest on foot. Straight-line
// distance would reach through walls into the next room.
const SOLID_WHITE = 236;

// data: a minimap's pixels, size by size. callouts: [{ at: [u, v], name }]. Returns, for a grid half that size,
// 0 where there is no floor and otherwise the position of the name in names, plus 1.
export function walkAreas(data, size, callouts) {
  const n = size / 2;
  const floor = new Uint8Array(n * n);
  const wall = new Uint8Array(n * n);
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      let [solid, white] = [0, 0];
      for (const i of [(y * 2 * size + x * 2) * 4, (y * 2 * size + x * 2 + 1) * 4, ((y * 2 + 1) * size + x * 2) * 4, ((y * 2 + 1) * size + x * 2 + 1) * 4]) {
        if (data[i + 3] > 128) solid += 1;
        if (data[i + 3] > 128 && data[i + 1] >= SOLID_WHITE && data[i + 2] >= SOLID_WHITE) white += 1;
      }
      floor[y * n + x] = solid >= 2 ? 1 : 0;
      wall[y * n + x] = white >= 2 ? 1 : 0;
    }
  }

  const names = [...new Set(callouts.map((c) => c.name))];
  const label = new Uint8Array(n * n);
  const far = new Float32Array(n * n).fill(Infinity);
  // Cells waiting to be walked from, by whole steps of distance.
  const waiting = [];
  const put = (i, distance, name) => {
    if (distance >= far[i]) return;
    far[i] = distance;
    label[i] = name;
    (waiting[Math.floor(distance)] ??= []).push(i);
  };
  const walk = (open) => {
    for (let d = 0; d < waiting.length; d += 1) {
      for (let k = 0; k < (waiting[d]?.length ?? 0); k += 1) {
        const i = waiting[d][k];
        if (Math.floor(far[i]) !== d) continue;
        const x = i % n;
        for (const [dx, dy, step] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]]) {
          const j = i + dx + dy * n;
          if (x + dx < 0 || x + dx >= n || j < 0 || j >= n * n || !open(j)) continue;
          // No slipping diagonally between two corners.
          if (dx && dy && !(open(i + dx) && open(i + dy * n))) continue;
          put(j, far[i] + step, label[i]);
        }
      }
      waiting[d] = undefined;
    }
    waiting.length = 0;
  };

  for (const { at: [u, v], name } of callouts) {
    const [cx, cy] = [Math.round(u * n), Math.round(v * n)];
    let best = -1;
    let reach = 30;
    for (let y = Math.max(0, cy - 30); y < Math.min(n, cy + 30); y += 1) {
      for (let x = Math.max(0, cx - 30); x < Math.min(n, cx + 30); x += 1) {
        const i = y * n + x;
        const d = Math.hypot(x - cx, y - cy);
        if (floor[i] && !wall[i] && d < reach) { best = i; reach = d; }
      }
    }
    if (best >= 0) put(best, reach, names.indexOf(name) + 1);
  }
  walk((i) => floor[i] && !wall[i]);
  // The walls themselves, and rooms drawn without a door, go to whatever is beside them.
  for (let i = 0; i < n * n; i += 1) if (label[i]) (waiting[0] ??= []).push(i);
  far.forEach((_, i) => { if (label[i]) far[i] = 0; });
  walk((i) => floor[i]);
  return { size: n, names, label };
}

// Run lengths, written as "name position,length" in base 36.
export function pack({ size, names, label }) {
  const runs = [];
  for (let i = 0; i < label.length;) {
    let end = i;
    while (end < label.length && label[end] === label[i]) end += 1;
    runs.push(`${label[i].toString(36)}.${(end - i).toString(36)}`);
    i = end;
  }
  return { size, names, runs: runs.join(' ') };
}
