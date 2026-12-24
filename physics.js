// Things that fall: bodies that go limp and react to what hit them, dropped guns, spent magazines and brass.
// It is all for show. The rules in sim.js never look at it, so every device can work it out for itself.
import * as THREE from 'three';
import { heightAt } from './map.js';

const G = 9.8, STEP = 1 / 60, V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);

// ---------- limp bodies ----------
// Fourteen weights joined by sticks. The soldier's bones are then turned to follow them.
const POINTS = ['LeftUpLeg', 'RightUpLeg', 'Neck', 'HeadTop_End', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'];
const SIZE = [.12, .12, .1, .1, .1, .1, .06, .06, .05, .05, .08, .08, .07, .07];
const STICKS = [[0, 1], [0, 4], [1, 5], [0, 5], [1, 4], [4, 5], [2, 4], [2, 5], [2, 0], [2, 1], [2, 3], [4, 6], [6, 8], [5, 7], [7, 9], [0, 10], [10, 12], [1, 11], [11, 13]];
// How close two weights may come, as a share of their distance at full stretch: joints that only fold so far
const FOLD = [[3, 4, 0, .2], [3, 5, 0, .2], [3, 0, 0, .62], [3, 1, 0, .62], [8, 4, 6, .58], [9, 5, 7, .66], [12, 0, 10, .72], [13, 1, 11, .84], [10, 4, 0, .68], [11, 5, 1, .76], [10, 11, 0, .16], [12, 13, 0, .14], [6, 1, 0, .24], [7, 0, 0, .24]];
const t1 = V(), t2 = V(), t3 = V(), t4 = V(), m1 = new THREE.Matrix4(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();

export class Ragdoll {
  // `push` is { x, y, z, power, at } for the hit that did it: a direction, a speed in m/s and the height it struck
  constructor(bones, vel, push, aim) {
    this.b = bones; this.aim = aim; this.t = 0; this.acc = 0; this.still = 0; this.asleep = false; this.keep = [];
    for (const n of ['Hips', 'Head', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg']) this.keep.push([bones[n], bones[n].quaternion.clone(), bones[n].position.clone()]);
    this.p = POINTS.map(n => V().setFromMatrixPosition(bones[n].matrixWorld)); this.old = this.p.map(q => q.clone());
    this.len = STICKS.map(([a, b]) => this.p[a].distanceTo(this.p[b])); const L = (a, b) => this.p[a].distanceTo(this.p[b]);
    this.min = FOLD.map(([a, b, via, k]) => via ? (L(a, via) + L(via, b)) * k : a === 3 && b < 2 ? (L(3, 2) + L(2, b)) * k : k);
    this.frame(q1).invert(); bones.Hips.getWorldQuaternion(q2); this.turn = q1.clone().multiply(q2); this.offset = V().setFromMatrixPosition(bones.Hips.matrixWorld).sub(this.mid(t1)).applyQuaternion(q1);
    const spin = (Math.random() - .5) * 1.2; this.p.forEach((q, i) => {
      let x = vel.x, y = vel.y, z = vel.z; x += spin * (q.z - this.p[0].z); z -= spin * (q.x - this.p[0].x);
      if (push) { const near = Math.exp(-(((q.y - push.at) / .32) ** 2)), k = push.power * (.35 + near * .9); x += push.x * k; y += push.y * k; z += push.z * k; }
      this.old[i].set(q.x - x * STEP, q.y - y * STEP, q.z - z * STEP);
    });
  }
  mid(v) { return v.addVectors(this.p[0], this.p[1]).multiplyScalar(.5); }
  frame(q) {                                             // which way the chest is facing
    const right = t2.subVectors(this.p[5], this.p[4]).add(t3.subVectors(this.p[1], this.p[0])).normalize(), up = t3.addVectors(this.p[4], this.p[5]).multiplyScalar(.5).sub(this.mid(t4)); up.addScaledVector(right, -up.dot(right)).normalize();
    this.ahead = t4.crossVectors(up, right).clone(); return q.setFromRotationMatrix(m1.makeBasis(right, up, t4.clone().negate()));
  }
  shove(x, y, z, power, reach) { this.asleep = false; this.still = 0; for (let i = 0; i < 14; i++) { const d = t1.set(this.p[i].x - x, this.p[i].y - y + .5, this.p[i].z - z), l = d.length(); if (l < reach) this.old[i].addScaledVector(d, -power * (1 - l / reach) / Math.max(.4, l) * STEP); } }
  step() {
    const { p, old } = this; let moved = 0;
    for (let i = 0; i < 14; i++) {
      const q = p[i], o = old[i], air = .995; let vx = (q.x - o.x) * air, vy = (q.y - o.y) * air, vz = (q.z - o.z) * air; const v = Math.hypot(vx, vy, vz); if (v > .22) { vx *= .22 / v; vy *= .22 / v; vz *= .22 / v; } moved = Math.max(moved, v); o.copy(q); q.x += vx; q.y += vy - G * STEP * STEP; q.z += vz;
    }
    for (let n = 0; n < 7; n++) {
      STICKS.forEach(([a, b], k) => { const A = p[a], B = p[b], d = t1.subVectors(B, A), l = d.length() || 1e-4; d.multiplyScalar((l - this.len[k]) / l * .5); A.add(d); B.sub(d); });
      FOLD.forEach(([a, b], k) => { const A = p[a], B = p[b], d = t1.subVectors(B, A), l = d.length() || 1e-4; if (l < this.min[k]) { d.multiplyScalar((l - this.min[k]) / l * .5); A.add(d); B.sub(d); } });
      if (n === 3) { this.frame(q1); for (const [h, k, f, sign] of [[0, 10, 12, 1], [1, 11, 13, 1], [4, 6, 8, -1], [5, 7, 9, -1]]) {   // knees bend forwards, elbows back
        const out = t1.addVectors(p[h], p[f]).multiplyScalar(-.5).add(p[k]).dot(this.ahead) * sign; if (out < 0) { p[k].addScaledVector(this.ahead, -out * sign * .6); p[f].addScaledVector(this.ahead, out * sign * .3); } } }
      for (let i = 0; i < 14; i++) {
        const q = p[i], o = old[i], r = SIZE[i]; let h = heightAt(q.x, q.z);
        if (h > q.y + .45) { if (heightAt(o.x, q.z) <= q.y + .45) q.x = o.x; else if (heightAt(q.x, o.z) <= q.y + .45) q.z = o.z; else { q.x = o.x; q.z = o.z; } h = heightAt(q.x, q.z); if (h > q.y + .45) continue; }
        if (q.y < h + r) { q.y = h + r; o.x += (q.x - o.x) * .09; o.z += (q.z - o.z) * .09; if (o.y > q.y) o.y = q.y + (o.y - q.y) * .1; }
      }
    }
    this.still = moved < .0045 ? this.still + STEP : 0; if (this.still > .5 || this.t > 7) this.asleep = true;
  }
  update(dt) {
    if (this.asleep) return; this.t += dt; this.acc = Math.min(this.acc + dt, .12); while (this.acc >= STEP) { this.acc -= STEP; this.step(); }
    const b = this.b, p = this.p, hips = b.Hips, at = i => p[i], to = (bone, child, i, j) => { t2.setFromMatrixPosition(b[bone].matrixWorld); this.aim(b[bone], t3.setFromMatrixPosition(b[child].matrixWorld).sub(t2).clone(), t4.subVectors(at(j), at(i)).clone()); };
    this.frame(q1); const pos = this.offset.clone().applyQuaternion(q1).add(this.mid(t1)); q1.multiply(this.turn); hips.parent.getWorldQuaternion(q2); hips.quaternion.copy(q2.invert().multiply(q1)); hips.position.copy(hips.parent.worldToLocal(pos)); hips.updateMatrixWorld(true);
    to('Head', 'HeadTop_End', 2, 3); for (const [s, a, e, h, u, k, f] of [['Left', 4, 6, 8, 0, 10, 12], ['Right', 5, 7, 9, 1, 11, 13]]) { to(s + 'Arm', s + 'ForeArm', a, e); to(s + 'ForeArm', s + 'Hand', e, h); to(s + 'UpLeg', s + 'Leg', u, k); to(s + 'Leg', s + 'Foot', k, f); }
  }
  end() { for (const [b, q, p] of this.keep) { b.quaternion.copy(q); b.position.copy(p); } }
}

// ---------- loose objects ----------
const BRASS = 48, axis = V(), flat = new THREE.Quaternion();
export class Props {
  constructor(scene) {
    this.scene = scene; this.list = []; this.brass = []; const g = new THREE.CylinderGeometry(.0055, .0055, .03, 6); g.rotateZ(Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: .9, roughness: .35 }), BRASS); this.mesh.count = 0; this.mesh.frustumCulled = false; scene.add(this.mesh); this.o = new THREE.Object3D();
  }
  // `lie` is the axis of the object that ends up pointing at the sky once it has settled
  drop(mesh, pos, quat, vel, { size = .04, life = 12, lie = V(1, 0, 0), spin = 5 } = {}) {
    mesh.position.copy(pos); mesh.quaternion.copy(quat); mesh.visible = true; this.scene.add(mesh); const r = () => (Math.random() - .5) * 2 * spin; this.list.push({ mesh, v: vel.clone(), w: V(r(), r(), r()), size, life, lie, hits: 0 }); if (this.list.length > 20) this.scene.remove(this.list.shift().mesh);
  }
  shell(x, y, z, yaw, vel) { const c = Math.cos(yaw), s = Math.sin(yaw), k = 1.6 + Math.random() * 1.1; if (this.brass.length >= BRASS) this.brass.shift(); this.brass.push({ x, y, z, vx: c * k + s * .4 + vel.vx, vy: 1.5 + Math.random(), vz: -s * k + c * .4 + vel.vz, a: Math.random() * 6, b: yaw, w: 18 + Math.random() * 22, t: 0 }); }
  shove(x, y, z, power, reach) { for (const q of this.list) { const d = t1.copy(q.mesh.position).sub(t2.set(x, y - .4, z)), l = d.length(); if (l < reach) { q.v.addScaledVector(d, power * (1 - l / reach) / Math.max(.4, l)); q.w.set(Math.random() * 12 - 6, Math.random() * 12 - 6, Math.random() * 12 - 6); q.hits = 0; } } }
  // Moves one thing for one step and bounces it off walls and the ground. Returns the speed of a landing, or 0
  fall(q, p, v, size, dt, bounce) {
    v.y -= G * dt; for (const a of ['x', 'z']) { const was = p[a]; p[a] += v[a] * dt; if (heightAt(p.x, p.z) > p.y + .12) { p[a] = was; v[a] *= -bounce; } } p.y += v.y * dt; const h = heightAt(p.x, p.z) + size; if (p.y > h) return 0;
    p.y = h; const hit = -v.y; v.y = hit > .9 ? hit * bounce : 0; const f = hit > .9 ? .65 : Math.exp(-dt * 7); v.x *= f; v.z *= f; return Math.max(hit, .001);
  }
  update(dt, heard) {
    if (!dt) return; dt = Math.min(dt, .05);
    for (const q of this.list) {
      q.life -= dt; const m = q.mesh, hit = this.fall(q, m.position, q.v, q.size, dt, .28); if (hit) { if (hit > .9) { if (q.hits++ < 3) heard?.(m.position.x, m.position.z, hit); q.w.multiplyScalar(.45); } else q.w.multiplyScalar(Math.exp(-dt * 12)); const up = axis.copy(q.lie).applyQuaternion(m.quaternion), to = t1.set(0, up.y < 0 ? -1 : 1, 0); flat.setFromUnitVectors(up, to).multiply(m.quaternion); m.quaternion.slerp(flat, Math.min(1, dt * 11)); }
      const w = q.w.length(); if (w > .05) m.quaternion.premultiply(q1.setFromAxisAngle(axis.copy(q.w).divideScalar(w), w * dt)); if (q.life < .4) m.position.y -= dt * .3; if (q.life <= 0) this.scene.remove(m);
    }
    this.list = this.list.filter(q => q.life > 0); let i = 0; const v = t3;
    for (const q of this.brass) {
      if ((q.t += dt) > 6) continue; if (!q.rest) { v.set(q.vx, q.vy, q.vz); const hit = this.fall(q, q, v, .007, dt, .38); q.vx = v.x; q.vy = v.y; q.vz = v.z; if (hit) q.w *= .5; q.a += q.w * dt; if (hit && Math.hypot(q.vx, q.vz) < .05 && !q.vy) { q.rest = true; q.a = 0; } }
      const o = this.o; o.position.set(q.x, q.y, q.z); o.rotation.set(0, q.b + q.a * .4, q.a); o.updateMatrix(); this.mesh.setMatrixAt(i++, o.matrix);
    }
    this.brass = this.brass.filter(q => q.t <= 6); this.mesh.count = i; if (i) this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { for (const q of this.list) this.scene.remove(q.mesh); this.list = []; this.brass = []; this.mesh.count = 0; }
}
