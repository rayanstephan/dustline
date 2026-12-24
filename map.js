// The loaded map as a grid. Every collision, sight check and bot route uses this file; maps.js holds the layouts and town.js draws them.
import { MAPS, SPAWNS } from './maps.js';
export { MAPS };
export const CELL = 2, GW = 42, GD = 32;               // metres per cell, cells wide (x), cells deep (z)
export const SPAWN = SPAWNS;
export let MAP = null, SITES, BUILDINGS, ARCHES, PLATFORMS, COVER, PALMS, LOOT, POINTS, SLABS;

const H = new Float32Array(GW * GD), WALK = new Uint8Array(GW * GD);
const fill = (list, walk) => { for (const [x, z, w, d, h] of list) for (let j = z; j < z + d; j++) for (let i = x; i < x + w; i++) { H[j * GW + i] = Math.max(walk ? 0 : H[j * GW + i], h); WALK[j * GW + i] = walk; } };
export function loadMap(id) {
  const m = MAPS[id] || MAPS.town; if (m === MAP) return m; MAP = m; ({ sites: SITES, buildings: BUILDINGS, arches: ARCHES, platforms: PLATFORMS, cover: COVER, palms: PALMS } = m); POINTS = m.points.map(([x, z]) => [x * CELL, z * CELL]);
  H.fill(0); WALK.fill(1); fill(PLATFORMS, 1); fill(BUILDINGS, 0); fill(COVER, 0);
  SLABS = ARCHES.map(([x, z, w, d, lo, hi]) => ({ x0: x * CELL, x1: (x + w) * CELL, z0: z * CELL, z1: (z + d) * CELL, lo, hi })); LOOT = m.loot || spread(); return m;
}
// Maps without a hand-placed loot list get one: spots as far from each other as possible, the same every time.
function spread() {
  const kinds = ['gun rifle', 'gun smg', 'med', 'gun shotgun', 'ammo', 'gun sniper', 'armor', 'gun rifle', 'nade', 'gun smg', 'med', 'gun rifle', 'ammo', 'gun shotgun', 'armor', 'nade', 'gun sniper', 'gun smg'], open = [], out = [];
  for (let j = 3; j < GD - 3; j++) for (let i = 2; i < GW - 2; i++) if (isOpen(i, j) && findPath(centre(21), centre(29), centre(i), centre(j), 1).length) open.push([i, j]);
  let next = open[Math.floor(open.length / 2)]; const far = open.map(() => 1e9);
  while (out.length < 34 && next) { const [k, g] = kinds[out.length % kinds.length].split(' '); out.push([next[0], next[1], k, g]); let best = -1; open.forEach(([i, j], n) => { far[n] = Math.min(far[n], (i - next[0]) ** 2 + (j - next[1]) ** 2); if (best < 0 || far[n] > far[best]) best = n; }); next = open[best]; }
  return out;
}

export const centre = i => (i + .5) * CELL;
export const heightAt = (x, z) => { const i = Math.floor(x / CELL), j = Math.floor(z / CELL); return i < 0 || j < 0 || i >= GW || j >= GD ? 9 : H[j * GW + i]; };
export const cellHeight = (i, j) => i < 0 || j < 0 || i >= GW || j >= GD ? 9 : H[j * GW + i];
export const isOpen = (i, j) => i >= 0 && j >= 0 && i < GW && j < GD && WALK[j * GW + i] === 1;
export const solid = (x, y, z) => { if (y < heightAt(x, z)) return true; for (const s of SLABS) if (y > s.lo && y < s.hi && x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) return true; return false; };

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

loadMap('town');
