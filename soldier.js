// Realistic soldiers: a motion-captured body with the arms, spine and legs steered to aim, hold guns, crouch and fall.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { makeGun } from './guns.js';
import { eyeHeight } from './sim.js';

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
const v1 = V(), v2 = V(), v3 = V(), v4 = V(), v5 = V(), q1 = Q(), q2 = Q(), q3 = Q();
let base = null, clips = {}, skins = [], armGeo = null;

export async function loadSoldier() {
  const pic = (src, srgb) => new THREE.TextureLoader().loadAsync(src).then(t => { t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; });
  const [buf, col, nor] = await Promise.all([fetch('soldier.glb').then(r => { if (!r.ok) throw new Error('soldier ' + r.status); return r.arrayBuffer(); }), pic('soldier-color.jpg', true), pic('soldier-normal.jpg')]);
  const gltf = await new GLTFLoader().parseAsync(buf, ''); base = gltf.scene; for (const a of gltf.animations) clips[a.name] = a;
  // Repaint the armour plates per side: sand for one team, slate for the other
  const paint = (plate, stripe) => {
    const c = document.createElement('canvas'), im = col.image; c.width = im.width; c.height = im.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) { const r = p[i], gr = p[i + 1], b = p[i + 2]; if (r > 80 && gr < r * .35) { p[i] = stripe[0] * r / 140; p[i + 1] = stripe[1] * r / 140; p[i + 2] = stripe[2] * r / 140; } else if (r > 90 && r > b * 1.25) { const l = (r * .5 + gr * .35 + b * .15) / 185; p[i] = plate[0] * l; p[i + 1] = plate[1] * l; p[i + 2] = plate[2] * l; } }
    g.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return new THREE.MeshStandardMaterial({ map: t, normalMap: nor, roughness: .78, metalness: .08 });
  };
  skins = [paint([176, 146, 104], [214, 120, 30]), paint([70, 84, 98], [60, 150, 215]), paint([92, 30, 26], [255, 96, 20])];
  const visor = new THREE.MeshStandardMaterial({ color: 0x8a5a28, roughness: .16, metalness: 1, envMapIntensity: 1.6 });
  base.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = o.receiveShadow = true; if (/visor/i.test(o.name)) { o.material = visor; o.userData.visor = true; } } });
  // Arms only, for the first person view
  base.traverse(o => { if (!o.isSkinnedMesh || o.userData.visor) return; const g = o.geometry, idx = g.index.array, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, keep = o.skeleton.bones.map(b => /(ForeArm|Hand)/.test(b.name) || /(Left|Right)Arm$/.test(b.name)), out = [];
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

export class Soldier {
  constructor(skin, armsOnly = false) {
    this.root = new THREE.Group(); this.fig = clone(base); this.root.add(this.fig); this.b = {}; this.guns = {}; this.gun = null; this.arms = armsOnly;
    this.fig.traverse(o => { if (o.isBone) this.b[o.name.replace(/^mixamorig:?/, '')] = o; if (o.isSkinnedMesh) { if (!o.userData.visor) { o.material = skins[skin]; if (armsOnly) o.geometry = armGeo; } else if (armsOnly) o.visible = false; if (armsOnly) o.castShadow = false; } });
    this.mixer = new THREE.AnimationMixer(this.fig); this.act = {}; for (const n of ['Idle', 'Walk', 'Run']) { const a = this.mixer.clipAction(clips[n]); a.play(); a.weight = n === 'Idle' ? 1 : 0; this.act[n] = a; }
    this.hips = 0; this.w = [1, 0, 0]; this.dead = 0; this.kick = 0; this.fall = 0; this.fingers = [];
    for (const s of ['Left', 'Right']) for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) for (const k of [1, 2, 3]) { const b = this.b[`${s}Hand${f}${k}`]; if (b) this.fingers.push([b, b.quaternion.clone(), k, s]); }
    for (const [b, q, k, s] of this.fingers) b.quaternion.copy(q).multiply(q1.setFromAxisAngle(v1.set(0, 0, s === 'Left' ? 1 : -1), k === 1 ? .8 : 1.05));
    if (armsOnly) { this.mixer.update(0); } this.root.traverse(o => { o.userData.soldier = this; });
  }
  wear(k, size = 1) { if (this.skin !== k) { this.skin = k; this.fig.traverse(o => { if (o.isSkinnedMesh && !o.userData.visor) o.material = skins[k]; }); } if (this.root.scale.x !== size) this.root.scale.setScalar(size); }
  hold(id, gold) { const key = id + (gold ? '*' : ''); if (this.gunId === key) return; if (this.gun) this.gun.visible = false; this.gunId = key; const g = this.guns[key] ||= makeGun(id, gold); if (!g.parent) this.root.add(g); g.visible = true; this.gun = g; }
  // Put both hands on the gun, whose world transform is already set
  grab(right, fwd, up, support = 1) {
    const b = this.b, info = this.gun.userData, g = this.gun; g.updateMatrixWorld(true);
    const h = v3.set(0, -.045, .03).applyMatrix4(g.matrixWorld).addScaledVector(fwd, -.075).addScaledVector(right, .02).clone();
    reach(b.RightArm, b.RightForeArm, b.RightHand, h, v1.copy(up).multiplyScalar(-1).addScaledVector(right, .75).clone()); this.wrist('Right', fwd, up, right, -1);
    if (info.fore && support > .02) { const f = v3.set(...info.fore).applyMatrix4(g.matrixWorld).addScaledVector(fwd, -.075).addScaledVector(up, -.035).addScaledVector(right, -.03); if (support < 1) f.addScaledVector(up, -(1 - support) * .3); reach(b.LeftArm, b.LeftForeArm, b.LeftHand, f.clone(), v1.copy(up).multiplyScalar(-1).addScaledVector(right, -.55).clone()); this.wrist('Left', fwd, up, right, 1); }
  }
  wrist(s, fwd, up, right, sign) {                       // point the hand along the gun, palm turned in
    const h = this.b[s + 'Hand'], m = this.b[s + 'HandMiddle1'], i = this.b[s + 'HandIndex1'], p = this.b[s + 'HandPinky1']; if (!m) return; const o = V().setFromMatrixPosition(h.matrixWorld);
    aimBone(h, V().setFromMatrixPosition(m.matrixWorld).sub(o), V().copy(fwd).addScaledVector(up, s === 'Right' ? -.1 : .15).addScaledVector(right, sign * .28)); const across = V().setFromMatrixPosition(i.matrixWorld).sub(V().setFromMatrixPosition(p.matrixWorld)), want = s === 'Right' ? V().copy(up).addScaledVector(fwd, .2) : V().copy(up).multiplyScalar(.35).addScaledVector(right, 1);
    const f = V().copy(fwd); across.addScaledVector(f, -across.dot(f)).normalize(); want.addScaledVector(f, -want.dot(f)).normalize(); const a = Math.atan2(V().crossVectors(across, want).dot(f), across.dot(want)); spinBone(h, f, a);
  }

  update(e, dt, near = true) {
    const b = this.b, speed = Math.hypot(e.vx, e.vz), s = Math.sin(e.yaw), c = Math.cos(e.yaw);
    this.root.position.set(e.x, e.y, e.z);
    if (!e.alive) return this.drop(e, dt); if (this.dead) { this.dead = 0; this.fall = 0; this.fig.rotation.set(0, 0, 0); this.fig.position.set(0, 0, 0); if (this.gun) this.gun.visible = true; }
    // Legs follow the direction of travel; the body above twists back to the aim
    const rx = e.vx * c - e.vz * s, rz = e.vx * s + e.vz * c; let turn = 0, back = false;
    if (speed > .5) { turn = Math.atan2(-rx, -rz); if (Math.abs(turn) > 1.75) { back = true; turn -= Math.sign(turn) * Math.PI; } } this.hips += (turn - this.hips) * Math.min(1, dt * 9);
    const run = Math.max(0, Math.min(1, (speed - 2) / 2)), move = Math.min(1, speed / 1.1), want = [1 - move, move * (1 - run), move * run]; ['Idle', 'Walk', 'Run'].forEach((n, i) => { this.w[i] += (want[i] - this.w[i]) * Math.min(1, dt * 10); this.act[n].setEffectiveWeight(this.w[i]); });
    const dirn = back ? -1 : 1; this.act.Walk.setEffectiveTimeScale(dirn * Math.max(.4, speed / 1.7)); this.act.Run.setEffectiveTimeScale(dirn * Math.max(.5, speed / 5)); if (!e.ground) this.act.Run.setEffectiveTimeScale(.15);
    this.root.rotation.y = e.yaw + this.hips; this.mixer.update(dt); this.root.updateMatrixWorld(true); if (!near) { if (this.gun) this.place(e, dt); return; }
    // Crouch and jump: lower the hips and keep the feet planted
    const low = e.duck * .5 + (e.ground ? 0 : -.0); if (low > .01 || !e.ground) { const fl = v1.setFromMatrixPosition(b.LeftFoot.matrixWorld).clone(), fr = v1.setFromMatrixPosition(b.RightFoot.matrixWorld).clone(); this.lower(low); const knee = V().set(-Math.sin(this.root.rotation.y), .1, -Math.cos(this.root.rotation.y)); if (!e.ground) { fl.y += .22; fr.y += .1; } if (e.slideT > 0) { fl.addScaledVector(knee, .5); fr.addScaledVector(knee, .25); } reach(b.LeftUpLeg, b.LeftLeg, b.LeftFoot, fl, knee); reach(b.RightUpLeg, b.RightLeg, b.RightFoot, fr, knee); }
    const right = V().set(c, 0, -s), p = Math.max(-1, Math.min(1, e.pitch)), lean = (speed > 3 ? -.12 : -.04) - e.duck * .3;
    for (const n of ['Spine', 'Spine1', 'Spine2']) { spinBone(b[n], UP, (-this.hips - .38) / 3); spinBone(b[n], right, (p * .75 + lean) / 3); } spinBone(b.Head, UP, .3); spinBone(b.Head, right, -lean * .8 + p * .15);
    this.place(e, dt);
  }
  lower(d) { const h = this.b.Hips; v1.setFromMatrixPosition(h.matrixWorld); v1.y -= d; h.parent.worldToLocal(v1); h.position.copy(v1); h.updateMatrixWorld(true); }
  place(e, dt) {
    this.kick *= Math.exp(-dt * 14); const g = this.gun; if (!g) return; const s = Math.sin(e.yaw), c = Math.cos(e.yaw), cp = Math.cos(e.pitch), sp = Math.sin(e.pitch), fwd = V().set(-s * cp, sp, -c * cp), right = V().set(c, 0, -s), up = V().crossVectors(right, fwd), small = g.userData.small, re = e.reload > 0 ? 1 : 0; this.re = (this.re || 0) + (re - (this.re || 0)) * Math.min(1, dt * 8);
    const at = v1.setFromMatrixPosition(this.b.Spine2.matrixWorld).clone(); at.y += .2; at.addScaledVector(right, .13).addScaledVector(fwd, small ? .5 : .36 - this.kick * .06).addScaledVector(up, .03 - this.re * .1);
    if (e.sprint) { fwd.addScaledVector(right, -.7).addScaledVector(UP, -.35).normalize(); up.crossVectors(right.crossVectors(fwd, UP).normalize(), fwd); }
    fwd.addScaledVector(up, this.kick * .05 + this.re * .35).normalize(); up.crossVectors(right, fwd); if (this.stab > 0) { this.stab -= dt; at.addScaledVector(fwd, Math.sin(this.stab / .3 * Math.PI) * .3); }
    const m = new THREE.Matrix4().makeBasis(right, up, v2.copy(fwd).negate()); m.setPosition(at); g.matrixAutoUpdate = true; m.premultiply(new THREE.Matrix4().copy(this.root.matrixWorld).invert()); m.decompose(g.position, g.quaternion, g.scale); this.grab(right, fwd, up, 1 - this.re * (.5 + .5 * Math.sin(e.reload * 6)));
  }
  drop(e, dt) {
    if (!this.dead) { this.dead = 1; this.fall = 0; const t = Math.random(); this.way = t < .55 ? 1 : t < .8 ? -1 : 0; this.roll = (Math.random() - .5) * .9; if (this.gun) this.gun.visible = false; } this.fall += dt; const t = Math.min(1, this.fall / .75), k = t * t * (3 - 2 * t) + (t >= 1 ? 0 : 0), b = this.b;
    this.act.Idle.setEffectiveWeight(1); this.act.Walk.setEffectiveWeight(0); this.act.Run.setEffectiveWeight(0); if (this.fall > 2) return;
    this.fig.rotation.set(0, 0, 0); this.fig.position.set(0, 0, 0); this.mixer.update(dt * .3); this.root.updateMatrixWorld(true);
    const fw = V().set(-Math.sin(this.root.rotation.y), 0, -Math.cos(this.root.rotation.y)), rt = V().set(-fw.z, 0, fw.x), buckle = Math.sin(Math.min(1, t * 1.15) * Math.PI) * .42, fl = v1.setFromMatrixPosition(b.LeftFoot.matrixWorld).clone(), fr = v1.setFromMatrixPosition(b.RightFoot.matrixWorld).clone(); this.lower(buckle + k * .02); fr.addScaledVector(fw, k * .28); reach(b.LeftUpLeg, b.LeftLeg, b.LeftFoot, fl, fw); reach(b.RightUpLeg, b.RightLeg, b.RightFoot, fr.addScaledVector(UP, k * .1), fw);
    for (const [n, sgn] of [['LeftArm', 1], ['RightArm', -1]]) { spinBone(b[n], fw, sgn * -k * (n[0] === 'L' ? .9 : .6)); spinBone(b[n], rt, k * .5 * this.way); } spinBone(b.Head, rt, k * .35 * this.way); spinBone(b.Spine, UP, this.roll * k * .6);
    const ax = this.way || .0; this.fig.rotation.set(ax * k * 1.5, 0, ax ? this.roll * k * .4 : k * 1.5, 'YXZ'); this.fig.position.y = k * (ax > 0 ? .13 : ax < 0 ? .16 : .2);
  }
}

// ---------- first person arms and gun ----------
export class ViewModel {
  constructor(skin) { this.scene = new THREE.Scene(); this.s = new Soldier(skin, true); this.scene.add(this.s.root); this.s.root.updateMatrixWorld(true); this.t = 0; this.kick = 0; this.sway = [0, 0]; this.turn = [0, 0]; this.stride = 0; this.ads = 0; this.draw = 0; this.re = 0; const l = new THREE.DirectionalLight(0xffe2b4, 2.6); l.position.set(1.5, 3, 1); this.light = l; this.scene.add(l, new THREE.HemisphereLight(0xcfe0f5, 0xa07c50, .7)); this.flash = new THREE.PointLight(0xffb45a, 0, 3); this.scene.add(this.flash); }
  update(e, dt, look, zoomed) {
    const s = this.s, w = e.guns[e.slot], was = s.gunId; s.hold(w.id, w.gold); if (was !== s.gunId) this.draw = 1; const g = s.gun, info = g.userData, speed = e.ground ? Math.hypot(e.vx, e.vz) : 0; this.stride = (this.stride || 0) + (Math.min(1, speed / 5) - (this.stride || 0)) * Math.min(1, dt * 7); this.t += dt * (1.6 + this.stride * 7.6);
    this.kick *= Math.exp(-dt * 13); this.draw = Math.max(0, this.draw - dt * 3.4); this.ads += ((zoomed ? 1 : 0) - this.ads) * Math.min(1, dt * 13); this.re += ((e.reload > 0 ? 1 : 0) - this.re) * Math.min(1, dt * 9); this.flash.intensity *= Math.exp(-dt * 40); this.sprint = (this.sprint || 0) + ((e.sprint ? 1 : 0) - (this.sprint || 0)) * Math.min(1, dt * 9);
    // Sway follows how fast the view turns, averaged over time, so uneven frames and swipes do not shake the gun
    for (const i of [0, 1]) { const v = dt > 0 ? look[i] / dt : 0; this.turn[i] += (v - this.turn[i]) * Math.min(1, dt * 10); const want = Math.max(-.022, Math.min(.022, this.turn[i] * .005)); this.sway[i] += (want - this.sway[i]) * Math.min(1, dt * 8); } const amp = this.stride * (1 - this.ads * .85), [hx, hy, hz] = info.hold, a = this.ads, stab = this.stab > 0 ? Math.sin((this.stab -= dt) / .3 * Math.PI) : 0;
    g.position.set(hx * (1 - a) + Math.sin(this.t * .5) * .008 * amp - this.sway[0] * .5 - stab * .12, hy * (1 - a) - info.sight * a + Math.sin(this.t) * .005 * amp + this.sway[1] * .4 - this.draw * .28 - this.re * .07 + Math.sin(this.t * .25) * .0015, hz + a * (info.small ? .04 : -.06) + this.kick * .055 - stab * .22);
    g.rotation.set(this.kick * .06 + this.draw * -.7 + this.re * .38 - this.sway[1] * .8, this.sway[0] * 1.2 + this.sprint * .75 + stab * .4, this.re * -.42 + this.sway[0] * -1.5 + this.sprint * .25, 'YXZ'); if (info.mag) { const k = e.reload > 0 ? Math.sin(Math.min(1, (this.span - e.reload) / this.span * 1.35) * Math.PI) : 0; info.mag.position.y = -Math.max(0, k) * .3; }
    s.root.position.set(0, -1.72, .16); s.root.rotation.y = 0; s.mixer.update(0); s.root.updateMatrixWorld(true); for (const n of ['Spine1', 'Spine2']) spinBone(s.b[n], UP, -.18);
    s.root.updateMatrixWorld(true); const q = g.quaternion, f = V().set(0, 0, -1).applyQuaternion(q), u = V().set(0, 1, 0).applyQuaternion(q), r = V().set(1, 0, 0).applyQuaternion(q);
    // the gun lives in camera space here, so undo the root offset
    const gp = g.position.clone(); g.position.sub(s.root.position); s.grab(r, f, u, 1 - this.re * (.5 + .5 * Math.sin(e.reload * 6))); this.muzzle = gp.addScaledVector(f, -info.muzzle).addScaledVector(u, .06);
  }
  fire(knife) { if (knife) this.stab = .3; else { this.kick = Math.min(1.6, this.kick + 1); this.flash.position.copy(this.muzzle || this.flash.position); this.flash.intensity = 5; } }
}
