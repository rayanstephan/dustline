// Builds the place that map.js describes: textures, buildings, props, light and sky.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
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

// ---------- soft shading ----------
// Corners, the foot of walls and the ground around cover get less sky light. The shade comes from one small
// top-down picture of the map, so it costs a single texture read and works on phones too. A second picture of
// slow noise breaks up the repeating textures and puts dust on the lower walls.
const shade = { near: { value: null }, grain: { value: null }, dirt: { value: new THREE.Color() } }, PX = 4;
function shadeMap() {
  const w = M.GW * 2 * PX, h = M.GD * 2 * PX, blur = (src, rad) => { for (let pass = 0; pass < 2; pass++) for (const [n, m, a, b] of [[h, w, w, 1], [w, h, 1, w]]) for (let i = 0; i < n; i++) { const line = new Float32Array(m); let sum = 0; const at = k => src[i * a + Math.max(0, Math.min(m - 1, k)) * b]; for (let k = -rad; k <= rad; k++) sum += at(k); for (let k = 0; k < m; k++) { line[k] = sum / (rad * 2 + 1); sum += at(k + rad + 1) - at(k - rad); } for (let k = 0; k < m; k++) src[i * a + k * b] = line[k]; } return src; };
  const tall = new Float32Array(w * h), low = new Float32Array(w * h), out = new Uint8Array(w * h * 4); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const y = M.cellHeight(Math.floor(i / PX / 2), Math.floor(j / PX / 2)), k = j * w + i; out[k * 4 + 2] = Math.min(255, y > 2.2 ? 0 : M.isOpen(Math.floor(i / PX / 2), Math.floor(j / PX / 2)) ? y * 64 : 0); tall[k] = y > 2.2 ? 1 : 0; low[k] = y > .5 && y <= 2.2 && !out[k * 4 + 2] ? 1 : 0; }
  blur(tall, 5); blur(low, 2); for (let k = 0; k < w * h; k++) { out[k * 4] = tall[k] * 255; out[k * 4 + 1] = low[k] * 255; out[k * 4 + 3] = 255; }
  shade.near.value?.dispose(); const t = shade.near.value = new THREE.DataTexture(out, w, h); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  if (!shade.grain.value) { const n = 128, d = new Uint8Array(n * n * 4); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j * n + i) * 4; d[k] = fbm(i / n, j / n, 4, 5) * 255; d[k + 1] = fbm(i / n + .37, j / n + .61, 9, 4) * 255; d[k + 3] = 255; } const g = shade.grain.value = new THREE.DataTexture(d, n, n); g.wrapS = g.wrapT = THREE.RepeatWrapping; g.magFilter = THREE.LinearFilter; g.minFilter = THREE.LinearMipmapLinearFilter; g.generateMipmaps = true; g.needsUpdate = true; }
}
function shaded(m) {
  m.onBeforeCompile = q => {
    Object.assign(q.uniforms, { sNear: shade.near, sGrain: shade.grain, sDirt: shade.dirt });
    q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 sP;varying vec3 sN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nsP=(modelMatrix*vec4(position,1.)).xyz;sN=normal;');
    q.fragmentShader = q.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 sP;varying vec3 sN;uniform sampler2D sNear,sGrain;uniform vec3 sDirt;float sAo;`).replace('#include <color_fragment>', `#include <color_fragment>
{ vec3 n=normalize(sN);float wall=1.-abs(n.y);vec2 size=vec2(${M.GW * 2}.,${M.GD * 2}.),at=(sP.xz+n.xz*.55)/size;vec4 q=texture2D(sNear,at);
  vec2 side=abs(n.x)>abs(n.z)?sP.zy:sP.xy;vec2 g=mix(sP.xz,side,step(.5,wall));float a=texture2D(sGrain,g*.021).r,b=texture2D(sGrain,g*.093).g;
  float inside=step(0.,at.x)*step(at.x,1.)*step(0.,at.y)*step(at.y,1.),y=max(0.,sP.y-q.b*4.*inside);
  float tall=smoothstep(.04,.62,q.r)*exp(-y*.22),low=smoothstep(.05,.6,q.g)*exp(-y*1.3),foot=wall*exp(-y*2.1);
  sAo=mix(1.,(1.-.62*tall)*(1.-.5*low)*(1.-.42*foot)*(n.y<-.5?.6:1.),inside);
  diffuseColor.rgb*=.8+.42*mix(a,b,.4);
  diffuseColor.rgb=mix(diffuseColor.rgb,sDirt*(.55+.5*b),wall*inside*.6*smoothstep(1.25,0.,y+(a-.5)*2.4)); }`).replace('#include <aomap_fragment>', `#include <aomap_fragment>
reflectedLight.indirectDiffuse*=sAo;reflectedLight.indirectSpecular*=sAo;reflectedLight.directDiffuse*=mix(1.,sAo,.4);`);
  }; return m;
}
let cache = null;
function makeMaterials(size) {
  if (cache?.size === size) return cache.mats; const mats = createMaterials(size); for (const [k, m] of Object.entries(mats)) if (m.isMeshStandardMaterial && !['glass', 'cloth'].includes(k)) shaded(m); cache = { size, mats }; return mats;
}
function createMaterials(size) {
  const std = (t, extra) => new THREE.MeshStandardMaterial({ ...t, vertexColors: true, roughness: .95, metalness: 0, ...extra });
  const plaster = surface(size, (u, v) => { const a = fbm(u, v, 3, 5), f = fbm(u + .3, v + .7, 28, 3), trowel = fbm(u * 1, v * .5 + .2, 12, 3), crack = (1 - step(0, .004, Math.abs(fbm(u + .1, v + .4, 4, 4) - .5))) * step(.5, .6, fbm(u + .6, v + .2, 3, 2)), l = .74 + a * .24 + f * .09 + trowel * .06 - crack * .14; return [.6 + f * .2 + trowel * .3 - crack * .08, 255 * l, 251 * l, 243 * l]; }, 3);
  const brick = surface(size / 2, (u, v) => { const b = blocks(u, v, 5, 10, .13), f = fbm(u, v, 16, 3), l = (.52 + b.tone * .26 + f * .2) * mix(.68, 1, b.edge); return [b.edge * .5 + f * .2, 236 * l, 184 * l, 138 * l]; }, 4);
  { const g = brick.map.image.getContext('2d'), n = brick.map.image.width, d = g.getImageData(0, 0, n, n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const dx = x / n - .5, dy = y / n - .5, e = .47 - Math.hypot(dx, dy) - fbm(x / n + .3, y / n, 5, 4) * .3 + .08, k = (y * n + x) * 4; d.data[k + 3] = e > 0 ? 255 : 0; if (e < .03) for (let c = 0; c < 3; c++) d.data[k + c] *= .72; } g.putImageData(d, 0, 0); }
  const sand = surface(size, (u, v) => { const a = fbm(u, v, 5, 5), f = fbm(u + .4, v, 48, 2), peb = step(.76, .82, noise(u * 64, v * 64, 64)), l = .76 + a * .24 + f * .12 - peb * .06; return [a * .5 + f * .35 + peb * .2, 222 * l, 184 * l, 136 * l]; }, 3);
  const stone = surface(size, (u, v) => { const b = blocks(u + fbm(u, v, 6, 2) * .012, v + fbm(v, u, 6, 2) * .012, 5, 8, .05), f = fbm(u, v, 20, 4), l = (.7 + b.tone * .18 + f * .22) * mix(.68, 1, b.edge); return [b.edge * .8 + f * .3, 226 * l, 196 * l, 154 * l]; }, 5);
  const wood = surface(size, (u, v) => { const p = Math.floor(v * 6), fy = v * 6 - p, e = step(.01, .05, Math.min(fy, 1 - fy)), g = fbm(u * .25 + p * .37, v * 3, 24, 3), l = (.5 + lattice[p * 31 & 4095] * .22 + g * .42) * mix(.35, 1, e); return [e * .7 + g * .4, 206 * l, 170 * l, 126 * l]; }, 4);
  const cloth = surface(size / 2, (u, v) => { const w = Math.sin(u * 6.283 * 60) * Math.sin(v * 6.283 * 60) * .5 + .5, f = fbm(u, v, 6, 4), l = .72 + f * .3 + w * .08; return [w * .3 + f, 255 * l, 250 * l, 240 * l]; }, 2);
  const metal = surface(size / 2, (u, v) => { const f = fbm(u, v, 5, 5), r = step(.52, .66, f), s = noise(u * 90, v * 6, 90); return [f * .4 + r * .3, mix(230, 132, r) - s * 20, mix(230, 82, r) - s * 20, mix(230, 50, r) - s * 20]; }, 3);
  const ribs = surface(size / 2, (u, v) => { const w = (u * 10) % 1, h = step(.05, .2, w) * (1 - step(.55, .7, w)), f = fbm(u, v, 5, 5), rust = step(.7, .8, f + (1 - Math.min(v, 1 - v) * 9) * .06), l = .74 + h * .16 + f * .16; return [h, mix(255 * l, 150 * l, rust), mix(255 * l, 92 * l, rust), mix(255 * l, 58 * l, rust)]; }, 3);
  const concrete = surface(size, (u, v) => { const a = fbm(u, v, 4, 5), f = fbm(u + .2, v + .6, 40, 3), seam = Math.min(u, 1 - u, v, 1 - v) < .006 ? 1 : 0, stain = step(.56, .74, fbm(u + .7, v + .3, 3, 4)), l = .66 + a * .2 + f * .14 - seam * .22 - stain * .12; return [.5 + f * .3 - seam * .4, 214 * l, 212 * l, 204 * l]; }, 2);
  const rock = surface(size, (u, v) => { const a = fbm(u, v, 4, 6), b = Math.abs(fbm(u + .4, v * 1 + .2, 6, 5) - .5) * 2, band = Math.sin((v * 9 + a * 1.6) * 6.283) * .5 + .5, l = .5 + a * .34 + b * .2 + band * .08; return [a + b * .7, 255 * l, 232 * l, 214 * l]; }, 9);
  return {
    ribs: std(ribs, { roughness: .62, metalness: .25 }), concrete: std(concrete), rock: std(rock),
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

function archway({ x0, x1, z0, z1, lo, hi }, tint, mat) {
  const alongX = x1 - x0 > z1 - z0, span = alongX ? x1 - x0 : z1 - z0, thick = alongX ? z1 - z0 : x1 - x0, rise = Math.min(span / 2, hi - lo - .45), s = new THREE.Shape();
  s.moveTo(-span / 2, lo); for (let k = 0; k <= 20; k++) { const a = Math.PI * (1 - k / 20); s.lineTo(Math.cos(a) * span / 2, lo + Math.sin(a) * rise); } s.lineTo(span / 2, hi); s.lineTo(-span / 2, hi); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 2 }); g.translate(0, 0, -thick / 2); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
  const x = (x0 + x1) / 2, z = (z0 + z1) / 2, ry = alongX ? 0 : Math.PI / 2; add(mat, g, x, 0, z, tint, ry);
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
  if (kind === 'rock') { for (let i = 0; i < w; i++) boulder(cx * 2 + 1 + i * 2, h * .38, z, 1.18, ['#c4714c', '#b5623f'][i % 2], h * .62, 3); boulder(x + .7, .2, z + .8, .5, '#d08259'); }
  if (kind === 'barrier') { const s = new THREE.Shape([[-.42, 0], [.42, 0], [.36, .28], [.16, .5], [.12, 1.05], [-.12, 1.05], [-.16, .5], [-.36, .28]].map(([a, b]) => new THREE.Vector2(a, b))), long = W > D, L = Math.max(W, D), n = L / 2; for (const row of [-.5, .5]) for (let k = 0; k < n; k++) { const g = new THREE.ExtrudeGeometry(s, { depth: 1.94, bevelEnabled: false }); g.translate(0, 0, -.97); const q = -L / 2 + 1 + k * 2; add('concrete', g, long ? x + q : x + row, 0, long ? z + row : z + q, k % 2 ? '#d8d4c6' : '#e8c45a', long ? Math.PI / 2 : 0); } }
  if (kind === 'crate') { const s = 1.78; crate(x, 0, z, s, rr(-.06, .06)); if (h > 2) crate(x + .1, s, z - .1, .92, rr(-.4, .4)); }
  if (kind === 'barrel') { for (let i = 0; i < w * 2; i++) for (let j = 0; j < 2; j++) if (i + j < 3 || rand() < .5) barrel(cx * 2 + .55 + i * .92, cz * 2 + .55 + j * .9, h, ['#4f7f8c', '#a5512f', '#7a8358'][Math.floor(rand() * 3)]); }
  if (kind === 'sand') { const g = new THREE.CapsuleGeometry(.17, .42, 3, 8); for (let r = 0; r < 5; r++) for (const row of [-1, 0, 1]) for (let i = 0; i < W / .62 - (r % 2); i++) add('cloth', g, cx * 2 + .36 + i * .62 + (r % 2) * .31, .13 + r * .215, z + row * (.52 - r * .06), ['#cdb185', '#bda076', '#d6bd94'][Math.floor(rand() * 3)], rr(-.12, .12), 0, Math.PI / 2, [.82, 1, 1.35]); }
  if (kind === 'palm') { add('stone', box(1.96, h, 1.96, 2), x, h / 2, z, '#ead6b0'); add('sand', box(1.6, .04, 1.6, 4), x, h + .01, z, '#a98f68'); palm(x, z, h - .1, 5); }
  if (kind === 'stall') {
    add('wood', box(W - .3, .08, D - .3, 1.6), x, 1, z, '#c39a66'); add('cloth', box(W - .4, .96, D - .4, 2), x, .48, z, '#8d3f2e');
    for (const a of [-1, 1]) for (const b of [-1, 1]) add('wood', new THREE.CylinderGeometry(.05, .05, 2.4 + b * .15, 8), x + a * (W / 2 - .12), 1.2, z + b * (D / 2 - .12), '#8a6440');
    const n = 8; for (let i = 0; i < n; i++) add('cloth', box((W + .5) / n, .03, D + .7, 3), x - W / 2 - .25 + (i + .5) * (W + .5) / n, 2.42, z, i % 2 ? '#efe2c4' : '#b4472f', 0, -.12);
    for (let i = 0; i < 5; i++) { const px = x - W / 2 + .5 + i * .75; add('wood', box(.62, .16, .9, 1), px, 1.12, z, '#a77d4b'); for (let k = 0; k < 12; k++) add('leaf', new THREE.SphereGeometry(.085, 8, 6), px + rr(-.22, .22), 1.24 + rr(0, .05), z + rr(-.36, .36), ['#d9732a', '#b83a24', '#cfae3a', '#7c8f3a', '#5b2f45'][i]); }
    add('wood', box(W - .5, 1.3, .06, 1.6), x, 1.7, z, '#9a7347');
  }
}

// ---------- other building kinds ----------
const PAINT = ['#b5482f', '#2f6f8f', '#c9962f', '#4c7a53'];
function container(x, z, W, D, y, h, c) {
  const tint = PAINT[c % 4], long = W >= D; add('ribs', box(W - .08, h - .12, D - .08, 2.4), x, y + h / 2, z, tint); for (const a of [-1, 1]) for (const b of [-1, 1]) add('metal', box(.14, h, .14, 1), x + a * (W / 2 - .07), y + h / 2, z + b * (D / 2 - .07), tint);
  for (const q of [.07, h - .07]) { for (const b of [-1, 1]) { add('metal', box(W, .14, .1, 2), x, y + q, z + b * (D / 2 - .05), tint); add('metal', box(.1, .14, D, 2), x + b * (W / 2 - .05), y + q, z, tint); } }
  for (const s of [-.55, -.2, .2, .55]) add('metal', new THREE.CylinderGeometry(.022, .022, h - .3, 6), long ? x + W / 2 + .02 : x + s, y + h / 2, long ? z + s : z + D / 2 + .02, '#c9ccc8');
  add('concrete', box(long ? 1.5 : .02, .5, long ? .02 : 1.5, 3), long ? x : x + W / 2, y + h * .68, long ? z + D / 2 : z, '#f2efe4');
}
function shed(x, z, W, D, h, c) {
  const tint = ['#9fb0b3', '#8a9a86', '#b3a488'][c % 3]; add('ribs', box(W, h, D, 3), x, h / 2, z, tint); add('concrete', box(W + .12, 1, D + .12, 3), x, .5, z, '#c9c5b8'); add('metal', box(W + .3, .3, D + .3, 2), x, h, z, '#5d686a'); add('concrete', box(W - .2, .1, D - .2, 4), x, h + .16, z, '#8f8d85');
  for (const [nx, nz, len, fx, fz] of [[0, 1, W, x, z + D / 2], [0, -1, W, x, z - D / 2], [1, 0, D, x + W / 2, z], [-1, 0, D, x - W / 2, z]]) { const ry = Math.atan2(nx, nz), n = Math.max(1, Math.floor(len / 5)); for (let k = 0; k < n; k++) { const t = -len / 2 + (k + .5) * len / n, px = fx + nz * t, pz = fz - nx * t; if (!openAt(px + nx, pz + nz)) continue; const o = q => [px + nx * q, pz + nz * q]; add('dark', box(2.4, .8, .06), o(.02)[0], h - 1.1, o(.02)[1], '#ffffff', ry); for (const m of [-.8, 0, .8]) add('metal', box(.06, .84, .06, 1), o(.06)[0] + nz * m, h - 1.1, o(.06)[1] - nx * m, '#c8ccc6', ry); if (rand() < .5) { const [a, b] = o(.05); add('ribs', box(3, 3, .1, 1.4, true), a, 1.5, b, PAINT[k % 4], ry); add('metal', box(3.3, .22, .2, 1), a, 3.1, b, '#e0b43a', ry); } else { const [a, b] = o(.2); add('metal', new THREE.CylinderGeometry(.09, .09, h - .4, 8), a, h / 2, b, '#707a78'); } } }
}
function rampart(x, z, W, D, h, c) {
  const tint = ['#d99a72', '#c98660'][c % 2]; add('stone', box(W, h, D, 2.6), x, h / 2, z, tint); add('stone', box(W + .24, .3, D + .24, 2.6), x, h - .75, z, tint); add('stone', box(W + .16, .7, D + .16, 2.6), x, .35, z, '#b87752');
  if (h > 4) { const m = (px, pz) => add('stone', box(.72, .75, .72, 2), px, h + .37, pz, tint); for (let t = -W / 2 + .36; t <= W / 2 - .3; t += 1.32) for (const s of [-1, 1]) m(x + t, z + s * (D / 2 - .36)); for (let t = -D / 2 + 1.68; t <= D / 2 - 1; t += 1.32) for (const s of [-1, 1]) m(x + s * (W / 2 - .36), z + t); }
  for (const [nx, nz, len, fx, fz] of [[0, 1, W, x, z + D / 2], [0, -1, W, x, z - D / 2], [1, 0, D, x + W / 2, z], [-1, 0, D, x - W / 2, z]]) for (let t = -len / 2 + 3; t < len / 2 - 1; t += 6) { const px = fx + nz * t, pz = fz - nx * t; if (!openAt(px + nx, pz + nz)) continue; const ry = Math.atan2(nx, nz); if (rand() < .5) add('dark', box(.24, 1.1, .05), px + nx * .01, Math.min(h - 1.4, 2.9), pz + nz * .01, '#ffffff', ry); else { add('cloth', box(1.1, 1.9, .03, 2), px + nx * .05, Math.min(h - 1.3, 2.7), pz + nz * .05, ['#9c2f24', '#d9a03a'][Math.floor(rand() * 2)], ry); add('wood', box(1.4, .07, .07, 1), px + nx * .07, Math.min(h - 1.3, 2.7) + .98, pz + nz * .07, '#6b452a', ry); } }
}
const boulder = (x, y, z, r, tint, sy = 1, fine = 2) => { let g = new THREE.IcosahedronGeometry(1, fine); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); const p = g.attributes.position, q = rand() * 50; for (let i = 0; i < p.count; i++) { const a = p.getX(i), b = p.getY(i), c = p.getZ(i), n = .78 + noise(a * 1.7 + q + 9, b * 1.7 + c * 1.3 + 9, 64) * .34 + noise(a * 4 + q + 20, (b + c) * 4 + 20, 64) * .12; p.setXYZ(i, a * n, b * n, c * n); g.attributes.uv.setXY(i, (a + c * .7) * r / 5, (b + c * .3) * r / 5); } g.computeVertexNormals(); add('rock', g, x, y, z, tint, 0, 0, 0, [r, r * sy, r]); };
function cliff(x, z, W, D, h) { const along = W > D, len = along ? W : D, out = along ? Math.sign(z - 32) : Math.sign(x - 42); add('rock', box(W, h, D, 7), x, h / 2, z, '#c4714c'); for (let t = -len / 2; t <= len / 2; t += 2.6) for (const [y, r] of [[1.2, 2.2], [4.4, 2.9], [7.6, 3.4]]) { const o = out * (r * 1.02 - .95 + rr(0, .5)); boulder(along ? x + t + rr(-.6, .6) : x + o, y, along ? z + o : z + t + rr(-.6, .6), r, ['#c4714c', '#b5623f', '#d08259'][Math.floor(rand() * 3)], 1.05); } }

const THEMES = {
  town: { sunUp: 43, sunAt: 38, haze: 3.2, blue: 1.1, fog: 0xe3cda6, far: 330, light: 0xffe2b4, power: 3.6, sky: 1, ground: ['sand', '#f4dfba'], floor: ['stone', '#efdcb6'], tint: PLASTER, dirt: '#b08a58', dust: [.86, .7, .47] },
  port: { sunUp: 34, sunAt: -40, haze: 7, blue: 1.6, fog: 0xc3d0d4, far: 260, light: 0xfff0dc, power: 3.1, sky: 1, ground: ['concrete', '#c9c8c0'], floor: ['concrete', '#a9aba6'], tint: PLASTER, dirt: '#6f6c62', dust: [.78, .83, .85] },
  fort: { sunUp: 36, sunAt: 58, haze: 5, blue: 2.4, fog: 0xdf9a70, far: 300, light: 0xffb070, power: 4.2, sky: 1, ground: ['sand', '#d9966a'], floor: ['stone', '#d79f78'], tint: ['#d99a72', '#c98660', '#e0a884'], dirt: '#9c5836', dust: [.8, .47, .3] },
};
export function buildTown(root, renderer, low) {
  seed = 7; const scene = new THREE.Group(), th = THEMES[M.MAP.theme], kind = M.MAP.theme; root.add(scene); shadeMap(); shade.dirt.value.set(th.dirt);
  const LX = M.GW * 2, LZ = M.GD * 2, mats = makeMaterials(low ? 256 : 512);
  // Sky and light
  const sky = new Sky(), dir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - th.sunUp), THREE.MathUtils.degToRad(th.sunAt)), u = sky.material.uniforms; sky.scale.setScalar(900); u.turbidity.value = th.haze; u.rayleigh.value = th.blue; u.mieCoefficient.value = .004; u.mieDirectionalG.value = .8; u.sunPosition.value.copy(dir);
  const es = new THREE.Scene(); es.add(sky); const ground = new THREE.Mesh(new THREE.CircleGeometry(400, 24), new THREE.MeshBasicMaterial({ color: 0x9a7b54 })); ground.rotation.x = -Math.PI / 2; ground.position.y = -3; es.add(ground);
  const pm = new THREE.PMREMGenerator(renderer); const env = pm.fromScene(es, 0, .1, 1000); root.environment = env.texture; pm.dispose(); scene.add(sky);
  root.fog = new THREE.Fog(th.fog, 70, th.far);
  const sun = new THREE.DirectionalLight(th.light, th.power); sun.position.set(LX / 2 + dir.x * 90, dir.y * 90, LZ / 2 + dir.z * 90); sun.target.position.set(LX / 2, 0, LZ / 2); scene.add(sun, sun.target);
  sun.castShadow = true; sun.shadow.mapSize.setScalar(low ? 2048 : 4096); sun.shadow.bias = -.0004; sun.shadow.normalBias = .05; Object.assign(sun.shadow.camera, { left: -54, right: 54, top: 46, bottom: -46, near: 20, far: 170 });

  // Ground: sand everywhere, worn paving in the spawn squares and the middle
  const flat = (w, d, tile) => { const g = new THREE.PlaneGeometry(w, d), uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) * w / tile, uv.getY(i) * d / tile); return g; };
  add(th.ground[0], flat(700, 700, 6), LX / 2, -.02, LZ / 2, th.ground[1], 0, -Math.PI / 2);
  for (const [x, z, w, d] of { town: [[15, 7, 12, 12], [2, 4, 6, 5], [9, 17, 24, 2], [15, 22, 12, 4]], port: [[13, 9, 16, 14], [1, 15, 40, 2]], fort: [[15, 10, 12, 11], [19, 21, 4, 5], [19, 6, 4, 4]] }[kind]) add(th.floor[0], flat(w * 2, d * 2, 5), (x + w / 2) * 2, 0, (z + d / 2) * 2, th.floor[1], 0, -Math.PI / 2);

  for (const [cx, cz, w, d, h, c, k] of M.BUILDINGS) {
    const x = (cx + w / 2) * 2, z = (cz + d / 2) * 2, W = w * 2, D = d * 2, tint = PLASTER[c];
    if (k === 'box') { for (let y = 0; y < h - .5; y += 2.6) container(x + (y ? .12 : 0), z, W, D, y, 2.6, c + (y ? 1 : 0)); continue; } if (k === 'shed') { shed(x, z, W, D, h, c); continue; } if (k === 'wall') { rampart(x, z, W, D, h, c); continue; } if (k === 'cliff') { cliff(x, z, W, D, h); continue; }
    add('plaster', box(W, h, D), x, h / 2, z, tint); add('stone', box(W + .1, .5, D + .1, 2.4), x, .25, z, '#d9bf90');
    add('plaster', box(W + .24, .3, D + .24), x, h + .1, z, tint); add('plaster', box(W - .5, .06, D - .5), x, h + .26, z, '#c9ab7a'); facade(x, z, W, D, h, tint);
    if (h >= 6 && w > 3) { add('plaster', box(W * .5, 2.4, D * .55), x - W * .15, h + 1.2, z, PLASTER[(c + 1) % 3]); if (rand() < .6) add('metal', new THREE.CylinderGeometry(.6, .6, 1.2, 16), x + W * .28, h + .8, z + D * .2, '#8fa0a0'); }
  }
  M.SLABS.forEach((s, k) => archway(s, th.tint[M.ARCHES[k][6]], kind === 'fort' ? 'stone' : 'plaster'));
  for (const [cx, cz, w, d, h] of M.PLATFORMS) add('stone', box(w * 2, h, d * 2, 3), (cx + w / 2) * 2, h / 2, (cz + d / 2) * 2, { town: '#efdcb8', port: '#b9b6aa', fort: '#cf946c' }[kind]);
  M.COVER.forEach(cover); M.PALMS.forEach(([x, z]) => palm(x * 2, z * 2, 0, rr(7, 9.5)));

  if (kind === 'town') {
  // Lines strung across the streets
  const line = (a, b, sag, flags) => { const mid = a.clone().lerp(b, .5); mid.y -= sag; const cv = new THREE.QuadraticBezierCurve3(a, mid, b); add('dark', new THREE.TubeGeometry(cv, 16, .014, 4), 0, 0, 0); if (flags) for (let k = 1; k < 12; k++) { const p = cv.getPoint(k / 12), g = box(.42, .55, .012, 1); add('cloth', g, p.x, p.y - .28, p.z, ['#b4472f', '#e9d9b4', '#3f7480', '#cf9434'][k % 4], Math.atan2(b.x - a.x, b.z - a.z) + Math.PI / 2, rr(-.15, .15)); } };
  line(V(30, 5, 26), V(38, 4.7, 27), .5, 1); line(V(46, 4.7, 28), V(54, 5.3, 27), .5, 1); line(V(30, 5, 42), V(54, 6, 43), .9, 1); line(V(2, 5, 40), V(18, 5, 41), .6, 1); line(V(66, 6, 42), V(82, 5, 43), .6, 1); line(V(2, 5.6, 31), V(18, 6, 30), .5); line(V(66, 5.5, 32), V(82, 6, 30), .5); line(V(26, 5.2, 12), V(56, 4.8, 13), 1.1);

  // Rooftops, domes and a tower beyond the walls
  for (let k = 0; k < 54; k++) { const a = k / 54 * 6.283 + rr(-.05, .05), r = rr(56, 104), x = LX / 2 + Math.cos(a) * r * 1.12, z = LZ / 2 + Math.sin(a) * r * .98, w = rr(8, 15), h = rr(5, 12); if (x > -8 && x < LX + 8 && z > -8 && z < LZ + 8) continue; add('plaster', box(w, h, rr(8, 14)), x, h / 2, z, PLASTER[k % 3], rr(-.2, .2)); add('plaster', box(w * .5, 2.6, 5), x, h + 1.3, z, PLASTER[(k + 1) % 3]); for (let q = -1; q < 2; q++) add('dark', box(.9, 1.2, 15), x + q * w * .28, h * .62, z); if (k % 9 === 4) { add('plaster', new THREE.SphereGeometry(w * .34, 24, 12, 0, 6.3, 0, 1.6), x, h, z, '#d8cfae'); } }
  const tx = LX / 2 + 16, tz = -30; add('plaster', new THREE.CylinderGeometry(2.3, 2.9, 24, 20), tx, 12, tz, '#ecd9b2'); add('stone', new THREE.CylinderGeometry(3.3, 2.7, 1, 20), tx, 24, tz); add('plaster', new THREE.CylinderGeometry(1.7, 1.8, 5, 16), tx, 27, tz, '#ecd9b2'); add('metal', new THREE.SphereGeometry(1.9, 20, 12, 0, 6.3, 0, 1.6), tx, 29.4, tz, '#7fa39b');
  }
  if (kind === 'port') {
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(700, 300), new THREE.MeshStandardMaterial({ color: 0x2f5963, roughness: .18, metalness: .1 })); sea.rotation.x = -Math.PI / 2; sea.position.set(LX / 2, .02, -164); scene.add(sea);
    for (const cx of [4, 46, 84]) { const c = '#d9812f', z = -12; for (const a of [-5, 5]) for (const b of [-6, 6]) add('concrete', box(.9, 26, .9, 2), cx + a, 13, z + b, c); for (const b of [-6, 6]) add('concrete', box(11, 1, 1, 2), cx, 25.5, z + b, c); for (const a of [-2, 2]) add('concrete', box(.8, 1.1, 58, 2), cx + a, 27, z - 12, c); add('concrete', box(5, 3, 4, 2), cx, 24, z + 4, '#e8e4d6'); add('concrete', box(.6, 13, .6, 2), cx, 33, z, c); for (const s of [-1, 1]) add('concrete', box(.14, .14, 32, 1), cx, 33, z - s * 14, '#444', 0, s * .42); }
    add('metal', box(110, 11, 18, 5), LX / 2 + 10, 3, -52, '#7a2f28'); add('metal', box(110, 1, 18.4, 5), LX / 2 + 10, 8.4, -52, '#e6e2d6'); add('concrete', box(9, 16, 16, 4), LX / 2 + 56, 16, -52, '#e6e2d6'); for (let i = 0; i < 14; i++) for (let j = 0; j < 4; j++) if (rand() < .85) container(LX / 2 - 38 + i * 6.3, -52, 6, 12, 9 + j * 2.6, 2.6, Math.floor(rand() * 4));
    for (let k = 0; k < 60; k++) { const s = k % 3, x = s === 0 ? rr(-46, -8) : s === 1 ? rr(LX + 8, LX + 46) : rr(-20, LX + 20), z = s === 2 ? rr(LZ + 8, LZ + 44) : rr(-2, LZ + 20); for (let j = 0; j < 1 + rand() * 4; j++) container(x, z, 6, 2.4, j * 2.6, 2.6, Math.floor(rand() * 4)); }
    for (const [x, z] of [[14, 2.4], [70, 2.4], [2.4, 32], [81.6, 32], [30, 61.6], [56, 61.6]]) { add('metal', new THREE.CylinderGeometry(.1, .14, 11, 8), x, 5.5, z, '#8a9290'); add('metal', box(1.6, .3, .5, 1), x, 11, z, '#e8e4d6'); }
  }
  if (kind === 'fort') for (let k = 0; k < 34; k++) { const a = k / 34 * 6.283 + rr(-.06, .06), r = rr(86, 190), w = rr(12, 26), h = rr(18, 52), x = LX / 2 + Math.cos(a) * r, z = LZ / 2 + Math.sin(a) * r; for (let j = 0; j < 3; j++) boulder(x + rr(-6, 6), h * (.1 + j * .3), z + rr(-6, 6), w * (1.05 - j * .13), ['#c4714c', '#b5623f', '#d08259'][j], h / w * .36); }
  if (kind !== 'port') for (let k = 0; k < 26; k++) { const a = k / 26 * 6.283, r = rr(230, 290); add('sand', new THREE.SphereGeometry(rr(34, 60), 14, 8), LX / 2 + Math.cos(a) * r, -14, LZ / 2 + Math.sin(a) * r, kind === 'fort' ? '#b5623f' : '#d8b888', 0, 0, 0, [1.6, rr(.5, .85), 1]); }

  // Soft contact shade where walls meet the ground
  const sp = [], su = [], quad = (a, b, c, d) => { sp.push(...a, ...b, ...c, ...a, ...c, ...d); su.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1); }, reach = .85;
  for (let j = 0; j < M.GD; j++) for (let i = 0; i < M.GW; i++) { if (!M.isOpen(i, j)) continue; const y = M.cellHeight(i, j) + .008, x0 = i * 2, x1 = x0 + 2, z0 = j * 2, z1 = z0 + 2, up = (a, b) => M.cellHeight(a, b) > y + .3;
    if (up(i, j - 1)) quad([x0, y, z0], [x0, y, z0 + reach], [x1, y, z0 + reach], [x1, y, z0]); if (up(i, j + 1)) quad([x1, y, z1], [x1, y, z1 - reach], [x0, y, z1 - reach], [x0, y, z1]); if (up(i - 1, j)) quad([x0, y, z1], [x0 + reach, y, z1], [x0 + reach, y, z0], [x0, y, z0]); if (up(i + 1, j)) quad([x1, y, z0], [x1 - reach, y, z0], [x1 - reach, y, z1], [x1, y, z1]); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2)); const sc = document.createElement('canvas'); sc.width = 64; sc.height = 1; const g2 = sc.getContext('2d'), gr = g2.createLinearGradient(0, 0, 64, 0); gr.addColorStop(0, 'rgba(60,34,14,.62)'); gr.addColorStop(.35, 'rgba(60,34,14,.24)'); gr.addColorStop(1, 'rgba(60,34,14,0)'); g2.fillStyle = gr; g2.fillRect(0, 0, 64, 1);
  scene.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, side: THREE.DoubleSide })));

  // Site letters painted on the floor
  for (const s of M.SITES) { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.strokeStyle = g.fillStyle = '#b5281c'; g.lineWidth = 16; g.beginPath(); g.arc(128, 128, 104, 0, 7); g.stroke(); g.font = '900 150px Impact, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.name, 128, 138); g.globalCompositeOperation = 'destination-out'; for (let k = 0; k < 900; k++) { g.globalAlpha = Math.random() * .8; g.fillRect(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 5, 2); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const x = (s.x + s.w / 2) * 2, z = (s.z + s.d / 2) * 2, m = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: 1 })); m.rotation.x = -Math.PI / 2; m.position.set(x, M.heightAt(x, z) + .012, z); m.receiveShadow = true; scene.add(m); }

  for (const [k, list] of Object.entries(bins)) { const m = new THREE.Mesh(mergeGeometries(list), mats[k]); m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m); delete bins[k]; }
  // Storm light: a sky-coloured shell that fades in while a storm passes
  const veil = new THREE.Mesh(new THREE.SphereGeometry(360, 20, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(...th.dust), side: THREE.BackSide, transparent: true, opacity: 0, depthWrite: false, fog: false })); veil.position.set(LX / 2, 0, LZ / 2); veil.visible = false; scene.add(veil);
  const clear = new THREE.Color(th.fog), thick = new THREE.Color(...th.dust);
  return { sun, dust: th.dust, map: M.MAP, storm(k) { veil.visible = k > .01; veil.material.opacity = k; root.fog.color.copy(clear).lerp(thick, k); root.fog.near = 70 * (1 - k) + 1; root.fog.far = th.far * (1 - k) ** 2 + 24; sun.intensity = th.power * (1 - k * .75); }, dispose() { root.remove(scene); scene.traverse(o => { if (o.geometry) o.geometry.dispose(); }); env.dispose(); sun.shadow.map?.dispose(); } };
}
