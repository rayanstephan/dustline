// Weapon and pickup models. Every gun points down -z with the right hand at the origin.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
const mt = (color, roughness, metalness) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const STEEL = mt(0x2c2e31, .42, .75), BLACK = mt(0x1a1b1d, .7, .15), TAN = mt(0x7a6443, .75, .05), WOOD = mt(0x6d4122, .55, .05), BRIGHT = mt(0xaab0b5, .28, .9), GLASS = mt(0x35203a, .08, .6), RED = new THREE.MeshBasicMaterial({ color: 0xff3020 });
const side = (g, mat, pts, thick, x = 0, bevel = .004) => { const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(-z, y))), e = new THREE.ExtrudeGeometry(s, { depth: thick - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 }); e.translate(0, 0, -thick / 2 + bevel); e.rotateY(Math.PI / 2); const m = new THREE.Mesh(e, mat); m.position.x = x; g.add(m); return m; };
const rod = (g, mat, r, z0, z1, y = 0, x = 0, r2 = r) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r2, Math.abs(z1 - z0), 14), mat); m.rotation.x = Math.PI / 2; m.position.set(x, y, (z0 + z1) / 2); g.add(m); return m; };
const cube = (g, mat, w, h, d, x, y, z, rx = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.x = rx; g.add(m); return m; };
const grip = (g, m) => side(g, m, [[-.02, .03], [.045, .03], [.085, -.1], [.03, -.115], [-.01, -.03]], .032);
const rail = (g, z0, z1, y) => { for (let z = z0; z > z1; z -= .018) cube(g, BLACK, .022, .007, .01, 0, y, z); };
const guard = g => { const m = new THREE.Mesh(new THREE.TorusGeometry(.028, .004, 6, 14, Math.PI), BLACK); m.rotation.set(0, Math.PI / 2, Math.PI); m.position.set(0, .012, -.05); g.add(m); };
const dot = (g, z, y) => { cube(g, BLACK, .034, .012, .06, 0, y, z); const r = new THREE.Mesh(new THREE.TorusGeometry(.02, .004, 8, 22), BLACK); r.position.set(0, y + .028, z); g.add(r); const d = new THREE.Mesh(new THREE.CircleGeometry(.0013, 10), RED); d.position.set(0, y + .028, z); g.add(d); };

// Merge a model's parts into one mesh per material, so a match with many players stays cheap to draw
function bake(g, keep, gold) {
  g.updateMatrixWorld(true); const by = new Map(), out = new THREE.Group(); out.userData = g.userData;
  for (const m of [...g.children]) { if (m === keep) continue; m.traverse(o => { if (!o.isMesh) return; const q = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld); q.clearGroups(); for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); const k = o.material, u = gold && (o.geometry.type === 'ExtrudeGeometry' || ![RED, BLACK, GLASS].includes(k)) ? GOLD : k; if (!by.has(u)) by.set(u, []); by.get(u).push(q); }); }
  for (const [m, l] of by) { const o = new THREE.Mesh(mergeGeometries(l), m); o.castShadow = true; out.add(o); } if (keep) { keep.name = 'mag'; out.add(keep); } return out;
}
const GOLD = mt(0xd9a531, .24, 1), stock = {};
export function makeGun(id, gold = false) { const p = stock[id + gold] ||= bake(...(q => [q, q.userData.mag])(modelGun(id)), gold), c = p.clone(); c.userData = { ...p.userData, mag: c.getObjectByName('mag') || null }; return c; }
function modelGun(id) {
  const g = new THREE.Group(), info = { muzzle: -.5, fore: [0, .02, -.3], sight: .1, mag: null, hold: [.115, -.15, -.42] };
  if (id === 'rifle') {
    side(g, BLACK, [[.1, .035], [.1, .085], [-.17, .085], [-.17, .03], [-.12, .012], [.02, .012]], .046); side(g, TAN, [[-.17, .032], [-.17, .08], [-.44, .076], [-.44, .036]], .048); rail(g, .08, -.42, .089);
    rod(g, STEEL, .0095, -.44, -.6, .056); rod(g, BLACK, .014, -.6, -.66, .056); cube(g, BLACK, .008, .04, .012, 0, .09, -.42);
    rod(g, BLACK, .014, .1, .2, .062); side(g, TAN, [[.17, .082], [.33, .085], [.335, -.045], [.305, -.05], [.27, .025], [.17, .04]], .036); grip(g, TAN); guard(g); dot(g, -.03, .098);
    info.mag = side(g, STEEL, [[-.075, .02], [-.135, .02], [-.165, -.15], [-.105, -.165]], .026); info.muzzle = -.67; info.fore = [0, .028, -.31]; info.sight = .126;
  }
  if (id === 'smg') {
    side(g, BLACK, [[.09, .02], [.09, .08], [-.24, .08], [-.24, .025], [-.15, .01]], .044); rod(g, STEEL, .01, -.24, -.31, .052); rod(g, BLACK, .017, -.31, -.38, .052); rail(g, .07, -.22, .084); grip(g, BLACK); guard(g);
    side(g, BLACK, [[-.19, .02], [-.225, .02], [-.235, -.075], [-.2, -.08]], .03); for (const x of [-.018, .018]) rod(g, STEEL, .004, .09, .27, .06, x); side(g, BLACK, [[.27, .085], [.285, .085], [.285, -.03], [.265, -.03]], .044);
    cube(g, BLACK, .006, .022, .006, 0, .1, -.22); for (const x of [-.008, .008]) cube(g, BLACK, .005, .022, .006, x, .1, .05); info.mag = side(g, STEEL, [[-.09, .02], [-.13, .02], [-.15, -.17], [-.11, -.175]], .024); info.muzzle = -.39; info.fore = [0, -.025, -.205]; info.sight = .108;
  }
  if (id === 'shotgun') {
    side(g, STEEL, [[.1, .015], [.1, .07], [.06, .085], [-.16, .085], [-.16, .012]], .044); rod(g, STEEL, .013, -.16, -.68, .068); rod(g, STEEL, .0125, -.16, -.55, .036); rod(g, WOOD, .026, -.25, -.44, .036); for (let z = -.27; z > -.43; z -= .022) rod(g, BLACK, .0265, z, z - .004, .036);
    side(g, WOOD, [[.09, .065], [.09, .015], [.03, .005], [.05, -.045], [.12, -.03], [.38, -.07], [.385, .05], [.2, .055]], .036, 0, .008); guard(g); rod(g, BRIGHT, .004, -.665, -.673, .087); info.muzzle = -.69; info.fore = [0, .012, -.345]; info.sight = .092;
  }
  if (id === 'sniper') {
    side(g, TAN, [[.09, .02], [.09, .062], [-.4, .055], [-.4, .022], [-.12, .005]], .046); rod(g, STEEL, .02, .08, -.17, .07); rod(g, STEEL, .011, -.17, -.84, .07); rod(g, BLACK, .018, -.84, -.93, .07); side(g, TAN, [[.08, .06], [.14, .045], [.2, .075], [.38, .075], [.385, -.06], [.33, -.06], [.2, .005], [.08, .015]], .04); side(g, BLACK, [[.385, .075], [.4, .075], [.4, -.06], [.385, -.06]], .042); grip(g, TAN); guard(g);
    rod(g, BLACK, .015, .1, -.12, .128); rod(g, BLACK, .023, .1, .05, .128, 0, .019); rod(g, BLACK, .021, -.12, -.2, .128, 0, .026); rod(g, GLASS, .022, -.2, -.202, .128); for (const z of [.03, -.09]) cube(g, BLACK, .018, .04, .02, 0, .1, z); cube(g, BLACK, .012, .022, .02, 0, .15, -.01); rod(g, BRIGHT, .005, .06, .07, .06, .045); cube(g, BRIGHT, .05, .007, .007, .035, .068, .055);
    for (const s of [-1, 1]) { const m = rod(g, BLACK, .005, -.36, -.18, .012, s * .02); m.rotation.x += .05; } info.mag = side(g, BLACK, [[-.05, .02], [-.13, .02], [-.135, -.05], [-.055, -.05]], .03); info.muzzle = -.94; info.fore = [0, .008, -.28]; info.sight = .128;
  }
  if (id === 'pistol') {
    side(g, STEEL, [[.045, .03], [.05, .064], [-.15, .064], [-.155, .032]], .027); side(g, BLACK, [[.045, .032], [-.145, .032], [-.14, .018], [-.02, .008], [.01, .005], [.035, -.1], [.085, -.095], [.05, .012]], .025); guard(g); rod(g, BLACK, .007, -.15, -.158, .048); cube(g, BLACK, .004, .008, .006, 0, .068, -.145); for (const x of [-.007, .007]) cube(g, BLACK, .004, .008, .006, x, .068, .04); for (let z = .035; z > .005; z -= .007) cube(g, BLACK, .0285, .026, .002, 0, .048, z);
    info.mag = side(g, STEEL, [[.036, -.095], [.082, -.09], [.084, -.104], [.038, -.108]], .024); info.muzzle = -.16; info.fore = [-.022, -.03, .02]; info.sight = .073; info.hold = [.07, -.1, -.46]; info.small = true;
  }
  if (id === 'knife') {
    side(g, BLACK, [[.06, -.012], [.06, .014], [-.05, .014], [-.05, -.012]], .022, 0, .005); cube(g, STEEL, .03, .045, .008, 0, 0, -.055); side(g, BRIGHT, [[-.058, .014], [-.2, .014], [-.235, -.004], [-.21, -.013], [-.058, -.014]], .005, 0, .0018); info.muzzle = -.2; info.fore = null; info.hold = [.16, -.14, -.38]; info.small = true;
  }
  g.userData = info; return g;
}

export function makeLoot(kind, gun, gold) {
  const root = new THREE.Group(), g = new THREE.Group(); root.add(g); let tint = 0xffd27a;
  if (kind === 'gun') { const m = makeGun(gun, gold); m.rotation.z = Math.PI / 2 * .0; m.position.z = .12; g.add(m); g.scale.setScalar(1.25); tint = { sniper: 0xe0a030, rifle: 0x4fa3e0, shotgun: 0x7cc46a, smg: 0x7cc46a }[gun] || 0xffffff; if (gold) tint = 0xffc21f; }
  if (kind === 'med') { const w = mt(0xe9e6dc, .6, 0); cube(g, w, .42, .28, .16, 0, 0, 0); const r = mt(0xc22a22, .6, 0); for (const z of [.082, -.082]) { cube(g, r, .16, .05, .004, 0, 0, z); cube(g, r, .05, .16, .004, 0, 0, z); } cube(g, BLACK, .12, .03, .03, 0, .16, 0); tint = 0xe05548; }
  if (kind === 'armor') { const v = mt(0x3d4a3a, .85, 0); side(g, v, [[-.05, .2], [.05, .2], [.08, 0], [.07, -.22], [-.07, -.22], [-.08, 0]], .36, 0, .02); for (const x of [-.11, 0, .11]) cube(g, BLACK, .08, .12, .05, x, -.08, -.09); for (const x of [-.12, .12]) cube(g, v, .06, .12, .12, x, .22, 0); tint = 0x57a0e8; }
  if (kind === 'ammo') { const v = mt(0x56613b, .6, .3); cube(g, v, .22, .24, .4, 0, 0, 0); cube(g, STEEL, .23, .03, .41, 0, .12, 0); cube(g, BLACK, .03, .03, .16, 0, .16, 0); tint = 0xd9c25a; }
  if (kind === 'nade') { g.add(makeNade()); g.scale.setScalar(2); tint = 0x9fbf5a; }
  const ring = new THREE.Mesh(new THREE.RingGeometry(.44, .52, 40), new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: .85, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = .03; root.add(ring);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.46, .46, gold ? 9 : 1.3, 28, 1, true), new THREE.ShaderMaterial({ uniforms: { c: { value: new THREE.Color(tint) } }, vertexShader: `varying float h;void main(){h=position.y/${gold ? '9.' : '1.3'}+.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`, fragmentShader: 'uniform vec3 c;varying float h;void main(){gl_FragColor=vec4(c,.3*pow(1.-h,2.));}', transparent: true, side: THREE.DoubleSide, depthWrite: false })); beam.position.y = gold ? 4.5 : .67; root.add(beam);
  g.position.y = .62; root.userData.item = g; return root;
}
export function makeNade() { const g = new THREE.Group(), b = new THREE.Mesh(new THREE.SphereGeometry(.045, 16, 12), mt(0x47502f, .7, .2)); b.scale.y = 1.2; g.add(b); const t = new THREE.Mesh(new THREE.CylinderGeometry(.014, .018, .035, 10), STEEL); t.position.y = .062; g.add(t); cube(g, STEEL, .012, .07, .018, .026, .04, 0); return g; }
export function makeBomb() { const g = new THREE.Group(); cube(g, mt(0x5c5334, .8, 0), .34, .13, .24, 0, .065, 0); for (const x of [-.1, 0, .1]) { const r = rod(g, mt(0xb9a27a, .8, 0), .034, -.11, .11, .15, x); r.castShadow = true; } cube(g, BLACK, .15, .03, .1, 0, .195, 0); cube(g, new THREE.MeshBasicMaterial({ color: 0x30361c }), .1, .004, .035, 0, .212, -.02); const l = cube(g, new THREE.MeshBasicMaterial({ color: 0xff2010 }), .016, .012, .016, .05, .215, .028); g.userData.lamp = l; g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return g; }
