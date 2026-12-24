// The whole game with no graphics: movement, guns, bots, pickups and the four modes.
// It takes one input object per player and reports what happened through `events`,
// so a host can run it for several players at once.
import * as M from './map.js';

export const GUNS = {
  knife: { name: 'Knife', slot: 3, dmg: 55, rate: .5, mag: 0, reach: 2.1, spread: 0, kick: 0, move: 1.08 },
  pistol: { name: 'P9 pistol', slot: 2, dmg: 27, rate: .17, mag: 12, reload: 1.5, spread: .007, kick: .012, semi: true, move: 1, zoom: 1.25 },
  smg: { name: 'K7 SMG', slot: 0, dmg: 21, rate: .075, mag: 30, reload: 1.9, spread: .016, kick: .008, move: .98, zoom: 1.3, auto: true },
  rifle: { name: 'AR-4 rifle', slot: 0, dmg: 31, rate: .1, mag: 30, reload: 2.3, spread: .007, kick: .013, move: .93, zoom: 1.6, auto: true },
  shotgun: { name: 'M12 shotgun', slot: 0, dmg: 13, rate: .85, mag: 7, reload: 2.7, spread: .055, kick: .04, pellets: 8, move: .95, zoom: 1.15 },
  sniper: { name: 'SR-50 sniper', slot: 0, dmg: 105, rate: 1.35, mag: 5, reload: 2.9, spread: .045, kick: .05, move: .87, zoom: 5, scope: true },
};
export const LADDER = ['smg', 'rifle', 'shotgun', 'pistol', 'sniper', 'smg', 'rifle', 'shotgun', 'pistol', 'knife'];
export const MODES = {
  bomb: { name: 'Bomb defusal', about: 'Plant at A or B, or stop it. First to 5 rounds.' },
  tdm: { name: 'Team deathmatch', about: 'Five a side with respawns. First team to 40 kills.' },
  gun: { name: 'Gun game', about: 'Everyone for themselves. Each kill gives you the next weapon.' },
  coop: { name: 'Co-op waves', about: 'Your squad holds the town against eight growing waves.' },
};
// How fights feel. `soak` is the share of each hit that armour takes; `heal` is health per second after 4 s of safety.
export const STYLES = {
  tactical: { name: 'Tactical', about: 'A few hits kill. Shift walks quietly.', dmg: 1, speed: 1, armor: 0, soak: .4, heal: 0, sprint: 1 },
  fast: { name: 'Fast', about: 'Sprint, slide and heal up. Shift sprints, crouch slides.', dmg: 1.25, speed: 1.1, armor: 0, soak: .4, heal: 22, sprint: 1.38 },
  shields: { name: 'Shields', about: 'Longer fights. Shields soak every hit first.', dmg: .85, speed: 1.04, armor: 50, soak: 1, heal: 0, sprint: 1 },
};
const SKILL = [{ react: .75, err: .075, dmg: .5, turn: 5 }, { react: .5, err: .055, dmg: .75, turn: 6 }, { react: .3, err: .032, dmg: 1, turn: 9 }];
const NAMES = ['Falcon', 'Viper', 'Atlas', 'Rook', 'Ghost', 'Nomad', 'Cobra', 'Jackal', 'Hawk', 'Blaze'];
const TEAM = 5, RADIUS = .36, GRAV = 17;
const rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.floor(Math.random() * a.length)];
const turnTo = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
export const blankInput = () => ({ mx: 0, mz: 0, yaw: 0, pitch: 0, fire: false, jump: false, crouch: false, walk: false, ads: false, reload: false, slot: -1, use: false, nade: false });
export const eyeHeight = e => 1.62 - e.duck * .55;

export class Sim {
  // players[id] = { name, remote } is a human (ids 0-4 are the first team, 5-9 the second); gaps are bots.
  // `remote` players move and shoot on their own device, which reports the result.
  constructor(mode, level, players = [{ name: 'You' }], style = 'tactical') {
    this.style = STYLES[style]; this.mode = mode; this.level = level; this.events = []; this.time = 0; this.score = [0, 0]; this.round = 0; this.attackers = 0; this.nades = []; this.loot = []; this.bomb = { state: 'none', x: 0, y: 0, z: 0 }; this.lootId = 0; this.winner = -1;
    this.ents = []; const names = [...NAMES].sort(() => Math.random() - .5);
    for (let i = 0; i < TEAM * 2; i++) {
      // Humans play together against bots in co-op and defusal when they are few; otherwise they split across teams.
      const p = players[i], team = mode === 'gun' ? i : i < TEAM ? 0 : 1;
      this.ents.push({ id: i, team, side: i < TEAM ? 0 : 1, name: p ? p.name : names[i], bot: !p, remote: !!p?.remote, life: 0, input: blankInput(), x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, duck: 0, hp: 100, armor: 0, guns: [null, null, null, null], slot: 2, cool: 0, reload: 0, bloom: 0, alive: false, wait: 0, kills: 0, deaths: 0, rung: 0, nades: 0, work: 0, ground: true, walked: 0, brain: { taste: Math.random() * 100 } });
    }
    this.balance(); this.startRound();
  }
  balance() { this.mixed = this.ents.some(e => !e.bot && e.side === 1); }   // humans on both sides: all bots get the same skill
  emit(t, d) { this.events.push({ t, ...d }); }
  foe(a, b) { return a !== b && a.team !== b.team; }
  attacking(e) { return this.mode === 'bomb' && e.team === this.attackers; }
  alive(team) { return this.ents.filter(e => e.alive && e.team === team); }

  // ---------- rounds ----------
  startRound() {
    this.round++; this.phase = 'ready'; this.clock = this.mode === 'bomb' ? 4 : 3; this.nades = []; this.left = 0;
    if (this.mode === 'bomb') { this.attackers = Math.floor((this.round - 1) / 4) % 2; this.plan = pick([0, 1]); this.alarm = -1; }
    this.stockLoot();
    for (const e of this.ents) this.spawn(e, this.mode === 'coop' && e.side === 1);
    if (this.mode === 'bomb') { const team = this.alive(this.attackers), who = team.find(e => !e.bot) || pick(team); this.bomb = { state: 'carried', by: who.id, x: who.x, y: 0, z: who.z, t: 0 }; }
    if (this.mode === 'coop') { this.wave = 0; this.nextWave(); }
    this.emit('ready', { round: this.round });
  }
  stockLoot() {
    this.loot = []; for (const [x, z, kind, gun] of M.LOOT) {
      if (this.mode === 'gun' && kind !== 'med' && kind !== 'armor') continue;
      this.loot.push({ id: this.lootId++, kind, gun, ammo: gun && GUNS[gun].mag, spare: gun && GUNS[gun].mag * 2, x: M.centre(x), y: M.cellHeight(x, z), z: M.centre(z), home: true, off: 0 });
    }
  }
  nextWave() { this.wave++; this.left = 4 + this.wave * 2; this.clock = 5; this.phase = 'ready'; for (const e of this.ents) if (e.side === 0) { if (!e.alive) this.spawn(e); else { e.hp = Math.min(100, e.hp + 50); } } this.emit('wave', { wave: this.wave }); }
  spawnPoint(e) {
    if (this.mode === 'bomb' || this.phase === 'ready' && this.mode !== 'gun' || this.mode === 'coop' && e.side === 0) {
      const south = this.mode === 'bomb' ? e.team === this.attackers : e.side === 0, s = south ? M.SPAWN.attack : M.SPAWN.defend, k = e.id % TEAM;
      return [M.centre(s.x[0] + k * 2), M.centre(s.z), s.yaw];
    }
    let best = null, bs = -1e9;                          // otherwise: the open spot furthest from every enemy
    for (let k = 0; k < 24; k++) {
      const i = Math.floor(rnd(1, M.GW - 1)), j = Math.floor(rnd(1, M.GD - 1)); if (!M.isOpen(i, j)) continue;
      const x = M.centre(i), z = M.centre(j); let near = 60, seen = 0;
      for (const o of this.ents) if (o.alive && this.foe(e, o)) { const d = Math.hypot(o.x - x, o.z - z); near = Math.min(near, d); if (d < 45 && M.canSee(o.x, o.y + 1.6, o.z, x, 1.5, z)) seen = 1; }
      const s = Math.min(near, 34) - seen * 25 + Math.random() * 8; if (s > bs) { bs = s; best = [x, z]; }
    }
    return [best[0], best[1], Math.atan2(-(M.GW - best[0]), -(M.GD - best[1]))];
  }
  spawn(e, hold) {
    e.alive = !hold; e.wait = 0; if (hold) return; e.life++;
    const kept = this.mode === 'bomb' && e.kept; [e.x, e.z, e.yaw] = this.spawnPoint(e); e.y = M.heightAt(e.x, e.z);
    Object.assign(e, { vx: 0, vy: 0, vz: 0, pitch: 0, duck: 0, hp: 100, armor: this.style.armor, slideT: 0, sprint: false, safe: 0, cool: 0, reload: 0, bloom: 0, work: 0, nades: 0, slot: 2, kept: null }); e.input.yaw = e.yaw; e.input.pitch = 0;
    e.guns = [kept?.[0] || null, kept?.[1] || null, this.fresh('pistol'), this.fresh('knife')];
    if (this.mode === 'gun') this.giveRung(e);
    if (this.mode === 'coop' && e.side === 1) { const g = pick(this.wave < 3 ? ['pistol', 'pistol', 'smg'] : this.wave < 6 ? ['smg', 'shotgun', 'rifle'] : ['rifle', 'rifle', 'smg', 'sniper']); if (g !== 'pistol') e.guns[0] = this.fresh(g); }
    if (e.guns[0]) e.slot = 0;
    e.brain = { taste: Math.random() * 100, path: [], think: Math.random() * .2, target: null, seen: 0, ex: 0, ey: 0, strafe: 1 };
    this.emit('spawn', { id: e.id, x: e.x, y: e.y, z: e.z, yaw: e.yaw, life: e.life });
  }
  fresh(g) { return { id: g, ammo: GUNS[g].mag, spare: g === 'pistol' ? 999 : GUNS[g].mag * 2 }; }
  giveRung(e) { const g = LADDER[e.rung]; e.guns = [null, null, null, this.fresh('knife')]; if (g !== 'knife') { e.guns[GUNS[g].slot] = { ...this.fresh(g), spare: 999 }; e.slot = GUNS[g].slot; } else e.slot = 3; e.reload = 0; e.cool = .3; }
  finish(team, why) {
    if (this.phase === 'end' || this.phase === 'over') return;
    if (this.mode === 'bomb') {
      this.score[team]++; for (const e of this.ents) if (e.alive) e.kept = [e.guns[0], e.guns[1]].map(g => g && { ...g, ammo: GUNS[g.id].mag, spare: GUNS[g.id].mag * 2 });
      this.phase = 'end'; this.clock = 5; this.emit('round', { team, why }); if (this.score[team] >= 5) { this.winner = team; this.over = true; }
    } else { this.winner = team; this.phase = 'end'; this.clock = 4; this.over = true; this.emit('round', { team, why }); }
  }

  // ---------- one step ----------
  step(dt) {
    this.time += dt; if (this.phase === 'over') return;
    if (this.phase === 'end') { this.clock -= dt; if (this.clock <= 0) { if (this.over) { this.phase = 'over'; this.emit('over', { team: this.winner }); return; } this.startRound(); } }
    else if (this.phase === 'ready') { this.clock -= dt; if (this.clock <= 0) { this.phase = 'live'; this.clock = { bomb: 110, tdm: 420, gun: 600, coop: 999 }[this.mode]; this.emit('go', {}); } }
    else if (this.phase === 'live') this.rules(dt);
    for (const e of this.ents) {
      if (!e.alive) { if (this.phase === 'live' && e.wait > 0 && (e.wait -= dt) <= 0) this.spawn(e); continue; }
      if (e.bot) this.think(e, dt);
      const u = e.input.use; e.tap = u && !e.wasUse; e.wasUse = u; e.safe += dt; if (this.style.heal && e.safe > 4 && e.hp < 100) e.hp = Math.min(100, e.hp + this.style.heal * dt);
      if (!e.remote) this.move(e, dt); this.act(e, dt);
    }
    this.stepNades(dt); this.stepLoot(dt);
  }
  rules(dt) {
    this.clock -= dt; const b = this.bomb;
    if (this.mode === 'bomb') {
      const def = 1 - this.attackers;
      if (b.state === 'planted') { const was = b.t; b.t -= dt; const gap = b.t > 10 ? 1 : b.t > 4 ? .5 : .2; if (Math.floor(was / gap) !== Math.floor(b.t / gap)) this.emit('beep', { x: b.x, z: b.z }); if (b.t <= 0) { b.state = 'gone'; this.emit('boom', { x: b.x, y: b.y, z: b.z, big: true }); for (const e of this.ents) if (e.alive) { const d = Math.hypot(e.x - b.x, e.z - b.z); if (d < 15) this.hurt(e, null, 160 * (1 - d / 15), 'bomb'); } return this.finish(this.attackers, 'The bomb went off'); } }
      if (!this.alive(def).length) return this.finish(this.attackers, 'Defenders eliminated');
      if (b.state !== 'planted') { if (!this.alive(this.attackers).length) return this.finish(def, 'Attackers eliminated'); if (this.clock <= 0) return this.finish(def, 'Time ran out'); }
    } else if (this.mode === 'tdm') { for (const t of [0, 1]) if (this.score[t] >= 40) return this.finish(t, '40 kills reached'); if (this.clock <= 0) this.finish(this.score[0] >= this.score[1] ? 0 : 1, 'Time ran out'); }
    else if (this.mode === 'gun') { if (this.clock <= 0) { const w = [...this.ents].sort((a, c) => c.rung - a.rung || c.kills - a.kills)[0]; this.finish(w.team, `${w.name} got furthest`); } }
    else {
      this.clock = 999; if (!this.alive(0).length) return this.finish(1, `You reached wave ${this.wave}`);
      const foes = this.ents.filter(e => e.side === 1), up = foes.filter(e => e.alive).length;
      if (up < Math.min(5, 2 + this.wave) && this.left > 0 && (this.gap = (this.gap || 0) - dt) <= 0) { const e = foes.find(o => !o.alive); this.left--; this.gap = 1.2; this.spawn(e); }
      if (!this.left && !up) { this.score[0] = this.wave; this.wave >= 8 ? this.finish(0, 'All eight waves cleared') : this.nextWave(); }
    }
  }

  // ---------- movement ----------
  move(e, dt) {
    const i = e.input, g = GUNS[e.guns[e.slot].id], frozen = this.phase === 'ready' && this.mode === 'bomb' || e.work > 0;
    e.yaw = i.yaw; e.pitch = Math.max(-1.45, Math.min(1.45, i.pitch));
    e.duck += ((i.crouch ? 1 : 0) - e.duck) * Math.min(1, dt * 11);
    let len = Math.hypot(i.mx, i.mz), k = len > 1 ? 1 / len : 1; const st = this.style, run = st.sprint > 1 && (e.bot ? !i.fire && !e.brain.visible : i.walk) && i.mz < -.4 && !i.ads && !i.fire;
    if (i.crouch && !e.crouched && e.sprint && e.ground) { e.slideT = .75; this.emit('slide', { id: e.id }); } e.crouched = i.crouch; e.slideT = Math.max(0, e.slideT - dt); e.sprint = run && !i.crouch;
    let max = 5.6 * st.speed * g.move * (e.slideT > 0 ? .8 + e.slideT * 1.5 : 1 - e.duck * .5) * (e.sprint ? st.sprint : 1) * (i.walk && st.sprint === 1 ? .5 : 1) * (i.ads ? .62 : 1); if (frozen) max = 0;
    const s = Math.sin(e.yaw), c = Math.cos(e.yaw), wx = (i.mx * c + i.mz * s) * k * max, wz = (-i.mx * s + i.mz * c) * k * max;
    const a = Math.min(1, dt * (e.ground ? (len ? 11 : 14) : 2.2)); e.vx += (wx - e.vx) * a; e.vz += (wz - e.vz) * a;
    if (i.jump && e.ground && !frozen) { e.vy = 5.9; e.ground = false; this.emit('jump', { id: e.id }); }
    this.slide(e, e.vx * dt, 0); this.slide(e, 0, e.vz * dt);
    const floor = this.floor(e.x, e.z, e.y); e.vy -= GRAV * dt; e.y += e.vy * dt;
    if (e.y <= floor || (e.ground && e.vy <= 0 && e.y - floor < .5)) { if (e.vy < -7) this.emit('land', { id: e.id }); e.y = floor > e.y + .02 ? Math.min(floor, e.y + dt * 6 + .02) : floor; e.vy = 0; e.ground = true; } else e.ground = false;
    for (const o of this.ents) if (o !== e && o.alive) { const dx = e.x - o.x, dz = e.z - o.z, d = Math.hypot(dx, dz); if (d < .7 && d > .001 && Math.abs(e.y - o.y) < 1.5) this.slide(e, dx / d * (.7 - d) * .3, 0), this.slide(e, 0, dz / d * (.7 - d) * .3); }
    const v = Math.hypot(e.vx, e.vz); if (e.ground && v > 3.4) { e.walked += v * dt; if (e.walked > 2.1) { e.walked = 0; this.emit('step', { id: e.id }); } }
  }
  each(x, z, fn) { for (const a of [-RADIUS, RADIUS]) for (const b of [-RADIUS, RADIUS]) if (fn(M.heightAt(x + a, z + b)) === false) return false; return true; }
  slide(e, dx, dz) { const x = e.x + dx, z = e.z + dz; if (this.each(x, z, h => h <= e.y + .5)) { e.x = x; e.z = z; } else { if (dx) e.vx = 0; if (dz) e.vz = 0; } }
  floor(x, z, y) { let f = 0; this.each(x, z, h => { if (h <= y + .55) f = Math.max(f, h); }); return f; }

  // ---------- hands ----------
  act(e, dt) {
    const i = e.input; let w = e.guns[e.slot], g = GUNS[w.id]; e.cool -= dt; e.bloom = Math.max(0, e.bloom - dt * (.16 + e.bloom * 2.4));
    if (i.slot >= 0 && i.slot !== e.slot && e.guns[i.slot]) { e.slot = i.slot; e.reload = 0; e.cool = .35; this.emit('swap', { id: e.id }); w = e.guns[e.slot]; g = GUNS[w.id]; } i.slot = -1;
    if (e.reload > 0) { e.reload -= dt; if (e.reload <= 0) { const n = Math.min(g.mag - w.ammo, w.spare); w.ammo += n; if (w.spare < 900) w.spare -= n; e.reload = 0; } }
    else if ((i.reload || (w.ammo === 0 && i.fire)) && g.mag && w.ammo < g.mag && w.spare > 0) { e.reload = g.reload; this.emit('reload', { id: e.id }); } i.reload = false;
    this.useBomb(e, dt);
    if (this.phase === 'ready' && this.mode !== 'coop') return;
    if (i.nade && e.nades > 0 && e.cool <= 0) { e.nades--; e.cool = .7; const cp = Math.cos(e.pitch + .12); this.nades.push({ id: this.lootId++, by: e.id, x: e.x, y: e.y + eyeHeight(e), z: e.z, vx: -Math.sin(e.yaw) * cp * 15 + e.vx * .5, vy: Math.sin(e.pitch + .12) * 15 + 1.5, vz: -Math.cos(e.yaw) * cp * 15 + e.vz * .5, t: 2.1 }); this.emit('throw', { id: e.id }); } i.nade = false;
    if (!i.fire) { e.held = false; return; }
    if (e.cool > 0 || e.reload > 0 || e.work > 0 || (e.held && !g.auto && !e.bot && g.semi)) return;
    if (g.mag && w.ammo <= 0) { if (!e.held) this.emit('dry', { id: e.id }); e.held = true; return; }
    e.held = true; e.cool = g.rate; if (g.mag) w.ammo--; this.shoot(e, w.id, g);
  }
  shoot(e, id, g) {
    const oy = e.y + eyeHeight(e), speed = Math.hypot(e.vx, e.vz), hits = [], total = new Map();
    let spread = g.spread; if (g.scope) spread = e.input.ads && speed < 1 ? .0008 : g.spread; else if (e.input.ads) spread *= .55;
    spread = (spread + (e.ground ? speed * .0028 : .05) + (g.pellets ? 0 : e.bloom * .35)) * (1 - e.duck * .3);
    for (let p = 0; p < (g.pellets || 1); p++) {
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * spread, yaw = e.yaw + Math.cos(a) * r, pit = e.pitch + e.bloom * .55 + Math.sin(a) * r;
      const dx = -Math.sin(yaw) * Math.cos(pit), dy = Math.sin(pit), dz = -Math.cos(yaw) * Math.cos(pit), max = g.reach || 130, wall = M.trace(e.x, oy, e.z, dx, dy, dz, max);
      let d = wall ? wall.d : max, who = null, zone = '';
      for (const o of this.ents) if (o.alive && this.foe(e, o)) { const h = this.hitBody(o, e.x, oy, e.z, dx, dy, dz, d, g.reach ? .3 : 0); if (h) { d = h.d; who = o; zone = h.zone; } }
      hits.push({ x: e.x + dx * d, y: oy + dy * d, z: e.z + dz * d, who: who ? who.id : -1, n: who || !wall ? null : [wall.nx, wall.ny, wall.nz], dx, dy, dz });
      if (who) { const far = g.pellets ? Math.max(.25, 1 - d / 26) : Math.max(.7, 1 - d / 160), t = total.get(who) || { n: 0, head: false }; t.n += g.dmg * far * (zone === 'head' ? 2.5 : zone === 'leg' ? .75 : 1); t.head ||= zone === 'head'; total.set(who, t); }
    }
    e.bloom = Math.min(.16, e.bloom + g.kick); this.emit('shot', { id: e.id, gun: id, hits });
    for (const [o, t] of total) this.hurt(o, e, t.n, id, t.head);
  }
  hitBody(o, x, y, z, dx, dy, dz, max, extra) {
    const top = eyeHeight(o) + .06; let best = null;
    for (const [h, r, zone] of [[top, .17, 'head'], [top - .36, .29, 'body'], [top - .68, .27, 'body'], [(top - .7) * .55, .22, 'leg'], [.15, .2, 'leg']]) {
      const cx = o.x - x, cy = o.y + h - y, cz = o.z - z, t = cx * dx + cy * dy + cz * dz; if (t < 0 || t > max + r) continue;
      if (cx * cx + cy * cy + cz * cz - t * t < (r + extra) ** 2 && (!best || t - r < best.d)) best = { d: Math.max(0, t - r), zone };
    }
    return best;
  }
  hurt(o, by, n, gun, head) {
    if (!o.alive || this.phase !== 'live') return;
    if (by && by.bot && (this.mixed || by.side === 1 || this.mode === 'gun')) n *= SKILL[this.level].dmg; else if (by && by.bot) n *= .7;
    if (this.mode === 'coop' && o.side === 0 && by) n *= .3 + .07 * this.wave; n *= this.style.dmg; o.safe = 0; if (o.armor > 0) { const a = Math.min(o.armor, n * this.style.soak); o.armor -= a; n -= a; }
    o.hp -= n; o.brain.shotBy = by; this.emit('hurt', { id: o.id, by: by ? by.id : -1, n, head, fatal: o.hp <= 0 }); if (o.hp <= 0) this.kill(o, by, gun, head);
  }
  kill(o, by, gun, head) {
    o.alive = false; o.hp = 0; o.deaths++; o.kept = null; o.work = 0; if (by) by.kills++;
    this.emit('die', { id: o.id, by: by ? by.id : -1, gun, head });
    for (const w of o.guns) if (w && GUNS[w.id].slot === 0 && this.mode !== 'gun') this.loot.push({ id: this.lootId++, kind: 'gun', gun: w.id, ammo: w.ammo, spare: Math.min(w.spare, GUNS[w.id].mag), x: o.x + rnd(-.5, .5), y: M.heightAt(o.x, o.z), z: o.z + rnd(-.5, .5), off: 0, life: 30 });
    if (this.bomb.state === 'carried' && this.bomb.by === o.id) this.dropBomb(o);
    if (this.mode === 'tdm') { if (by) this.score[by.team]++; o.wait = 3; }
    if (this.mode === 'gun') { o.wait = 2.5; if (by) { by.rung++; if (by.rung >= LADDER.length) { by.rung = LADDER.length - 1; return this.finish(by.team, `${by.name} finished the ladder`); } this.giveRung(by); this.emit('rung', { id: by.id, gun: LADDER[by.rung] }); } }
  }
  dropBomb(o) { const [i, j] = M.nearestOpen(o.x, o.z), near = M.isOpen(Math.floor(o.x / 2), Math.floor(o.z / 2)); this.bomb = { state: 'dropped', x: near ? o.x : M.centre(i), z: near ? o.z : M.centre(j), t: 0 }; this.bomb.y = M.heightAt(this.bomb.x, this.bomb.z); this.emit('drop', {}); }
  siteAt(e) { return M.SITES.findIndex(s => e.x > s.x * 2 && e.x < (s.x + s.w) * 2 && e.z > s.z * 2 && e.z < (s.z + s.d) * 2); }
  bombJob(e, near) { const b = this.bomb; return [b.state === 'carried' && b.by === e.id && this.siteAt(e) >= 0 && e.ground, b.state === 'planted' && !this.attacking(e) && near < 1.9 && Math.abs(e.y - b.y) < 1]; }
  useBomb(e, dt) {
    if (this.mode !== 'bomb' || this.phase !== 'live') { e.work = 0; return; }
    const b = this.bomb, near = Math.hypot(e.x - b.x, e.z - b.z);
    if (b.state === 'dropped' && this.attacking(e) && near < 1.3) { b.state = 'carried'; b.by = e.id; this.emit('take', { id: e.id }); }
    const [plant, stop] = this.bombJob(e, near);
    e.can = plant ? 'plant' : stop ? 'defuse' : '';
    if (!e.input.use || !e.can) { e.work = 0; return; }
    if (!e.work) this.emit('work', { id: e.id }); e.work += dt;
    if (plant && e.work > 3) { this.bomb = { state: 'planted', x: e.x - Math.sin(e.yaw) * .5, y: e.y, z: e.z - Math.cos(e.yaw) * .5, t: 38, site: this.siteAt(e) }; e.work = 0; this.emit('plant', { id: e.id, site: this.bomb.site }); }
    if (stop && e.work > 5) { b.state = 'safe'; e.work = 0; this.emit('defuse', { id: e.id }); this.finish(1 - this.attackers, 'Bomb defused'); }
  }

  // ---------- things on the ground ----------
  stepNades(dt) {
    for (const n of this.nades) {
      n.t -= dt; n.vy -= 14 * dt;
      for (const [a, v] of [['x', 'vx'], ['z', 'vz']]) { const p = { x: n.x, z: n.z }; p[a] += n[v] * dt; if (M.heightAt(p.x, p.z) > n.y) { n[v] *= -.45; this.emit('clink', { x: n.x, z: n.z }); } else n[a] = p[a]; }
      n.y += n.vy * dt; const f = M.heightAt(n.x, n.z) + .06; if (n.y < f) { n.y = f; if (n.vy < -2) this.emit('clink', { x: n.x, z: n.z }); n.vy *= -.35; n.vx *= .6; n.vz *= .6; }
      if (n.t <= 0) { this.emit('boom', { x: n.x, y: n.y, z: n.z }); const by = this.ents[n.by]; for (const e of this.ents) if (e.alive && (e === by || this.foe(by, e))) { const d = Math.hypot(e.x - n.x, e.y + .8 - n.y, e.z - n.z); if (d < 6.5 && M.canSee(n.x, n.y + .3, n.z, e.x, e.y + 1.1, e.z)) this.hurt(e, e === by ? null : by, 125 * (1 - d / 6.5), 'grenade'); } }
    }
    this.nades = this.nades.filter(n => n.t > 0);
  }
  stepLoot(dt) {
    for (const l of this.loot) {
      if (l.off > 0) { l.off -= dt; continue; } if (l.life && (l.life -= dt) <= 0) l.dead = true;
      for (const e of this.ents) if (e.alive && Math.abs(e.x - l.x) < 1.2 && Math.abs(e.z - l.z) < 1.2 && Math.abs(e.y - l.y) < 1.2) if (this.take(e, l)) { this.emit('got', { id: e.id, kind: l.kind, gun: l.gun }); if (l.home) { l.off = this.mode === 'bomb' ? 1e9 : l.kind === 'gun' ? 18 : 25; } else l.dead = true; break; }
    }
    this.loot = this.loot.filter(l => !l.dead);
  }
  take(e, l) {
    if (l.kind === 'med') { if (e.hp >= 100) return false; e.hp = Math.min(100, e.hp + 50); return true; }
    if (l.kind === 'armor') { if (e.armor >= 100) return false; e.armor = Math.min(100, e.armor + (this.style.soak === 1 ? 50 : 100)); return true; }
    if (l.kind === 'nade') { if (e.nades >= 2) return false; e.nades++; return true; }
    const prim = [0, 1].filter(s => e.guns[s]);
    if (l.kind === 'ammo') { let any = false; for (const s of prim) { const w = e.guns[s], cap = GUNS[w.id].mag * 4; if (w.spare < cap) { w.spare = Math.min(cap, w.spare + GUNS[w.id].mag * 2); any = true; } } return any; }
    const same = prim.find(s => e.guns[s].id === l.gun), w = { id: l.gun, ammo: l.ammo, spare: l.spare };
    if (same !== undefined) { const g = e.guns[same], cap = GUNS[l.gun].mag * 4; if (g.spare >= cap) return false; g.spare = Math.min(cap, g.spare + l.ammo + l.spare); return true; }
    const free = [0, 1].find(s => !e.guns[s]);
    if (free !== undefined && !(e.bot && prim.length)) { e.guns[free] = w; if (e.slot >= 2 && !e.reload) { e.slot = free; e.cool = Math.max(e.cool, .4); } return true; }
    if (e.bot || !e.tap || e.can) return false;
    const s = e.slot < 2 ? e.slot : 0, old = e.guns[s]; e.guns[s] = w; e.slot = s; e.reload = 0; e.cool = .4;
    this.loot.push({ id: this.lootId++, kind: 'gun', gun: old.id, ammo: old.ammo, spare: old.spare, x: e.x, y: l.y, z: e.z, off: .6, life: 30 }); return true;
  }

  // ---------- bots ----------
  think(e, dt) {
    const b = e.brain, i = e.input, sk = SKILL[e.side === 0 && this.mode !== 'gun' && !this.mixed ? 1 : this.level];
    i.fire = i.jump = i.use = i.ads = i.crouch = i.walk = false; b.think -= dt;
    if (b.think <= 0) { b.think = .12 + Math.random() * .06; this.look(e, b); }
    const t = b.target; let goYaw = null; i.mx = i.mz = 0;
    if (this.phase === 'ready') return;
    if (t && t.alive && b.visible) {
      b.seen += dt; const dx = t.x - e.x, dz = t.z - e.z, d = Math.hypot(dx, dz), g = GUNS[e.guns[e.slot].id];
      b.ex += (b.nx - b.ex) * dt * 3; b.ey += (b.ny - b.ey) * dt * 3; if ((b.wander = (b.wander || 0) - dt) <= 0) { b.wander = rnd(.25, .6); const m = sk.err * (1 + Math.hypot(t.vx, t.vz) * .12); b.nx = rnd(-m, m); b.ny = rnd(-m, m) * .6; }
      const yaw = Math.atan2(-dx, -dz) + b.ex, pitch = Math.atan2(t.y + eyeHeight(t) - .42 - (e.y + eyeHeight(e)), d) + b.ey - e.bloom * .4, off = turnTo(i.yaw, yaw);
      i.yaw += off * Math.min(1, dt * sk.turn); i.pitch += (pitch - i.pitch) * Math.min(1, dt * sk.turn);
      const melee = g.reach; if (b.seen > sk.react && Math.abs(off) < (d < 6 ? .25 : .09) && (!melee || d < 2.2)) { b.burst = (b.burst ?? .6) - dt; if (b.burst > 0) i.fire = true; else if (b.burst < -.35) b.burst = d < 14 ? 1.2 : rnd(.25, .6); }
      i.ads = g.scope && d > 10; if ((b.flip = (b.flip || 0) - dt) <= 0) { b.flip = rnd(.5, 1.5); b.strafe = pick([-1, 1, 0]); b.low = Math.random() < .22 && d > 14; }
      i.crouch = !!b.low; if (g.scope) { if (d < 9) i.mz = .8; else i.mx = b.seen > 1.6 ? b.strafe * .5 : 0; } else { i.mx = b.strafe * .75; i.mz = melee ? -1 : d > (g.pellets ? 9 : 24) ? -.7 : 0; if (d > 24 && !g.pellets) i.mz = 0; }
      if (this.bomb.state === 'planted' && !this.attacking(e) && this.bomb.t < 9 && this.mode === 'bomb') goYaw = this.follow(e, b, dt);
    } else { b.seen = Math.max(0, b.seen - dt * 2); goYaw = this.follow(e, b, dt); }
    const w = e.guns[e.slot], g = GUNS[w.id]; if (!b.visible && g.mag && w.ammo < g.mag * .4) i.reload = true;
    if (g.mag && w.ammo + w.spare === 0) { const s = [0, 1, 2, 3].find(k => e.guns[k] && (k === 3 || e.guns[k].ammo + e.guns[k].spare > 0)); i.slot = s; if (e.slot < 2) e.guns[e.slot] = null, e.slot = s; }
    if (goYaw !== null) { const rel = goYaw - i.yaw; i.mx = -Math.sin(rel); i.mz = -Math.cos(rel); if (!(t && b.visible)) { i.yaw += turnTo(i.yaw, b.face ?? goYaw) * Math.min(1, dt * 6); i.pitch *= 1 - Math.min(1, dt * 5); } }
    else if (!(t && b.visible) && b.face !== undefined) { i.yaw += turnTo(i.yaw, b.face) * Math.min(1, dt * 3); i.pitch *= 1 - Math.min(1, dt * 3); }
  }
  look(e, b) {
    let best = null, bd = 1e9; const eye = e.y + eyeHeight(e);
    for (const o of this.ents) if (o.alive && this.foe(e, o)) {
      const dx = o.x - e.x, dz = o.z - e.z, d = Math.hypot(dx, dz), front = Math.abs(turnTo(e.yaw, Math.atan2(-dx, -dz)));
      if (front > (d < 5 ? 2.6 : 1.15) && b.shotBy !== o || d > 75) continue;
      const s = d - (o === b.target ? 5 : 0); if (s < bd && (M.canSee(e.x, eye, e.z, o.x, o.y + eyeHeight(o), o.z) || M.canSee(e.x, eye, e.z, o.x, o.y + .9, o.z))) { bd = s; best = o; }
    }
    b.visible = !!best; if (best && best !== b.target) { b.seen = 0; b.nx = rnd(-.1, .1); b.ny = rnd(-.05, .05); }
    if (best) { b.target = best; b.last = { x: best.x, z: best.z, t: this.time }; if (this.mode === 'bomb' && !this.attacking(e)) for (const [k, s] of M.SITES.entries()) if (Math.hypot(best.x - (s.x + s.w / 2) * 2, best.z - (s.z + s.d / 2) * 2) < 22) this.alarm = k; }
    b.shotBy = null; if (!b.path?.length || this.time > (b.until || 0)) this.choose(e, b);
  }
  near(x, z, r) { for (let k = 0; k < 14; k++) { const i = Math.floor((x + rnd(-r, r)) / 2), j = Math.floor((z + rnd(-r, r)) / 2); if (M.isOpen(i, j)) return [M.centre(i), M.centre(j)]; } const [i, j] = M.nearestOpen(x, z); return [M.centre(i), M.centre(j)]; }
  choose(e, b) {
    let goal, stay = 0; b.face = undefined; b.job = '';
    const bomb = this.bomb, armed = e.guns[0] || e.guns[1], site = k => { const s = M.SITES[k]; return this.near((s.x + s.w / 2) * 2, (s.z + s.d / 2) * 2, 5); };
    const loot = (kinds, far) => { let l = null, bd = far; for (const o of this.loot) if (!(o.off > 0) && kinds.includes(o.kind)) { const d = Math.hypot(o.x - e.x, o.z - e.z) + (o.gun === 'sniper' ? 12 : 0) + (b.taste * (o.id % 7) % 9); if (d < bd) { bd = d; l = o; } } return l && [l.x, l.z]; };
    if (this.mode === 'bomb' && bomb.state === 'planted') {
      if (this.attacking(e)) { goal = this.near(bomb.x, bomb.z, 7); stay = rnd(3, 7); b.face = rnd(0, 6.28); }
      else { const d = o => Math.hypot(o.x - bomb.x, o.z - bomb.z), first = this.alive(e.team).filter(o => o.bot).sort((p, q) => d(p) - d(q))[0]; if (d(e) < 1.5 && first === e) { b.job = 'defuse'; b.path = []; b.until = this.time + .5; return; } goal = first === e ? [bomb.x, bomb.z] : this.near(bomb.x, bomb.z, 5); if (first === e) b.exact = goal; }
    } else if (this.mode === 'bomb' && this.attacking(e)) {
      if (bomb.state === 'carried' && bomb.by === e.id) { if (this.siteAt(e) >= 0) { b.job = 'plant'; b.path = []; b.until = this.time + .5; return; } if (!armed && this.clock > 85) goal = loot(['gun'], 26); goal ||= site(this.plan); }
      else if (bomb.state === 'dropped' && this.alive(e.team).filter(o => o.bot).sort((p, q) => Math.hypot(p.x - bomb.x, p.z - bomb.z) - Math.hypot(q.x - bomb.x, q.z - bomb.z))[0] === e) { goal = [bomb.x, bomb.z]; b.exact = goal; }
      else goal = (!armed && loot(['gun'], 34)) || site(this.plan), stay = rnd(1, 4);
    } else if (this.mode === 'bomb') { goal = (!armed && this.clock > 80 && loot(['gun'], 34)) || site(this.alarm >= 0 && b.taste % 3 > 1 ? this.alarm : e.id % 2); stay = rnd(4, 9); b.face = Math.PI + rnd(-1.3, 1.3); }
    else {
      if (e.hp < 55) goal = loot(['med'], 40); if (!goal && !armed && this.mode !== 'gun') goal = loot(['gun'], 60);
      if (!goal && b.last && this.time - b.last.t < 8) goal = this.near(b.last.x, b.last.z, 3);
      if (!goal) { const foes = this.ents.filter(o => o.alive && this.foe(e, o)); const o = foes.length && Math.random() < .75 ? pick(foes) : null; goal = o ? this.near(o.x, o.z, 8) : this.near(rnd(6, 78), rnd(6, 58), 4); }
      if (this.mode === 'coop' && e.side === 0) { const h = this.ents.find(o => !o.bot && o.alive); if (h && Math.random() < .6) goal = this.near(h.x, h.z, 7); stay = rnd(1, 4); }
    }
    b.path = M.findPath(e.x, e.z, goal[0], goal[1], b.taste); if (b.exact && b.path.length) b.path.push(b.exact); else if (b.exact) b.path = [b.exact]; b.exact = null; b.until = this.time + (this.mode === 'bomb' ? 9 : 5) + stay; b.stay = stay; b.stuck = 0;
  }
  follow(e, b, dt) {
    if (b.job) { e.input.use = true; e.input.crouch = true; if (b.job === 'plant' && this.bomb.by !== e.id || b.job === 'plant' && this.bomb.state !== 'carried' || b.job === 'defuse' && this.bomb.state !== 'planted') b.job = ''; return null; }
    while (b.path?.length) {
      const [x, z] = b.path[0], d = Math.hypot(x - e.x, z - e.z); if (d < (b.path.length > 1 ? .7 : .45)) { b.path.shift(); if (!b.path.length) { b.until = this.time + (b.stay || 0); if (b.face === undefined) b.face = e.yaw + rnd(-1.5, 1.5); return null; } continue; }
      b.stuck = Math.hypot(e.vx, e.vz) < 1 ? (b.stuck || 0) + dt : 0; if (b.stuck > 1.2) { b.path = []; b.until = 0; b.taste = Math.random() * 100; return null; }
      if (b.face !== undefined) { const f = b.face; b.face = undefined; const r = Math.atan2(-(x - e.x), -(z - e.z)); b.face = f; if (d > 0) e.input.yaw += turnTo(e.input.yaw, r) * Math.min(1, dt * 6); return r; }
      return Math.atan2(-(x - e.x), -(z - e.z));
    }
    return null;
  }
}
