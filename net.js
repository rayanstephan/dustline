// Private rooms. One player hosts and runs the match; the others connect straight to them with a six-letter code.
// PeerJS only introduces the players to each other. Each device moves and shoots for its own player, so
// aiming never waits for the network; the host decides health, pickups, the bomb, scores and bots.
import { Sim, GUNS, eyeHeight } from './sim.js';

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ', LIB = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js', PREFIX = 'dustline-room-', MAX = 10;
export const SPLIT = new Set(['bomb', 'tdm', 'point']);          // modes where players pick a team
export const cleanCode = s => (s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6);
const newCode = () => [...crypto.getRandomValues(new Uint32Array(6))].map(n => LETTERS[n % LETTERS.length]).join('');
const lib = () => window.Peer ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = LIB; s.onload = ok; s.onerror = () => no(new Error('Could not load the online part. Check your connection and try again.')); document.head.append(s); });
const r2 = n => Math.round(n * 100) / 100, r3 = n => Math.round(n * 1000) / 1000, num = (v, d = 0) => Number.isFinite(v) ? v : d, turnTo = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const LOCAL = new Set(['shot', 'step', 'jump', 'land', 'slide', 'swap', 'reload', 'dry']);   // things a player's own device already showed

// ---------- the match, squeezed into small messages ----------
function pack(sim, n) {
  return { k: 's', n, t: r3(sim.time), p: sim.phase, c: r2(sim.clock), sc: sim.score, ch: sim.champ, st: [sim.storm.state, r2(sim.storm.t)], rg: sim.ring && [r2(sim.ring.x), r2(sim.ring.z), r2(sim.ring.r)], zn: sim.zone && [sim.zone.x, sim.zone.z, sim.zone.r, r2(sim.zone.t), sim.zone.own], sn: sim.scans, r: sim.round, a: sim.attackers, pl: sim.plan, l: sim.left, w: sim.wave, wn: sim.winner,
    b: [sim.bomb.state, sim.bomb.by ?? -1, r2(sim.bomb.x), r2(sim.bomb.y), r2(sim.bomb.z), r2(sim.bomb.t || 0), sim.bomb.site ?? 0], g: sim.nades.map(q => [q.id, r2(q.x), r2(q.y), r2(q.z)]),
    e: sim.ents.map(e => [r2(e.x), r2(e.y), r2(e.z), r2(e.vx), r2(e.vz), r3(e.yaw), r3(e.pitch), r2(e.duck), Math.ceil(e.hp), Math.ceil(e.armor), (e.alive ? 1 : 0) | (e.ground ? 2 : 0) | (e.sprint ? 4 : 0) | (e.bot ? 8 : 0) | (e.side ? 16 : 0) | (e.hunter ? 32 : 0) | (e.heavy ? 64 : 0), e.slot, e.guns.map(g => g ? e.bot ? [g.id, 1, 0, g.gold ? 1 : 0] : [g.id, g.ammo, g.spare, g.gold ? 1 : 0] : 0), e.kills, e.deaths, e.rung, r2(e.wait), r2(e.reload), r2(e.slideT || 0), e.nades, r2(e.work), e.brain.visible && e.brain.target ? e.brain.target.id : -1, e.life, e.pts, e.streak, e.wins]) };
}

// What a guest runs: a copy of the match steered by the host's messages, except for the guest's own body and gun
export class GuestSim extends Sim {
  constructor(cfg, send) { super(cfg, cfg.players); this.send = send; this.meId = cfg.you; this.me = this.ents[cfg.you]; this.me.bot = false; this.snaps = []; this.seen = -1; this.show = null; this.acted = -9; this.events = []; this.loot = []; this.outT = 0; this.me.life = -1; this.me.alive = false; }
  ping(e, x, y, z) { this.send({ k: 'do', ping: [r2(x), r2(y), r2(z)] }); }
  hurt() {}                                               // only the host hurts people
  shoot(e, id, g) {
    const hurts = []; this.hurt = (o, by, n, gun, head) => hurts.push([o.id, r2(n), head ? 1 : 0]); super.shoot(e, id, g); delete this.hurt; const ev = this.events[this.events.length - 1];
    this.send({ k: 'shot', g: id, h: ev.hits.map(h => [r2(h.x), r2(h.y), r2(h.z), h.who, h.n, r3(h.dx), r3(h.dy), r3(h.dz)]), d: hurts });
  }
  useBomb(e, dt) { if (this.mode !== 'bomb' || this.phase !== 'live') { e.work = 0; e.can = ''; return; } const [plant, stop] = this.bombJob(e, Math.hypot(e.x - this.bomb.x, e.z - this.bomb.z)); e.can = plant ? 'plant' : stop ? 'defuse' : ''; e.work = e.input.use && e.can ? e.work + dt : 0; }
  heard(m) {
    if (m.k === 's') { if (m.n <= this.seen) return; this.seen = m.n; this.snaps.push(m); if (this.snaps.length > 12) this.snaps.shift(); this.apply(m); }
    if (m.k === 'loot') this.loot = m.l.map(([id, kind, gun, x, y, z, gold]) => ({ id, kind, gold: !!gold, gun: gun || undefined, x, y, z, off: 0 }));
    if (m.k === 'ev') for (const e of m.e) { if (e.id === this.meId && LOCAL.has(e.t)) continue; if (e.t === 'spawn' && e.id === this.meId) { const q = this.me; Object.assign(q, { x: e.x, y: e.y, z: e.z, yaw: e.yaw, vx: 0, vy: 0, vz: 0, alive: true, life: e.life, reload: 0, cool: 0, bloom: 0, work: 0, duck: 0, climb: null, sore: 0 }); this.acted = -9; } if (e.id === this.meId && this.me.alive) { if (e.t === 'push') this.thrown(this.me, ...e.p); if (e.t === 'hurt' && e.by >= 0) this.stagger(this.me, e.n); } this.events.push(e); }
  }
  apply(m) {
    this.phase = m.p; this.clock = m.c; this.score = m.sc; this.round = m.r; this.attackers = m.a; this.plan = m.pl; this.left = m.l; this.wave = m.w; this.winner = m.wn; this.champ = m.ch; this.storm = { state: m.st[0], t: m.st[1] }; this.ring = m.rg && { x: m.rg[0], z: m.rg[1], r: m.rg[2] }; this.zone = m.zn && { x: m.zn[0], z: m.zn[1], r: m.zn[2], t: m.zn[3], own: m.zn[4] }; this.scans = m.sn;
    const [state, by, x, y, z, t, site] = m.b; this.bomb = { state, by, x, y, z, t, site }; this.nades = m.g.map(([id, a, b, c]) => ({ id, x: a, y: b, z: c }));
    m.e.forEach((d, i) => {
      const e = this.ents[i], mine = e === this.me; [e.hp, e.armor] = [d[8], d[9]]; e.bot = mine ? false : !!(d[10] & 8); [e.kills, e.deaths, e.rung, e.wait] = d.slice(13, 17); e.nades = d[19]; [e.pts, e.streak, e.wins] = d.slice(23, 26); e.hunter = !!(d[10] & 32); e.heavy = !!(d[10] & 64); e.max = e.hunter ? 170 : e.heavy ? 650 : 100; e.side = d[10] & 16 ? 1 : 0; if (!this.ffa) e.team = e.side; e.brain.visible = d[21] >= 0; e.brain.target = this.ents[d[21]];
      const alive = !!(d[10] & 1), guns = d[12].map(g => g ? { id: g[0], ammo: g[1] ?? 1, spare: g[2] ?? 0, gold: !!g[3] } : null);
      if (!mine) { e.alive = alive; e.guns = guns; e.slot = d[11]; e.reload = d[17]; e.slideT = d[18]; e.work = d[20]; return; }
      if (d[22] === e.life) e.alive = alive; const ids = JSON.stringify(guns.map(g => g && g.id + (g.gold ? '*' : ''))), fresh = ids !== this.ids; this.ids = ids; if (fresh || this.time - this.acted > .7) { e.guns = guns; if (fresh || !e.reload) { if (e.slot !== d[11]) e.reload = 0; e.slot = d[11]; } if (!e.guns[e.slot]) e.slot = 3; }
    });
  }
  step(dt) {
    this.time += dt; this.clock = Math.max(0, this.clock - dt); if (this.bomb.state === 'planted') this.bomb.t -= dt; if (this.storm) this.storm.t -= dt; const last = this.snaps[this.snaps.length - 1]; if (!last) return;
    const want = last.t - .11; this.show = this.show === null || Math.abs(want - this.show) > .6 ? want : this.show + dt + (want - this.show - dt) * Math.min(1, dt * 2.5);
    let a = this.snaps[0], b = last; for (let i = 1; i < this.snaps.length; i++) if (this.snaps[i].t >= this.show) { a = this.snaps[i - 1]; b = this.snaps[i]; break; } const k = b.t > a.t ? Math.max(0, Math.min(1, (this.show - a.t) / (b.t - a.t))) : 1;
    this.ents.forEach((e, i) => { if (e === this.me) return; const p = a.e[i], q = b.e[i], far = p[22] !== q[22], f = n => far ? q[n] : p[n] + (q[n] - p[n]) * k; e.x = f(0); e.y = f(1); e.z = f(2); e.vx = f(3); e.vz = f(4); e.yaw = far ? q[5] : p[5] + turnTo(p[5], q[5]) * k; e.pitch = f(6); e.duck = f(7); e.ground = !!(q[10] & 2); e.sprint = !!(q[10] & 4); });
    const e = this.me, i = e.input; if (!e.alive || !e.guns[e.slot]) return; const at = this.events.length;
    if (i.nade && e.nades > 0) this.send({ k: 'do', nade: 1 }); i.nade = false; if (i.fire || i.reload || i.slot >= 0) this.acted = this.time; this.move(e, dt); this.act(e, dt);
    const fx = this.events.slice(at).filter(v => v.id === e.id && v.t !== 'shot').map(v => v.t); if (fx.includes('reload')) { this.send({ k: 'do', reload: 1 }); this.acted = this.time; } if (fx.includes('swap')) this.send({ k: 'do', slot: e.slot }); const loud = fx.filter(t => t === 'step' || t === 'jump' || t === 'land' || t === 'slide'); if (loud.length) this.send({ k: 'fx', t: loud });
  }
  mine() { const e = this.me; return { k: 'me', l: e.life, x: r2(e.x), y: r2(e.y), z: r2(e.z), vx: r2(e.vx), vz: r2(e.vz), a: r3(e.yaw), p: r3(e.pitch), d: r2(e.duck), f: (e.ground ? 1 : 0) | (e.sprint ? 2 : 0) | (e.input.use ? 4 : 0), s: r2(e.slideT || 0) }; }
}

export class Room {
  // on: { lobby(), play(sim, id, style), message(text), closed(text) }
  constructor({ name, side, code, settings, on }) { this.name = name; this.mySide = side; this.code = code || newCode(); this.hosting = !code; this.set = settings; this.on = on; this.people = []; this.guests = new Map(); this.ready = false; this.sim = null; this.n = 0; this.acc = 0; this.pend = []; }
  async open() {
    await lib(); const opts = window.DUSTLINE_PEER || {};
    this.peer = new window.Peer(...(this.hosting ? [PREFIX + this.code, opts] : [opts]));
    const slow = new Promise((_, no) => { this.timer = setTimeout(() => no(new Error(this.hosting ? 'The room service did not answer. Try again in a moment.' : 'Could not reach that room. Check the code, and that the host still has it open.')), 15000); });
    const go = new Promise((ok, no) => {
      this.peer.on('error', e => { const m = e.type === 'peer-unavailable' ? 'No open room has that code.' : e.type === 'browser-incompatible' ? 'This browser cannot join rooms.' : e.type === 'unavailable-id' ? 'That code is taken. Press Create room again.' : 'Could not connect. Check your internet and try again.'; if (!this.ready) no(new Error(m)); });
      this.peer.on('disconnected', () => { if (!this.dead) setTimeout(() => { if (!this.dead && !this.peer.destroyed) this.peer.reconnect(); }, 2000); });
      this.peer.on('open', () => { if (this.hosting) { this.peer.on('connection', c => this.welcome(c)); this.ready = true; this.roll(); ok(); } else this.enter(ok, no); });
    });
    try { await Promise.race([go, slow]); } finally { clearTimeout(this.timer); }
  }
  close() { this.dead = true; this.ready = false; clearInterval(this.beat); try { this.peer?.destroy(); } catch {} }

  // ---------- host ----------
  welcome(c) {
    c.on('data', raw => { let m; try { m = JSON.parse(raw); } catch { return; } if (m && typeof m === 'object') this.fromGuest(c, m); });
    c.on('close', () => this.gone(c)); c.on('error', () => this.gone(c)); c.peerConnection?.addEventListener('connectionstatechange', () => { if (['failed', 'closed'].includes(c.peerConnection.connectionState)) this.gone(c); });
  }
  gone(c) { const g = this.guests.get(c.peer); if (!g || g.main !== c) return; this.guests.delete(c.peer); if (this.sim && g.id >= 0) { const e = this.sim.ents[g.id]; e.bot = true; e.remote = false; Object.assign(e.input, { yaw: e.yaw, pitch: 0, fire: false, use: false }); e.brain.path = []; this.on.message(`${g.name} left`); } this.roll(); }
  fromGuest(c, m) {
    let g = this.guests.get(c.peer);
    if (m.k === 'hi') { if (g) return; if (this.guests.size >= MAX - 1) { c.send(JSON.stringify({ k: 'full' })); return setTimeout(() => c.close(), 500); } g = { main: c, fast: null, name: String(m.name || 'Player').slice(0, 14), side: m.side ? 1 : 0, id: -1, heard: Date.now() }; this.guests.set(c.peer, g); this.roll(); if (this.sim) this.seat(g); return; }
    if (!g) return; g.heard = Date.now(); if (m.k === 'fast') { g.fast = c; return; } if (m.k === 'side') { g.side = m.side ? 1 : 0; return this.roll(); }
    const sim = this.sim, e = sim?.ents[g.id]; if (!e || !e.remote) return;
    if (m.k === 'me' && m.l === e.life && e.alive) { e.x = Math.max(2.4, Math.min(81.6, num(m.x, e.x))); e.y = Math.max(0, Math.min(9, num(m.y, e.y))); e.z = Math.max(2.4, Math.min(61.6, num(m.z, e.z))); e.vx = num(m.vx); e.vz = num(m.vz); e.yaw = e.input.yaw = num(m.a); e.pitch = e.input.pitch = num(m.p); e.duck = Math.max(0, Math.min(1, num(m.d))); e.ground = !!(m.f & 1); e.sprint = !!(m.f & 2); e.input.use = !!(m.f & 4); e.slideT = num(m.s); }
    if (m.k === 'do') { if (m.nade) e.input.nade = true; if (m.reload) e.input.reload = true; if (Array.isArray(m.ping)) sim.ping(e, num(m.ping[0]), num(m.ping[1]), num(m.ping[2])); if (Number.isInteger(m.slot) && m.slot >= 0 && m.slot < 4) e.input.slot = m.slot; }
    if (m.k === 'fx' && Array.isArray(m.t)) for (const t of m.t.slice(0, 4)) if (['step', 'jump', 'land', 'slide'].includes(t)) sim.emit(t, { id: e.id });
    if (m.k === 'shot' && e.alive && GUNS[m.g] && Array.isArray(m.h) && sim.phase !== 'over') { const w = e.guns.find(q => q?.id === m.g); if (!w) return; if (GUNS[m.g].mag) w.ammo = Math.max(0, w.ammo - 1); sim.emit('shot', { id: e.id, gun: m.g, hits: m.h.slice(0, 10).map(([x, y, z, who, n, dx, dy, dz]) => ({ x: num(x), y: num(y), z: num(z), who: sim.ents[who] ? who : -1, n: Array.isArray(n) ? n.map(v => num(v)) : null, dx: num(dx), dy: num(dy), dz: num(dz) })) }); for (const [id, n, head] of (m.d || []).slice(0, 8)) { const o = sim.ents[id]; if (o && sim.foe(e, o)) sim.hurt(o, e, Math.max(0, Math.min(300, num(n))), m.g, !!head); } }
  }
  tell(m, fast) { const s = JSON.stringify(m); for (const g of this.guests.values()) { const c = fast && g.fast?.open ? g.fast : g.main; if (c.open && (!fast || (c.dataChannel?.bufferedAmount || 0) < 60000)) c.send(s); } }
  roll() { if (!this.hosting) return; this.people = [{ name: this.name, side: this.mySide, host: true }, ...[...this.guests.values()].map(g => ({ name: g.name, side: g.side }))]; this.tell({ k: 'room', people: this.people, set: this.set, playing: !!this.sim }); if (!this.sim && this.ready) this.on.lobby(); }
  setup(s) { if (!this.hosting) return; this.set = s; this.roll(); }
  pickSide(k) { this.mySide = k; if (this.hosting) this.roll(); else { this.send({ k: 'side', side: k }); this.on.lobby(); } }
  begin() {
    const n = this.set.size, split = SPLIT.has(this.set.mode), used = [0, 0], place = side => { let k = split ? side : used[0] < n ? 0 : 1; if (used[k] >= n) k = 1 - k; return k * n + used[k]++; };
    const slots = []; this.myId = place(this.mySide); slots[this.myId] = { name: this.name }; for (const g of this.guests.values()) { if (this.set.mode === 'coop' && used[0] >= n) { g.id = -1; continue; } g.id = place(g.side); slots[g.id] = { name: g.name, remote: true }; }
    this.sim = new Sim(this.set, slots); this.names(); for (const g of this.guests.values()) this.start(g); this.lootSig = ''; this.on.play(this.sim, this.myId);
  }
  names() { this.cast = this.sim.ents.map(e => ({ name: e.name })); }
  start(g) { if (g.id < 0) return g.main.send(JSON.stringify({ k: 'wait' })); g.main.send(JSON.stringify({ k: 'start', cfg: { ...this.set, players: this.cast, you: g.id } })); const e = this.sim.ents[g.id], s = this.sim; g.main.send(JSON.stringify({ k: 'ev', e: [{ t: 'ready', round: s.round, h: s.ents.filter(o => o.hunter).map(o => o.id) }] })); if (e.alive) g.main.send(JSON.stringify({ k: 'ev', e: [{ t: 'spawn', id: e.id, x: e.x, y: e.y, z: e.z, yaw: e.yaw, life: e.life }] })); this.lootSig = ''; }
  seat(g) {                                               // someone joins while a match is running: they take over a bot
    const split = SPLIT.has(this.set.mode), free = this.sim.ents.filter(e => e.bot && (this.set.mode !== 'coop' || e.side === 0)), e = free.find(q => split && q.side === g.side) || free[0]; if (!e || this.sim.phase === 'over') return this.start(g);
    g.id = e.id; e.bot = false; e.remote = true; e.name = g.name; Object.assign(e.input, { fire: false, use: false, mx: 0, mz: 0 }); this.sim.balance(); this.names(); this.tell({ k: 'names', n: this.cast.map(q => q.name) }); this.start(g); this.on.message(`${g.name} joined`);
  }
  toLobby() { this.sim = null; for (const g of this.guests.values()) g.id = -1; this.tell({ k: 'lobby' }); this.roll(); }

  // ---------- guest ----------
  enter(ok, no) {
    const c = this.link = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'raw' }), read = raw => { let m; try { m = JSON.parse(raw); } catch { return; } this.fromHost(m, ok, no); };
    c.on('open', () => { this.send({ k: 'hi', name: this.name, side: this.mySide }); this.quick = this.peer.connect(PREFIX + this.code, { reliable: false, serialization: 'raw' }); this.quick.on('open', () => this.quick.send(JSON.stringify({ k: 'fast' }))); this.quick.on('data', read); });
    const lost = () => { if (this.dead) return; const was = this.ready; this.close(); if (was) this.on.closed('The host left, so the room closed.'); }; c.on('data', read); c.on('close', lost); c.on('error', lost); this.lost = lost;
  }
  send(m) { if (this.link?.open) this.link.send(JSON.stringify(m)); }
  fromHost(m, ok, no) {
    this.heard = Date.now(); if (m.k === 'full') return no(new Error('That room is full.'));
    if (m.k === 'room') { this.people = m.people; this.set = m.set; if (!this.ready) { this.ready = true; ok(); this.beat = setInterval(() => { if (this.sim && Date.now() - this.heard > 9000) this.lost(); }, 2000); } if (!this.sim) this.on.lobby(); }
    if (m.k === 'start') { this.sim = new GuestSim(m.cfg, q => this.send(q)); m.cfg.players.forEach((p, i) => { this.sim.ents[i].name = p.name; }); this.on.play(this.sim, m.cfg.you); }
    if (m.k === 'names' && this.sim) m.n.forEach((v, i) => { this.sim.ents[i].name = v; }); if (m.k === 'wait') this.on.message('This match is full. You join the next one.'); if (m.k === 'lobby') { this.sim = null; this.on.lobby(); }
    if (this.sim && this.sim.heard) this.sim.heard(m);
  }

  // Called every frame after the match has moved on
  sync(sim, dt) {
    this.acc += dt;
    if (!this.hosting) { if (this.acc >= 1 / 30) { this.acc = 0; if (sim.me.alive) { const s = JSON.stringify(sim.mine()); (this.quick?.open ? this.quick : this.link).send(s); } } return; }
    if (sim.events.length) this.tell({ k: 'ev', e: sim.events.map(e => e.hits ? { ...e, hits: e.hits.map(h => ({ ...h, x: r2(h.x), y: r2(h.y), z: r2(h.z), dx: r3(h.dx), dy: r3(h.dy), dz: r3(h.dz) })) } : e) });
    if (this.acc >= .05) { this.acc = 0; this.tell(pack(sim, ++this.n), true); const l = sim.loot.filter(q => !(q.off > 0)), sig = l.map(q => q.id).join(); if (sig !== this.lootSig) { this.lootSig = sig; this.tell({ k: 'loot', l: l.map(q => [q.id, q.kind, q.gun || 0, r2(q.x), r2(q.y), r2(q.z), q.gold ? 1 : 0]) }); } }
  }
}
