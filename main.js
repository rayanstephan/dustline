// Ties it together: menus, input, camera, HUD and drawing. The rules live in sim.js.
import * as THREE from 'three';
import * as M from './map.js';
import { Sim, GUNS, MODES, STYLES, LADDER, eyeHeight, blankInput } from './sim.js';
import { buildTown } from './town.js';
import { makeLoot, makeNade, makeBomb } from './guns.js';
import { loadSoldier, Soldier, ViewModel } from './soldier.js';
import { Effects, Sound } from './fx.js';
import { Room, cleanCode } from './net.js';

const $ = id => document.getElementById(id), TOUCH = matchMedia('(pointer:coarse)').matches, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const saved = (() => { try { return JSON.parse(localStorage.getItem('dustline') || '{}'); } catch { return {}; } })();
const opt = { mode: 'bomb', style: 'tactical', level: 0, view: 'first', sens: 1, aimSens: 1, vol: .7, help: TOUCH, sharp: !TOUCH, name: '', side: 0, played: 0, won: 0, kills: 0, best: 0, ...saved };
const save = () => { try { localStorage.setItem('dustline', JSON.stringify(opt)); } catch {} };

const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .62; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.autoClear = false;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(74, 1, .06, 1200), gunCam = new THREE.PerspectiveCamera(56, 1, .01, 10);
let mode = opt.mode, style = opt.style, town, fx, sim = null, me = null, arms = null, bodies = [], blobs = [], lootView = new Map(), nadeView = new Map(), bomb, state = 'loading', input = blankInput(), yaw = 0, pitch = 0, third = false, fov = 74, shake = 0, room = null, watch = null, clock = performance.now(), menuT = 0, look = [0, 0];

let detail = 1, slowT = 0, slowN = 0;                          // drops the picture size a step at a time if frames take too long
function pace(dt) { if (dt > .09) return; slowT += dt; if (++slowN < 45) return; const ms = slowT / slowN * 1000; slowT = slowN = 0; if (ms > 24 && detail > .55) { detail = Math.max(.55, detail - .15); resize(); } }
function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, opt.sharp ? 1.75 : 1.25) * detail); renderer.setSize(w, h, false); cam.aspect = gunCam.aspect = w / h; gunCam.updateProjectionMatrix(); if (fx) fx.mat.uniforms.scale.value = renderer.domElement.height; }
addEventListener('resize', resize);

// ---------- menus ----------
function choices(el, list, key, after) {
  $(el).replaceChildren(...list.map(([v, name, about]) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.id = `${el}-${v}`; if (about) { const s = document.createElement('strong'), t = document.createElement('span'); s.textContent = name; t.textContent = about; b.append(s, t); } else b.textContent = name; b.setAttribute('aria-checked', opt[key] === v); b.onclick = () => { opt[key] = v; save(); for (const c of $(el).children) c.setAttribute('aria-checked', c === b); after?.(); }; return b; }));
}
const note = () => { $('note').textContent = TOUCH ? { tactical: 'A few hits kill, so aim first.', fast: 'Sprint, slide and heal up. Crouch while sprinting to slide.', shields: 'Longer fights. Shields soak every hit first.' }[opt.style] : STYLES[opt.style].about; };
choices('modes', Object.entries(MODES).map(([k, m]) => [k, m.name, m.about]), 'mode'); choices('styles', Object.entries(STYLES).map(([k, s]) => [k, s.name]), 'style', note); choices('levels', [[0, 'Easy'], [1, 'Normal'], [2, 'Hard']], 'level'); choices('views', [['first', 'First person'], ['third', 'Third person']], 'view', () => { third = opt.view === 'third'; }); note();
const KEYS = [['W A S D', 'Move'], ['Mouse', 'Look, fire, right button to aim'], ['Shift', 'Walk quietly, or sprint in Fast'], ['C', 'Crouch or slide'], ['Space', 'Jump'], ['1 2 3 4', 'Guns, pistol, knife (or wheel)'], ['R', 'Reload'], ['E', 'Swap weapon, plant, defuse'], ['G', 'Grenade'], ['V', 'First or third person'], ['Tab', 'Scores']];
for (const [k, d] of KEYS) { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = d; $('keys').append(a, b); } if (TOUCH) $('keys').hidden = true;
const record = () => { $('record').textContent = opt.played ? `Your record: ${opt.won} wins in ${opt.played} matches, ${opt.kills} kills, best match ${opt.best}.` : ''; };
for (const k of ['sens', 'aimSens', 'vol']) { $(k).value = opt[k]; $(k).oninput = () => { opt[k] = +$(k).value; Sound.vol = opt.vol; save(); }; } for (const k of ['help', 'sharp']) { $(k).checked = opt[k]; $(k).onchange = () => { opt[k] = $(k).checked; detail = 1; save(); resize(); }; } Sound.vol = opt.vol;

function lock() { if (TOUCH) return; try { const p = $('view').requestPointerLock?.(); p?.catch?.(() => {}); } catch {} }
function start() { play(new Sim(opt.mode, opt.level, [{ name: 'You' }], opt.style), 0, opt.style); }
function play(game, id, styleKey) {
  Sound.start(); clearView(); sim = game; me = sim.ents[id]; mode = sim.mode; style = styleKey; input = me.input; yaw = me.yaw; pitch = 0; third = opt.view === 'third'; state = 'play'; watch = null;
  bodies = sim.ents.map(e => { const s = new Soldier(mode === 'gun' ? (e === me ? 0 : 1) : e.side); s.act.Idle.time = s.act.Run.time = Math.random(); scene.add(s.root); return s; }); arms = new ViewModel(mode === 'gun' ? 0 : me.side); arms.scene.environment = scene.environment;
  if (!opt.sharp) blobs = sim.ents.map(() => { const m = new THREE.Mesh(new THREE.CircleGeometry(.42, 18), new THREE.MeshBasicMaterial({ color: 0x3c220e, transparent: true, opacity: .4, depthWrite: false })); m.rotation.x = -Math.PI / 2; scene.add(m); return m; });
  bomb.visible = false; $('feed').replaceChildren(); for (const p of ['menu', 'pause', 'board', 'lobby']) $(p).hidden = true; $('hud').hidden = false; $('touch').hidden = !TOUCH; $('ammo').hidden = TOUCH; dropStick(); if (TOUCH) wide(); lock(); handle();
}
function clearView() { for (const s of bodies) { scene.remove(s.root); s.mixer.stopAllAction(); } for (const m of blobs) scene.remove(m); for (const m of [...lootView.values(), ...nadeView.values()]) scene.remove(m); bodies = []; blobs = []; lootView.clear(); nadeView.clear(); fx.clear(); bomb.visible = false; }
function toMenu() { room?.close(); room = null; state = 'menu'; clearView(); sim = null; me = null; $('hud').hidden = true; for (const p of ['pause', 'board', 'lobby']) $(p).hidden = true; $('menu').hidden = false; record(); if (document.pointerLockElement) document.exitPointerLock(); }
function pause() { if (state !== 'play') return; state = 'pause'; $('board').hidden = true; $('pause').hidden = false; Object.assign(input, { fire: false, mx: 0, mz: 0, ads: false }); keys.clear(); if (TOUCH) { dropStick(); drags.clear(); for (const k of ['fireL', 'fireR', 'use', 'jump']) tch[k] = false; for (const q of ['tFire', 'tFire2', 'tUse', 'tJump']) $(q).classList.remove('on'); } if (document.pointerLockElement) document.exitPointerLock(); }
function resume() { $('pause').hidden = true; state = 'play'; Sound.start(); lock(); }
$('play').onclick = start; $('again').onclick = () => room ? room.toLobby() : start(); $('resume').onclick = resume; $('quit').onclick = $('home').onclick = toMenu;
let locked = false; document.addEventListener('pointerlockchange', () => { const now = !!document.pointerLockElement; if (locked && !now) pause(); locked = now; }); addEventListener('blur', () => { if (!TOUCH) pause(); }); document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

function board(done) {
  const rows = [...sim.ents].sort((a, b) => mode === 'gun' ? b.rung - a.rung || b.kills - a.kills : a.side - b.side || b.kills - a.kills);
  $('rows').replaceChildren(...rows.map(e => { const r = document.createElement('tr'); r.className = (mode === 'gun' ? '' : e.side ? 'them' : 'us') + (e === me ? ' me' : ''); for (const v of [e.name, e.kills, e.deaths]) { const d = document.createElement('td'); d.textContent = v; r.append(d); } return r; }));
  const win = sim.winner === me.team; $('boardTitle').textContent = done ? win ? 'You win' : 'You lose' : 'Scores'; $('boardText').textContent = `${MODES[mode].name}${mode === 'coop' ? `, wave ${sim.wave} of 8` : mode === 'gun' ? '' : `, ${sim.score[0]} to ${sim.score[1]}`}`; $('after').hidden = !done; $('again').hidden = !!room && !room.hosting; $('again').textContent = room ? 'Back to room' : 'Play again'; $('waiting').hidden = !room || room.hosting; $('home').textContent = room ? 'Leave room' : 'Main menu'; $('board').hidden = false;
  if (done) { state = 'over'; opt.played++; if (win) opt.won++; opt.kills += me.kills; opt.best = Math.max(opt.best, me.kills); save(); if (document.pointerLockElement) document.exitPointerLock(); }
}

// ---------- keyboard and mouse ----------
const keys = new Set();
addEventListener('keydown', e => {
  if (state === 'pause' && e.code === 'Escape') return resume(); if (state !== 'play') return; if (e.code === 'Escape') return pause();
  if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); if (e.repeat) return; keys.add(e.code);
  if (e.code === 'Tab') board(false); if (e.code === 'KeyR') input.reload = true; if (e.code === 'KeyG') input.nade = true; if (e.code === 'KeyV') flip(); if (/^Digit[1-4]$/.test(e.code)) input.slot = +e.code[5] - 1; if (e.code === 'KeyQ') cycle(1);
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'Tab' && state === 'play') $('board').hidden = true; });
const flip = () => { third = !third; opt.view = third ? 'third' : 'first'; save(); for (const c of $('views').children) c.setAttribute('aria-checked', c.id === `views-${opt.view}`); };
const cycle = d => { let s = me.slot; for (let k = 0; k < 4; k++) { s = (s + d + 4) % 4; if (me.guns[s]) break; } input.slot = s; };
const turn = (dx, dy, rate = .0021) => { const k = rate * opt.sens * (input.ads ? opt.aimSens : 1) * fov / 74; yaw -= dx * k; pitch = Math.max(-1.4, Math.min(1.4, pitch - dy * k)); look[0] += dx * k; look[1] += dy * k; };
addEventListener('mousemove', e => { if (state === 'play' && !TOUCH && Math.abs(e.movementX) < 400) turn(e.movementX, e.movementY); });
$('view').addEventListener('mousedown', e => { if (state !== 'play' || TOUCH) return; if (!document.pointerLockElement) lock(); if (e.button === 0) keys.add('fire'); if (e.button === 2) keys.add('aim'); });
addEventListener('mouseup', e => { if (e.button === 0) keys.delete('fire'); if (e.button === 2) keys.delete('aim'); }); addEventListener('contextmenu', e => e.preventDefault());
addEventListener('wheel', e => { if (state === 'play') cycle(Math.sign(e.deltaY)); }, { passive: true });

// ---------- touch ----------
// Laid out like PUBG Mobile: a stick that appears under the left thumb, look by swiping anywhere on the right,
// and fire buttons on both sides that also turn the view while held.
const stick = { id: null, x: 0, y: 0, cx: 0, cy: 0, lock: false }, tch = { fireL: false, fireR: false, use: false, jump: false, aim: false, duck: false }, drags = new Map(), REACH = 52;
const dropStick = () => { stick.id = null; stick.x = stick.y = 0; stick.lock = false; $('stick').style.transform = $('stick').firstElementChild.style.transform = ''; $('stick').className = ''; $('runLock').hidden = true; };
const toggle = (id, k, v) => { tch[k] = v; $(id).classList.toggle('on', v); };
const upright = matchMedia('(orientation:portrait)');
function wide() { const el = document.documentElement; try { el.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape')).catch(() => {}); } catch {} if (upright.matches) feed([['Turn your phone sideways for the best controls']]); }
if (TOUCH) {
  document.body.classList.add('touching');
  const moveStick = e => {
    const dx = e.clientX - stick.cx, dy = e.clientY - stick.cy, l = Math.hypot(dx, dy) || 1, k = Math.min(l, REACH) / l, power = l < 8 ? 0 : Math.min(1, l / (REACH * .8)); stick.x = dx / l * power; stick.y = dy / l * power;
    stick.lock = dy < -REACH * 1.75 && Math.abs(dx) < -dy * .6; $('stick').firstElementChild.style.transform = `translate(${dx * k}px,${dy * k}px)`; $('stick').className = stick.lock ? 'held run' : 'held'; $('runLock').hidden = false; $('runLock').classList.toggle('on', stick.lock);
  };
  // Slow swipes stay precise; quick swipes turn up to twice as far, so a flick is enough to face behind you.
  const swipe = (e, d) => { const dx = e.clientX - d.x, dy = e.clientY - d.y, dt = Math.max(4, e.timeStamp - d.t), v = Math.hypot(dx, dy) / dt; d.v += (v - d.v) * .5; const gain = input.ads ? 1 : 1 + Math.min(1, Math.max(0, d.v - .25) * .9); turn(dx * gain, dy * .72 * gain, .0068); swiped = performance.now(); d.x = e.clientX; d.y = e.clientY; d.t = e.timeStamp; };
  const grab = e => drags.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp, v: 0 });
  addEventListener('pointerdown', e => {
    if (state !== 'play' || e.target.closest('button,.sheet')) return;
    if (e.clientX < innerWidth * .42 && stick.id === null) { const el = $('stick'); el.style.transform = ''; const q = el.getBoundingClientRect(); stick.id = e.pointerId; stick.cx = Math.max(62, e.clientX); stick.cy = Math.min(innerHeight - 62, e.clientY); el.style.transform = `translate(${stick.cx - q.x - q.width / 2}px,${stick.cy - q.y - q.height / 2}px)`; moveStick(e); } else grab(e);
  });
  addEventListener('pointermove', e => { if (state !== 'play') return; if (e.pointerId === stick.id) return moveStick(e); const d = drags.get(e.pointerId); if (d) swipe(e, d); });
  const up = e => { drags.delete(e.pointerId); if (e.pointerId !== stick.id) return; if (stick.lock) { stick.id = null; stick.x = 0; stick.y = -1; $('stick').style.transform = ''; $('stick').className = 'run'; } else dropStick(); };
  addEventListener('pointerup', up); addEventListener('pointercancel', up); for (const n of ['touchmove', 'gesturestart', 'dblclick']) document.addEventListener(n, e => { if (state === 'play') e.preventDefault(); }, { passive: false });
  const press = (id, fn) => $(id).addEventListener('pointerdown', e => { if (state === 'play') { grab(e); fn(); } }), hold = (id, k) => { press(id, () => toggle(id, k, true)); for (const n of ['pointerup', 'pointercancel']) $(id).addEventListener(n, () => toggle(id, k, false)); };
  hold('tFire', 'fireR'); hold('tFire2', 'fireL'); hold('tJump', 'jump'); hold('tUse', 'use'); press('tAim', () => toggle('tAim', 'aim', !tch.aim)); press('tDuck', () => toggle('tDuck', 'duck', !tch.duck)); press('tLoad', () => { input.reload = true; }); press('tNade', () => { input.nade = true; }); press('tView', flip); $('tPause').onclick = pause;
  for (let i = 0; i < 4; i++) { const b = document.createElement('button'), n = document.createElement('span'), a = document.createElement('b'); b.append(n, a); b.addEventListener('pointerdown', e => { if (state === 'play') { e.stopPropagation(); input.slot = i; } }); $('bar').append(b); }
}
let swiped = 0;
function weaponBar() { [...$('bar').children].forEach((b, i) => { const w = me.guns[i], g = w && GUNS[w.id]; b.hidden = !w; if (!w) return; const q = g.name.replace(/^\S+ (?=\S)/, ''), n = q[0].toUpperCase() + q.slice(1), a = g.mag ? me.reload > 0 && i === me.slot ? '...' : `${w.ammo}${w.spare > 900 ? '' : ' / ' + w.spare}` : ''; if (b.firstChild.textContent !== n) b.firstChild.textContent = n; if (b.lastChild.textContent !== a) b.lastChild.textContent = a; b.classList.toggle('on', i === me.slot); }); }

function readInput(dt) {
  const k = c => keys.has(c); if (k('ArrowLeft')) yaw += dt * 2.2; if (k('ArrowRight')) yaw -= dt * 2.2; if (k('ArrowUp')) pitch += dt * 1.4; if (k('ArrowDown')) pitch -= dt * 1.4;
  input.mx = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0) + stick.x; input.mz = (k('KeyS') ? 1 : 0) - (k('KeyW') ? 1 : 0) + stick.y; input.fire = k('fire') || tch.fireL || tch.fireR; input.jump = k('Space') || tch.jump; input.crouch = k('KeyC') || tch.duck; input.walk = k('ShiftLeft') || k('ShiftRight') || (style === 'fast' && stick.y < -.85 && Math.abs(stick.x) < .5); input.ads = (k('aim') || tch.aim) && !!GUNS[me.guns[me.slot].id].zoom && !me.reload; input.use = k('KeyE') || tch.use;
  if (opt.help && me.alive) {                                  // gentle pull towards an enemy already near the crosshair
    let best = null, bs = TOUCH ? .12 : .05; for (const e of sim.ents) if (e.alive && sim.foe(me, e)) { const dx = e.x - me.x, dz = e.z - me.z, d = Math.hypot(dx, dz); if (d > 60) continue; const py = Math.atan2(e.y + eyeHeight(e) - .35 - me.y - eyeHeight(me), d); let a = (Math.atan2(-dx, -dz) - yaw) % (Math.PI * 2); if (a > Math.PI) a -= Math.PI * 2; if (a < -Math.PI) a += Math.PI * 2; const s = Math.hypot(a, py - pitch); if (s < bs && M.canSee(me.x, me.y + eyeHeight(me), me.z, e.x, e.y + 1.3, e.z)) { bs = s; best = [a, py - pitch]; } }
    if (best) { const r = Math.min(1, dt * (input.fire ? 7 : 3)) * (performance.now() - swiped < 90 ? .25 : 1); yaw += best[0] * r; pitch += best[1] * r; }
  }
  if (third && me.alive) {                                     // shoot at what the camera is pointing at
    const f = V(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)), c = cam.position, h = M.trace(c.x, c.y, c.z, f.x, f.y, f.z, 120); let d = h ? h.d : 120; for (const e of sim.ents) if (e.alive && sim.foe(me, e)) { const b = sim.hitBody(e, c.x, c.y, c.z, f.x, f.y, f.z, d, 0); if (b) d = b.d; } d = Math.max(d, 4.5);
    const tx = c.x + f.x * d - me.x, ty = c.y + f.y * d - me.y - eyeHeight(me), tz = c.z + f.z * d - me.z; input.yaw = Math.atan2(-tx, -tz); input.pitch = Math.atan2(ty, Math.hypot(tx, tz));
  } else { input.yaw = yaw; input.pitch = pitch; }
}

// ---------- what happened this step ----------
const team = e => mode === 'gun' ? (e === me ? 'u' : 't') : e.side ? 't' : 'u';
function feed(parts, mine) { const d = document.createElement('div'); for (const [t, c] of parts) { const s = document.createElement('span'); s.textContent = t; if (c) s.className = c; d.append(s); } if (mine) d.className = 'me'; $('feed').append(d); while ($('feed').children.length > 5) $('feed').firstChild.remove(); setTimeout(() => d.remove(), 6000); }
let bt = 0; function banner(a, b = '', cls = '', secs = 3) { $('banner').hidden = false; $('banner').className = cls; $('banner').firstElementChild.textContent = a; $('banner').lastElementChild.textContent = b; clearTimeout(bt); bt = setTimeout(() => { $('banner').hidden = true; }, secs * 1000); }
const flash = (id, ms, cls = '') => { const el = $(id); el.className = cls; el.getAnimations().forEach(a => a.cancel()); el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-in' }); };
function handle() {
  for (const e of sim.events) {
    const who = sim.ents[e.id], b = bodies[e.id], mine = who === me;
    if (e.t === 'shot') {
      const g = b.gun?.userData, fp = mine && !third, eye = who.y + eyeHeight(who); let mz;
      if (fp) { const p = (arms.muzzle || V(.1, -.1, -.6)).clone(); mz = p.applyMatrix4(cam.matrixWorld); arms.fire(e.gun === 'knife'); if (e.gun !== 'knife') { pitch += GUNS[e.gun].kick * .22; yaw += (Math.random() - .5) * GUNS[e.gun].kick * .3; } } else if (b.gun) { mz = V(0, .05, g.muzzle).applyMatrix4(b.gun.matrixWorld); } else mz = V(who.x, eye, who.z);
      b.kick = 1; if (e.gun === 'knife') { b.stab = .3; Sound.gun('knife', mine ? undefined : who.x, who.z); }
      else { const h0 = e.hits[0]; if (fp) { fx.glow(mz.x, mz.y, mz.z, 6, 22); fx.muzzle(mz.x + h0.dx * .1, mz.y, mz.z + h0.dz * .1, h0.dx, h0.dy, h0.dz); } else fx.muzzle(mz.x, mz.y, mz.z, h0.dx, h0.dy, h0.dz); Sound.gun(e.gun, mine ? undefined : who.x, who.z); }
      for (const h of e.hits) { if (e.gun !== 'knife') fx.tracer(mz.x, mz.y, mz.z, h.x, h.y, h.z); if (h.who >= 0) { const o = sim.ents[h.who]; if (o === me && !third) continue; fx.hit(h, M.heightAt(h.x, h.z) > o.y + .5 ? o.y : M.heightAt(h.x, h.z), M.trace(h.x, h.y, h.z, h.dx, h.dy, h.dz, 2.4)); } else if (h.n) { fx.wall(h); if (Math.random() < .5) Sound.hiss('bandpass', 1800, 500, .07, .25, h.x, h.z); } }
    }
    if (e.t === 'hurt') { if (who === me) { flash('pain', 260 + e.n * 14); const o = sim.ents[e.by]; if (o) { const a = Math.atan2(-(o.x - me.x), -(o.z - me.z)); $('from').style.transform = `rotate(${yaw - a}rad)`; flash('from', 900); } Sound.hiss('lowpass', 700, 200, .12, .7); shake = Math.min(.5, shake + e.n * .006); } else if (e.by === me.id) { flash('hit', e.fatal ? 420 : 180, e.fatal ? 'kill' : ''); Sound.tone('triangle', e.head ? 1700 : 950, e.head ? 1300 : 700, .07, .3); } }
    if (e.t === 'die') { const k = sim.ents[e.by]; feed(k ? [[k.name + '  ', team(k)], [`${GUNS[e.gun]?.name || (e.gun === 'bomb' ? 'Bomb' : 'Grenade')}${e.head ? ', headshot' : ''}  `], [who.name, team(who)]] : [[who.name, team(who)], [' died']], who === me || e.by === me.id); Sound.hiss('lowpass', 420, 90, .25, .5, who.x, who.z); if (who === me) { watch = k && k !== me ? k : null; toggle('tAim', 'aim', false); toggle('tDuck', 'duck', false); } }
    if (e.t === 'spawn' && mine) { yaw = e.yaw; pitch = 0; watch = null; }
    if (e.t === 'step') Sound.step(mine ? undefined : who.x, who.z, mine ? .05 : .13); if (e.t === 'jump' || e.t === 'land' || e.t === 'slide') Sound.step(mine ? undefined : who.x, who.z, e.t === 'slide' ? .25 : .12);
    if (e.t === 'reload') { const l = GUNS[who.guns[who.slot].id].reload; if (mine) arms.span = l; Sound.reload(l, mine ? undefined : who.x, who.z); } if (e.t === 'dry' && mine) Sound.click(); if (e.t === 'swap' && mine) Sound.click();
    if (e.t === 'got' && mine) { Sound.click(); Sound.tone('triangle', 520, 780, .1, .15); feed([['Picked up ' + (e.gun ? GUNS[e.gun].name : { med: 'medkit, +50 health', armor: style === 'shields' ? 'shield, +50' : 'body armor', ammo: 'ammo', nade: 'grenade' }[e.kind])]]); }
    if (e.t === 'boom') { fx.boom(e.x, e.y, e.z, e.big); Sound.boom(e.x, e.z, e.big); shake = Math.min(1, shake + 9 / (3 + Math.hypot(cam.position.x - e.x, cam.position.z - e.z))); } if (e.t === 'clink') Sound.tone('triangle', 2400, 1500, .05, .16, e.x, e.z); if (e.t === 'beep') Sound.tone('square', 1500, 1500, .08, .3, e.x, e.z); if (e.t === 'work') Sound.click(who.x, who.z);
    if (e.t === 'ready') { fx.clear(); const atk = sim.attacking(me); banner(mode === 'bomb' ? `Round ${e.round}` : MODES[mode].name, mode === 'bomb' ? atk ? 'You are attacking' : 'You are defending' : MODES[mode].about, '', 3); }
    if (e.t === 'wave') banner(`Wave ${e.wave} of 8`, `${sim.left} enemies incoming`); if (e.t === 'rung' && mine) { banner(GUNS[e.gun].name, `Weapon ${me.rung + 1} of ${LADDER.length}`, '', 1.4); Sound.tone('triangle', 600, 1200, .16, .25); }
    if (e.t === 'plant') { banner('Bomb planted', `Site ${M.SITES[e.site].name}`, who.side ? 'them' : 'us', 2.5); Sound.tone('square', 900, 900, .3, .2); } if (e.t === 'drop') feed([['The bomb was dropped']]);
    if (e.t === 'round') { const win = e.team === me.team; banner(mode === 'coop' ? win ? 'Town held' : 'Overrun' : win ? 'Round won' : 'Round lost', e.why, win ? 'us' : 'them', 4.6); for (const [i, f] of (win ? [440, 554, 659] : [440, 370, 294]).entries()) Sound.tone('triangle', f, f, .35, .22, undefined, undefined, i * .15); }
    if (e.t === 'over') board(true);
  }
  sim.events.length = 0;
}

// ---------- drawing ----------
const radarBase = (() => { const c = document.createElement('canvas'); c.width = 252; c.height = 192; const g = c.getContext('2d'); g.fillStyle = '#0d1c1ed0'; g.fillRect(0, 0, 252, 192); for (let j = 0; j < M.GD; j++) for (let i = 0; i < M.GW; i++) { const h = M.cellHeight(i, j); g.fillStyle = h > 2.8 ? '#0000' : M.isOpen(i, j) ? h ? '#a8926b' : '#8a7755' : '#54482f'; g.fillRect(i * 6, j * 6, 6, 6); } g.fillStyle = '#ffffffd0'; g.font = '800 26px "Barlow Condensed",sans-serif'; g.textAlign = 'center'; for (const s of M.SITES) g.fillText(s.name, (s.x + s.w / 2) * 6, (s.z + s.d / 2) * 6 + 9); return c; })();
function radar() {
  const g = $('radar').getContext('2d'), k = 3; g.clearRect(0, 0, 252, 192); g.drawImage(radarBase, 0, 0); const spotted = new Set(); for (const e of sim.ents) if (e.alive && e.bot && !sim.foe(me, e) && e.brain.visible && e.brain.target) spotted.add(e.brain.target);
  for (const l of sim.loot) if (!(l.off > 0) && l.kind === 'gun') { g.fillStyle = '#ffe08a'; g.fillRect(l.x * k - 1.5, l.z * k - 1.5, 3, 3); }
  for (const e of sim.ents) { if (!e.alive || (sim.foe(me, e) && !spotted.has(e))) continue; g.save(); g.translate(e.x * k, e.z * k); g.rotate(-e.yaw); g.fillStyle = e === me ? '#fff' : sim.foe(me, e) ? '#ff4a32' : '#ff9d3c'; g.beginPath(); g.moveTo(0, -8); g.lineTo(5.5, 6); g.lineTo(0, 3); g.lineTo(-5.5, 6); g.fill(); g.restore(); }
  const b = sim.bomb; if (b.state === 'dropped' || b.state === 'planted' || (b.state === 'carried' && sim.attacking(me))) if (b.state === 'planted' || sim.attacking(me)) { const c = b.state === 'carried' ? sim.ents[b.by] : b; g.strokeStyle = '#ff3020'; g.lineWidth = 2.5; g.beginPath(); g.arc(c.x * k, c.z * k, 8, 0, 7); g.stroke(); }
}
const last = {}; const set = (id, v) => { if (last[id] !== v) { last[id] = v; $(id).textContent = v; } };
function hud() {
  const w = me.guns[me.slot], g = GUNS[w.id], b = sim.bomb, left = Math.max(0, Math.ceil(b.state === 'planted' ? b.t : sim.clock)); set('scoreUs', mode === 'gun' ? me.rung + 1 : sim.score[0]); set('scoreThem', mode === 'gun' ? Math.max(...sim.ents.filter(e => e !== me).map(e => e.rung)) + 1 : mode === 'coop' ? sim.left + sim.ents.filter(e => e.side && e.alive).length : sim.score[1]);
  set('clock', mode === 'coop' && sim.phase === 'live' ? `Wave ${sim.wave}` : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`); $('clock').classList.toggle('hot', b.state === 'planted' || (sim.phase === 'live' && left <= 10));
  for (const [id, s] of [['pipsUs', 0], ['pipsThem', 1]]) { const t = mode === 'bomb' || (mode === 'coop' && !s) ? sim.ents.filter(e => e.side === s).map(e => e.alive ? 1 : 0).join('') : ''; if (last[id] !== t) { last[id] = t; $(id).replaceChildren(...[...t].map(c => { const i = document.createElement('i'); if (c === '0') i.className = 'out'; return i; })); } }
  set('hpn', Math.ceil(me.hp)); $('hp').style.width = me.hp + '%'; $('hp').style.background = me.hp < 30 ? '#ff4a32' : ''; $('arm').hidden = me.armor <= 0 && style !== 'shields'; set('arn', Math.ceil(me.armor)); $('ar').style.width = me.armor + '%';
  set('gun', g.name); set('mag', me.reload > 0 ? '...' : g.mag ? w.ammo : ''); set('spare', g.mag ? w.spare > 900 ? '' : w.spare : ''); set('slots', me.guns.map((q, i) => q && i !== me.slot && !TOUCH ? `${i + 1} ${GUNS[q.id].name.split(' ').pop()}` : '').filter(Boolean).concat(me.nades ? [`${TOUCH ? '' : 'G '}${me.nades} grenade${me.nades > 1 ? 's' : ''}`] : []).join('   ')); $('tNade').hidden = !me.nades;
  const atk = sim.attacking(me), site = M.SITES[sim.plan]?.name; set('goal', !me.alive ? sim.phase === 'live' && me.wait > 0 ? `Back in ${Math.ceil(me.wait)}` : watch ? `Watching ${watch.name}` : '' : mode !== 'bomb' ? '' : b.state === 'planted' ? atk ? 'Guard the bomb' : `Defuse the bomb at ${M.SITES[b.site].name}` : atk ? b.state === 'carried' && b.by === me.id ? `You have the bomb. Your team is pushing ${site}` : b.state === 'dropped' ? 'Pick up the bomb' : `Push site ${site}` : 'Stop them planting at A or B');
  if (TOUCH) weaponBar();
  const E = TOUCH ? 'Hold Use' : 'Hold E'; let p = me.work ? '' : me.can === 'plant' ? `${E} to plant the bomb` : me.can === 'defuse' ? `${E} to defuse` : ''; if (!p && me.alive && !me.can && me.guns[0] && me.guns[1]) for (const l of sim.loot) if (l.kind === 'gun' && !(l.off > 0) && Math.hypot(l.x - me.x, l.z - me.z) < 1.3 && !me.guns.some(q => q?.id === l.gun)) p = `${TOUCH ? 'Tap Use' : 'E'} to swap for ${GUNS[l.gun].name}`; $('prompt').hidden = !p; set('prompt', p); $('tUse').hidden = !p && !me.work;
  $('work').hidden = !me.work; if (me.work) { const pl = me.can === 'plant'; $('work').firstElementChild.textContent = pl ? 'Planting' : 'Defusing'; $('work').querySelector('i').style.width = me.work / (pl ? 3 : 5) * 100 + '%'; }
  const sc = g.scope && input.ads && me.alive; $('scope').hidden = !sc; $('cross').hidden = !me.alive || sc || (input.ads && !third) || (g.scope && !third); $('cross').style.setProperty('--g', `${5 + (g.pellets ? 16 : 0) + Math.hypot(me.vx, me.vz) * 1.3 + me.bloom * 130 + (me.ground ? 0 : 14)}px`);
  const tags = sim.ents.filter(e => e !== me && e.alive && !sim.foe(me, e)), box = $('tags'); while (box.children.length < tags.length) box.append(document.createElement('div')); [...box.children].forEach((d, i) => { const e = tags[i]; if (!e) { d.hidden = true; return; } const v = V(e.x, e.y + 2.1 - e.duck * .5, e.z).project(cam); d.hidden = v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1; if (d.textContent !== e.name) d.textContent = e.name; d.style.transform = `translate(${(v.x * .5 + .5) * innerWidth}px,${(-v.y * .5 + .5) * innerHeight}px) translate(-50%,-50%)`; });
}
function things(t) {
  const live = new Set(); for (const l of sim.loot) { if (l.off > 0) continue; live.add(l.id); let m = lootView.get(l.id); if (!m) { m = makeLoot(l.kind, l.gun); scene.add(m); lootView.set(l.id, m); } m.position.set(l.x, l.y, l.z); const it = m.userData.item; it.rotation.y = t * 1.1 + l.id; it.position.y = .66 + Math.sin(t * 2 + l.id) * .05; }
  for (const [id, m] of lootView) if (!live.has(id)) { scene.remove(m); lootView.delete(id); }
  const up = new Set(sim.nades.map(n => n.id)); for (const n of sim.nades) { let m = nadeView.get(n.id); if (!m) { m = makeNade(); scene.add(m); nadeView.set(n.id, m); } m.position.set(n.x, n.y, n.z); m.rotation.set(t * 9, t * 6, 0); } for (const [id, m] of nadeView) if (!up.has(id)) { scene.remove(m); nadeView.delete(id); }
  const b = sim.bomb; bomb.visible = b.state === 'planted' || b.state === 'dropped' || b.state === 'safe'; if (bomb.visible) { bomb.position.set(b.x, b.y, b.z); bomb.userData.lamp.visible = b.state === 'planted' && (b.t * (b.t > 10 ? 1 : b.t > 4 ? 2 : 5)) % 1 > .6; }
}
function camera(dt) {
  if (!sim) { menuT += dt; const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, a = calm ? .3 : Math.sin(menuT * .05) * .22 + .3; cam.position.set(47, 4.2, 47); cam.rotation.set(-.035, a, 0, 'YXZ'); setFov(62); return; }
  shake *= Math.exp(-dt * 6); const g = GUNS[me.guns[me.slot].id], w = !me.alive && watch?.alive ? watch : null, z = me.alive && input.ads ? g.zoom || 1 : 1, wide = innerWidth < innerHeight ? 88 : 74; fov += (wide / (third && !g.scope ? 1 + (z - 1) * .6 : z) + (me.sprint ? 5 : 0) - fov) * Math.min(1, dt * 14); setFov(fov);
  const inside = me.alive && (!third || (g.scope && input.ads)); let e = w || me, y = w ? w.yaw : yaw, p = w ? w.pitch * .5 : me.alive ? pitch : -.35; const r = shake * .03; cam.rotation.set(p + (Math.random() - .5) * r, y + (Math.random() - .5) * r, 0, 'YXZ');
  if (inside) { const bob = me.ground ? Math.min(1, Math.hypot(me.vx, me.vz) / 5) * .022 : 0; cam.position.set(me.x, me.y + eyeHeight(me) + Math.abs(Math.sin(arms.t)) * bob, me.z); }
  else { const o = V(e.x, e.y + (e.alive ? eyeHeight(e) + .12 : .9), e.z), aim = input.ads && e === me ? .6 : 1, back = V((e.alive ? .52 : 0), 0, (e.alive ? 2.5 : 3.6) * aim).applyEuler(cam.rotation), l = back.length(); back.normalize(); const h = M.trace(o.x, o.y, o.z, back.x, back.y, back.z, l + .25), d = h ? Math.max(.1, h.d - .25) : l; cam.position.copy(o).addScaledVector(back, d); }
  cam.updateMatrixWorld(); return inside;
}
function setFov(f) { if (Math.abs(cam.fov - f) > .01) { cam.fov = f; cam.updateProjectionMatrix(); } }

let frame = 0, baked = false;
function tick(dt) {
  if (sim && (state === 'play' || (room && state === 'pause'))) { if (state === 'play') readInput(dt); for (let left = dt; left > 1e-5; left -= 1 / 40) sim.step(Math.min(left, 1 / 40)); room?.sync(sim, dt); handle(); }
  const run = state === 'play' || state === 'over' || room ? dt : 0, inside = camera(state === 'pause' && !room ? 0 : dt); frame++;
  if (sim) {
    sim.ents.forEach((e, i) => { const s = bodies[i], show = !(e === me && inside) && (e.alive || s.dead); s.root.visible = show; if (!e.alive && !s.dead && e.deaths === 0) { s.root.visible = false; return; } if (e.alive) s.hold(e.guns[e.slot].id); const d = Math.hypot(e.x - cam.position.x, e.z - cam.position.z); if (e === me && inside && !opt.sharp) return; if (opt.sharp || d < 28 || (frame + i) % 2 === 0) s.update(e, opt.sharp || d < 28 ? run : run * 2, true); s.root.visible = show || (e === me && e.alive && opt.sharp && !inside); if (blobs[i]) { blobs[i].visible = e.alive && show; blobs[i].position.set(e.x, M.heightAt(e.x, e.z) + .02, e.z); } });
    Sound.ear = { x: cam.position.x, z: cam.position.z, yaw: cam.rotation.y }; things(sim.time); if (state === 'play') { hud(); if (frame % 3 === 0) radar(); }
    arms.update(me, run, look, input.ads); look[0] *= .5; look[1] *= .5; arms.light.position.set(2, 3, 1).applyEuler(new THREE.Euler(0, -yaw + .7, 0));
  }
  fx.update(run || (sim ? 0 : dt)); town.sun.castShadow = true; renderer.shadowMap.autoUpdate = opt.sharp; if (!opt.sharp && !baked) { for (const s of bodies) s.root.visible = false; renderer.shadowMap.needsUpdate = true; baked = true; } if (opt.sharp) baked = false;
  renderer.clear(); renderer.render(scene, cam); if (sim && inside && !(GUNS[me.guns[me.slot].id].scope && input.ads)) { renderer.clearDepth(); const sh = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; renderer.render(arms.scene, gunCam); renderer.shadowMap.autoUpdate = sh; }
}
setInterval(() => { if (document.hidden && room?.hosting && sim && !window.dustline.hold) { const now = performance.now(), dt = Math.min(1.2, (now - clock) / 1000); clock = now; for (let l = dt; l > 1e-4; l -= 1 / 30) sim.step(Math.min(l, 1 / 30)); room.sync(sim, dt); sim.events.length = 0; } }, 50);
function loop(now) { requestAnimationFrame(loop); const dt = Math.min(.1, (now - clock) / 1000); clock = now; if (window.dustline.hold) return; tick(dt); if (state === 'play') pace(dt); }

// ---------- playing with friends ----------
const say = t => { $('roomNote').textContent = t; };
const fillSelect = (id, list, key) => { $(id).replaceChildren(...list.map(([v, n]) => { const o = document.createElement('option'); o.value = v; o.textContent = n; return o; })); $(id).onchange = () => { opt[key] = key === 'level' ? +$(id).value : $(id).value; save(); room?.setup({ mode: opt.mode, style: opt.style, level: opt.level }); }; };
fillSelect('rMode', Object.entries(MODES).map(([k, m]) => [k, m.name]), 'mode'); fillSelect('rStyle', Object.entries(STYLES).map(([k, m]) => [k, m.name]), 'style'); fillSelect('rLevel', [[0, 'Easy'], [1, 'Normal'], [2, 'Hard']], 'level');
function lobby() {
  if (sim) { state = 'menu'; clearView(); sim = null; me = null; $('hud').hidden = true; } state = 'lobby'; if (document.pointerLockElement) document.exitPointerLock(); for (const p of ['menu', 'pause', 'board']) $(p).hidden = true; $('lobby').hidden = false;
  const on = !!room?.ready; $('door').hidden = on; $('inside').hidden = !on; if (!on) { $('nick').value = opt.name; return; }
  $('code').textContent = room.code; for (const [id, k] of [['rMode', 'mode'], ['rStyle', 'style'], ['rLevel', 'level']]) { $(id).value = room.set[k]; $(id).disabled = !room.hosting; } $('begin').hidden = !room.hosting; const sides = room.set.mode === 'bomb' || room.set.mode === 'tdm'; $('sideRow').hidden = !sides; for (const k of [0, 1]) $('side' + k).setAttribute('aria-checked', room.mySide === k);
  $('crew').replaceChildren(...room.people.map(q => { const li = document.createElement('li'); li.textContent = q.name + (q.host ? ' (host)' : ''); if (sides) li.className = q.side ? 'them' : 'us'; return li; })); say(room.hosting ? 'Share the code. Bots fill any empty places.' : 'Waiting for the host to start.');
}
const openRoom = async (join) => {
  opt.name = $('nick').value.trim().slice(0, 14) || 'Player'; save(); const code = join ? cleanCode($('joinCode').value) : ''; if (join && code.length !== 6) return say('Type the six letters of the room code.'); say(join ? 'Joining' : 'Opening a room'); $('create').disabled = $('join').disabled = true;
  try { const r = new Room({ name: opt.name, side: opt.side, code, settings: { mode: opt.mode, style: opt.style, level: opt.level }, on: { lobby, play, message: t => feed([[t]]), closed: t => { if (room !== r) return; room = null; lobby(); say(t); } } }); room = r; await r.open(); lobby(); } catch (e) { room?.close(); room = null; say(e.message); } $('create').disabled = $('join').disabled = false;
};
$('friends').onclick = () => { say(/claude/.test(location.hostname) ? 'Rooms do not work inside this Claude preview. They work on the game\'s own web address.' : ''); lobby(); }; $('create').onclick = () => openRoom(false); $('join').onclick = () => openRoom(true); $('leave').onclick = toMenu; $('begin').onclick = () => room.begin();
for (const k of [0, 1]) $('side' + k).onclick = () => { opt.side = k; save(); room.pickSide(k); };
$('copy').onclick = async () => { const link = `${location.origin}${location.pathname}#${room.code}`; try { await navigator.clipboard.writeText(link); say('Link copied. Send it to your friends.'); } catch { say(link); } };
const invited = cleanCode(location.hash);

window.dustline = { get room() { return room; }, get state() { return state; }, hold: false, tick, start, get sim() { return sim; }, get me() { return me; }, input: () => input, aim: (y, p) => { yaw = y; pitch = p; }, view: v => { third = v; }, cam, renderer, opt, keys, scene, bodies: () => bodies, arms: () => arms, free: (x, y, z, ry, rx, f = 62) => { cam.position.set(x, y, z); cam.rotation.set(rx, ry, 0, 'YXZ'); setFov(f); cam.updateMatrixWorld(); renderer.clear(); renderer.render(scene, cam); } };
(async () => {
  try {
    await new Promise(r => setTimeout(r, 30)); town = buildTown(scene, renderer, !opt.sharp); fx = new Effects(scene); bomb = makeBomb(); bomb.visible = false; scene.add(bomb); resize(); $('play').textContent = 'Loading soldiers'; await loadSoldier();
    state = 'menu'; record(); $('play').disabled = $('friends').disabled = false; $('play').textContent = 'Play'; if (invited.length === 6) { lobby(); $('joinCode').value = invited; say('You were invited. Type a name, then press Join.'); } requestAnimationFrame(loop);
  } catch (err) { console.error(err); $('play').textContent = 'Could not load'; $('note').textContent = 'The game could not start. Check your connection, then reload the page.'; }
})();
