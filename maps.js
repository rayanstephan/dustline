// The maps. Everything is measured in 2 m cells on a grid 42 wide (x) and 32 deep (z).
const TOWN_SITES = [
  { name: 'A', x: 33, z: 3, w: 5, d: 4 },
  { name: 'B', x: 2, z: 4, w: 6, d: 5 },
];
// Solid buildings and walls: [cellX, cellZ, width, depth, height, plaster colour index]
const TOWN_BUILDINGS = [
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
const TOWN_ARCHES = [
  [9, 17, 1, 2, 3, 5.4, 0], [14, 17, 1, 2, 3, 5.4, 2], [27, 17, 1, 2, 3, 5.4, 1], [32, 17, 1, 2, 3, 5.4, 0],
  [19, 19, 4, 1, 3.3, 4.6, 0], [5, 14, 4, 1, 3, 4.4, 2], [33, 14, 4, 1, 3, 4.4, 1],
];
// Stone floors you can stand on: [cellX, cellZ, width, depth, height]
const TOWN_PLATFORMS = [[33, 1, 8, 6, .9], [34, 7, 3, 1, .45], [32, 3, 1, 3, .45]];
// Cover, one entry per cell run: [cellX, cellZ, width, depth, height, kind]
const TOWN_COVER = [
  [4, 11, 2, 1, 1.1, 'sand'], [36, 10, 2, 1, 1.1, 'sand'], [16, 9, 2, 1, 1.1, 'sand'], [24, 9, 2, 1, 1.1, 'sand'], [16, 22, 2, 1, 1.1, 'sand'], [24, 22, 2, 1, 1.1, 'sand'],
  [3, 5, 1, 1, 1.8, 'crate'], [6, 7, 1, 1, 1.8, 'crate'], [7, 7, 1, 1, 1.05, 'barrel'], [2, 8, 1, 1, 1.05, 'barrel'], [34, 3, 1, 1, 2.7, 'crate'], [37, 5, 1, 1, 2.7, 'crate'], [39, 2, 1, 1, 2.7, 'crate'],
  [20, 16, 1, 1, 1.8, 'crate'], [21, 16, 1, 1, 1.05, 'barrel'], [15, 13, 1, 1, 1.05, 'barrel'], [26, 15, 1, 1, 1.8, 'crate'], [7, 17, 1, 1, 1.8, 'crate'], [2, 18, 1, 1, 1.05, 'barrel'], [35, 17, 1, 1, 1.8, 'crate'], [39, 18, 1, 1, 1.05, 'barrel'],
  [3, 24, 2, 1, 2.5, 'stall'], [37, 24, 2, 1, 2.5, 'stall'], [12, 27, 1, 1, 1.8, 'crate'], [29, 27, 1, 1, 1.8, 'crate'], [14, 3, 1, 1, 1.05, 'barrel'], [26, 3, 1, 1, 1.8, 'crate'], [11, 25, 2, 1, 1.05, 'barrel'], [31, 26, 1, 1, 1.05, 'barrel'],
  [8, 22, 1, 1, .8, 'palm'], [33, 11, 1, 1, .8, 'palm'], [18, 10, 1, 1, .8, 'palm'], [21, 24, 1, 1, .8, 'palm'],
];
const TOWN_PALMS = [[-1.5, 6], [-2, 19], [43.5, 13], [44, 27], [14, -1.6], [33, -2], [24, 33], [6, 33.5]];   // outside the walls, in cells
// Weapon and supply spots: [cellX, cellZ, kind, gun]
const TOWN_LOOT = [
  [17, 24, 'gun', 'smg'], [24, 24, 'gun', 'shotgun'], [17, 4, 'gun', 'smg'], [24, 4, 'gun', 'shotgun'],
  [21, 17, 'gun', 'rifle'], [21, 10, 'gun', 'rifle'], [6, 22, 'gun', 'rifle'], [35, 22, 'gun', 'rifle'], [11, 10, 'gun', 'rifle'], [30, 10, 'gun', 'smg'],
  [2, 15, 'gun', 'sniper'], [39, 13, 'gun', 'sniper'], [11, 17, 'gun', 'smg'], [30, 18, 'gun', 'shotgun'],
  [8, 26, 'armor'], [33, 27, 'armor'], [15, 5, 'armor'], [27, 6, 'armor'],
  [12, 18, 'med'], [29, 17, 'med'], [4, 13, 'med'], [38, 12, 'med'], [18, 17, 'ammo'], [25, 17, 'ammo'], [5, 9, 'ammo'], [36, 8, 'ammo'],
  [16, 12, 'nade'], [25, 13, 'nade'], [10, 26, 'nade'], [31, 24, 'nade'], [9, 9, 'nade'],
];
const SPAWNS = { attack: { x: [17, 25], z: 29, yaw: 0 }, defend: { x: [17, 25], z: 2, yaw: Math.PI } };


// ---------- Saltworks: a container port in sea haze ----------
const box = (list, h) => list.map(([x, z, w, d, c, high]) => [x, z, w, d, high ? 5.2 : h, c, 'box']);
const PORT = [
  [0, 0, 14, 1, 7, 0, 'shed'], [14, 0, 14, 1, 6, 1, 'shed'], [28, 0, 14, 1, 7.5, 2, 'shed'], [0, 31, 14, 1, 6.5, 1, 'shed'], [14, 31, 14, 1, 7.5, 2, 'shed'], [28, 31, 14, 1, 6, 0, 'shed'],
  [0, 1, 1, 15, 6, 2, 'shed'], [0, 16, 1, 15, 7, 0, 'shed'], [41, 1, 1, 15, 7, 1, 'shed'], [41, 16, 1, 15, 6, 2, 'shed'],
  [15, 11, 5, 4, 6.5, 0, 'shed'], [22, 11, 5, 4, 6.5, 1, 'shed'], [15, 17, 5, 4, 6.5, 2, 'shed'], [22, 17, 5, 4, 6.5, 0, 'shed'],
  ...box([[4, 11, 3, 1, 0], [9, 10, 1, 3, 1, 1], [3, 15, 1, 3, 2], [7, 15, 3, 1, 3], [12, 18, 1, 3, 0], [4, 20, 3, 1, 1, 1], [9, 22, 1, 3, 2], [4, 25, 3, 1, 3], [35, 11, 3, 1, 2], [32, 10, 1, 3, 3, 1], [38, 15, 1, 3, 0], [32, 15, 3, 1, 1], [29, 18, 1, 3, 2], [35, 20, 3, 1, 0, 1], [32, 22, 1, 3, 3], [35, 25, 3, 1, 1], [17, 6, 3, 1, 1], [22, 6, 3, 1, 0, 1], [17, 25, 3, 1, 2, 1], [22, 25, 3, 1, 3], [12, 5, 1, 3, 2], [29, 5, 1, 3, 1]], 2.6),
];
const PORT_COVER = [
  [4, 3, 1, 1, 1.8, 'crate'], [7, 2, 1, 1, 1.8, 'crate'], [6, 4, 1, 1, 1.05, 'barrel'], [34, 5, 1, 1, 1.8, 'crate'], [37, 4, 1, 1, 1.8, 'crate'], [35, 3, 1, 1, 1.05, 'barrel'],
  [5, 8, 2, 1, 1.05, 'barrier'], [35, 8, 2, 1, 1.05, 'barrier'], [20, 8, 2, 1, 1.05, 'barrier'], [20, 23, 2, 1, 1.05, 'barrier'], [13, 15, 1, 2, 1.05, 'barrier'], [28, 15, 1, 2, 1.05, 'barrier'],
  [20, 15, 1, 1, 1.8, 'crate'], [21, 16, 1, 1, 1.05, 'barrel'], [6, 17, 1, 1, 1.8, 'crate'], [35, 17, 1, 1, 1.8, 'crate'], [2, 22, 1, 1, 1.05, 'barrel'], [39, 22, 1, 1, 1.05, 'barrel'], [12, 23, 1, 1, 1.8, 'crate'], [29, 23, 1, 1, 1.8, 'crate'], [7, 28, 1, 1, 1.8, 'crate'], [34, 28, 1, 1, 1.8, 'crate'],
];

// ---------- Red Fort: a ruined stronghold in a canyon at sunset ----------
const FORT = [
  [0, 0, 42, 1, 8, 0, 'cliff'], [0, 31, 42, 1, 8, 0, 'cliff'], [0, 1, 1, 30, 8, 0, 'cliff'], [41, 1, 1, 30, 8, 0, 'cliff'],
  [14, 9, 5, 1, 4.6, 0, 'wall'], [23, 9, 5, 1, 4.6, 0, 'wall'], [14, 21, 5, 1, 4.6, 0, 'wall'], [23, 21, 5, 1, 4.6, 0, 'wall'], [14, 10, 1, 4, 4.6, 0, 'wall'], [14, 17, 1, 4, 4.6, 0, 'wall'], [27, 10, 1, 4, 4.6, 0, 'wall'], [27, 17, 1, 4, 4.6, 0, 'wall'],
  [12, 7, 3, 3, 7.4, 1, 'wall'], [27, 7, 3, 3, 7.4, 1, 'wall'], [12, 21, 3, 3, 7.4, 1, 'wall'], [27, 21, 3, 3, 7.4, 1, 'wall'],
  [5, 11, 1, 4, 3.2, 1, 'wall'], [8, 17, 3, 1, 3.2, 0, 'wall'], [4, 22, 4, 1, 2.8, 1, 'wall'], [36, 11, 1, 4, 3.2, 1, 'wall'], [31, 17, 3, 1, 3.2, 0, 'wall'], [34, 22, 4, 1, 2.8, 1, 'wall'], [17, 5, 8, 1, 3.4, 0, 'wall'], [17, 26, 8, 1, 3.4, 0, 'wall'],
];
const FORT_COVER = [
  [4, 5, 1, 1, 1.7, 'rock'], [7, 3, 1, 1, 1.7, 'rock'], [8, 6, 1, 1, 1.1, 'barrel'], [33, 5, 1, 1, 1.7, 'rock'], [36, 3, 1, 1, 1.7, 'rock'], [34, 6, 1, 1, 1.1, 'barrel'], [2, 10, 2, 1, 1.1, 'sand'], [38, 10, 2, 1, 1.1, 'sand'], [9, 12, 1, 1, 1.7, 'rock'], [32, 12, 1, 1, 1.7, 'rock'],
  [20, 14, 2, 1, 1.9, 'sand'], [17, 11, 1, 1, 1.8, 'crate'], [24, 18, 1, 1, 1.8, 'crate'], [24, 11, 1, 1, 1.05, 'barrel'], [17, 18, 1, 1, 1.05, 'barrel'], [2, 18, 2, 1, 1.7, 'rock'], [38, 18, 2, 1, 1.7, 'rock'], [10, 25, 2, 1, 1.1, 'sand'], [30, 25, 2, 1, 1.1, 'sand'], [3, 26, 1, 1, 1.7, 'rock'], [38, 26, 1, 1, 1.7, 'rock'], [11, 14, 1, 1, 1.7, 'rock'], [30, 14, 1, 1, 1.7, 'rock'], [20, 24, 2, 1, 1.1, 'sand'], [20, 7, 2, 1, 1.1, 'sand'],
];

export const MAPS = {
  town: { name: 'Old Quarter', about: 'Sunny streets, archways and long sightlines', theme: 'town', storm: 'Sandstorm', sites: TOWN_SITES, buildings: TOWN_BUILDINGS, arches: TOWN_ARCHES, platforms: TOWN_PLATFORMS, cover: TOWN_COVER, palms: TOWN_PALMS, loot: TOWN_LOOT, points: [[20.5, 10], [6, 24], [35, 24], [21, 23], [12, 10]] },
  port: { name: 'Saltworks', about: 'Containers, tight corners and quick flanks', theme: 'port', storm: 'Sea fog', sites: [{ name: 'A', x: 33, z: 2, w: 6, d: 5 }, { name: 'B', x: 3, z: 2, w: 6, d: 4 }], buildings: PORT, arches: [], platforms: [[2, 1, 8, 5, .9], [4, 6, 3, 1, .45], [10, 2, 1, 3, .45]], cover: PORT_COVER, palms: [], points: [[21, 15.5], [6, 13], [36, 13], [21, 9], [21, 22.5]] },
  fort: { name: 'Red Fort', about: 'Fight for the courtyard at the heart of a canyon', theme: 'fort', storm: 'Dust storm', sites: [{ name: 'A', x: 32, z: 2, w: 6, d: 5 }, { name: 'B', x: 4, z: 2, w: 6, d: 5 }], buildings: FORT, arches: [[19, 9, 4, 1, 3, 4.6, 0], [19, 21, 4, 1, 3, 4.6, 0], [14, 14, 1, 3, 3, 4.6, 0], [27, 14, 1, 3, 3, 4.6, 0]], platforms: [[19, 13, 4, 4, .9], [20, 12, 2, 1, .45], [20, 17, 2, 1, .45], [18, 14, 1, 2, .45], [23, 14, 1, 2, .45]], cover: FORT_COVER, palms: [], points: [[21, 16], [7, 14], [34, 14], [19, 23], [22, 8]] },
};
export { SPAWNS };
