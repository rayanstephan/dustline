// Weapon and pickup models. Every gun points down -z with the right hand at the origin.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { lit } from './town.js';
const mt = (color, roughness, metalness) => lit(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
// Gun parts share one photo of worn metal (tinted per material) and one of walnut
const pic = (name, srgb) => { const t = new THREE.TextureLoader().load(`surfaces/${name}.webp`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
const WORN = pic('gun', true), ROUGH = pic('gun-r'), GRAIN = pic('gun-wood', true);
const part = (color, roughness, metalness, map = WORN) => lit(new THREE.MeshStandardMaterial({ color, roughness, metalness, map, roughnessMap: ROUGH, vertexColors: true }));
const STEEL = part(0x8b8984, .62, .8), BLACK = part(0x5f5c57, .85, .1), TAN = part(0x7d6a4b, .95, 0, null), WOOD = part(0xffffff, .7, 0, GRAIN), BRIGHT = part(0xe4e8ec, .42, .95), DARK = part(0x1c1b1a, 1, 0), GLASS = mt(0x35203a, .08, .6), RED = new THREE.MeshBasicMaterial({ color: 0xff3020 });
// Texture coordinates in real size (one photo covers 25 cm) and a colour per corner: bevelled edges are rubbed brighter
function dress(m, wear) {
  const g = m.geometry, p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2), c = new Float32Array(p.count * 3), o = (p.count * .137 + Math.abs(p.getX(0) + p.getZ(0)) * 7) % 1;
  for (let i = 0; i < p.count; i++) { const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i)), [a, b] = x >= y && x >= z ? [p.getZ(i), p.getY(i)] : y >= z ? [p.getZ(i), p.getX(i)] : [p.getX(i), p.getY(i)]; uv[i * 2] = a * 4 + o; uv[i * 2 + 1] = b * 4 + o; c.fill(wear && x > .25 && x < .97 ? wear : 1, i * 3, i * 3 + 3); }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return m;
}
const side = (g, mat, pts, thick, x = 0, bevel = .004) => { const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(-z, y))), e = new THREE.ExtrudeGeometry(s, { depth: thick - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: bevel > .006 ? 4 : 2 }); e.translate(0, 0, -thick / 2 + bevel); e.rotateY(Math.PI / 2); const m = dress(new THREE.Mesh(bevel > .006 ? toCreasedNormals(e, .7) : e, mat), mat === WOOD ? 1.15 : mat === TAN ? 1.08 : 1.6); m.position.x = x; g.add(m); return m; };
const rod = (g, mat, r, z0, z1, y = 0, x = 0, r2 = r) => { const m = dress(new THREE.Mesh(new THREE.CylinderGeometry(r, r2, Math.abs(z1 - z0), 18), mat)); m.rotation.x = Math.PI / 2; m.position.set(x, y, (z0 + z1) / 2); g.add(m); return m; };
const cube = (g, mat, w, h, d, x, y, z, rx = 0) => { const m = dress(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)); m.position.set(x, y, z); m.rotation.x = rx; g.add(m); return m; };
const pin = (g, mat, r, w, y, z) => { const m = dress(new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 12), mat)); m.rotation.z = Math.PI / 2; m.position.set(0, y, z); g.add(m); return m; };   // straight through the gun, side to side
const trigger = g => side(g, STEEL, [[-.028, .02], [-.036, .02], [-.04, -.002], [-.034, -.014], [-.03, -.013], [-.033, 0]], .008, 0, .002);
const grip = (g, m) => side(g, m, [[-.02, .03], [.045, .03], [.085, -.1], [.03, -.115], [-.01, -.03]], .032);
const rail = (g, z0, z1, y) => { for (let z = z0; z > z1; z -= .018) cube(g, BLACK, .022, .007, .01, 0, y, z); };
const guard = g => { trigger(g); const m = dress(new THREE.Mesh(new THREE.TorusGeometry(.028, .004, 6, 18, Math.PI), BLACK)); m.rotation.set(0, Math.PI / 2, Math.PI); m.position.set(0, .012, -.05); g.add(m); };
// Red dot sight: a clamp, a hooded window and a turret
const dot = (g, z, y) => { cube(g, BLACK, .034, .012, .06, 0, y, z); for (const x of [-.021, .021]) side(g, BLACK, [[z + .02, y], [z + .012, y + .054], [z - .026, y + .054], [z - .034, y]], .006, x, .002); cube(g, BLACK, .046, .006, .042, 0, y + .054, z - .007); pin(g, STEEL, .007, .056, y + .012, z - .005); const l = new THREE.Mesh(new THREE.PlaneGeometry(.038, .046), LENS); l.position.set(0, y + .029, z - .02); g.add(l); const d = new THREE.Mesh(new THREE.CircleGeometry(.0013, 10), RED); d.position.set(0, y + .028, z); g.add(d); };
const LENS = new THREE.MeshStandardMaterial({ color: 0x6fa0b8, roughness: .05, metalness: .4, transparent: true, opacity: .1, depthWrite: false });
// A tube sight is part of the model; this adds only its glass and the red dot.
const glow = (g, z, y) => { const l = new THREE.Mesh(new THREE.CircleGeometry(.0156, 20), LENS); l.position.set(0, y, z - .024); g.add(l); const d = new THREE.Mesh(new THREE.CircleGeometry(.0009, 10), RED); d.position.set(0, y, z - .02); g.add(d); };

// Merge a model's parts into one mesh per material, so a match with many players stays cheap to draw
function bake(g, keep, gold) {
  g.updateMatrixWorld(true); const by = new Map(), out = new THREE.Group(); out.userData = g.userData;
  for (const m of [...g.children]) { if (m === keep) continue; m.traverse(o => { if (!o.isMesh) return; const q = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld); q.clearGroups(); for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) q.deleteAttribute(k); if (!q.attributes.color) q.setAttribute('color', new THREE.BufferAttribute(new Float32Array(q.attributes.position.count * 3).fill(1), 3)); const k = o.material, u = gold && k.userData.gold ? k.userData.gold : gold && (o.geometry.type === 'ExtrudeGeometry' || ![RED, BLACK, DARK, GLASS, LENS].includes(k)) ? GOLD : k; if (!by.has(u)) by.set(u, []); by.get(u).push(q); }); }
  for (const [m, l] of by) { const o = new THREE.Mesh(mergeGeometries(l), m); o.castShadow = true; out.add(o); } if (keep) { keep.name = 'mag'; out.add(keep); } return out;
}
const GOLD = part(0xffc648, .36, 1), stock = {};
// The pistol is a scanned real one. Until it has loaded, or if it cannot, the built one below stands in.
let scan = null;
// The long guns are modelled with their wear, markings and rounded edges baked into pictures. The built ones below stand in for them too.
const real = {}, REAL = {
  rifle: { muzzle: -.57, aim: -.095, fore: [0, .029, -.27], sight: .121 }, smg: { muzzle: -.43, aim: -.13, fore: [0, .024, -.25], sight: .134 },
  shotgun: { muzzle: -.692, aim: -.27, grip: [.004, -.018, .05], fore: [0, .005, -.31], sight: .096 }, sniper: { muzzle: -.81, grip: [0, -.022, .03], fore: [0, .02, -.3], sight: .105 },
};
async function loadReal(sharp) {
  try {
    const flat = (name, srgb) => new THREE.TextureLoader().loadAsync(`surfaces/${name}.webp`).then(t => { t.flipY = false; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; });
    const ids = Object.keys(REAL), [model, ...pics] = await Promise.all([new GLTFLoader().loadAsync('guns.glb'), ...ids.map(id => Promise.all([flat(`${id}-${sharp ? 2048 : 1024}`, true), flat(id + '-n'), flat(id + '-r')]))]);
    ids.forEach((id, i) => {
      const [map, normalMap, orm] = pics[i], look = { normalMap, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1 }, mat = lit(new THREE.MeshStandardMaterial({ map, color: 0xffecd6, envMapIntensity: .8, ...look })); mat.userData.gold = lit(new THREE.MeshStandardMaterial({ ...look, metalnessMap: null, color: 0xe8a93a, roughness: .75 }));
      const parts = kind => ['', '-mag'].map(part => { const m = model.scene.getObjectByName(id + kind + part); if (m) m.material = mat; return m; });
      real[id] = parts('-low'); real[id + 'fine'] = parts(''); if (!real[id][0]) real[id] = real[id + 'fine']; for (const k of Object.keys(stock)) if (k.startsWith(id)) delete stock[k];
    });
  } catch (e) { console.warn('Gun models did not load', e); }
}
export const loadGuns = sharp => Promise.all([loadPistol(), loadReal(sharp)]);
async function loadPistol() {
  try {
    const [m, map, normalMap, arm] = await Promise.all([new GLTFLoader().loadAsync('pistol.glb'), ...[['pistol', 1], ['pistol-n'], ['pistol-r']].map(([n, srgb]) => new THREE.TextureLoader().loadAsync(`surfaces/${n}.webp`).then(t => { t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }))]);
    const mat = lit(new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap: arm, metalnessMap: arm, metalness: 1, color: 0x98928a })); m.scene.traverse(o => { if (o.isMesh) o.material = mat; }); m.scene.rotation.y = Math.PI / 2; m.scene.position.set(0, -.01, .02); m.scene.updateMatrixWorld(true);
    scan = m.scene; for (const k of Object.keys(stock)) if (k.startsWith('pistol')) delete stock[k];
  } catch (e) { console.warn('Pistol scan did not load', e); }
}
// fine: the fully detailed one, for the player's own hands in first person
export function makeGun(id, gold = false, fine = false) { const p = stock[id + gold + fine] ||= bake(...(q => [q, q.userData.mag])(modelGun(id, fine)), gold), kept = p.userData; p.userData = {}; const c = p.clone(); p.userData = kept;   // cloning would otherwise write the whole magazine mesh out as text
  c.userData = { ...kept, mag: c.getObjectByName('mag') || null }; return c; }
function modelGun(id, fine) {
  const g = new THREE.Group(), info = { muzzle: -.5, fore: [0, .02, -.3], sight: .1, mag: null, hold: [.115, -.15, -.42] };
  if (real[id]) {
    const [body, mag] = real[id + (fine ? 'fine' : '')]; g.add(body.clone()); if (mag) g.add(info.mag = mag.clone()); if (id === 'rifle') glow(g, -.085, .1215); if (id === 'smg') glow(g, -.12, .1345);
    g.userData = Object.assign(info, { hold: [.1, -.148, -.27], aim: -.17 }, REAL[id]); return g;
  }
  if (id === 'rifle') {
    side(g, BLACK, [[.1, .05], [.1, .083], [-.17, .083], [-.17, .046], [-.02, .046]], .042); side(g, BLACK, [[.1, .046], [.1, .03], [.05, .012], [-.055, .012], [-.062, -.012], [-.145, -.012], [-.15, .046]], .038);
    cube(g, DARK, .002, .02, .062, .021, .066, -.045); cube(g, BRIGHT, .002, .013, .05, .0215, .067, -.05); side(g, BLACK, [[.02, .056], [.02, .078], [.006, .074], [.006, .058]], .01, .024, .002); rod(g, BLACK, .008, .05, .02, .062, .026); cube(g, BLACK, .034, .008, .016, 0, .084, .104);
    for (const [y, z] of [[.028, .062], [.028, -.128], [.02, .012], [.022, -.034]]) pin(g, STEEL, .0042, .0415, y, z); cube(g, STEEL, .004, .012, .016, -.021, .026, .03, .5); cube(g, STEEL, .003, .02, .012, .0205, .024, -.066);
    side(g, TAN, [[-.17, .034], [-.17, .082], [-.44, .08], [-.44, .038]], .046, 0, .007); for (let z = -.2; z > -.43; z -= .044) { for (const x of [-.0232, .0232]) cube(g, DARK, .001, .009, .03, x, .058, z); cube(g, DARK, .009, .001, .03, 0, .0335, z); } rail(g, .09, -.43, .088);
    rod(g, STEEL, .0095, -.44, -.6, .058); rod(g, STEEL, .014, -.47, -.495, .058); rod(g, BLACK, .0135, -.595, -.665, .058); for (let z = -.61; z > -.655; z -= .013) for (const x of [-.0128, .0128]) cube(g, DARK, .003, .007, .006, x, .058, z); side(g, BLACK, [[-.405, .088], [-.42, .118], [-.426, .118], [-.43, .088]], .008, 0, .002);
    rod(g, BLACK, .0145, .1, .25, .062); for (let z = .125; z < .17; z += .014) rod(g, STEEL, .0155, z, z + .004, .062); side(g, TAN, [[.18, .084], [.315, .087], [.33, -.04], [.302, -.048], [.27, .012], [.2, .032]], .038, 0, .013); side(g, BLACK, [[.318, .088], [.332, .088], [.345, -.044], [.33, -.044]], .038); grip(g, TAN); guard(g); dot(g, -.03, .098);
    info.mag = side(g, BLACK, [[-.068, .02], [-.138, .02], [-.142, -.05], [-.168, -.15], [-.1, -.168], [-.074, -.06]], .025); info.muzzle = -.67; info.fore = [0, .028, -.31]; info.sight = .126;
  }
  if (id === 'smg') {
    side(g, BLACK, [[.09, .046], [.09, .08], [-.24, .08], [-.24, .046]], .042, 0, .006); side(g, BLACK, [[.09, .042], [.09, .022], [.03, .01], [-.08, .01], [-.085, -.03], [-.138, -.03], [-.142, .012], [-.235, .024], [-.24, .042]], .037);
    cube(g, DARK, .002, .018, .05, .0212, .063, -.075); cube(g, BRIGHT, .002, .011, .042, .0216, .063, -.077); rod(g, STEEL, .005, -.13, -.17, .066, -.026); for (const [y, z] of [[.03, .068], [.026, .015], [.034, -.2]]) pin(g, STEEL, .004, .041, y, z); for (let z = -.165; z > -.23; z -= .02) for (const x of [-.0212, .0212]) cube(g, DARK, .001, .014, .009, x, .063, z);
    rod(g, STEEL, .01, -.24, -.31, .058); rod(g, BLACK, .0175, -.3, -.39, .058); for (let z = -.312; z > -.385; z -= .012) rod(g, STEEL, .0181, z, z - .003, .058); rail(g, .07, -.22, .085); grip(g, BLACK); guard(g);
    side(g, BLACK, [[-.185, .022], [-.225, .022], [-.235, -.075], [-.2, -.082]], .03, 0, .006); for (let y = -.01; y > -.07; y -= .014) cube(g, DARK, .0305, .003, .03, 0, y, -.209 + y * .12); for (const x of [-.018, .018]) rod(g, STEEL, .0045, .09, .27, .06, x); cube(g, BLACK, .046, .03, .02, 0, .058, .1); side(g, BLACK, [[.265, .085], [.285, .085], [.29, -.03], [.27, -.034]], .042, 0, .007);
    side(g, BLACK, [[-.205, .086], [-.215, .112], [-.222, .112], [-.23, .086]], .007, 0, .002); for (const x of [-.009, .009]) cube(g, BLACK, .006, .024, .012, x, .1, .05); cube(g, BLACK, .026, .01, .018, 0, .092, .05);
    info.mag = side(g, STEEL, [[-.09, .02], [-.132, .02], [-.152, -.17], [-.11, -.176]], .023); info.muzzle = -.39; info.fore = [0, -.025, -.205]; info.sight = .108;
  }
  if (id === 'shotgun') {
    side(g, STEEL, [[.1, .015], [.1, .066], [.06, .085], [-.16, .087], [-.165, .012]], .042, 0, .006); cube(g, DARK, .002, .022, .075, .0212, .06, -.075); cube(g, BRIGHT, .002, .015, .068, .0216, .061, -.077); cube(g, DARK, .026, .002, .08, 0, .011, -.09); for (const [y, z] of [[.03, .05], [.028, -.02]]) pin(g, BRIGHT, .0042, .0425, y, z); pin(g, STEEL, .005, .05, .02, .02);
    rod(g, STEEL, .0135, -.16, -.68, .068); rod(g, DARK, .0105, -.679, -.6805, .068); rod(g, STEEL, .0125, -.16, -.56, .036); rod(g, STEEL, .0145, -.55, -.575, .036); side(g, STEEL, [[-.535, .03], [-.535, .078], [-.55, .078], [-.55, .03]], .018, 0, .003); for (let z = -.17; z > -.66; z -= .03) cube(g, STEEL, .005, .006, .004, 0, .084, z); cube(g, STEEL, .008, .003, .5, 0, .0885, -.41);
    rod(g, WOOD, .025, -.25, -.44, .036); rod(g, WOOD, .021, -.236, -.25, .036, 0, .025); rod(g, WOOD, .025, -.44, -.454, .036, 0, .02); for (let z = -.275; z > -.42; z -= .014) rod(g, WOOD, .0268, z, z - .007, .036);
    side(g, WOOD, [[.095, .063], [.095, .015], [.04, .004], [.052, -.042], [.085, -.05], [.13, -.022], [.37, -.068], [.375, .048], [.2, .054], [.14, .05]], .038, 0, .014); side(g, BLACK, [[.375, .05], [.39, .05], [.386, -.07], [.37, -.07]], .037, 0, .004); guard(g); rod(g, BRIGHT, .004, -.665, -.673, .093); info.muzzle = -.69; info.fore = [0, .012, -.345]; info.sight = .092;
  }
  if (id === 'sniper') {
    side(g, TAN, [[.09, .02], [.09, .062], [-.4, .055], [-.4, .022], [-.12, .005]], .046); rod(g, STEEL, .02, .08, -.17, .07); rod(g, STEEL, .011, -.17, -.84, .07); rod(g, BLACK, .018, -.84, -.93, .07); side(g, TAN, [[.08, .06], [.14, .045], [.2, .075], [.38, .075], [.385, -.06], [.33, -.06], [.2, .005], [.08, .015]], .042, 0, .013); side(g, BLACK, [[.385, .075], [.4, .075], [.4, -.06], [.385, -.06]], .042); grip(g, TAN); guard(g);
    rod(g, BLACK, .015, .1, -.12, .128); rod(g, BLACK, .023, .1, .05, .128, 0, .019); rod(g, BLACK, .021, -.12, -.2, .128, 0, .026); rod(g, GLASS, .022, -.2, -.202, .128); for (const z of [.03, -.09]) cube(g, BLACK, .018, .04, .02, 0, .1, z); cube(g, BLACK, .012, .022, .02, 0, .15, -.01); rod(g, BRIGHT, .005, .06, .07, .06, .045); cube(g, BRIGHT, .05, .007, .007, .035, .068, .055);
    for (const s of [-1, 1]) { const m = rod(g, BLACK, .005, -.36, -.18, .012, s * .02); m.rotation.x += .05; } cube(g, DARK, .002, .016, .07, .0205, .078, -.05); for (let z = -.86; z > -.92; z -= .018) for (const x of [-.017, .017]) cube(g, DARK, .004, .01, .009, x, .07, z); for (const [y, z] of [[.03, .05], [.03, -.16]]) pin(g, STEEL, .005, .048, y, z); side(g, TAN, [[.2, .078], [.34, .078], [.33, .1], [.215, .1]], .03, 0, .007); pin(g, BLACK, .009, .05, .128, -.01); info.mag = side(g, BLACK, [[-.05, .02], [-.13, .02], [-.135, -.05], [-.055, -.05]], .03); info.muzzle = -.94; info.fore = [0, .008, -.28]; info.sight = .128;
  }
  if (id === 'pistol' && scan) {
    const c = scan.clone(); g.add(c); c.traverse(o => { if (o.isMesh && (o.name === 'mag' || o.parent.name === 'mag')) info.mag = o; }); const m = info.mag; g.updateMatrixWorld(true); const q = m.geometry.clone().applyMatrix4(m.matrixWorld); m.removeFromParent(); info.mag = new THREE.Mesh(q, m.material); g.add(info.mag);
    info.muzzle = -.16; info.fore = [-.04, -.05, .005]; info.sight = .073; info.hold = [.07, -.1, -.46]; info.small = true;
  } else if (id === 'pistol') {
    side(g, STEEL, [[.045, .03], [.05, .064], [-.15, .064], [-.155, .032]], .027); side(g, BLACK, [[.045, .032], [-.145, .032], [-.14, .018], [-.02, .008], [.01, .005], [.035, -.1], [.085, -.095], [.05, .012]], .025); guard(g); rod(g, BLACK, .007, -.15, -.158, .048); cube(g, BLACK, .004, .008, .006, 0, .068, -.145); for (const x of [-.007, .007]) cube(g, BLACK, .004, .008, .006, x, .068, .04); for (let z = .035; z > .005; z -= .007) cube(g, BLACK, .0285, .026, .002, 0, .048, z);
    info.mag = side(g, STEEL, [[.036, -.095], [.082, -.09], [.084, -.104], [.038, -.108]], .024); info.muzzle = -.16; info.fore = [-.04, -.05, .005]; info.sight = .073; info.hold = [.07, -.1, -.46]; info.small = true;
  }
  if (id === 'knife') {
    side(g, BLACK, [[.062, -.018], [.066, .012], [.03, .016], [0, .013], [-.05, .015], [-.05, -.013], [-.02, -.01], [.02, -.016]], .024, 0, .008); for (let z = -.036; z < .045; z += .012) cube(g, DARK, .0246, .02, .003, 0, .001, z); cube(g, STEEL, .02, .044, .007, 0, 0, -.054); side(g, STEEL, [[-.058, .015], [-.19, .015], [-.215, .008], [-.24, -.004], [-.21, -.004], [-.058, -.004]], .005, 0, .0015); side(g, BRIGHT, [[-.07, -.002], [-.21, -.002], [-.236, -.004], [-.205, -.014], [-.07, -.014]], .003, 0, .0012); cube(g, DARK, .0054, .003, .09, 0, .009, -.12); info.muzzle = -.2; info.fore = null; info.grip = [0, 0, 0]; info.hold = [.16, -.14, -.38]; info.small = true;
  }
  g.userData = info; return g;
}

// Each kind of loot is built once and then copied, so guns that come back during a match cost nothing to prepare
const shelf = {};
export function makeLoot(kind, gun, gold) { const p = shelf[kind + gun + gold] ||= (q => { q.traverse(o => { o.userData = {}; }); return q; })(buildLoot(kind, gun, gold)), c = p.clone(); c.userData.item = c.children[0]; return c; }
function buildLoot(kind, gun, gold) {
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
let nade = null; export const makeNade = () => (nade ||= buildNade()).clone();
function buildNade() { const g = new THREE.Group(), b = new THREE.Mesh(new THREE.SphereGeometry(.045, 16, 12), mt(0x47502f, .7, .2)); b.scale.y = 1.2; g.add(b); const t = new THREE.Mesh(new THREE.CylinderGeometry(.014, .018, .035, 10), STEEL); t.position.y = .062; g.add(t); cube(g, STEEL, .012, .07, .018, .026, .04, 0); return g; }
export function makeBomb() { const g = new THREE.Group(); cube(g, mt(0x5c5334, .8, 0), .34, .13, .24, 0, .065, 0); for (const x of [-.1, 0, .1]) { const r = rod(g, mt(0xb9a27a, .8, 0), .034, -.11, .11, .15, x); r.castShadow = true; } cube(g, BLACK, .15, .03, .1, 0, .195, 0); cube(g, new THREE.MeshBasicMaterial({ color: 0x30361c }), .1, .004, .035, 0, .212, -.02); const l = cube(g, new THREE.MeshBasicMaterial({ color: 0xff2010 }), .016, .012, .016, .05, .215, .028); g.userData.lamp = l; g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return g; }
