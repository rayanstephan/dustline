// Realistic soldiers: a motion-captured body with the arms, spine and legs steered to aim, hold guns, crouch and fall.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { makeGun, loadGuns } from './guns.js';
import { eyeHeight } from './sim.js';
import { Ragdoll } from './physics.js';
import { GRIPS } from './grips.js';
import { lit } from './town.js';

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
const v1 = V(), v2 = V(), v3 = V(), v4 = V(), v5 = V(), q1 = Q(), q2 = Q(), q3 = Q();
let base = null, clips = {}, skins = [], armSkins = [], armGeo = null, flatGeo = null;

export async function loadSoldier(sharp = false) {
  const px = sharp ? 2048 : 1024, pic = (src, srgb, uv = 0) => new THREE.TextureLoader().loadAsync(`surfaces/${src}.webp`).then(t => { t.flipY = false; t.channel = uv; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; });
  const [buf, normalMap, worn, ...looks] = await Promise.all([fetch('operator.glb').then(r => { if (!r.ok) throw new Error('soldier ' + r.status); return r.arrayBuffer(); }), pic(`soldier-n-${px}`), pic('soldier-r'), ...[0, 1, 2].map(k => pic(`soldier-${k}-${px}`, true)), loadGuns(sharp)]);
  const gltf = await new GLTFLoader().parseAsync(buf, ''); base = gltf.scene; for (const a of gltf.animations) clips[a.name] = a;
  // One set of camouflage gear per side: desert, urban blue and the red of the hunters
  skins = looks.slice(0, 3).map(map => lit(new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap: worn, roughness: 1, metalness: 0 }), 1.5));
  // Your own hands fill the screen, so they get a sharper sheet of their own (second set of texture coordinates)
  const [feel, ...sleeves] = await Promise.all([pic('arms-n', false, 1), ...[0, 1, 2].map(k => pic(`arms-${k}`, true, 1))]);
  armSkins = sleeves.map(map => lit(new THREE.MeshStandardMaterial({ map, normalMap: feel, roughness: .82, metalness: 0 })));
  base.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = o.receiveShadow = true; } });
  // A much simpler body with the same outline, for the flat shadows on phones
  if (!sharp) await fetch('soldier-flat.bin').then(r => r.ok ? r.arrayBuffer() : null, () => null).then(b => { if (b) base.traverse(o => { if (o.isSkinnedMesh) { flatGeo = o.geometry.clone(); flatGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(b), 1)); } }); });
  // Arms only, for the first person view
  base.traverse(o => { if (!o.isSkinnedMesh) return; const g = o.geometry, idx = g.index.array, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, keep = o.skeleton.bones.map(b => /(ForeArm|Hand)/.test(b.name) || /(Left|Right)Arm$/.test(b.name)), out = [];
    const arm = i => { let s = 0; for (const k of ['getX', 'getY', 'getZ', 'getW']) if (keep[si[k](i)]) s += sw[k](i); return s > .6; }; for (let i = 0; i < idx.length; i += 3) if (arm(idx[i]) && arm(idx[i + 1]) && arm(idx[i + 2])) out.push(idx[i], idx[i + 1], idx[i + 2]); armGeo = g.clone(); armGeo.setIndex(out); });
}

// ---------- bone helpers, all in world space ----------
function aimBone(bone, from, to) {                       // turn a bone so direction `from` becomes `to`
  q1.setFromUnitVectors(v4.copy(from).normalize(), v5.copy(to).normalize()); bone.parent.getWorldQuaternion(q2); bone.getWorldQuaternion(q3); q3.premultiply(q1); bone.quaternion.copy(q2.invert().multiply(q3)); bone.updateMatrixWorld(true);
}
function spinBone(bone, axis, angle) { q1.setFromAxisAngle(axis, angle); bone.parent.getWorldQuaternion(q2); bone.getWorldQuaternion(q3); q3.premultiply(q1); bone.quaternion.copy(q2.invert().multiply(q3)); bone.updateMatrixWorld(true); }
const pa = V(), pb = V(), pc = V(), mid = V(), dir = V(), pol = V();
function reach(a, b, c, target, pole) {                    // two-bone limb: shoulder a, elbow b, hand c
  pa.setFromMatrixPosition(a.matrixWorld); pb.setFromMatrixPosition(b.matrixWorld); pc.setFromMatrixPosition(c.matrixWorld);
  const l1 = pa.distanceTo(pb), l2 = pb.distanceTo(pc); dir.subVectors(target, pa); const d = Math.min(dir.length(), (l1 + l2) * .995); dir.normalize();
  const k = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - k * k)); pol.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize(); mid.copy(pa).addScaledVector(dir, k).addScaledVector(pol, h);
  aimBone(a, v1.subVectors(pb, pa), v2.subVectors(mid, pa)); pb.setFromMatrixPosition(b.matrixWorld); pc.setFromMatrixPosition(c.matrixWorld);
  v3.copy(pa).addScaledVector(dir, d); aimBone(b, v1.subVectors(pc, pb), v2.subVectors(v3, pb));
}

const toRoot = new THREE.Matrix4(), toFig = new THREE.Matrix4(), qRoot = Q(), qBack = Q();
// Moves o[k] towards a value with no sudden start or stop, at the same pace whatever the frame rate
const glide = (o, k, to, w, dt) => { const x = (o[k] ||= 0) - to, v = o[k + '_'] || 0, q = (v + w * x) * dt, f = Math.exp(-w * dt); o[k + '_'] = (v - w * q) * f; return o[k] = to + (x + q) * f; };
// On phones the big shadow picture is drawn once, without the soldiers. Each soldier's own shadow is its body drawn a second
// time, pressed flat onto the ground along the sun's rays. The stencil keeps overlapping limbs from darkening it twice.
function flatShade(sun) {
  const m = new THREE.MeshBasicMaterial({ color: 0x21170e, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 0, stencilZPass: THREE.IncrementStencilOp }); m.userData.floor = { value: 0 };
  m.onBeforeCompile = q => { q.uniforms.floorY = m.userData.floor; q.uniforms.sunRay = sun; q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nuniform float floorY;uniform vec3 sunRay;').replace('#include <project_vertex>', 'vec4 mvPosition=modelMatrix*vec4(transformed,1.);mvPosition.xyz-=sunRay*(max(0.,mvPosition.y-floorY)/sunRay.y);mvPosition.y=floorY+.018;mvPosition=viewMatrix*mvPosition;gl_Position=projectionMatrix*mvPosition;'); }; m.customProgramCacheKey = () => 'flat'; return m;
}
export class Soldier {
  constructor(skin, armsOnly = false) {
    this.root = new THREE.Group(); this.fig = clone(base); this.root.add(this.fig); this.b = {}; this.guns = {}; this.gun = null; this.arms = armsOnly;
    this.fig.traverse(o => { if (o.isBone || /HeadTop/.test(o.name)) this.b[o.name.replace(/^mixamorig:?/, '')] = o; if (o.isSkinnedMesh) { o.material = (armsOnly ? armSkins : skins)[skin]; if (armsOnly) { o.geometry = armGeo; o.castShadow = false; } } });
    this.mixer = new THREE.AnimationMixer(this.fig); this.act = {}; for (const n of ['Idle', 'Walk', 'Run']) { const a = this.mixer.clipAction(clips[n]); a.play(); a.weight = n === 'Idle' ? 1 : 0; this.act[n] = a; }
    this.hips = 0; this.w = [1, 0, 0]; this.dead = 0; this.kick = 0; this.fall = 0;
    this.mixer.update(0); this.trunk = ['Spine', 'Spine1', 'Spine2'].map(n => [this.b[n], this.b[n].quaternion.clone()]);
    // Fingers are posed in terms of the hand: along the knuckles, into the palm and up towards the first finger
    this.hand = {}; for (const s of ['Left', 'Right']) {
      const at = n => this.b[s + 'Hand' + n].position, d = at('Middle1').clone().normalize(), up = at('Index1').clone().sub(at('Pinky1')); up.addScaledVector(d, -up.dot(d)).normalize();
      this.hand[s] = { d, up, n: s === 'Right' ? V().crossVectors(up, d) : V().crossVectors(d, up), len: at('Middle1').length(), fingers: ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'].map(f => [1, 2, 3].map(k => this.b[`${s}Hand${f}${k}`]).filter(Boolean).map(b => ({ b, rest: b.quaternion.clone(), tip: (b.children[0]?.position || v1.set(0, 1, 0)).clone().normalize() }))) };
    }
    if (armsOnly) { this.mixer.update(0); } this.root.traverse(o => { o.userData.soldier = this; });
  }
  castFlat(sun) { this.flat = flatShade(sun); const found = []; this.fig.traverse(o => { if (o.isSkinnedMesh) found.push(o); }); for (const o of found) { const s = new THREE.SkinnedMesh(flatGeo || o.geometry, this.flat); s.bind(o.skeleton, o.bindMatrix); s.position.copy(o.position); s.quaternion.copy(o.quaternion); s.scale.copy(o.scale); s.frustumCulled = false; s.userData.flat = true; o.parent.add(s); } }
  // How dark the flat shadow is, and the height of the ground it lies on
  shadow(dark, floor) { this.flat.opacity = dark; this.flat.visible = dark > .02; this.flat.userData.floor.value = floor; }
  wear(k, size = 1) { if (this.skin !== k) { this.skin = k; this.fig.traverse(o => { if (o.isSkinnedMesh && !o.userData.flat) o.material = (this.arms ? armSkins : skins)[k]; }); } if (this.root.scale.x !== size) this.root.scale.setScalar(size); }
  // A new gun comes up from below: the old one is lowered first, so nothing changes in plain sight
  hold(id, gold) { const key = id + (gold ? '*' : ''); if (this.gunId === key) this.next = null; else if (!this.gun || this.dead) this.take(id, gold, key); else this.next = [id, gold, key]; }
  swap(dt) { if (this.next) { this.draw = Math.min(1, (this.draw || 0) + dt * 8); if (this.draw === 1) { this.take(...this.next); this.next = null; } } else this.draw = Math.max(0, (this.draw || 0) - dt * 4.2); const d = this.draw; return d * d * (3 - 2 * d); }
  take(id, gold, key) { if (this.gun) this.gun.visible = false; this.gunId = key; const g = this.guns[key] ||= makeGun(id, gold, this.arms); if (!g.parent) { this.root.add(g); if (this.flat) { const found = []; g.traverse(o => { if (o.isMesh && !o.material.transparent) found.push(o); }); for (const o of found) { const s = new THREE.Mesh(o.geometry, this.flat); s.frustumCulled = false; o.add(s); } } } g.visible = true; this.gun = g; this.draw = 1; this.grip = GRIPS[id]; this.curl(); }
  point(s, finger, ways) {                               // turn each part of a finger to its direction (along, into the palm, up)
    const h = this.hand[s], w = q2.identity(); h.fingers[finger].forEach(({ b, rest, tip }, k) => { const [x, y, z] = ways[Math.min(k, ways.length - 1)], from = q3.copy(w).multiply(rest); v4.copy(h.d).multiplyScalar(x).addScaledVector(h.n, y).addScaledVector(h.up, z).normalize(); q1.setFromUnitVectors(v5.copy(tip).applyQuaternion(from), v4); from.premultiply(q1); b.quaternion.copy(w).invert().multiply(from); w.copy(from); });
  }
  bend(s, finger, joints) { let a = 0; this.point(s, finger, joints.map(j => (a += j, [Math.cos(a), Math.sin(a), (1.4 - finger) * .025 * Math.cos(a)]))); }
  curl() { for (const [s, k] of [['Right', 'R'], ['Left', 'L']]) { const h = this.grip[k]; h.bend.forEach((j, f) => this.bend(s, f, j)); this.point(s, 4, h.thumb); } }
  // Put both hands on the gun, whose world transform is already set
  grab(right, fwd, up, support = 1) {
    const b = this.b, info = this.gun.userData, g = this.gun; g.updateMatrixWorld(true);
    const size = this.root.scale.x, way = (x, y, z) => V().addScaledVector(right, x).addScaledVector(up, y).addScaledVector(fwd, z).normalize(), put = (s, l, pole, drop) => {
      const d = way(l[3], l[4], l[5]), n = way(l[6], l[7], l[8]), at = V().set(l[0], l[1], l[2]).applyMatrix4(g.matrixWorld).addScaledVector(d, -this.hand[s].len * .01 * size).addScaledVector(up, -drop); n.addScaledVector(d, -n.dot(d)).normalize(); reach(b[s + 'Arm'], b[s + 'ForeArm'], b[s + 'Hand'], at, pole); this.wrist(s, d, n); };
    const flat = h => [...h.at, ...h.d, ...h.n], { R, L } = this.grip; put('Right', flat(R), way(.75, -1, 0), 0);
    // The left hand glides between grips and never lets go in one frame. With a knife it has nothing to hold, so in first person it stays out of sight
    const want = flat(L), soon = this.soon ?? 1; if (!info.fore && this.arms) { want[0] = -.3; want[1] = -.4; want[2] = .05; } this.fore ||= want.slice(); want.forEach((v, i) => { this.fore[i] += (v - this.fore[i]) * soon; }); put('Left', this.fore, way(-.55, -1, 0), (1 - support) * .21);
  }
  wrist(s, d, n) {                                       // knuckles point along d and the palm faces n
    const h = this.b[s + 'Hand'], pos = k => V().setFromMatrixPosition(this.b[s + 'Hand' + k].matrixWorld); aimBone(h, pos('Middle1').sub(pos('')), d); const across = pos('Index1').sub(pos('Pinky1')), want = s === 'Right' ? V().crossVectors(d, n) : V().crossVectors(n, d);
    across.addScaledVector(d, -across.dot(d)).normalize(); want.normalize(); spinBone(h, V().copy(d), Math.atan2(V().crossVectors(across, want).dot(d), across.dot(want)));
  }

  // The mixer only writes a bone when its animated value changes. Bones are steered further after it has run, so each frame
  // must start again from the animated pose, or a still figure would be twisted a little more every frame.
  pose(dt) {
    this.raw ||= ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...['Left', 'Right'].flatMap(s => ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot'].map(n => s + n))].filter(n => this.b[n]).map(n => [this.b[n], this.b[n].quaternion.clone(), this.b[n].position.clone()]);
    for (const [b, q, p] of this.raw) { b.quaternion.copy(q); b.position.copy(p); } this.mixer.update(dt); for (const [b, q, p] of this.raw) { q.copy(b.quaternion); p.copy(b.position); }
  }
  // What the figure shows follows the rules smoothly: it eases into each turn instead of copying every jump
  follow(e, dt) {
    const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), aim = this.view || e, jump = this.face === undefined || Math.hypot(e.x - this.root.position.x, e.z - this.root.position.z) > 1.5;
    if (jump) { this.face = aim.yaw; this.nod = aim.pitch; this.spin = [0, 0]; this.high = e.y; }
    else if (dt > 0) { const w = this.view ? 26 : 20; for (const [i, k, gap] of [[0, 'face', wrap(aim.yaw - this.face)], [1, 'nod', aim.pitch - this.nod]]) { const x = -gap, v = this.spin[i], q = (v + w * x) * dt, f = Math.exp(-w * dt); this.spin[i] = (v - w * q) * f; this[k] += (x + q) * f - x; } this.face = wrap(this.face); this.high = Math.abs(e.y - this.high) > .7 || !e.ground || !this.was?.ground ? e.y : this.high + (e.y - this.high) * Math.min(1, dt * 14); }
    this.root.position.set(e.x, this.high, e.z);
  }
  update(e, dt, near = true) {
    if (!e.alive) { if (!this.dead) this.root.position.set(e.x, e.y, e.z); return this.drop(e, dt, this.now); } if (this.dead) this.revive();
    this.swap(dt); const duck = glide(this, 'duck', e.duck, 22, dt); this.follow(e, dt); const face = this.face, b = this.b, speed = Math.hypot(e.vx, e.vz), s = Math.sin(face), c = Math.cos(face);
    // Legs follow the direction of travel; the body above twists back to the aim
    const rx = e.vx * c - e.vz * s, rz = e.vx * s + e.vz * c, wrap = a => Math.atan2(Math.sin(a), Math.cos(a)); let back = false; this.foot ??= face;
    if (speed > .5) { let turn = Math.atan2(-rx, -rz); if (Math.abs(turn) > (this.back ? 1.4 : 1.75)) { back = true; turn -= Math.sign(turn) * Math.PI; } { const x = this.hips - turn, q = ((this.swing || 0) + 13 * x) * dt, f = Math.exp(-13 * dt); this.swing = ((this.swing || 0) - 13 * q) * f; this.hips = turn + (x + q) * f; } this.foot = face + this.hips; this.pivot = false; this.back = back; }
    else { // Standing still: the feet stay where they are while the chest turns, then step round to catch up
      const gap = wrap(this.foot - face); if (Math.abs(gap) > .85) this.pivot = true; else if (Math.abs(gap) < .06) this.pivot = false; if (this.pivot) this.foot -= gap * Math.min(1, dt * 7); this.swing = 0; this.hips = Math.max(-1.25, Math.min(1.25, wrap(this.foot - face))); this.foot = face + this.hips; }
    // Weight: the body leans into a start, out of a stop, and the knees give when it lands
    const w0 = this.was ||= { vx: e.vx, vz: e.vz, y: e.y, vy: 0, ground: true }, ia = dt > 0 ? 1 / dt : 0, hard = Math.hypot(e.vx - w0.vx, e.vz - w0.vz) * ia, q = Math.min(1, dt * (hard > 5 ? 11 : 3.6)); this.acc ||= [0, 0]; this.acc[0] += (Math.max(-26, Math.min(26, (e.vx - w0.vx) * ia)) - this.acc[0]) * q; this.acc[1] += (Math.max(-26, Math.min(26, (e.vz - w0.vz) * ia)) - this.acc[1]) * q;
    if (e.ground && !w0.ground && w0.vy < -2) { this.dip = Math.min(.3, -w0.vy * .036); this.dipT = 0; } this.dipT = (this.dipT || 0) + dt; const u = this.dipT / .1, sink = this.dip ? this.dip * u * Math.exp(1 - u) : 0; if (dt > 0) { w0.vy = (e.y - w0.y) * ia; w0.vx = e.vx; w0.vz = e.vz; w0.y = e.y; w0.ground = e.ground; }
    const ry = face + this.hips, rs = Math.sin(ry), rc = Math.cos(ry), fwdA = -this.acc[0] * rs - this.acc[1] * rc, sideA = this.acc[0] * rc - this.acc[1] * rs; this.fig.rotation.set(glide(this, 'tipX', Math.tanh(-fwdA / 20) * (fwdA > 0 ? .34 : .3), 13, dt), 0, glide(this, 'tipZ', Math.tanh(-sideA / 20) * .3, 13, dt));
    this.fig.position.set(0, .95, 0).sub(v1.set(0, .95, 0).applyEuler(this.fig.rotation));   // the body tips around the hips, and the feet go out to the other side to push or to brake
    this.flinch = (this.flinch || 0) * Math.exp(-dt * 8);
    const run = Math.max(0, Math.min(1, (speed - 2) / 2)), move = Math.min(1, speed / 1.1), want = [1 - move, move * (1 - run), move * run]; ['Idle', 'Walk', 'Run'].forEach((n, i) => { this.w[i] += (want[i] - this.w[i]) * Math.min(1, dt * 10); this.act[n].setEffectiveWeight(this.w[i]); });
    // Walking and running share one stride, so blending between them never makes the legs stumble. The pace matches the ground covered
    // One stride of the recorded walk covers 1.6 m and of the run 2.8 m. People go faster mostly by reaching further, so the steps lengthen first and only then quicken. Starts and stops take short, quick steps
    const open = .7 + .3 * glide(this, 'open', fwdA < -7 ? .1 : move * run, fwdA < -7 ? 14 : 4.5, dt), own = 1.6 * (1 - run) + 2.81 * run, beat = Math.max((speed / 1.75) * (1 - run) + (1.08 + .085 * speed) * run, speed / own / 1.2) / (1 - run + run * open) * (1 + (this.vary || 0) * .05), rate = !e.ground ? .15 : Math.max(.3, beat) * (back ? -1 : 1); this.reachOut = Math.max(.55, Math.min(1.2, speed / own / Math.max(.3, beat))); this.stride = (((this.stride || 0) + rate * dt) % 1 + 1) % 1; for (const [n, o] of [['Walk', 0], ['Run', .1]]) { const q = this.act[n]; q.setEffectiveTimeScale(0); q.time = (this.stride + o) % 1 * q.getClip().duration; }
    this.root.rotation.y = ry; this.pose(dt); for (const [q, still] of this.trunk) q.quaternion.slerp(still, .65);   // someone aiming holds the chest steady while the legs work
    this.root.updateMatrixWorld(true); if (!near) { if (this.gun) this.place(e, dt); return; }
    this.legs(e, dt, speed, run, duck * .5 + sink, w0.vy);
    const right = V().set(c, 0, -s), p = Math.max(-1, Math.min(1, this.nod)), lean = glide(this, 'stoop', e.sprint ? -.2 : speed > 3 ? -.1 : -.04, 5, dt) + Math.sin(this.breath * 1.7) * .011 - duck * .3 - sink * .9;
    for (const n of ['Spine', 'Spine1', 'Spine2']) { spinBone(b[n], UP, (-this.hips - .38 - glide(this, 'chest', (this.stance?.turn || 0) * .6 * (1 - move), 4, dt)) / 3); spinBone(b[n], right, (p * .75 + lean) / 3); } if (Math.abs(this.flinch) > .01) { spinBone(b.Spine1, this.hitAxis, this.flinch); spinBone(b.Head, this.hitAxis, -this.flinch * .5); } spinBone(b.Head, UP, .3); spinBone(b.Head, right, -lean * .8 + p * .15);
    // The recorded run throws the chest to one side once per stride. The spine evens that out, and only a slow, small sway is left
    { const h = v1.setFromMatrixPosition(b.Hips.matrixWorld), n = v2.setFromMatrixPosition(b.Neck.matrixWorld).sub(h), away = Math.atan2(n.x * rc - n.z * rs, n.y), wish = -this.fig.rotation.z + run * .035 * Math.sin((this.stride + .2) * Math.PI * 2); spinBone(b.Spine, v3.set(-rs, 0, -rc).clone(), glide(this, 'even', Math.max(-.2, Math.min(.2, wish - away)) * run, 16, dt)); }
    this.place(e, dt);
  }
  // Feet that touch the ground stay where they are while the body travels over them, as real feet do. The recorded legs only
  // say where each foot would like to be; standing still, a foot that ends up too far away takes a small step
  legs(e, dt, speed, run, low, vy) {
    const b = this.b, root = this.root, fig = this.fig, still = 1 - Math.min(1, speed / 1.1), tx = fig.rotation.x, tz = fig.rotation.z, size = root.scale.x; this.breath = (this.breath ?? Math.random() * 9) + dt * (1 + run * .8); this.feet ||= [{ s: 'Left', x: 0, z: 0 }, { s: 'Right', x: 0, z: 0 }];
    // No two steps are quite alike
    const n = Math.floor(this.stride * 2); if (n !== this.nth) { this.nth = n; this.odd = Math.random() * 2 - 1; } glide(this, 'vary', this.odd * run, 9, dt);
    toRoot.copy(root.matrixWorld).invert(); toFig.copy(fig.matrix).invert().multiply(toRoot); root.getWorldQuaternion(qRoot); qBack.copy(qRoot).multiply(q1.copy(fig.quaternion).invert()).multiply(q2.copy(qRoot).invert());
    const hip = v1.setFromMatrixPosition(b.Hips.matrixWorld).applyMatrix4(toFig).y, far = this.reachOut * (1 + this.vary * .1) * (1 - still) + still, up = Math.max(.66, Math.min(.9, .54 + speed * .045)), moved = Math.hypot(root.position.x - (this.px ?? root.position.x), root.position.z - (this.pz ?? root.position.z)) > 1.5; this.px = root.position.x; this.pz = root.position.z;
    // Everyone stands in a way of their own: feet closer or wider, one further forward, knees more or less bent, weight on one leg. After a run or a while it changes
    if (!this.stance || still < .1 && !this.fresh || still > .9 && (this.idle = (this.idle || 0) + dt) > this.patience) { const q = () => Math.random() * 2 - 1; this.stance = { wide: q() * .5 + .55, deep: q() * .55, bend: Math.random() * .055, side: q() * .035, turn: q() * .22, nod: q() * .05 }; this.idle = 0; this.patience = 5 + Math.random() * 9; } this.fresh = still < .1;
    const st = this.stance, calm = still * (1 - Math.min(1, e.duck * 2)), hips = glide(this, 'restX', st.side * calm, 4, dt), give = glide(this, 'restY', st.bend * calm, 4, dt);
    for (const f of this.feet) {
      const A = f.A ||= V(), T = f.T ||= V(); A.setFromMatrixPosition(b[f.s + 'Foot'].matrixWorld).applyMatrix4(toFig); T.setFromMatrixPosition(b[f.s + 'ToeBase'].matrixWorld).applyMatrix4(toFig); b[f.s + 'Foot'].getWorldQuaternion(f.q ||= Q()).premultiply(qBack);
      const down = e.ground && T.y < .04; A.sub(T); if (T.y > .01) T.y = .01 + (T.y - .01) * ((up - (1 - this.open) * .2) * run + 1 - run); T.z = T.z * (far + st.deep * calm) + .07 * run - tx * (tx > 0 ? .95 : .5); T.x = T.x * (1 - run * .22) + (f.s === 'Left' ? -1 : 1) * (st.wide - .3) * .09 * calm + tz * .5; T.applyMatrix4(root.matrixWorld); A.applyQuaternion(qRoot).multiplyScalar(size);
      if (moved || !this.was) { f.x = f.z = 0; f.on = false; f.step = 0; }
      if (down) {
        if (!f.on) { f.on = true; f.lx = T.x + f.x; f.lz = T.z + f.z; } if (!f.step) { f.x = f.lx - T.x; f.z = f.lz - T.z; }
        const gap = Math.hypot(f.x, f.z), other = this.feet[f.s === 'Left' ? 1 : 0];
        if (speed > 1.2) { f.step = 0; const k = gap > .24 ? 1 - (1 - .24 / gap) * Math.min(1, dt * 16) : 1; f.x *= k; f.z *= k; f.lx = T.x + f.x; f.lz = T.z + f.z; }
        else if (!f.step && !other.step && gap > (this.pivot ? .16 : .27)) { f.step = .001; f.sx = f.x; f.sz = f.z; }
        if (f.step) { f.step = Math.min(1, f.step + dt / .26); const u = f.step, k = 1 - u * u * (3 - 2 * u); f.x = f.sx * k; f.z = f.sz * k; f.up = Math.sin(u * Math.PI) * .065; f.lx = T.x + f.x; f.lz = T.z + f.z; if (u === 1) f.step = 0; }
      } else { if (f.on) { f.vx = dt > 0 ? (f.x - f.ox) / dt : 0; f.vz = dt > 0 ? (f.z - f.oz) / dt : 0; const v = Math.hypot(f.vx, f.vz); if (v > 3) { f.vx *= 3 / v; f.vz *= 3 / v; } } f.on = false; f.step = 0; for (const [p, v] of [['x', 'vx'], ['z', 'vz']]) { const w = 14, q = ((f[v] || 0) + w * f[p]) * dt, k = Math.exp(-w * dt); f[v] = ((f[v] || 0) - w * q) * k; f[p] = (f[p] + q) * k; } }
      if (!f.step) f.up = 0; T.y += glide(f, 'rise', f.up || 0, 40, dt); f.ox = f.x; f.oz = f.z;
      T.x += f.x; T.z += f.z; A.add(T);
    }
    // The hips sink into a start, a stop or a cut, ride more level than in the recording, and shift from leg to leg at rest
    const brace = glide(this, 'brace', Math.min(1, Math.hypot(tx, tz) / .26) * .13, 15, dt), level = run * ((hip - .845) * .38 + .02 + this.vary * .008); this.lower(low + (e.ground ? brace + level : 0) + still * .012 + give, hips + (Math.sin(this.breath * .8) * .02 + Math.sin(this.breath * .31) * .014) * still);
    const knee = V().set(-Math.sin(root.rotation.y), .1, -Math.cos(root.rotation.y)), fl = this.feet[0].A, fr = this.feet[1].A; if (!e.ground) { const k = Math.max(0, Math.min(1, .5 + vy * .12)); fl.y += .12 + k * .2; fr.y += .04 + k * .12; fl.addScaledVector(knee, .1); fr.addScaledVector(knee, -.12 * k); } if (e.slideT > 0) { fl.addScaledVector(knee, .5); fr.addScaledVector(knee, .25); }
    for (const f of this.feet) { const out = (f.s === 'Left' ? -1 : 1) * .24;
      // A leg never snaps straight: close to full stretch it gives way softly
      const top = v1.setFromMatrixPosition(b[f.s + 'UpLeg'].matrixWorld), mid = v2.setFromMatrixPosition(b[f.s + 'Leg'].matrixWorld), end = v3.setFromMatrixPosition(b[f.s + 'Foot'].matrixWorld), full = top.distanceTo(mid) + mid.distanceTo(end), d = top.distanceTo(f.A), free = full * .9, rest = full * .09; if (d > free) f.A.sub(top).multiplyScalar((free + rest * (1 - Math.exp((free - d) / rest))) / d).add(top);
      reach(b[f.s + 'UpLeg'], b[f.s + 'Leg'], b[f.s + 'Foot'], f.A, v5.set(knee.x + Math.cos(root.rotation.y) * out, knee.y, knee.z - Math.sin(root.rotation.y) * out).clone()); const o = b[f.s + 'Foot']; o.parent.getWorldQuaternion(q2); o.quaternion.copy(q2.invert().multiply(f.q)); o.updateMatrixWorld(true); }
  }
  lower(d, side = 0) { const h = this.b.Hips; v1.setFromMatrixPosition(h.matrixWorld); v1.y -= d; v1.x += side * Math.cos(this.root.rotation.y); v1.z -= side * Math.sin(this.root.rotation.y); h.parent.worldToLocal(v1); h.position.copy(v1); h.updateMatrixWorld(true); }
  place(e, dt) {
    this.kick *= Math.exp(-dt * 14); const g = this.gun; if (!g) return; const kick = glide(this, 'jolt', this.kick, 45, dt), d0 = this.draw || 0, drawn = d0 * d0 * (3 - 2 * d0); const s = Math.sin(this.face), c = Math.cos(this.face), cp = Math.cos(this.nod), sp = Math.sin(this.nod), fwd = V().set(-s * cp, sp, -c * cp), right = V().set(c, 0, -s), up = V().crossVectors(right, fwd), small = g.userData.small, re = e.reload > 0 ? 1 : 0; glide(this, 're', re, 13, dt);
    // The gun is carried by the chest, but the arms soak up most of each stride's bounce
    const at = v1.setFromMatrixPosition(this.b.Spine2.matrixWorld).clone().sub(this.root.position), calm = this.carry ||= at.clone(); if (dt > 0) calm.lerp(at, Math.min(1, dt * 9)); if (calm.distanceTo(at) > .25) calm.copy(at); at.copy(calm).add(this.root.position); at.y += .2; this.soon = Math.min(1, dt * 11); const ease = (k, v, q) => (this[k] = (this[k] || 0) + (v - (this[k] || 0)) * Math.min(1, dt * q)), carry = ease('low', e.sprint || e.climb ? 1 : 0, 10);  const both = small && g.userData.fore ? 1 : 0; at.addScaledVector(right, ease('side', both ? .05 : .13, 9)).addScaledVector(fwd, ease('far', small ? .5 : .36, 9) - kick * .045).addScaledVector(up, ease('tall', both ? .075 : .03, 9) - this.re * .1);   // a pistol is held out in front of the eyes
    // Bots hold the gun lower while nothing is going on, and bring it up as soon as they see someone
    this.alert = this.kick > .05 || e.brain?.visible || e.reload > 0 ? 2.5 : Math.max(0, (this.alert || 0) - dt); const rest = glide(this, 'ready', e.bot && !small && !this.alert && !e.sprint ? 1 : 0, this.alert ? 16 : 5, dt); if (rest > .01) { at.addScaledVector(UP, -.1 * rest); fwd.addScaledVector(UP, -.5 * rest).addScaledVector(right, -.22 * rest).normalize(); up.crossVectors(right.crossVectors(fwd, UP).normalize(), fwd); }
    if (carry > .01 || drawn > .01) { at.y -= drawn * .2; fwd.addScaledVector(right, -.7 * carry).addScaledVector(UP, -.35 * carry - drawn * .8).normalize(); up.crossVectors(right.crossVectors(fwd, UP).normalize(), fwd); }
    fwd.addScaledVector(up, kick * .05 + this.re * .35).normalize(); up.crossVectors(right, fwd); if (this.stab > 0) { this.stab -= dt; at.addScaledVector(fwd, Math.sin(this.stab / .3 * Math.PI) * .3); }
    const m = new THREE.Matrix4().makeBasis(right, up, v2.copy(fwd).negate()); m.setPosition(at); g.matrixAutoUpdate = true; m.premultiply(new THREE.Matrix4().copy(this.root.matrixWorld).invert()); m.decompose(g.position, g.quaternion, g.scale); this.grab(right, fwd, up, 1 - glide(this, 'work', e.reload > .15 ? .5 + .5 * Math.sin(e.reload * 6) : 0, 16, dt));
  }
  // A hit from direction (x, y, z): the living flinch, and the dying are thrown by it
  struck(x, y, z, power, at, time) { this.push = { x, y, z, power, at, time }; this.hitAxis = V().set(z, 0, -x).normalize(); this.flinch = Math.min(.3, .07 + power * .06); }
  revive() { this.dead = 0; this.limp?.end(); this.limp = this.push = null; this.foot = undefined; this.acc = [0, 0]; this.was = null; this.dip = 0; this.face = undefined; this.carry = null; if (this.gun) this.gun.visible = true; }
  drop(e, dt, time = 0) {
    if (!this.dead) {
      this.dead = 1; this.fig.rotation.set(0, 0, 0); this.fig.position.set(0, 0, 0); this.root.rotation.y = (this.face ?? e.yaw) + this.hips; this.root.updateMatrixWorld(true); const p = this.push && time - this.push.time < .5 ? this.push : null;
      this.limp = new Ragdoll(this.b, { x: e.vx * .7, y: Math.max(-6, Math.min(1, e.vy || 0)), z: e.vz * .7 }, p, aimBone); this.push = null; if (this.gun) this.gun.visible = false;
    } this.limp.update(dt);
  }
}

// ---------- first person arms and gun ----------
export class ViewModel {
  constructor(skin) { this.scene = new THREE.Scene(); this.s = new Soldier(skin, true); this.scene.add(this.s.root); this.s.root.updateMatrixWorld(true); this.t = 0; this.kick = 0; this.sway = [0, 0]; this.turn = [0, 0]; this.stride = 0; this.ads = 0; this.draw = 0; this.re = 0; const l = new THREE.DirectionalLight(0xffe2b4, 2.6); l.position.set(1.5, 3, 1); this.light = l; this.scene.add(l, new THREE.HemisphereLight(0xcfe0f5, 0xa07c50, .7)); this.flash = new THREE.PointLight(0xffb45a, 0, 3); this.scene.add(this.flash); }
  update(e, dt, look, zoomed) {
    const s = this.s, w = e.guns[e.slot]; if (!s.gun) s.draw = 1; s.hold(w.id, w.gold); const drawn = s.swap(dt), g = s.gun, info = g.userData, speed = e.ground ? Math.hypot(e.vx, e.vz) : 0; this.stride = (this.stride || 0) + (Math.min(1, speed / 5) - (this.stride || 0)) * Math.min(1, dt * 7); this.t += dt * (1.6 + this.stride * 7.6);
    s.soon = Math.min(1, dt * 11); this.kick *= Math.exp(-dt * 13); const kick = glide(this, 'jolt', this.kick, 48, dt); glide(this, 'ads', zoomed ? 1 : 0, 22, dt); glide(this, 're', e.reload > 0 ? 1 : 0, 14, dt); this.flash.intensity *= Math.exp(-dt * 40); this.sprint = (this.sprint || 0) + ((e.sprint ? 1 : 0) - (this.sprint || 0)) * Math.min(1, dt * 9);
    // Sway follows how fast the view turns, averaged over time, so uneven frames and swipes do not shake the gun
    for (const i of [0, 1]) { const v = dt > 0 ? look[i] / dt : 0; this.turn[i] += (v - this.turn[i]) * Math.min(1, dt * 10); const want = Math.max(-.022, Math.min(.022, this.turn[i] * .005)); this.sway[i] += (want - this.sway[i]) * Math.min(1, dt * 8); } const amp = this.stride * (1 - this.ads * .85), [hx, hy, hz] = info.hold, a = this.ads, stab = this.stab > 0 ? Math.sin((this.stab -= dt) / .3 * Math.PI) : 0;
    // The gun has weight too: it lags behind starts and stops, tips in a strafe, floats in a fall and dips on landing
    const cy = Math.cos(e.yaw), sy = Math.sin(e.yaw), side = e.vx * cy - e.vz * sy, ahead = -e.vx * sy - e.vz * cy, m = this.mass ||= [0, 0, 0, 0], ease = (i, v, k) => { m[i] += (v - m[i]) * Math.min(1, dt * k); return v - m[i]; }, lim = (v, l) => Math.max(-l, Math.min(l, v)), loose = 1 - a * .85;
    const lagX = glide(this, 'slipX', lim(ease(0, side, 6) * -.0045, .018), 18, dt) * loose, lagZ = glide(this, 'slipZ', lim(ease(1, ahead, 6) * .006, .024), 18, dt) * loose; ease(2, lim(side / 5.6, 1), 6); ease(3, e.ground ? 0 : lim(-(e.vy || 0) * .006, .035), 7); this.up = (this.up || 0) + ((e.climb ? 1 : 0) - (this.up || 0)) * Math.min(1, dt * 12);
    this.dipT = (this.dipT ?? 9) + dt; const du = this.dipT / .1; this.dip = (this.hard || 0) * du * Math.exp(1 - du);
    g.position.set(hx * (1 - a) + Math.sin(this.t * .5) * .008 * amp - this.sway[0] * .5 - stab * .12, hy * (1 - a) - info.sight * a + Math.sin(this.t) * .005 * amp + this.sway[1] * .4 - drawn * .36 - this.re * .07 + Math.sin(this.t * .25) * .0015, hz + a * (info.aim ? info.aim - hz : info.small ? .04 : -.06) + kick * .045 - stab * .22); g.position.x += lagX; g.position.z += lagZ; g.position.y += m[3] * loose - this.dip * .5 * loose - this.up * .3;
    g.rotation.set(kick * .05 + drawn * -.7 + this.re * .38 - this.sway[1] * .8, this.sway[0] * 1.2 + this.sprint * .75 + stab * .4, this.re * -.42 + this.sway[0] * -1.5 + this.sprint * .25 - m[2] * .035 * loose, 'YXZ'); g.rotation.x -= this.dip * .8 * loose + this.up * .5; if (info.mag) { const k = e.reload > 0 ? Math.sin(Math.min(1, (this.span - e.reload) / this.span * 1.35) * Math.PI) : 0; info.mag.position.y = -Math.max(0, k) * .3; }
    s.root.position.set(0, -1.66, -.02); s.root.rotation.y = 0; s.pose(0); s.root.updateMatrixWorld(true); for (const n of ['Spine1', 'Spine2']) spinBone(s.b[n], UP, -.18);
    s.root.updateMatrixWorld(true); const q = g.quaternion, f = V().set(0, 0, -1).applyQuaternion(q), u = V().set(0, 1, 0).applyQuaternion(q), r = V().set(1, 0, 0).applyQuaternion(q);
    // the gun lives in camera space here, so undo the root offset
    const gp = g.position.clone(); g.position.sub(s.root.position); s.grab(r, f, u, 1 - glide(this, 'work', e.reload > .15 ? .5 + .5 * Math.sin(e.reload * 6) : 0, 16, dt)); this.muzzle = gp.addScaledVector(f, -info.muzzle).addScaledVector(u, .06);
  }
  landed(v) { this.hard = Math.min(.1, v * .011); this.dipT = 0; }
  fire(knife) { if (knife) this.stab = .3; else { this.kick = Math.min(1.6, this.kick + 1); this.flash.position.copy(this.muzzle || this.flash.position); this.flash.intensity = 5; } }
}
