// Builds the desert town that map.js describes: textures, buildings, props, light and sky.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Sky } from 'three/addons/objects/Sky.js';
import * as M from './map.js';

let seed = 7; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647, rr = (a, b) => a + rand() * (b - a);

// ---------- textures made in code: a height field gives both the colour and the bumps ----------
const lattice = Array.from({ length: 4096 }, rand);
function noise(x, y, p) { const xi = Math.floor(x), yi = Math.floor(y), a = x - xi, b = y - yi, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b), g = (i, j) => lattice[(((i % p + p) % p) * 57 + ((j % p + p) % p) * 131) & 4095]; return (g(xi, yi) * (1 - u) + g(xi + 1, yi) * u) * (1 - v) + (g(xi, yi + 1) * (1 - u) + g(xi + 1, yi + 1) * u) * v; }
const fbm = (x, y, p, o = 4) => { let s = 0, a = .5, t = 0; for (let k = 0; k < o; k++) { s += noise(x * p, y * p, p) * a; t += a; a *= .5; p *= 2; } return s / t; };
function surface(size, fn, bump) {
  const hs = new Float32Array(size * size), mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; }, c = mk(), n = mk(), cg = c.getContext('2d'), ng = n.getContext('2d'), ci = cg.createImageData(size, size), ni = ng.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const [h, r, g, b] = fn(x / size, y / size), k = y * size + x; hs[k] = h; ci.data[k * 4] = r; ci.data[k * 4 + 1] = g; ci.data[k * 4 + 2] = b; ci.data[k * 4 + 3] = 255; }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const at = (a, b) => hs[((b + size) % size) * size + (a + size) % size], dx = (at(x - 1, y) - at(x + 1, y)) * bump, dy = (at(x, y - 1) - at(x, y + 1)) * bump, l = Math.hypot(dx, dy, 1), k = (y * size + x) * 4; ni.data[k] = (dx / l * .5 + .5) * 255; ni.data[k + 1] = (-dy / l * .5 + .5) * 255; ni.data[k + 2] = (1 / l * .5 + .5) * 255; ni.data[k + 3] = 255; }
  cg.putImageData(ci, 0, 0); ng.putImageData(ni, 0, 0);
  const wrap = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { map: wrap(c, true), normalMap: wrap(n) };
}
const mix = (a, b, t) => a + (b - a) * t, step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function blocks(u, v, cols, rows, gap) { const r = Math.floor(v * rows), uu = u * cols + (r % 2) * .5, c = Math.floor(uu), fx = uu - c, fy = v * rows - r, e = Math.min(fx, 1 - fx) / cols * rows, f = Math.min(fy, 1 - fy); return { edge: step(gap * .4, gap, Math.min(e, f)), tone: lattice[((c % cols) * 71 + r * 193) & 4095] }; }

function makeMaterials(size) {
  const std = (t, extra) => new THREE.MeshStandardMaterial({ ...t, vertexColors: true, roughness: .95, metalness: 0, ...extra });
  const plaster = surface(size, (u, v) => { const a = fbm(u, v, 3, 5), f = fbm(u + .3, v + .7, 28, 3), trowel = fbm(u * 1, v * .5 + .2, 12, 3), crack = (1 - step(0, .004, Math.abs(fbm(u + .1, v + .4, 4, 4) - .5))) * step(.5, .6, fbm(u + .6, v + .2, 3, 2)), l = .74 + a * .24 + f * .09 + trowel * .06 - crack * .14; return [.6 + f * .2 + trowel * .3 - crack * .08, 255 * l, 251 * l, 243 * l]; }, 3);
  const brick = surface(size / 2, (u, v) => { const b = blocks(u, v, 5, 10, .13), f = fbm(u, v, 16, 3), l = (.52 + b.tone * .26 + f * .2) * mix(.68, 1, b.edge); return [b.edge * .5 + f * .2, 236 * l, 184 * l, 138 * l]; }, 4);
  { const g = brick.map.image.getContext('2d'), n = brick.map.image.width, d = g.getImageData(0, 0, n, n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const dx = x / n - .5, dy = y / n - .5, e = .47 - Math.hypot(dx, dy) - fbm(x / n + .3, y / n, 5, 4) * .3 + .08, k = (y * n + x) * 4; d.data[k + 3] = e > 0 ? 255 : 0; if (e < .03) for (let c = 0; c < 3; c++) d.data[k + c] *= .72; } g.putImageData(d, 0, 0); }
  const sand = surface(size, (u, v) => { const a = fbm(u, v, 5, 5), f = fbm(u + .4, v, 48, 2), peb = step(.76, .82, noise(u * 64, v * 64, 64)), l = .76 + a * .24 + f * .12 - peb * .06; return [a * .5 + f * .35 + peb * .2, 222 * l, 184 * l, 136 * l]; }, 3);
  const stone = surface(size, (u, v) => { const b = blocks(u + fbm(u, v, 6, 2) * .012, v + fbm(v, u, 6, 2) * .012, 5, 8, .05), f = fbm(u, v, 20, 4), l = (.7 + b.tone * .18 + f * .22) * mix(.68, 1, b.edge); return [b.edge * .8 + f * .3, 226 * l, 196 * l, 154 * l]; }, 5);
  const wood = surface(size, (u, v) => { const p = Math.floor(v * 6), fy = v * 6 - p, e = step(.01, .05, Math.min(fy, 1 - fy)), g = fbm(u * .25 + p * .37, v * 3, 24, 3), l = (.5 + lattice[p * 31 & 4095] * .22 + g * .42) * mix(.35, 1, e); return [e * .7 + g * .4, 206 * l, 170 * l, 126 * l]; }, 4);
  const cloth = surface(size / 2, (u, v) => { const w = Math.sin(u * 6.283 * 60) * Math.sin(v * 6.283 * 60) * .5 + .5, f = fbm(u, v, 6, 4), l = .72 + f * .3 + w * .08; return [w * .3 + f, 255 * l, 250 * l, 240 * l]; }, 2);
  const metal = surface(size / 2, (u, v) => { const f = fbm(u, v, 5, 5), r = step(.52, .66, f), s = noise(u * 90, v * 6, 90); return [f * .4 + r * .3, mix(230, 132, r) - s * 20, mix(230, 82, r) - s * 20, mix(230, 50, r) - s * 20]; }, 3);
  return {
    plaster: std(plaster), brick: std(brick, { alphaTest: .5, polygonOffset: true, polygonOffsetFactor: -1 }), sand: std(sand), stone: std(stone), wood: std(wood), cloth: std(cloth, { side: THREE.DoubleSide }), metal: std(metal, { metalness: .35, roughness: .6 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1b1713, roughness: .35, vertexColors: true }), leaf: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, envMapIntensity: .45, side: THREE.DoubleSide, vertexColors: true }),
  };
}

// ---------- geometry is gathered per material, then merged into a handful of draw calls ----------
const bins = {}, V = (x, y, z) => new THREE.Vector3(x, y, z), tmp = new THREE.Object3D();
const PLASTER = ['#ecd2a4', '#dfb98a', '#e8dcc2'];
function add(mat, geo, x, y, z, color = '#ffffff', ry = 0, rx = 0, rz = 0, s = null) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone(); tmp.position.set(x, y, z); tmp.rotation.set(rx, ry, rz, 'YXZ'); tmp.scale.set(...(s || [1, 1, 1])); tmp.updateMatrix(); g.applyMatrix4(tmp.matrix);
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k); g.morphAttributes = {}; g.clearGroups(); (bins[mat] ||= []).push(g);
}
function box(w, h, d, tile = 4, turn = false) {              // texture coordinates in metres
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, n = g.attributes.normal, ou = rand(), ov = turn ? rand() : 0;
  for (let i = 0; i < uv.count; i++) { const nx = Math.abs(n.getX(i)) > .5, ny = Math.abs(n.getY(i)) > .5; let a = uv.getX(i) * (nx ? d : w) / tile, b = uv.getY(i) * (ny ? d : h) / tile; uv.setXY(i, (turn ? b : a) + ou, (turn ? a : b) + ov); } return g;
}
const openAt = (x, z) => M.isOpen(Math.floor(x / 2), Math.floor(z / 2));

function facade(cx, cz, w, d, h, tint) {
  const faces = [[0, 1, w, cx, cz + d / 2], [0, -1, w, cx, cz - d / 2], [1, 0, d, cx + w / 2, cz], [-1, 0, d, cx - w / 2, cz]];
  for (const [nx, nz, len, fx, fz] of faces) {
    const ry = Math.atan2(nx, nz), at = t => [fx + nz * t, fz - nx * t], n = Math.floor(len / 4);
    for (let k = 0; k < n; k++) {
      const t = -len / 2 + (k + .5) * len / n, [x, z] = at(t); if (!openAt(x + nx, z + nz)) continue;
      const put = (m, g, off, y, out, c, rx = 0) => add(m, g, x + nz * off + nx * out, y, z - nx * off + nz * out, c, ry, rx);
      const paint = ['#4f8f93', '#8a5a36', '#5d7f5a', '#a4603c'][Math.floor(rand() * 4)];
      if (h >= 5) {                                           // upper window with shutters
        const y = h - 1.75; put('dark', box(.9, 1.2, .06), 0, y, .01); put('stone', box(1.2, .13, .26), 0, y - .68, .1); put('wood', box(1.16, .15, .16, 2), 0, y + .68, .06, '#c9a77a');
        for (const s of [-1, 1]) { put('wood', box(.46, 1.2, .05, 1.4, true), s * .7, y, .05, paint); put('wood', box(.05, 1.2, .08, 1), s * .23, y, .03, '#b08a5c'); } put('wood', box(.9, .05, .08, 1), 0, y, .03, '#b08a5c');
        if (rand() < .3) put('cloth', box(1.9, .03, 1.1, 2), 0, y + 1.0, .5, ['#b5523a', '#d9c49a', '#4d7a86'][Math.floor(rand() * 3)], .42);
      }
      const r = rand();
      if (r < .4) { const c = ['#4f8f93', '#7b4c2a', '#6b7f52'][Math.floor(rand() * 3)]; put('stone', box(1.6, 2.5, .14, 2), 0, 1.25, .03, '#e2cba0'); put('wood', box(1.16, 2.2, .1, 1.6, true), 0, 1.1, .09, c); put('wood', box(.05, 2.2, .04, 1), 0, 1.1, .15, '#5a3a22'); put('metal', new THREE.TorusGeometry(.07, .017, 6, 14), .16, 1.1, .17, '#6b5a40'); put('stone', box(1.7, .12, .5, 2), 0, .06, .25); }
      else if (r < .55) { put('cloth', box(1.5, 2, .03, 2), 0, 1.7, .04, ['#a8412f', '#2f6a77', '#c98a2e'][Math.floor(rand() * 3)]); put('wood', box(1.7, .06, .06, 1), 0, 2.72, .06, '#7a5230'); put('cloth', box(.9, 1.4, .034, 2), 0, 1.7, .045, '#e2c48c'); }
      else if (r > .84) put('brick', new THREE.PlaneGeometry(rr(1.6, 2.6), rr(1.1, 1.9)), rr(-.6, .6), rr(1.2, 2.2), .012);
      else if (r < .68) { put('dark', box(.7, .8, .05), 0, 1.75, .01); for (const o of [-.21, 0, .21]) put('metal', new THREE.CylinderGeometry(.017, .017, .8, 6), o, 1.75, .06, '#554a3c'); put('stone', box(.95, .1, .2), 0, 1.3, .06); }
    }
    if (h >= 5) for (let t = -len / 2 + .8; t < len / 2 - .4; t += 1.35) { const [x, z] = at(t); if (openAt(x + nx, z + nz)) add('wood', new THREE.CylinderGeometry(.085, .085, .7, 8), x + nx * .25, h - .62, z + nz * .25, '#8d6a44', ry, Math.PI / 2); }
  }
}

function archway({ x0, x1, z0, z1, lo, hi }, tint) {
  const alongX = x1 - x0 > z1 - z0, span = alongX ? x1 - x0 : z1 - z0, thick = alongX ? z1 - z0 : x1 - x0, rise = Math.min(span / 2, hi - lo - .45), s = new THREE.Shape();
  s.moveTo(-span / 2, lo); for (let k = 0; k <= 20; k++) { const a = Math.PI * (1 - k / 20); s.lineTo(Math.cos(a) * span / 2, lo + Math.sin(a) * rise); } s.lineTo(span / 2, hi); s.lineTo(-span / 2, hi); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 2 }); g.translate(0, 0, -thick / 2); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
  const x = (x0 + x1) / 2, z = (z0 + z1) / 2, ry = alongX ? 0 : Math.PI / 2; add('plaster', g, x, 0, z, tint, ry);
  add('stone', box(span + .1, .22, thick + .22, 2), x, hi + .1, z, '#e8d3a8', ry);
  const n = Math.ceil(span / .42), P = k => { const a = Math.PI * k / n; return [-Math.cos(a) * (span / 2 + .12), lo + Math.sin(a) * (rise + .12)]; };
  for (const e of [-1, 1]) for (let k = 0; k < n; k++) { const [ax, ay] = P(k), [bx, by] = P(k + 1), c = (ax + bx) / 2, o = e * thick / 2; add('stone', box(Math.hypot(bx - ax, by - ay) * .97, .34, .1, 2), x + (alongX ? c : o), (ay + by) / 2, z + (alongX ? o : -c), k % 2 ? '#e2c898' : '#d6b987', ry, 0, Math.atan2(by - ay, bx - ax)); }
}

function palm(x, z, y, h) {
  const lean = rr(-.12, .12), lz = rr(-.12, .12); let px = x, pz = z, py = y;
  for (let k = 0; k < 9; k++) { const s = h / 9; add('sand', new THREE.CylinderGeometry(.13 - k * .005, .18 - k * .006, s * 1.06, 9), px, py + s / 2, pz, '#8f7450', k, lz * .6, -lean * .6); px += lean * s * (k * .16); pz += lz * s * (k * .16); py += s; }
  for (let k = 0; k < 17; k++) {
    const pos = [], a = k * 2.4, droop = rr(.5, 1.25), len = rr(2.3, 3.1); let ox = 0, oy = 0;
    for (let i = 0; i < 13; i++) { const t = i / 13, nx = ox + len / 13 * Math.cos(t * droop * 1.7 - .55), ny = oy - len / 13 * Math.sin(t * droop * 1.7 - .55), L = Math.sin((t * .86 + .14) * Math.PI) * .75 + .08; for (const s of [-1, 1]) pos.push(ox, oy, 0, nx, ny, 0, nx + .22, ny - L * .42, s * L); pos.push(ox, oy + .02, -.025, nx, ny + .02, 0, ox, oy + .02, .025); ox = nx; oy = ny; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.computeVertexNormals();
    add('leaf', g, px, py, pz, new THREE.Color().setHSL(rr(.2, .25), rr(.42, .55), rr(.13, .22)), a);
  }
}

const crate = (x, y, z, s, ry) => { const c = ['#e8c793', '#d6b07a', '#c79c68'][Math.floor(rand() * 3)], t = s * .09; add('wood', box(s * .94, s * .94, s * .94, 1.9), x, y + s / 2, z, c, ry); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const cs = Math.cos(ry), sn = Math.sin(ry), p = (u, v) => [x + u * cs + v * sn, z - u * sn + v * cs], e = s / 2 - t / 2, q = p(a * e, b * e); add('wood', box(t, s, t, 1.4, true), q[0], y + s / 2, q[1], '#a9814f', ry); for (const r of [p(0, b * e), p(a * e, 0)].entries()) add('wood', r[0] ? box(t, t, s, 1.4) : box(s, t, t, 1.4), r[1][0], y + (a * b > 0 ? s - t / 2 : t / 2), r[1][1], '#a9814f', ry); } };
const barrel = (x, z, h, c) => { add('metal', new THREE.CylinderGeometry(.31, .31, h, 20), x, h / 2, z, c, rr(0, 6)); for (const y of [.03, h * .34, h * .67, h - .03]) add('metal', new THREE.TorusGeometry(.312, .02, 6, 22), x, y, z, c, 0, Math.PI / 2); };

function cover([cx, cz, w, d, h, kind]) {
  const x = (cx + w / 2) * 2, z = (cz + d / 2) * 2, W = w * 2, D = d * 2;
  if (kind === 'crate') { const s = 1.78; crate(x, 0, z, s, rr(-.06, .06)); if (h > 2) crate(x + .1, s, z - .1, .92, rr(-.4, .4)); }
  if (kind === 'barrel') { for (let i = 0; i < w * 2; i++) for (let j = 0; j < 2; j++) if (i + j < 3 || rand() < .5) barrel(cx * 2 + .55 + i * .92, cz * 2 + .55 + j * .9, h, ['#4f7f8c', '#a5512f', '#7a8358'][Math.floor(rand() * 3)]); }
  if (kind === 'sand') { const g = new THREE.CapsuleGeometry(.17, .42, 5, 12); for (let r = 0; r < 5; r++) for (const row of [-1, 0, 1]) for (let i = 0; i < W / .62 - (r % 2); i++) add('cloth', g, cx * 2 + .36 + i * .62 + (r % 2) * .31, .13 + r * .215, z + row * (.52 - r * .06), ['#cdb185', '#bda076', '#d6bd94'][Math.floor(rand() * 3)], rr(-.12, .12), 0, Math.PI / 2, [.82, 1, 1.35]); }
  if (kind === 'palm') { add('stone', box(1.96, h, 1.96, 2), x, h / 2, z, '#ead6b0'); add('sand', box(1.6, .04, 1.6, 4), x, h + .01, z, '#a98f68'); palm(x, z, h - .1, 5); }
  if (kind === 'stall') {
    add('wood', box(W - .3, .08, D - .3, 1.6), x, 1, z, '#c39a66'); add('cloth', box(W - .4, .96, D - .4, 2), x, .48, z, '#8d3f2e');
    for (const a of [-1, 1]) for (const b of [-1, 1]) add('wood', new THREE.CylinderGeometry(.05, .05, 2.4 + b * .15, 8), x + a * (W / 2 - .12), 1.2, z + b * (D / 2 - .12), '#8a6440');
    const n = 8; for (let i = 0; i < n; i++) add('cloth', box((W + .5) / n, .03, D + .7, 3), x - W / 2 - .25 + (i + .5) * (W + .5) / n, 2.42, z, i % 2 ? '#efe2c4' : '#b4472f', 0, -.12);
    for (let i = 0; i < 5; i++) { const px = x - W / 2 + .5 + i * .75; add('wood', box(.62, .16, .9, 1), px, 1.12, z, '#a77d4b'); for (let k = 0; k < 12; k++) add('leaf', new THREE.SphereGeometry(.085, 8, 6), px + rr(-.22, .22), 1.24 + rr(0, .05), z + rr(-.36, .36), ['#d9732a', '#b83a24', '#cfae3a', '#7c8f3a', '#5b2f45'][i]); }
    add('wood', box(W - .5, 1.3, .06, 1.6), x, 1.7, z, '#9a7347');
  }
}

export function buildTown(scene, renderer, low) {
  const LX = M.GW * 2, LZ = M.GD * 2, mats = makeMaterials(low ? 256 : 512);
  // Sky and light
  const sky = new Sky(), dir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(47), THREE.MathUtils.degToRad(38)), u = sky.material.uniforms; sky.scale.setScalar(900); u.turbidity.value = 3.2; u.rayleigh.value = 1.1; u.mieCoefficient.value = .004; u.mieDirectionalG.value = .8; u.sunPosition.value.copy(dir);
  const es = new THREE.Scene(); es.add(sky); const ground = new THREE.Mesh(new THREE.CircleGeometry(400, 24), new THREE.MeshBasicMaterial({ color: 0x9a7b54 })); ground.rotation.x = -Math.PI / 2; ground.position.y = -3; es.add(ground);
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(es, 0, .1, 1000).texture; pm.dispose(); scene.add(sky);
  scene.fog = new THREE.Fog(0xe3cda6, 70, 330);
  const sun = new THREE.DirectionalLight(0xffe2b4, 3.6); sun.position.set(LX / 2 + dir.x * 90, dir.y * 90, LZ / 2 + dir.z * 90); sun.target.position.set(LX / 2, 0, LZ / 2); scene.add(sun, sun.target);
  sun.castShadow = true; sun.shadow.mapSize.setScalar(low ? 2048 : 4096); sun.shadow.bias = -.0004; sun.shadow.normalBias = .05; Object.assign(sun.shadow.camera, { left: -54, right: 54, top: 46, bottom: -46, near: 20, far: 170 });

  // Ground: sand everywhere, worn paving in the spawn squares and the middle
  const flat = (w, d, tile) => { const g = new THREE.PlaneGeometry(w, d), uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) * w / tile, uv.getY(i) * d / tile); return g; };
  add('sand', flat(700, 700, 6), LX / 2, -.02, LZ / 2, '#f4dfba', 0, -Math.PI / 2);
  for (const [x, z, w, d] of [[15, 7, 12, 12], [2, 4, 6, 5], [9, 17, 24, 2], [15, 22, 12, 4]]) add('stone', flat(w * 2, d * 2, 5), (x + w / 2) * 2, 0, (z + d / 2) * 2, '#efdcb6', 0, -Math.PI / 2);

  for (const [cx, cz, w, d, h, c] of M.BUILDINGS) {
    const x = (cx + w / 2) * 2, z = (cz + d / 2) * 2, W = w * 2, D = d * 2, tint = PLASTER[c];
    add('plaster', box(W, h, D), x, h / 2, z, tint); add('stone', box(W + .1, .5, D + .1, 2.4), x, .25, z, '#d9bf90');
    add('plaster', box(W + .24, .3, D + .24), x, h + .1, z, tint); add('plaster', box(W - .5, .06, D - .5), x, h + .26, z, '#c9ab7a'); facade(x, z, W, D, h, tint);
    if (h >= 6 && w > 3) { add('plaster', box(W * .5, 2.4, D * .55), x - W * .15, h + 1.2, z, PLASTER[(c + 1) % 3]); if (rand() < .6) add('metal', new THREE.CylinderGeometry(.6, .6, 1.2, 16), x + W * .28, h + .8, z + D * .2, '#8fa0a0'); }
  }
  M.SLABS.forEach((s, k) => archway(s, PLASTER[M.ARCHES[k][6]]));
  for (const [cx, cz, w, d, h] of M.PLATFORMS) add('stone', box(w * 2, h, d * 2, 3), (cx + w / 2) * 2, h / 2, (cz + d / 2) * 2, '#efdcb8');
  M.COVER.forEach(cover); M.PALMS.forEach(([x, z]) => palm(x * 2, z * 2, 0, rr(7, 9.5)));

  // Lines strung across the streets
  const line = (a, b, sag, flags) => { const mid = a.clone().lerp(b, .5); mid.y -= sag; const cv = new THREE.QuadraticBezierCurve3(a, mid, b); add('dark', new THREE.TubeGeometry(cv, 16, .014, 4), 0, 0, 0); if (flags) for (let k = 1; k < 12; k++) { const p = cv.getPoint(k / 12), g = box(.42, .55, .012, 1); add('cloth', g, p.x, p.y - .28, p.z, ['#b4472f', '#e9d9b4', '#3f7480', '#cf9434'][k % 4], Math.atan2(b.x - a.x, b.z - a.z) + Math.PI / 2, rr(-.15, .15)); } };
  line(V(30, 5, 26), V(38, 4.7, 27), .5, 1); line(V(46, 4.7, 28), V(54, 5.3, 27), .5, 1); line(V(30, 5, 42), V(54, 6, 43), .9, 1); line(V(2, 5, 40), V(18, 5, 41), .6, 1); line(V(66, 6, 42), V(82, 5, 43), .6, 1); line(V(2, 5.6, 31), V(18, 6, 30), .5); line(V(66, 5.5, 32), V(82, 6, 30), .5); line(V(26, 5.2, 12), V(56, 4.8, 13), 1.1);

  // Rooftops, domes and a tower beyond the walls
  for (let k = 0; k < 54; k++) { const a = k / 54 * 6.283 + rr(-.05, .05), r = rr(56, 104), x = LX / 2 + Math.cos(a) * r * 1.12, z = LZ / 2 + Math.sin(a) * r * .98, w = rr(8, 15), h = rr(5, 12); if (x > -8 && x < LX + 8 && z > -8 && z < LZ + 8) continue; add('plaster', box(w, h, rr(8, 14)), x, h / 2, z, PLASTER[k % 3], rr(-.2, .2)); add('plaster', box(w * .5, 2.6, 5), x, h + 1.3, z, PLASTER[(k + 1) % 3]); for (let q = -1; q < 2; q++) add('dark', box(.9, 1.2, 15), x + q * w * .28, h * .62, z); if (k % 9 === 4) { add('plaster', new THREE.SphereGeometry(w * .34, 24, 12, 0, 6.3, 0, 1.6), x, h, z, '#d8cfae'); } }
  const tx = LX / 2 + 16, tz = -30; add('plaster', new THREE.CylinderGeometry(2.3, 2.9, 24, 20), tx, 12, tz, '#ecd9b2'); add('stone', new THREE.CylinderGeometry(3.3, 2.7, 1, 20), tx, 24, tz); add('plaster', new THREE.CylinderGeometry(1.7, 1.8, 5, 16), tx, 27, tz, '#ecd9b2'); add('metal', new THREE.SphereGeometry(1.9, 20, 12, 0, 6.3, 0, 1.6), tx, 29.4, tz, '#7fa39b');
  for (let k = 0; k < 26; k++) { const a = k / 26 * 6.283, r = rr(230, 290); add('sand', new THREE.SphereGeometry(rr(34, 60), 14, 8), LX / 2 + Math.cos(a) * r, -14, LZ / 2 + Math.sin(a) * r, '#d8b888', 0, 0, 0, [1.6, rr(.5, .85), 1]); }

  // Soft contact shade where walls meet the ground
  const sp = [], su = [], quad = (a, b, c, d) => { sp.push(...a, ...b, ...c, ...a, ...c, ...d); su.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1); }, reach = .85;
  for (let j = 0; j < M.GD; j++) for (let i = 0; i < M.GW; i++) { if (!M.isOpen(i, j)) continue; const y = M.cellHeight(i, j) + .008, x0 = i * 2, x1 = x0 + 2, z0 = j * 2, z1 = z0 + 2, up = (a, b) => M.cellHeight(a, b) > y + .3;
    if (up(i, j - 1)) quad([x0, y, z0], [x0, y, z0 + reach], [x1, y, z0 + reach], [x1, y, z0]); if (up(i, j + 1)) quad([x1, y, z1], [x1, y, z1 - reach], [x0, y, z1 - reach], [x0, y, z1]); if (up(i - 1, j)) quad([x0, y, z1], [x0 + reach, y, z1], [x0 + reach, y, z0], [x0, y, z0]); if (up(i + 1, j)) quad([x1, y, z0], [x1 - reach, y, z0], [x1 - reach, y, z1], [x1, y, z1]); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2)); const sc = document.createElement('canvas'); sc.width = 64; sc.height = 1; const g2 = sc.getContext('2d'), gr = g2.createLinearGradient(0, 0, 64, 0); gr.addColorStop(0, 'rgba(60,34,14,.62)'); gr.addColorStop(.35, 'rgba(60,34,14,.24)'); gr.addColorStop(1, 'rgba(60,34,14,0)'); g2.fillStyle = gr; g2.fillRect(0, 0, 64, 1);
  scene.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, side: THREE.DoubleSide })));

  // Site letters painted on the floor
  for (const s of M.SITES) { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.strokeStyle = g.fillStyle = '#b5281c'; g.lineWidth = 16; g.beginPath(); g.arc(128, 128, 104, 0, 7); g.stroke(); g.font = '900 150px Impact, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.name, 128, 138); g.globalCompositeOperation = 'destination-out'; for (let k = 0; k < 900; k++) { g.globalAlpha = Math.random() * .8; g.fillRect(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 5, 2); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const x = (s.x + s.w / 2) * 2, z = (s.z + s.d / 2) * 2, m = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: 1 })); m.rotation.x = -Math.PI / 2; m.position.set(x, M.heightAt(x, z) + .012, z); m.receiveShadow = true; scene.add(m); }

  for (const [k, list] of Object.entries(bins)) { const m = new THREE.Mesh(mergeGeometries(list), mats[k]); m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m); delete bins[k]; }
  return { sun, mats };
}
