// The desert town as a grid. Every collision, sight check and bot route uses this file; town.js draws it.
export const CELL = 2, GW = 42, GD = 32;               // metres per cell, cells wide (x), cells deep (z)

export const SITES = [
  { name: 'A', x: 33, z: 3, w: 5, d: 4 },
  { name: 'B', x: 2, z: 4, w: 6, d: 5 },
];
// Solid buildings and walls: [cellX, cellZ, width, depth, height, plaster colour index]
export const BUILDINGS = [
  [0, 0, 10, 1, 6, 0], [10, 0, 12, 1, 5, 1], [22, 0, 9, 1, 7, 2], [31, 0, 11, 1, 5.5, 0],
  [0, 31, 13, 1, 5.5, 2], [13, 31, 16, 1, 6.5, 0], [29, 31, 13, 1, 5, 1],
  [0, 1, 1, 10, 6.5, 1], [0, 11, 1, 11, 5, 2], [0, 22, 1, 9, 7, 0], [41, 1, 1, 9, 6, 2], [41, 10, 1, 12, 7, 1], [41, 22, 1, 9, 5.5, 0],
  [9, 12, 6, 5, 7, 0], [9, 19, 6, 5, 5.5, 2], [27, 12, 6, 5, 6, 1], [27, 19, 6, 5, 7.5, 0],
  [19, 12, 4, 3, 5, 2], [10, 4, 3, 5, 5.5, 1], [28, 4, 2, 5, 5, 2],
  [17, 6, 8, 1, 3.4, 0], [16, 26, 10, 1, 3.4, 1],
  [15, 19, 4, 1, 4.6, 0], [23, 19, 4, 1, 4.6, 0],
  [1, 14, 4, 1, 4.4, 2], [5, 20, 4, 1, 3.4, 0], [37, 14, 4, 1, 4.4, 1], [33, 20, 4, 1, 3.4, 2],
];
// Archways you walk and shoot under: [cellX, cellZ, width, depth, underside, top, colour index]
export const ARCHES = [
  [9, 17, 1, 2, 3, 5.4, 0], [14, 17, 1, 2, 3, 5.4, 2], [27, 17, 1, 2, 3, 5.4, 1], [32, 17, 1, 2, 3, 5.4, 0],
  [19, 19, 4, 1, 3.3, 4.6, 0], [5, 14, 4, 1, 3, 4.4, 2], [33, 14, 4, 1, 3, 4.4, 1],
];
// Stone floors you can stand on: [cellX, cellZ, width, depth, height]
export const PLATFORMS = [[33, 1, 8, 6, .9], [34, 7, 3, 1, .45], [32, 3, 1, 3, .45]];
// Cover, one entry per cell run: [cellX, cellZ, width, depth, height, kind]
export const COVER = [
  [4, 11, 2, 1, 1.1, 'sand'], [36, 10, 2, 1, 1.1, 'sand'], [16, 9, 2, 1, 1.1, 'sand'], [24, 9, 2, 1, 1.1, 'sand'], [16, 22, 2, 1, 1.1, 'sand'], [24, 22, 2, 1, 1.1, 'sand'],
  [3, 5, 1, 1, 1.8, 'crate'], [6, 7, 1, 1, 1.8, 'crate'], [7, 7, 1, 1, 1.05, 'barrel'], [2, 8, 1, 1, 1.05, 'barrel'], [34, 3, 1, 1, 2.7, 'crate'], [37, 5, 1, 1, 2.7, 'crate'], [39, 2, 1, 1, 2.7, 'crate'],
  [20, 16, 1, 1, 1.8, 'crate'], [21, 16, 1, 1, 1.05, 'barrel'], [15, 13, 1, 1, 1.05, 'barrel'], [26, 15, 1, 1, 1.8, 'crate'], [7, 17, 1, 1, 1.8, 'crate'], [2, 18, 1, 1, 1.05, 'barrel'], [35, 17, 1, 1, 1.8, 'crate'], [39, 18, 1, 1, 1.05, 'barrel'],
  [3, 24, 2, 1, 2.5, 'stall'], [37, 24, 2, 1, 2.5, 'stall'], [12, 27, 1, 1, 1.8, 'crate'], [29, 27, 1, 1, 1.8, 'crate'], [14, 3, 1, 1, 1.05, 'barrel'], [26, 3, 1, 1, 1.8, 'crate'], [11, 25, 2, 1, 1.05, 'barrel'], [31, 26, 1, 1, 1.05, 'barrel'],
  [8, 22, 1, 1, .8, 'palm'], [33, 11, 1, 1, .8, 'palm'], [18, 10, 1, 1, .8, 'palm'], [21, 24, 1, 1, .8, 'palm'],
];
export const PALMS = [[-1.5, 6], [-2, 19], [43.5, 13], [44, 27], [14, -1.6], [33, -2], [24, 33], [6, 33.5]];   // outside the walls, in cells
// Weapon and supply spots: [cellX, cellZ, kind, gun]
export const LOOT = [
  [17, 24, 'gun', 'smg'], [24, 24, 'gun', 'shotgun'], [17, 4, 'gun', 'smg'], [24, 4, 'gun', 'shotgun'],
  [21, 17, 'gun', 'rifle'], [21, 10, 'gun', 'rifle'], [6, 22, 'gun', 'rifle'], [35, 22, 'gun', 'rifle'], [11, 10, 'gun', 'rifle'], [30, 10, 'gun', 'smg'],
  [2, 15, 'gun', 'sniper'], [39, 13, 'gun', 'sniper'], [11, 17, 'gun', 'smg'], [30, 18, 'gun', 'shotgun'],
  [8, 26, 'armor'], [33, 27, 'armor'], [15, 5, 'armor'], [27, 6, 'armor'],
  [12, 18, 'med'], [29, 17, 'med'], [4, 13, 'med'], [38, 12, 'med'], [18, 17, 'ammo'], [25, 17, 'ammo'], [5, 9, 'ammo'], [36, 8, 'ammo'],
  [16, 12, 'nade'], [25, 13, 'nade'], [10, 26, 'nade'], [31, 24, 'nade'], [9, 9, 'nade'],
];
export const SPAWN = { attack: { x: [17, 25], z: 29, yaw: 0 }, defend: { x: [17, 25], z: 2, yaw: Math.PI } };

const H = new Float32Array(GW * GD), WALK = new Uint8Array(GW * GD).fill(1);
const fill = (list, walk) => { for (const [x, z, w, d, h] of list) for (let j = z; j < z + d; j++) for (let i = x; i < x + w; i++) { H[j * GW + i] = h; WALK[j * GW + i] = walk; } };
fill(PLATFORMS, 1); fill(BUILDINGS, 0); fill(COVER, 0);
export const SLABS = ARCHES.map(([x, z, w, d, lo, hi]) => ({ x0: x * CELL, x1: (x + w) * CELL, z0: z * CELL, z1: (z + d) * CELL, lo, hi }));

export const centre = i => (i + .5) * CELL;
export const heightAt = (x, z) => { const i = Math.floor(x / CELL), j = Math.floor(z / CELL); return i < 0 || j < 0 || i >= GW || j >= GD ? 9 : H[j * GW + i]; };
export const cellHeight = (i, j) => i < 0 || j < 0 || i >= GW || j >= GD ? 9 : H[j * GW + i];
export const isOpen = (i, j) => i >= 0 && j >= 0 && i < GW && j < GD && WALK[j * GW + i] === 1;
const solid = (x, y, z) => { if (y < heightAt(x, z)) return true; for (const s of SLABS) if (y > s.lo && y < s.hi && x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) return true; return false; };

// First thing a ray meets. Returns { d, x, y, z, nx, ny, nz } or null.
export function trace(ox, oy, oz, dx, dy, dz, max) {
  const step = .2; let d = 0;
  while (d < max) {
    const n = Math.min(d + step, max);
    if (solid(ox + dx * n, oy + dy * n, oz + dz * n)) {
      let a = d, b = n; for (let k = 0; k < 7; k++) { const m = (a + b) / 2; solid(ox + dx * m, oy + dy * m, oz + dz * m) ? b = m : a = m; }
      const x = ox + dx * a, y = oy + dy * a, z = oz + dz * a, e = .02;
      let nx = 0, ny = 0, nz = 0;
      if (solid(x + Math.sign(dx) * e, y, z)) nx = -Math.sign(dx); else if (solid(x, y, z + Math.sign(dz) * e)) nz = -Math.sign(dz); else ny = -Math.sign(dy) || 1;
      return { d: a, x, y, z, nx, ny, nz };
    }
    d = n; if (d >= max) break;
  }
  return null;
}
export function canSee(ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, n = Math.ceil(Math.hypot(dx, dy, dz) / .35);
  for (let k = 1; k < n; k++) { const t = k / n; if (solid(ax + dx * t, ay + dy * t, az + dz * t)) return false; }
  return true;
}
export function nearestOpen(x, z) {
  const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL); if (isOpen(ci, cj)) return [ci, cj];
  let best = null, bd = 1e9;
  for (let j = 0; j < GD; j++) for (let i = 0; i < GW; i++) if (isOpen(i, j)) { const d = (centre(i) - x) ** 2 + (centre(j) - z) ** 2; if (d < bd) { bd = d; best = [i, j]; } }
  return best;
}
// Shortest walk between two points. `taste` makes each bot favour slightly different streets.
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const linked = (i, j, a, b) => isOpen(a, b) && Math.abs(cellHeight(i, j) - cellHeight(a, b)) <= .5;
export function findPath(x0, z0, x1, z1, taste) {
  const [si, sj] = nearestOpen(x0, z0), [ti, tj] = nearestOpen(x1, z1), start = sj * GW + si, goal = tj * GW + ti;
  const cost = new Float32Array(GW * GD).fill(1e9), from = new Int32Array(GW * GD).fill(-1), shut = new Uint8Array(GW * GD), open = [start]; cost[start] = 0;
  const guess = c => Math.hypot(c % GW - ti, Math.floor(c / GW) - tj);
  while (open.length) {
    let b = 0; for (let k = 1; k < open.length; k++) if (cost[open[k]] + guess(open[k]) < cost[open[b]] + guess(open[b])) b = k;
    const c = open[b]; open[b] = open[open.length - 1]; open.pop(); if (c === goal) break; if (shut[c]) continue; shut[c] = 1;
    const i = c % GW, j = Math.floor(c / GW);
    for (const [dx, dz] of DIRS) {
      const a = i + dx, e = j + dz;
      if (!linked(i, j, a, e) || (dx && dz && !(linked(i, j, a, j) && linked(i, j, i, e) && linked(a, j, a, e) && linked(i, e, a, e)))) continue;
      const n = e * GW + a, r = Math.sin(taste * 91.7 + (a >> 2) * 12.9 + (e >> 2) * 78.2) * .5 + .5, v = cost[c] + (dx && dz ? 1.414 : 1) * (1 + r * 1.5);
      if (v < cost[n]) { cost[n] = v; from[n] = c; open.push(n); }
    }
  }
  if (goal !== start && from[goal] === -1) return [];
  const path = []; for (let c = goal; c !== -1 && c !== start; c = from[c]) path.push([centre(c % GW), centre(Math.floor(c / GW))]);
  return path.reverse();
}
