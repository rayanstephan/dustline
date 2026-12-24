// Realistic soldiers: a motion-captured body with the arms, spine and legs steered to aim, hold guns, crouch and fall.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { makeGun, loadGuns } from './guns.js';
import { eyeHeight } from './sim.js';
import { Ragdoll } from './physics.js';

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
const v1 = V(), v2 = V(), v3 = V(), v4 = V(), v5 = V(), q1 = Q(), q2 = Q(), q3 = Q();
let base = null, clips = {}, skins = [], armSkins = [], armGeo = null;

export async function loadSoldier(sharp = false) {
  const px = sharp ? 2048 : 1024, pic = (src, srgb, uv = 0) => new THREE.TextureLoader().loadAsync(`surfaces/${src}.webp`).then(t => { t.flipY = false; t.channel = uv; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; });
  const [buf, normalMap, worn, ...looks] = await Promise.all([fetch('operator.glb').then(r => { if (!r.ok) throw new Error('soldier ' + r.status); return r.arrayBuffer(); }), pic(`soldier-n-${px}`), pic('soldier-r'), ...[0, 1, 2].map(k => pic(`soldier-${k}-${px}`, true)), loadGuns(sharp)]);
  const gltf = await new GLTFLoader().parseAsync(buf, ''); base = gltf.scene; for (const a of gltf.animations) clips[a.name] = a;
  // One set of camouflage gear per side: desert, urban blue and the red of the hunters
  skins = looks.slice(0, 3).map(map => new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap: worn, roughness: 1, metalness: 0 }));
  // Your own hands fill the screen, so they get a sharper sheet of their own (second set of texture coordinates)
  const [feel, ...sleeves] = await Promise.all([pic('arms-n', false, 1), ...[0, 1, 2].map(k => pic(`arms-${k}`, true, 1))]);
  armSkins = sleeves.map(map => new THREE.MeshStandardMaterial({ map, normalMap: feel, roughness: .82, metalness: 0 }));
  base.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = o.receiveShadow = true; } });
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

const FIST = [1.05, 1.25, .7], TRIGGER = [.45, .75, .4], CRADLE = [.6, .8, .5], WRAP = [.85, 1, .6], THUMB_R = [.1, .3, .4], THUMB_L = [0, .1, .1];   // how far the three joints of a finger bend
// Moves o[k] towards a value with no sudden start or stop, at the same pace whatever the frame rate
const glide = (o, k, to, w, dt) => { const x = (o[k] ||= 0) - to, v = o[k + '_'] || 0, q = (v + w * x) * dt, f = Math.exp(-w * dt); o[k + '_'] = (v - w * q) * f; return o[k] = to + (x + q) * f; };
export class Soldier {
  constructor(skin, armsOnly = false) {
    this.root = new THREE.Group(); this.fig = clone(base); this.root.add(this.fig); this.b = {}; this.guns = {}; this.gun = null; this.arms = armsOnly;
    this.fig.traverse(o => { if (o.isBone || /HeadTop/.test(o.name)) this.b[o.name.replace(/^mixamorig:?/, '')] = o; if (o.isSkinnedMesh) { o.material = (armsOnly ? armSkins : skins)[skin]; if (armsOnly) { o.geometry = armGeo; o.castShadow = false; } } });
    this.mixer = new THREE.AnimationMixer(this.fig); this.act = {}; for (const n of ['Idle', 'Walk', 'Run']) { const a = this.mixer.clipAction(clips[n]); a.play(); a.weight = n === 'Idle' ? 1 : 0; this.act[n] = a; }
    this.hips = 0; this.w = [1, 0, 0]; this.dead = 0; this.kick = 0; this.fall = 0; this.fingers = [];
    this.mixer.update(0); this.trunk = ['Spine', 'Spine1', 'Spine2'].map(n => [this.b[n], this.b[n].quaternion.clone()]);
    // Which way each finger bends: towards the palm, whatever way its bone happens to be built
    this.root.updateMatrixWorld(true); const at = n => V().setFromMatrixPosition(this.b[n].matrixWorld);
    for (const s of ['Left', 'Right']) { const o = at(s + 'Hand'), d = at(s + 'HandMiddle1').sub(o).normalize(), across = at(s + 'HandIndex1').sub(at(s + 'HandPinky1')), axis = across.addScaledVector(d, -across.dot(d)).normalize().multiplyScalar(s === 'Left' ? 1 : -1).negate();
      for (const f of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']) for (const k of [1, 2, 3]) { const b = this.b[`${s}Hand${f}${k}`]; if (b) this.fingers.push([b, b.quaternion.clone(), axis.clone().applyQuaternion(b.getWorldQuaternion(Q()).invert()).normalize(), s, f, k]); } }
    if (armsOnly) { this.mixer.update(0); } this.root.traverse(o => { o.userData.soldier = this; });
  }
  wear(k, size = 1) { if (this.skin !== k) { this.skin = k; this.fig.traverse(o => { if (o.isSkinnedMesh) o.material = (this.arms ? armSkins : skins)[k]; }); } if (this.root.scale.x !== size) this.root.scale.setScalar(size); }
  // A new gun comes up from below: the old one is lowered first, so nothing changes in plain sight
  hold(id, gold) { const key = id + (gold ? '*' : ''); if (this.gunId === key) this.next = null; else if (!this.gun || this.dead) this.take(id, gold, key); else this.next = [id, gold, key]; }
  swap(dt) { if (this.next) { this.draw = Math.min(1, (this.draw || 0) + dt * 8); if (this.draw === 1) { this.take(...this.next); this.next = null; } } else this.draw = Math.max(0, (this.draw || 0) - dt * 4.2); const d = this.draw; return d * d * (3 - 2 * d); }
  take(id, gold, key) { if (this.gun) this.gun.visible = false; this.gunId = key; const g = this.guns[key] ||= makeGun(id, gold); if (!g.parent) this.root.add(g); g.visible = true; this.gun = g; this.draw = 1; this.curl(g.userData); }
  curl(info) {                                           // close the fingers round what they hold, with the first finger on the trigger
    for (const [b, q, axis, s, f, k] of this.fingers) { const bend = f === 'Thumb' ? (s === 'Left' ? THUMB_L : THUMB_R) : s === 'Left' ? (info.small ? WRAP : CRADLE) : f === 'Index' && info.fore ? TRIGGER : FIST; b.quaternion.copy(q).multiply(q1.setFromAxisAngle(axis, bend[k - 1])); }
  }
  // Put both hands on the gun, whose world transform is already set
  grab(right, fwd, up, support = 1) {
    const b = this.b, info = this.gun.userData, g = this.gun; g.updateMatrixWorld(true);
    const out = (x, y, z) => V().set(0, 0, 0).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(fwd, z).normalize(), size = this.root.scale.x, L = .092 * size, point = (l, n, d, off, along) => v3.set(...l).applyMatrix4(g.matrixWorld).addScaledVector(n, -off * size).addScaledVector(d, -along * L).clone();
    { const knife = !info.fore, d = knife ? out(-.75, -.15, .6) : out(-.12, -.12, 1), n = knife ? out(-.2, .98, 0) : out(-1, 0, -.12), h = point(info.grip || [0, -.045, .03], n, d, .033, .95); reach(b.RightArm, b.RightForeArm, b.RightHand, h, v1.copy(up).multiplyScalar(-1).addScaledVector(right, .75).clone()); this.wrist('Right', d, n); }
    let fore = info.fore, small = info.small ? 1 : 0; { const want = v1.set(...(fore || (this.arms ? [-.3, -.4, .05] : [-.2, -.12, -.02]))), soon = this.soon ?? 1; this.fore ||= want.clone(); this.fore.lerp(want, soon); fore = this.fore.toArray(); small = this.pinch = (this.pinch ?? small) + (small - (this.pinch ?? small)) * soon; support = .3 + support * .7; }   // the left hand glides between grips and never lets go in one frame
    // Under a long gun the palm faces up and the fingers come round the far side; on a pistol it wraps the other hand
    if (fore && support > .02) { const m = (x, y) => x + (y - x) * small, d = out(m(.72, .45), m(.22, .1), m(.7, .85)), n = out(m(-.1, 1), m(1, .25), m(-.1, -.4)); n.addScaledVector(d, -n.dot(d)).normalize(); const f = point(fore, n, d, m(.026, .03), m(.72, .85)); if (support < 1) f.addScaledVector(up, -(1 - support) * .3); reach(b.LeftArm, b.LeftForeArm, b.LeftHand, f, v1.copy(up).multiplyScalar(-1).addScaledVector(right, -.55).clone()); this.wrist('Left', d, n); }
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
    const w0 = this.was ||= { vx: e.vx, vz: e.vz, y: e.y, vy: 0, ground: true }, ia = dt > 0 ? 1 / dt : 0, q = Math.min(1, dt * 6); this.acc ||= [0, 0]; this.acc[0] += (Math.max(-26, Math.min(26, (e.vx - w0.vx) * ia)) - this.acc[0]) * q; this.acc[1] += (Math.max(-26, Math.min(26, (e.vz - w0.vz) * ia)) - this.acc[1]) * q;
    if (e.ground && !w0.ground && w0.vy < -2) { this.dip = Math.min(.3, -w0.vy * .036); this.dipT = 0; } this.dipT = (this.dipT || 0) + dt; const u = this.dipT / .1, sink = this.dip ? this.dip * u * Math.exp(1 - u) : 0; if (dt > 0) { w0.vy = (e.y - w0.y) * ia; w0.vx = e.vx; w0.vz = e.vz; w0.y = e.y; w0.ground = e.ground; }
    const ry = face + this.hips, rs = Math.sin(ry), rc = Math.cos(ry), fwdA = -this.acc[0] * rs - this.acc[1] * rc, sideA = this.acc[0] * rc - this.acc[1] * rs; this.fig.rotation.set(glide(this, 'tipX', -fwdA * .0065, 16, dt), 0, glide(this, 'tipZ', -sideA * .0065, 16, dt)); this.flinch = (this.flinch || 0) * Math.exp(-dt * 8);
    const run = Math.max(0, Math.min(1, (speed - 2) / 2)), move = Math.max(this.pivot ? .55 : 0, Math.min(1, speed / 1.1)), want = [1 - move, move * (1 - run), move * run]; ['Idle', 'Walk', 'Run'].forEach((n, i) => { this.w[i] += (want[i] - this.w[i]) * Math.min(1, dt * 10); this.act[n].setEffectiveWeight(this.w[i]); });
    // Walking and running share one stride, so blending between them never makes the legs stumble. The pace matches the ground covered
    const pace = (speed / 1.92 / 1.03 * (1 - run) + speed / 4.5 / .7 * run), rate = !e.ground ? .15 : Math.max(this.pivot ? .95 : .3, pace) * (back ? -1 : 1); this.stride = (((this.stride || 0) + rate * dt) % 1 + 1) % 1; for (const [n, o] of [['Walk', 0], ['Run', .1]]) { const q = this.act[n]; q.setEffectiveTimeScale(0); q.time = (this.stride + o) % 1 * q.getClip().duration; }
    this.root.rotation.y = ry; this.pose(dt); for (const [q, still] of this.trunk) q.quaternion.slerp(still, .65);   // someone aiming holds the chest steady while the legs work
    this.root.updateMatrixWorld(true); if (!near) { if (this.gun) this.place(e, dt); return; }
    // Crouch and jump: lower the hips and keep the feet planted
    const low = duck * .5 + sink; if (low > .01 || !e.ground) { const fl = v1.setFromMatrixPosition(b.LeftFoot.matrixWorld).clone(), fr = v1.setFromMatrixPosition(b.RightFoot.matrixWorld).clone(); this.lower(low); const knee = V().set(-Math.sin(this.root.rotation.y), .1, -Math.cos(this.root.rotation.y)); if (!e.ground) { const up = Math.max(0, Math.min(1, .5 + w0.vy * .12)); fl.y += .12 + up * .2; fr.y += .04 + up * .12; fl.addScaledVector(knee, .1); fr.addScaledVector(knee, -.12 * up); } if (e.slideT > 0) { fl.addScaledVector(knee, .5); fr.addScaledVector(knee, .25); } reach(b.LeftUpLeg, b.LeftLeg, b.LeftFoot, fl, knee); reach(b.RightUpLeg, b.RightLeg, b.RightFoot, fr, knee); }
    const right = V().set(c, 0, -s), p = Math.max(-1, Math.min(1, this.nod)), lean = glide(this, 'stoop', speed > 3 ? -.12 : -.04, 9, dt) - duck * .3 - sink * .9;
    for (const n of ['Spine', 'Spine1', 'Spine2']) { spinBone(b[n], UP, (-this.hips - .38) / 3); spinBone(b[n], right, (p * .75 + lean) / 3); } if (Math.abs(this.flinch) > .01) { spinBone(b.Spine1, this.hitAxis, this.flinch); spinBone(b.Head, this.hitAxis, -this.flinch * .5); } spinBone(b.Head, UP, .3); spinBone(b.Head, right, -lean * .8 + p * .15);
    this.place(e, dt);
  }
  lower(d) { const h = this.b.Hips; v1.setFromMatrixPosition(h.matrixWorld); v1.y -= d; h.parent.worldToLocal(v1); h.position.copy(v1); h.updateMatrixWorld(true); }
  place(e, dt) {
    this.kick *= Math.exp(-dt * 14); const g = this.gun; if (!g) return; const kick = glide(this, 'jolt', this.kick, 45, dt), d0 = this.draw || 0, drawn = d0 * d0 * (3 - 2 * d0); const s = Math.sin(this.face), c = Math.cos(this.face), cp = Math.cos(this.nod), sp = Math.sin(this.nod), fwd = V().set(-s * cp, sp, -c * cp), right = V().set(c, 0, -s), up = V().crossVectors(right, fwd), small = g.userData.small, re = e.reload > 0 ? 1 : 0; glide(this, 're', re, 13, dt);
    // The gun is carried by the chest, but the arms soak up most of each stride's bounce
    const at = v1.setFromMatrixPosition(this.b.Spine2.matrixWorld).clone().sub(this.root.position), calm = this.carry ||= at.clone(); if (dt > 0) calm.lerp(at, Math.min(1, dt * 9)); if (calm.distanceTo(at) > .25) calm.copy(at); at.copy(calm).add(this.root.position); at.y += .2; this.soon = Math.min(1, dt * 11); const ease = (k, v, q) => (this[k] = (this[k] || 0) + (v - (this[k] || 0)) * Math.min(1, dt * q)), carry = ease('low', e.sprint || e.climb ? 1 : 0, 10);  at.addScaledVector(right, .13).addScaledVector(fwd, ease('far', small ? .5 : .36, 9) - kick * .045).addScaledVector(up, .03 - this.re * .1);
    if (carry > .01 || drawn > .01) { at.y -= drawn * .2; fwd.addScaledVector(right, -.7 * carry).addScaledVector(UP, -.35 * carry - drawn * .8).normalize(); up.crossVectors(right.crossVectors(fwd, UP).normalize(), fwd); }
    fwd.addScaledVector(up, kick * .05 + this.re * .35).normalize(); up.crossVectors(right, fwd); if (this.stab > 0) { this.stab -= dt; at.addScaledVector(fwd, Math.sin(this.stab / .3 * Math.PI) * .3); }
    const m = new THREE.Matrix4().makeBasis(right, up, v2.copy(fwd).negate()); m.setPosition(at); g.matrixAutoUpdate = true; m.premultiply(new THREE.Matrix4().copy(this.root.matrixWorld).invert()); m.decompose(g.position, g.quaternion, g.scale); this.grab(right, fwd, up, 1 - glide(this, 'work', e.reload > .15 ? .5 + .5 * Math.sin(e.reload * 6) : 0, 16, dt));
  }
  // A hit from direction (x, y, z): the living flinch, and the dying are thrown by it
  struck(x, y, z, power, at, time) { this.push = { x, y, z, power, at, time }; this.hitAxis = V().set(z, 0, -x).normalize(); this.flinch = Math.min(.3, .07 + power * .06); }
  revive() { this.dead = 0; this.limp?.end(); this.limp = this.push = null; this.foot = undefined; this.acc = [0, 0]; this.was = null; this.dip = 0; this.face = undefined; this.carry = null; if (this.gun) this.gun.visible = true; }
  drop(e, dt, time = 0) {
    if (!this.dead) {
      this.dead = 1; this.fig.rotation.set(0, 0, 0); this.root.rotation.y = (this.face ?? e.yaw) + this.hips; this.root.updateMatrixWorld(true); const p = this.push && time - this.push.time < .5 ? this.push : null;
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
