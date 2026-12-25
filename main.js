// Ties it together: menus, input, camera, HUD and drawing. The rules live in sim.js.
import * as THREE from 'three';
import * as M from './map.js';
import { MAPS } from './maps.js';
import { Sim, GUNS, MODES, STYLES, TWISTS, LADDER, eyeHeight, blankInput } from './sim.js';
import { buildTown, surfacesReady, held } from './town.js';
import { makeGun, makeLoot, makeNade, makeBomb } from './guns.js';
import { loadSoldier, Soldier, ViewModel } from './soldier.js';
import { Props } from './physics.js';
import { Effects, Sound, curtain } from './fx.js';
import { Room, SPLIT, cleanCode } from './net.js';

const $ = id => document.getElementById(id), TOUCH = matchMedia('(pointer:coarse)').matches, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const saved = (() => { try { return JSON.parse(localStorage.getItem('dustline') || '{}'); } catch { return {}; } })();
const opt = { mode: 'bomb', style: 'tactical', level: 0, map: 'town', size: 5, twist: 'none', view: 'first', sens: 1, sensY: 1, aimSens: 1, lock: TOUCH ? 'strong' : 'off', vol: .7, auto: TOUCH, pad: true, flip: false, spots: {}, sharp: !TOUCH, name: '', side: 0, played: 0, won: 0, kills: 0, best: 0, ...saved };
for (const [k, list, d] of [['mode', MODES, 'bomb'], ['style', STYLES, 'tactical'], ['map', MAPS, 'town'], ['twist', TWISTS, 'none']]) if (!list[opt[k]]) opt[k] = d; if (opt.size !== 8) opt.size = 5;
const rules = () => ({ mode: opt.mode, level: opt.level, style: opt.style, map: opt.map, size: opt.size, twist: opt.twist });
const save = () => { try { localStorage.setItem('dustline', JSON.stringify(opt)); } catch {} };

// Develop the picture the way a camera does: bright light rolls off softly to white, darks stay deep, and strong colours
// calm down as they get bright. A trace of noise hides banding in the sky.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `vec3 film(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
vec3 CustomToneMapping(vec3 c){c=max(c,0.)*toneMappingExposure;float l=dot(c,vec3(.2126,.7152,.0722));vec3 a=film(c),b=c*(film(vec3(l)).r/max(l,1e-4));b=mix(b,vec3(1.),smoothstep(.75,1.6,max(b.r,max(b.g,b.b)))*.6);
c=clamp(mix(a,b,.4)*1.09-.004,0.,1.);c=1.-(1.-c)*(1.-c*.06);c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,.9);return c+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)*.014*(.25+c*(1.-c)*2.);}`);
// Soft shadow edges need sixteen looks at the shadow map. Most of the picture is fully lit or fully shaded, so look at five
// spread points first and stop there when they agree.
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace('uv -= f * texelSize;', `uv -= f * texelSize;
vec4 far = vec4(texture2DCompare(shadowMap, uv - texelSize, shadowCoord.z), texture2DCompare(shadowMap, uv + vec2(2. * dx, -dy), shadowCoord.z), texture2DCompare(shadowMap, uv + vec2(-dx, 2. * dy), shadowCoord.z), texture2DCompare(shadowMap, uv + 2. * texelSize, shadowCoord.z));
float seen = dot(far, vec4(1.)) + texture2DCompare(shadowMap, uv + f * texelSize, shadowCoord.z); if (seen < .5) return 0.; if (seen > 4.5) return 1.;`);
// A surface turned away from the sun gets none of it, so its shadow isn't looked up at all
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace('( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap', '( directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > 0. ) ? getShadow( directionalShadowMap');
// The two flash lights are dark nearly always, and a dark light needs no sums either
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replaceAll('RE_Direct( directLight,', 'if ( directLight.visible && dot( geometryNormal, directLight.direction ) > 0. ) RE_Direct( directLight,');
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.CustomToneMapping; renderer.toneMappingExposure = .56; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.autoClear = false;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(74, 1, .06, 1200), gunCam = new THREE.PerspectiveCamera(56, 1, .01, 10);
let mode = opt.mode, style = opt.style, town, fx, sim = null, me = null, arms = null, bodies = [], blobs = [], lootView = new Map(), nadeView = new Map(), bomb, state = 'loading', input = blankInput(), yaw = 0, pitch = 0, third = false, fov = 74, shake = 0, room = null, watch = null, clock = performance.now(), menuT = 0, look = [0, 0], thick = 0, pings = [], lastPing = 0;

// How sharp the picture is, as steps of picture dots per screen point. Phones start in the middle and climb while every frame
// arrives on time, so each phone settles at the sharpest picture it can keep smooth. `fit` remembers the step for next time.
const STEPS = [.7, .85, 1, 1.12, 1.25, 1.4, 1.55, 1.75], TOP = STEPS.length - 1; let fit = 5, most = TOP, beat = 0, times = [], calm = 0, tried = 0, half = false, settled = false;
function sharpness() { fit = opt.sharp ? TOP : Math.min(TOP - 1, Math.max(2, opt.fit ?? 5)); most = opt.sharp ? TOP : TOP - 1; times = []; calm = tried = 0; half = settled = false; resize(); }
function setFit(n) { fit = n; resize(); if (!opt.sharp && !settled) { opt.fit = n; save(); } }
function pace(dt) {
  if (dt > .09) { times = []; return; } times.push(dt * 1000); if (times.length < 60) return;
  const sorted = times.slice().sort((a, b) => a - b), usual = sorted[12]; beat = beat ? Math.min(beat, usual) : usual; if (half) beat = Math.max(beat, 15);
  const late = times.filter(t => t > Math.max(beat, 8) * 1.5).length / 60; times = []; if (settled) return;
  if (late > .1 || sorted[30] > 21) {
    calm = 0; if (beat < 12 && fit <= 3 && !half) { half = true; beat = 0; setFit(5); return; }       // a fast screen the phone can't keep up with: every second frame, evenly
    if (fit > 0) { most = Math.max(0, fit - 1); tried++; setFit(fit - 1); }
    else if (tried > 3 && usual > 28) { settled = true; setFit(4); }                                  // no size helped, so the phone itself is holding it to 30 (saving power)
  } else if (late < .02 && ++calm >= 4 && fit < most && !input.ads && !input.fire) { calm = 0; setFit(fit + 1); }
}
function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, STEPS[fit])); renderer.setSize(w, h, false); cam.aspect = gunCam.aspect = w / h; gunCam.updateProjectionMatrix(); if (fx) fx.mat.uniforms.scale.value = renderer.domElement.height; }
addEventListener('resize', () => { resize(); placeControls(); });

// The scenery for the current map. Only one is kept at a time.
function scenery() {
  if (town?.map === M.MAP) return; town?.dispose(); town = buildTown(scene, renderer, !opt.sharp); baked = false; thick = 0; drawRadar();
}

// ---------- menus ----------
function choices(el, list, key, after) {
  $(el).replaceChildren(...list.map(([v, name, about]) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.id = `${el}-${v}`; if (about) { const s = document.createElement('strong'), t = document.createElement('span'); s.textContent = name; t.textContent = about; b.append(s, t); } else b.textContent = name; b.setAttribute('aria-checked', opt[key] === v); b.onclick = () => { opt[key] = v; save(); for (const c of $(el).children) c.setAttribute('aria-checked', c === b); after?.(); }; return b; }));
}
const SHOWN = ['gun'];                                         // modes offered in the menus. Add 'bomb', 'tdm', 'coop', 'royale', 'point' or 'outbreak' to bring them back
if (!SHOWN.includes(opt.mode)) opt.mode = SHOWN[0]; if (opt.twist === 'snipers' && opt.mode === 'gun') opt.twist = 'none';
const words = { mode: MODES, style: STYLES, map: MAPS, twist: TWISTS }, named = o => Object.entries(o).map(([k, v]) => [k, v.name]);
const LISTS = { mode: named(MODES).filter(([k]) => SHOWN.includes(k)), map: named(MAPS), size: [[5, '10 players'], [8, '16 players']], style: named(STYLES), level: [[0, 'Easy'], [1, 'Normal'], [2, 'Hard']], twist: named(TWISTS).filter(([k]) => k !== 'snipers' || SHOWN.length > 1) };
const note = () => { $('pick').textContent = MODES[opt.mode].name; $('note').textContent = MODES[opt.mode].about; $('note2').textContent = MAPS[opt.map].about; };
const menuMap = () => { note(); if (state !== 'menu' || M.MAP === MAPS[opt.map]) return; $('begin1').disabled = true; $('begin1').textContent = 'Loading map'; setTimeout(async () => { if (state === 'menu') { M.loadMap(opt.map); scenery(); await surfacesReady(); } $('begin1').disabled = false; $('begin1').textContent = 'Start match'; }, 40); };
// The menu opens on three buttons; Play leads to the match options
const screen = k => { $('homeView').hidden = k !== 'home'; $('setupView').hidden = k !== 'setup'; $('menu').scrollTop = 0; };
// The same settings appear in the menu and in a room, and both change the same options
function selects(prefix, after) { for (const [key, list] of Object.entries(LISTS)) { const el = $(prefix + key); if (!el) continue; el.replaceChildren(...list.map(([v, n]) => { const o = document.createElement('option'); o.value = v; o.textContent = n; return o; })); el.value = opt[key]; el.onchange = () => { opt[key] = typeof opt[key] === 'number' ? +el.value : el.value; save(); after(); }; } }
const modeButtons = () => { choices('modes', LISTS.mode, 'mode', note); $('modes').hidden = SHOWN.length < 2; choices('maps', LISTS.map, 'map', menuMap); };
modeButtons(); selects('m-', menuMap); choices('views', [['first', 'First person'], ['third', 'Third person']], 'view', () => { third = opt.view === 'third'; }); note();
const KEYS = [['W A S D', 'Move'], ['Mouse', 'Look, fire, right button to aim'], ['Shift', 'Sprint'], ['C', 'Crouch or slide'], ['Space', 'Jump'], ['1 2 3 4', 'Guns, pistol, knife (or wheel)'], ['R', 'Reload'], ['E', 'Swap weapon, plant, defuse'], ['G', 'Grenade'], ['V', 'First or third person'], ['X', 'Mark a spot, bots go there'], ['Tab', 'Scores']];
for (const [k, d] of KEYS) { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = d; $('keys').append(a, b); } if (TOUCH) $('keys').hidden = true;
const record = () => { $('record').textContent = opt.played ? `Your record: ${opt.won} wins in ${opt.played} matches, ${opt.kills} kills, best match ${opt.best}.` : ''; };
for (const k of ['sens', 'sensY', 'aimSens', 'vol']) { const tell = () => { $(k).labels[0].querySelector('output').textContent = Math.round(opt[k] * 100) + '%'; }; $(k).value = opt[k]; tell(); $(k).oninput = () => { opt[k] = +$(k).value; Sound.vol = opt.vol; tell(); save(); }; } choices('locks', [['off', 'Off'], ['light', 'Light'], ['strong', 'Strong']], 'lock', () => {}); for (const k of ['auto', 'pad', 'flip', 'sharp']) { $(k).checked = opt[k]; $(k).onchange = () => { opt[k] = $(k).checked; save(); if (k === 'sharp') sharpness(); document.body.classList.toggle('pad', opt.pad); placeControls(); }; } document.body.classList.toggle('pad', opt.pad); $('padRow').hidden = $('arrange').hidden = !TOUCH; Sound.vol = opt.vol;

function lock() { if (TOUCH) return; try { const p = $('view').requestPointerLock?.(); p?.catch?.(() => {}); } catch {} }
function start() { play(new Sim(rules()), 0); }
const skin = e => sim.ffa ? (e === me ? 0 : 1) : e.hunter ? 2 : e.side;
function play(game, id) {
  arranged(false); placeControls();  Sound.start(); showSquad(false); baked = false; cam.clearViewOffset(); clearView(); scenery(); held1.e = null; trail.at = null; queue[0] = queue[1] = 0; sim = game; me = sim.ents[id]; mode = sim.mode; style = sim.set.style; pings = []; input = me.input; yaw = me.yaw; pitch = 0; third = opt.view === 'third'; state = 'play'; watch = null;
  bodies = sim.ents.map(e => { const s = new Soldier(skin(e)); s.act.Idle.time = s.act.Run.time = Math.random(); scene.add(s.root); return s; }); arms = new ViewModel(skin(me)); arms.scene.environment = scene.environment; props?.clear(); props ||= new Props(scene);
  if (!opt.sharp) { sunRay.value.subVectors(town.sun.position, town.sun.target.position).normalize(); for (const s of bodies) s.castFlat(sunRay); }
  if (!opt.sharp) blobs = sim.ents.map(() => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), underfoot); m.rotation.x = -Math.PI / 2; scene.add(m); return m; });
  bomb.visible = false; $('feed').replaceChildren(); $('banner').hidden = true; for (const p of ['menu', 'pause', 'board', 'lobby']) $(p).hidden = true; $('hud').hidden = false; $('touch').hidden = !TOUCH; $('ammo').hidden = TOUCH; dropStick(); dropLook(); if (TOUCH) wide(); lock(); handle(); warm();
}
// Draw one of everything out of sight before the match, so nothing has to be prepared the first time it appears
let warmed = null;
function warm() {
  if (warmed === town || !renderer) return; warmed = town; bodies.forEach((s, i) => { const w = sim.ents[i].guns[sim.ents[i].slot]; if (w) s.hold(w.id, w.gold); }); const was = [], extra = [], show = o => { was.push([o, o.visible, o.frustumCulled, o.count]); o.visible = true; o.frustumCulled = false; if (o.isInstancedMesh && !o.count) o.count = 1; };
  for (const [home, far] of [[scene, -60], [arms.scene, -60]]) { for (const id of Object.keys(GUNS)) { const g = makeGun(id, false, home !== scene); g.position.set(0, far, 0); home.add(g); extra.push([home, g]); } } const n = makeNade(); n.position.y = -60; scene.add(n); extra.push([scene, n]);
  scene.traverse(show); arms.scene.traverse(show); renderer.shadowMap.autoUpdate = opt.sharp; renderer.setViewport(0, 0, 8, 8); cam.updateMatrixWorld(); renderer.render(scene, cam); held.hOn.value = 1; renderer.render(arms.scene, gunCam); held.hOn.value = 0; renderer.setViewport(0, 0, innerWidth, innerHeight); renderer.clear();
  for (const [o, v, c, k] of was) { o.visible = v; o.frustumCulled = c; if (o.isInstancedMesh) o.count = k; } for (const [h, g] of extra) h.remove(g);
}
let props = null;
// The soft dark patch where a soldier's boots meet the ground.
const underfoot = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 2, 32, 32, 31); r.addColorStop(0, 'rgba(22,17,13,.62)'); r.addColorStop(.35, 'rgba(22,17,13,.4)'); r.addColorStop(.7, 'rgba(22,17,13,.12)'); r.addColorStop(1, 'rgba(22,17,13,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }); })();
function clearView() { props?.clear(); for (const s of bodies) { scene.remove(s.root); s.mixer.stopAllAction(); } for (const m of blobs) scene.remove(m); for (const m of [...lootView.values(), ...nadeView.values()]) scene.remove(m); bodies = []; blobs = []; lootView.clear(); nadeView.clear(); fx.clear(); bomb.visible = wall.visible = zoneMark.visible = false; Sound.wind(0); $('mark').hidden = $('sky').hidden = true; }
function toMenu() { room?.close(); room = null; state = 'menu'; modeButtons(); selects('m-', menuMap); screen('home'); clearView(); baked = false; showSquad(true); sim = null; me = null; $('hud').hidden = true; for (const p of ['pause', 'board', 'lobby']) $(p).hidden = true; $('menu').hidden = false; record(); menuMap(); if (document.pointerLockElement) document.exitPointerLock(); }
function pause() { if (state !== 'play') return; state = 'pause'; sheet(false); $('board').hidden = true; $('pause').hidden = false; Object.assign(input, { fire: false, mx: 0, mz: 0, ads: false }); keys.clear(); if (TOUCH) { dropStick(); dropLook(); drags.clear(); for (const k of ['fireL', 'fireR', 'use', 'jump']) tch[k] = false; for (const q of ['tFire', 'tFire2', 'tUse', 'tJump']) $(q).classList.remove('on'); } if (document.pointerLockElement) document.exitPointerLock(); }
function resume() { if (state !== 'pause') { $('pause').hidden = true; $('menu').hidden = false; return; } $('pause').hidden = true; state = 'play'; Sound.start(); lock(); }
const sheet = menu => { $('pauseTitle').textContent = menu ? 'Settings' : 'Paused'; $('resume').textContent = menu ? 'Done' : 'Resume'; $('quit').hidden = menu; };
$('play').onclick = () => screen('setup'); $('back').onclick = () => screen('home'); $('begin1').onclick = start; const BUILD = new URL(import.meta.url).searchParams.get('v') || ''; $('version').textContent = BUILD && 'Version ' + BUILD;
$('settings').onclick = () => { sheet(true); $('menu').hidden = true; $('pause').hidden = false; }; $('again').onclick = () => room ? room.toLobby() : start(); $('resume').onclick = resume; $('quit').onclick = $('home').onclick = toMenu;
let locked = false; document.addEventListener('pointerlockchange', () => { const now = !!document.pointerLockElement; if (locked && !now) pause(); locked = now; }); addEventListener('blur', () => { if (!TOUCH) pause(); }); document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

function board(done) {
  arranged(false);
  const free = sim.ffa || mode === 'outbreak', order = mode === 'gun' ? (a, b) => b.rung - a.rung || b.kills - a.kills : mode === 'royale' ? (a, b) => b.wins - a.wins || b.pts - a.pts : mode === 'outbreak' ? (a, b) => b.pts - a.pts : (a, b) => a.side - b.side || b.pts - a.pts, rows = [...sim.ents].sort(order);
  $('rows').replaceChildren(...rows.map(e => { const r = document.createElement('tr'); r.className = (free ? '' : e.side ? 'them' : 'us') + (e === me ? ' me' : ''); for (const v of [e.name, e.kills, e.deaths, e.pts]) { const d = document.createElement('td'); d.textContent = v; r.append(d); } return r; }));
  const first = mode === 'outbreak' ? sim.ents[sim.champ] : sim.ffa && sim.ents.find(e => e.team === sim.winner), win = first ? first === me : sim.winner === me.team, top = [...sim.ents].sort((a, b) => b.pts - a.pts)[0];
  $('boardTitle').textContent = done ? win ? 'You win' : first ? `${first.name} wins` : 'You lose' : 'Scores'; $('boardText').textContent = `${MODES[mode].name}, ${sim.map.name}${mode === 'coop' ? `, wave ${sim.wave} of 8` : free ? '' : `, ${sim.score[0]} to ${sim.score[1]}`}${done && !free ? `. Most points: ${top.name}, ${top.pts}` : ''}`; $('after').hidden = !done; $('again').hidden = !!room && !room.hosting; $('again').textContent = room ? 'Back to room' : 'Play again'; $('waiting').hidden = !room || room.hosting; $('home').textContent = room ? 'Leave room' : 'Main menu'; $('board').hidden = false;
  if (done) { state = 'over'; opt.played++; if (win) opt.won++; opt.kills += me.kills; opt.best = Math.max(opt.best, me.kills); save(); if (document.pointerLockElement) document.exitPointerLock(); }
}

// ---------- keyboard and mouse ----------
const keys = new Set();
addEventListener('keydown', e => {
  if (state === 'pause' && e.code === 'Escape') return resume(); if (state !== 'play') return; if (e.code === 'Escape') return pause();
  if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); if (e.repeat) return; keys.add(e.code);
  if (e.code === 'Tab') board(false); if (e.code === 'KeyR') input.reload = true; if (e.code === 'KeyG') input.nade = true; if (e.code === 'KeyV') flip(); if (e.code === 'KeyX') mark(); if (/^Digit[1-4]$/.test(e.code)) input.slot = +e.code[5] - 1; if (e.code === 'KeyQ') cycle(1);
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'Tab' && state === 'play') $('board').hidden = true; });
function mark() {                                              // point at a spot for the team
  if (!me.alive || performance.now() - lastPing < 900) return; lastPing = performance.now(); const f = V(0, 0, -1).applyEuler(cam.rotation), c = cam.position, h = M.trace(c.x, c.y, c.z, f.x, f.y, f.z, 110), d = h ? h.d - .3 : 60;
  sim.ping(me, Math.max(2.5, Math.min(81.5, c.x + f.x * d)), Math.max(0, c.y + f.y * d), Math.max(2.5, Math.min(61.5, c.z + f.z * d)));
}
const flip = () => { third = !third; opt.view = third ? 'third' : 'first'; save(); for (const c of $('views').children) c.setAttribute('aria-checked', c.id === `views-${opt.view}`); };
const cycle = d => { let s = me.slot; for (let k = 0; k < 4; k++) { s = (s + d + 4) % 4; if (me.guns[s]) break; } input.slot = s; };
// A thumb's movement reaches the page in uneven bursts, so on touch screens it is let out evenly over the next few frames
const queue = [0, 0], swing = (x, y) => { yaw -= x; pitch = Math.max(-1.4, Math.min(1.4, pitch - y)); look[0] += x; look[1] += y; };
const turn = (dx, dy, rate = .0021) => { const k = rate * opt.sens * (input.ads ? opt.aimSens : 1) * fov / 74; if (opt.flip) dy = -dy; dy *= opt.sensY / opt.sens; if (TOUCH) { queue[0] += dx * k; queue[1] += dy * k; } else swing(dx * k, dy * k); };
addEventListener('mousemove', e => { if (state === 'play' && !TOUCH && Math.abs(e.movementX) < 400) turn(e.movementX, e.movementY); });
$('view').addEventListener('mousedown', e => { if (state !== 'play' || TOUCH) return; if (!document.pointerLockElement) lock(); if (e.button === 0) keys.add('fire'); if (e.button === 2) keys.add('aim'); });
addEventListener('mouseup', e => { if (e.button === 0) keys.delete('fire'); if (e.button === 2) keys.delete('aim'); }); addEventListener('contextmenu', e => e.preventDefault());
addEventListener('wheel', e => { if (state === 'play') cycle(Math.sign(e.deltaY)); }, { passive: true });

// ---------- touch ----------
// Laid out like a game controller: the left thumb moves, the right thumb has a clear space with a look stick, and the
// buttons sit around that space. With `opt.pad` off, the right side is swipe-only. Fire buttons also turn while held.
const looker = { id: null, cx: 0, cy: 0, x: 0, y: 0, full: 0 }, SPAN = 54; let onFoe = 0, sight = 0, footY = 0, kickUp = 0, kickSide = 0;
const dropLook = () => { looker.id = null; looker.x = looker.y = looker.sx = looker.sy = looker.full = looker.way = 0; queue[0] *= .3; queue[1] *= .3; const el = $('look'); el.className = ''; el.style.transform = el.firstElementChild.style.transform = ''; };
// Holding the look stick to one side keeps turning, faster the further it is pushed; near an enemy it slows down.
// The turn starts gently and builds up while the stick is held, so a short push is a small, exact turn and a long one is fast
function lookStick(dt) {
  const q = Math.min(1, dt * 28); looker.sx = (looker.sx || 0) + (looker.x - (looker.sx || 0)) * q; looker.sy = (looker.sy || 0) + (looker.y - (looker.sy || 0)) * q; const lx = looker.sx, ly = looker.sy, l = Math.hypot(lx, ly); if (l < .2 || lx * (looker.way || 0) < 0) { looker.full = 0; looker.way = lx; if (l < .2) return; } looker.way = lx; const s = Math.min(1, (l - .2) / .75) ** 1.8; looker.full = Math.min(1, looker.full + dt * 1.6);
  const k = s * (.22 + .93 * looker.full * looker.full * (3 - 2 * looker.full)) * (onFoe ? .5 : 1) * (input.ads ? opt.aimSens : 1) * fov / 74 * dt; const down = opt.flip ? -ly : ly; yaw -= lx / l * k * 3 * opt.sens; pitch = Math.max(-1.4, Math.min(1.4, pitch - down / l * k * 1.7 * opt.sensY)); look[0] += lx / l * k * 2 * opt.sens; look[1] += down / l * k * opt.sensY; swiped = performance.now();
}
const stick = { id: null, x: 0, y: 0, cx: 0, cy: 0, lock: false }, tch = { fireL: false, fireR: false, use: false, jump: false, aim: false, duck: false }, drags = new Map(), REACH = 52;
const dropStick = () => { stick.id = null; stick.x = stick.y = 0; stick.lock = false; $('stick').style.transform = $('stick').firstElementChild.style.transform = ''; $('stick').className = ''; $('runLock').hidden = true; };
const toggle = (id, k, v) => { tch[k] = v; $(id).classList.toggle('on', v); };
const upright = matchMedia('(orientation:portrait)');
// Every control can be dragged to a new spot. Moves are kept as distances from the usual place, one set per screen
// direction and stick setting, so buttons that are anchored to an edge stay anchored to it.
const CONTROLS = ['stick', 'look', 'tFire', 'tFire2', 'tAim', 'tJump', 'tDuck', 'tLoad', 'tNade', 'tUse', 'tMark', 'tView', 'tPause', 'bar'], EDGE = 4;
const spotKey = () => (upright.matches ? 'tall' : 'wide') + (opt.pad ? '' : '-swipe'), spots = () => opt.spots[spotKey()] || {};
function placeControls() { if (!TOUCH) return; const all = spots(); for (const id of CONTROLS) { const q = all[id]; $(id).style.translate = q ? `${q[0]}px ${q[1]}px` : ''; } $('runLock').style.translate = $('stick').style.translate; }
let arranging = null;
function arrange() {
  arranging = { hud: $('hud').hidden, touch: $('touch').hidden, was: new Map(), drag: null }; $('pause').hidden = true; $('hud').hidden = $('touch').hidden = false; document.body.classList.add('arranging'); dropStick(); dropLook();
  for (const el of [...CONTROLS.map($), ...$('bar').children]) { arranging.was.set(el, el.hidden); el.hidden = false; } [...$('bar').children].forEach((b, i) => { if (!b.firstChild.textContent) b.firstChild.textContent = ['Gun', 'Gun 2', 'Pistol', 'Knife'][i]; }); $('arranger').hidden = false; placeControls();
}
function arranged(back = true) {
  if (!arranging) return; for (const [el, h] of arranging.was) el.hidden = h; $('hud').hidden = arranging.hud; $('touch').hidden = arranging.touch; arranging = null; $('arranger').hidden = true; document.body.classList.remove('arranging'); if (back) $('pause').hidden = false;
}
$('arrange').onclick = arrange; $('arrangeDone').onclick = () => arranged(); $('arrangeReset').onclick = () => { delete opt.spots[spotKey()]; save(); placeControls(); };
$('touch').addEventListener('pointerdown', e => {
  if (!arranging || arranging.drag) return; const el = CONTROLS.map($).find(c => c.contains(e.target)); if (!el) return; e.preventDefault(); const q = el.getBoundingClientRect(), [x, y] = spots()[el.id] || [0, 0];
  arranging.drag = { el, id: e.pointerId, x: e.clientX, y: e.clientY, from: [x, y], min: [EDGE - q.left, EDGE - q.top], max: [innerWidth - EDGE - q.right, innerHeight - EDGE - q.bottom] }; el.classList.add('moving');
});
addEventListener('pointermove', e => {
  const d = arranging?.drag; if (!d || d.id !== e.pointerId) return; const fit = (v, i) => Math.round(d.from[i] + Math.max(d.min[i], Math.min(d.max[i], v))); (opt.spots[spotKey()] ||= {})[d.el.id] = [fit(e.clientX - d.x, 0), fit(e.clientY - d.y, 1)]; placeControls();
});
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { const d = arranging?.drag; if (!d || d.id !== e.pointerId) return; d.el.classList.remove('moving'); arranging.drag = null; save(); });
// Which stick a touch belongs to: the nearer one once a stick has been moved, otherwise the side of the screen
function thumb(e) {
  const mid = id => { const q = $(id).getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2]; }, all = spots(), [sx, sy] = mid('stick');
  if (opt.pad && (all.stick || all.look)) { if (stick.id !== null) return 'look'; if (looker.id !== null) return 'stick'; const [lx, ly] = mid('look'); return Math.hypot(e.clientX - sx, e.clientY - sy) < Math.hypot(e.clientX - lx, e.clientY - ly) ? 'stick' : 'look'; }
  const across = sx > innerWidth / 2 && all.stick ? innerWidth - e.clientX : e.clientX; return across < innerWidth * .42 ? 'stick' : opt.pad && across > innerWidth * .5 ? 'look' : '';
}
function wide() { const el = document.documentElement; try { el.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape')).catch(() => {}); } catch {} turnHint(); }
function turnHint() { const old = $('feed').querySelector('.turn'); if (!upright.matches) return void old?.remove(); if (TOUCH && !old && state === 'play') { feed([['Turn your phone sideways for the best controls']]); $('feed').lastElementChild.classList.add('turn'); } }
upright.addEventListener?.('change', turnHint);
if (TOUCH) {
  document.body.classList.add('touching');
  const moveStick = e => {
    const dx = e.clientX - stick.cx, dy = e.clientY - stick.cy, l = Math.hypot(dx, dy) || 1, k = Math.min(l, REACH) / l, power = l < 8 ? 0 : Math.min(1, l / (REACH * .8)); stick.x = dx / l * power; stick.y = dy / l * power;
    stick.lock = dy < -REACH * 1.75 && Math.abs(dx) < -dy * .6; $('stick').firstElementChild.style.transform = `translate(${dx * k}px,${dy * k}px)`; $('stick').className = stick.lock ? 'held run' : 'held'; $('runLock').hidden = false; $('runLock').classList.toggle('on', stick.lock);
  };
  // Slow swipes stay precise and quick ones turn much further, so one normal thumb swipe faces the other way.
  // Speed is averaged over time, not per event, because a busy phone sends only a few events per swipe.
  // Upright phones have little room to swipe, so the same distance counts for more there.
  const swipe = (e, d) => {
    const room = Math.max(1, Math.min(1.6, 480 / (innerWidth * .58))), dx = (e.clientX - d.x) * room, dy = (e.clientY - d.y) * room, dt = Math.max(4, e.timeStamp - d.t), v = Math.hypot(dx, dy) / dt; d.v = d.v < 0 ? v : d.v + (v - d.v) * (1 - Math.exp(-dt / 25));
    const extra = Math.min(1.7, Math.max(0, d.v - .15) * 2.4), gain = 1 + extra * (input.ads ? .4 : 1); turn(dx * gain, dy * .6 * gain, .0085); swiped = performance.now(); d.x = e.clientX; d.y = e.clientY; d.t = e.timeStamp;
  };
  const moveLook = e => {
    const far = Math.hypot(looker.x, looker.y), dx = e.clientX - looker.px, dy = e.clientY - looker.py; looker.px = e.clientX; looker.py = e.clientY;
    let x = e.clientX - looker.cx, y = e.clientY - looker.cy; const l = Math.hypot(x, y) || 1, over = Math.max(0, 1 - SPAN * 1.35 / l); looker.cx += x * over; looker.cy += y * over; x -= x * over; y -= y * over;   // the stick follows a thumb that slides away
    const m = Math.max(SPAN, Math.hypot(x, y)); looker.x = x / m; looker.y = y / m;
    if ((Math.hypot(looker.x, looker.y) > far || l > SPAN) && dx * x + dy * y > 0) turn(dx, dy * .6, .0072);   // pushing outwards also moves the view directly, so small aim changes are exact
    $('look').firstElementChild.style.transform = `translate(${looker.x * SPAN}px,${looker.y * SPAN}px)`; swiped = performance.now();
  };
  const grab = e => drags.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp, v: -1 });
  addEventListener('pointerdown', e => {
    if (state !== 'play' || e.target.closest('button,.sheet')) return;
    const side = thumb(e); if (side === 'stick' && stick.id === null) { const el = $('stick'); el.style.transform = ''; const q = el.getBoundingClientRect(); stick.id = e.pointerId; stick.cx = Math.max(62, e.clientX); stick.cy = Math.min(innerHeight - 62, e.clientY); el.style.transform = `translate(${stick.cx - q.x - q.width / 2}px,${stick.cy - q.y - q.height / 2}px)`; moveStick(e); }
    else if (side === 'look' && looker.id === null) { const el = $('look'); el.style.transform = ''; const q = el.getBoundingClientRect(); looker.id = e.pointerId; looker.cx = looker.px = e.clientX; looker.cy = looker.py = e.clientY; looker.x = looker.y = 0; el.className = 'held'; el.style.transform = `translate(${e.clientX - q.x - q.width / 2}px,${e.clientY - q.y - q.height / 2}px)`; } else grab(e);
  });
  addEventListener('pointermove', e => { if (state !== 'play') return; if (e.pointerId === stick.id) return moveStick(e); if (e.pointerId === looker.id) return moveLook(e); const d = drags.get(e.pointerId); if (d) swipe(e, d); });
  const up = e => { drags.delete(e.pointerId); if (e.pointerId === looker.id) return dropLook(); if (e.pointerId !== stick.id) return; if (stick.lock) { stick.id = null; stick.x = 0; stick.y = -1; $('stick').style.transform = ''; $('stick').className = 'run'; } else dropStick(); };
  addEventListener('pointerup', up); addEventListener('pointercancel', up); for (const n of ['touchmove', 'gesturestart', 'dblclick']) document.addEventListener(n, e => { if (state === 'play' || arranging) e.preventDefault(); }, { passive: false });
  const press = (id, fn) => $(id).addEventListener('pointerdown', e => { if (state === 'play') { grab(e); fn(); } }), hold = (id, k) => { press(id, () => toggle(id, k, true)); for (const n of ['pointerup', 'pointercancel']) $(id).addEventListener(n, () => toggle(id, k, false)); };
  hold('tFire', 'fireR'); hold('tFire2', 'fireL'); hold('tJump', 'jump'); hold('tUse', 'use'); press('tAim', () => toggle('tAim', 'aim', !tch.aim)); press('tDuck', () => toggle('tDuck', 'duck', !tch.duck)); press('tLoad', () => { input.reload = true; }); press('tNade', () => { input.nade = true; }); press('tView', flip); press('tMark', mark); $('tPause').onclick = pause;
  for (let i = 0; i < 4; i++) { const b = document.createElement('button'), n = document.createElement('span'), a = document.createElement('b'); b.append(n, a); b.addEventListener('pointerdown', e => { if (state === 'play') { e.stopPropagation(); input.slot = i; } }); $('bar').append(b); }
}
let swiped = 0;
function weaponBar() { [...$('bar').children].forEach((b, i) => { const w = me.guns[i], g = w && GUNS[w.id]; b.hidden = !w; if (!w) return; const q = g.name.replace(/^\S+ (?=\S)/, ''), n = q[0].toUpperCase() + q.slice(1), a = g.mag ? me.reload > 0 && i === me.slot ? '...' : `${w.ammo}${w.spare > 900 ? '' : ' / ' + w.spare}` : ''; if (b.firstChild.textContent !== n) b.firstChild.textContent = n; if (b.lastChild.textContent !== a) b.lastChild.textContent = a; b.classList.toggle('on', i === me.slot); }); }

// Fires by itself while an enemy is under the crosshair and in the open
function autoFire(dt) {
  const w = me.guns[me.slot], g = GUNS[w.id], ey = me.y + eyeHeight(me), c = Math.cos(input.pitch), dx = -Math.sin(input.yaw) * c, dy = Math.sin(input.pitch), dz = -Math.cos(input.yaw) * c;
  let far = g.reach || (g.pellets ? 20 : 90); if (sim.storm.state === 'on' && !sim.ring) far = Math.min(far, 18); if (g.scope && !input.ads) far = Math.min(far, 7);
  const wall = M.trace(me.x, ey, me.z, dx, dy, dz, far), max = wall ? wall.d : far, hit = sim.ents.some(e => e.alive && sim.foe(me, e) && sim.hitBody(e, me.x, ey, me.z, dx, dy, dz, max, g.reach ? .3 : .08));
  sight = hit ? sight + dt : 0; if (sight > .1) input.fire = g.semi && w.ammo ? !me.held && me.cool <= 0 : true;
}
const lean = [0, 0]; let boom = 9, rush = 0; const trail = { at: null, v: null };
// Aim lock. An enemy near the crosshair is picked up, the view glides onto them and then moves along with them.
// It only works while the player is doing something, and pushing the look stick away from the enemy lets go at once.
const LOCK = { off: null, light: { cone: .11, keep: .16, pull: 4, follow: .5, bend: .4 }, strong: { cone: .21, keep: .32, pull: 9, follow: .95, bend: 1 } };
const held1 = { e: null, yaw: 0, pitch: 0, grip: 0, vy: 0, vp: 0, lost: 0, near: 9, rest: 0 };
const round = a => Math.atan2(Math.sin(a), Math.cos(a));
function aimLock(dt) {
  const L = LOCK[opt.lock], q = held1, from = third ? cam.position : { x: me.x, y: me.y + eyeHeight(me), z: me.z }, zoom = Math.max(.35, fov / 74); onFoe = 0; q.near = 9; if (Math.hypot(looker.sx || 0, looker.sy || 0) < .25) q.rest = Math.max(0, q.rest - dt); if (!L || !me.alive || q.rest > 0) { q.e = null; return; }
  const gun = GUNS[me.guns[me.slot].id], reach = gun.reach ? 5 : 55, at = e => { const dx = e.x - from.x, dz = e.z - from.z, d = Math.hypot(dx, dz), y = Math.atan2(-dx, -dz), p = Math.atan2(e.y + eyeHeight(e) - .38 - from.y, d); return { d, y, p, off: Math.hypot(round(y - yaw), p - pitch) }; }, seen = e => M.canSee(me.x, me.y + eyeHeight(me), me.z, e.x, e.y + eyeHeight(e) - .3, e.z);
  if (q.e && (!q.e.alive || !sim.foe(me, q.e))) q.e = null;
  if (q.e) { const t = at(q.e); q.lost = seen(q.e) ? 0 : q.lost + dt; if (t.off > L.keep * zoom + .3 / t.d || t.d > reach + 5 || q.lost > .25) q.e = null; }
  if (!q.e) { let best = 9; for (const e of sim.ents) if (e.alive && sim.foe(me, e)) { const t = at(e); if (t.d < reach && t.off < L.cone * zoom + .3 / t.d && t.off < best && seen(e)) { best = t.off; q.e = e; } } if (!q.e) return; const t = at(q.e); Object.assign(q, { yaw: t.y, pitch: t.p, grip: 0, vy: 0, vp: 0, lost: 0 }); }
  const t = at(q.e), a = round(t.y - yaw), b = t.p - pitch, busy = looker.id !== null || stick.id !== null || stick.lock || drags.size || input.fire || input.ads || input.mx || input.mz || performance.now() - swiped < 700, push = Math.hypot(looker.sx || 0, looker.sy || 0), steering = looker.id !== null || drags.size || input.fire || input.ads || performance.now() - swiped < 250, away = push > .25 && -looker.sx * a - (opt.flip ? -looker.sy : looker.sy) * b < 0 && t.off > .03;
  if (away) { q.e = null; q.rest = .5; return; }   // the player is turning away: leave the view alone for a moment
  q.grip += ((busy && !q.lost && (steering || t.off < .09) ? 1 : 0) - q.grip) * Math.min(1, dt * 9); q.near = t.off; onFoe = 1;
  const ease = Math.min(1, dt * 18), ia = dt > 0 ? 1 / dt : 0; q.vy += (Math.max(-1.6, Math.min(1.6, round(t.y - q.yaw) * ia)) - q.vy) * ease; q.vp += (Math.max(-2, Math.min(2, (t.p - q.pitch) * ia)) - q.vp) * ease; q.yaw = t.y; q.pitch = t.p;
  const pull = 1 - Math.exp(-L.pull * q.grip * dt), k = L.follow * q.grip * dt, most = 1.3 * dt, cap = v => Math.max(-most, Math.min(most, v)); yaw += cap(a * pull) + q.vy * k; pitch = Math.max(-1.4, Math.min(1.4, pitch + cap(b * pull) + q.vp * k));   // never faster than a calm turn, so the view is not snatched away
}
// Shots that are nearly on a locked enemy go to the enemy, so the aim does not have to be exact
function bendShot() {
  const L = LOCK[opt.lock], q = held1; if (!L || !q.e || q.lost || q.near > .035 + .35 / Math.max(3, Math.hypot(q.e.x - me.x, q.e.z - me.z))) return; const e = q.e, dx = e.x - me.x, dz = e.z - me.z; input.yaw += round(Math.atan2(-dx, -dz) - input.yaw) * L.bend; input.pitch += (Math.atan2(e.y + eyeHeight(e) - .38 - me.y - eyeHeight(me), Math.hypot(dx, dz)) - me.bloom * .4 - input.pitch) * L.bend;
}
function readInput(dt) {
  if (TOUCH) { const q = 1 - Math.exp(-dt * 38); swing(queue[0] * q, queue[1] * q); queue[0] -= queue[0] * q; queue[1] -= queue[1] * q; }
  const eased = Math.min(1, dt * 18); pitch = Math.min(1.4, pitch + kickUp * eased); yaw += kickSide * eased; kickUp -= kickUp * eased; kickSide -= kickSide * eased;   // recoil is spread over a few frames
  const k = c => keys.has(c); if (k('ArrowLeft')) yaw += dt * 2.2; if (k('ArrowRight')) yaw -= dt * 2.2; if (k('ArrowUp')) pitch += dt * 1.4; if (k('ArrowDown')) pitch -= dt * 1.4;
  input.mx = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0) + stick.x; input.mz = (k('KeyS') ? 1 : 0) - (k('KeyW') ? 1 : 0) + stick.y; input.fire = k('fire') || tch.fireL || tch.fireR; input.jump = k('Space') || tch.jump; input.crouch = k('KeyC') || tch.duck; input.walk = k('ShiftLeft') || k('ShiftRight') || (stick.y < -.85 && Math.abs(stick.x) < .5); input.ads = (k('aim') || tch.aim) && !!GUNS[me.guns[me.slot].id].zoom && !me.reload; input.use = k('KeyE') || tch.use;
  if (looker.id !== null) lookStick(dt);
  aimLock(dt);
  if (third && me.alive) {                                     // shoot at what the camera is pointing at
    const f = V(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)), c = cam.position, h = M.trace(c.x, c.y, c.z, f.x, f.y, f.z, 120); let d = h ? h.d : 120; for (const e of sim.ents) if (e.alive && sim.foe(me, e)) { const b = sim.hitBody(e, c.x, c.y, c.z, f.x, f.y, f.z, d, 0); if (b) d = b.d; } d = Math.max(d, 4.5);
    const tx = c.x + f.x * d - me.x, ty = c.y + f.y * d - me.y - eyeHeight(me), tz = c.z + f.z * d - me.z; input.yaw = Math.atan2(-tx, -tz); input.pitch = Math.atan2(ty, Math.hypot(tx, tz));
    // The hands and gun follow the view itself. Only a slowly changing share of the difference shows, or they would jerk each time the crosshair passes from something near to something far
    const q = Math.min(1, dt * 4), w = Math.atan2(Math.sin(input.yaw - yaw), Math.cos(input.yaw - yaw)); lean[0] += (Math.max(-.12, Math.min(.12, w)) - lean[0]) * q; lean[1] += (Math.max(-.12, Math.min(.12, input.pitch - pitch)) - lean[1]) * q; bodies[me.id].view = { yaw: yaw + lean[0], pitch: pitch + lean[1] };
  } else { input.yaw = yaw; input.pitch = pitch; bodies[me.id].view = null; }
  if (me.alive) bendShot();
  if (opt.auto && me.alive && !input.fire) autoFire(dt);
}

// ---------- what happened this step ----------
const team = e => sim.ffa ? (e === me ? 'u' : 't') : e.side ? 't' : 'u', CAUSE = { bomb: 'Bomb', grenade: 'Grenade', mortar: 'Mortar' };
function feed(parts, mine) { const d = document.createElement('div'); for (const [t, c] of parts) { const s = document.createElement('span'); s.textContent = t; if (c) s.className = c; d.append(s); } if (mine) d.className = 'me'; $('feed').append(d); while ($('feed').children.length > 5) $('feed').firstChild.remove(); setTimeout(() => d.remove(), 6000); }
let bt = 0; function banner(a, b = '', cls = '', secs = 3) { $('banner').hidden = false; $('banner').className = cls + (sim?.phase === 'live' ? ' small' : ''); $('banner').firstElementChild.textContent = a; $('banner').lastElementChild.textContent = b; clearTimeout(bt); bt = setTimeout(() => { $('banner').hidden = true; }, secs * 1000); }
function medal(n, got) {
  const el = $('medal'), a = document.createElement('b'); a.textContent = `+${n}`; el.replaceChildren(a, ...got.map(t => { const d = document.createElement('span'); d.textContent = t; return d; })); el.getAnimations().forEach(q => q.cancel()); el.animate([{ opacity: 1, transform: 'translateX(-50%) scale(1.25)' }, { opacity: 1, transform: 'translateX(-50%)', offset: .08 }, { opacity: 1, transform: 'translateX(-50%)', offset: .75 }, { opacity: 0, transform: 'translateX(-50%)' }], { duration: 1900 });
  const up = me.multi > 1 ? Math.min(5, me.multi) : 1; for (let k = 0; k <= Math.min(got.length, 3); k++) Sound.tone('triangle', 660 * 1.12 ** (up + k), 760 * 1.12 ** (up + k), .12, .16, undefined, undefined, .05 + k * .07);
}
const buzz = ms => { if (TOUCH) try { navigator.vibrate?.(ms); } catch {} };
const flash = (id, ms, cls = '') => { const el = $(id); el.className = cls; el.getAnimations().forEach(a => a.cancel()); el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-in' }); };
// Loose things: brass from each shot, the old magazine on a reload, and the gun a falling soldier lets go of
const clatter = (x, z, v) => Sound.hiss('bandpass', 2400, 900, .07, Math.min(.2, v * .05), x, z);
function letGo(b, part, who, time) {
  if (!b.gun) return; const fp = who === me && !third && part, src = part ? b.gun.userData.mag : b.gun; if (!src) return; b.gun.updateMatrixWorld(true); const kept = src.userData, m = (src.userData = {}, src.clone()), at = V(), turn = new THREE.Quaternion(), hold = new THREE.Group(); m.traverse(o => { o.userData = {}; });
  src.userData = kept;
  if (part) { m.geometry.computeBoundingBox(); const c = m.geometry.boundingBox.getCenter(V()); hold.add(m); m.position.copy(c).negate(); m.quaternion.identity(); at.copy(c).applyMatrix4(b.gun.matrixWorld); } else { hold.add(m); m.position.set(0, 0, 0); m.quaternion.identity(); at.setFromMatrixPosition(b.gun.matrixWorld); }
  if (Math.hypot(at.x - who.x, at.z - who.z) > 1.2) at.set(who.x, who.y + 1.2, who.z);   // that body has not been drawn lately
  b.gun.getWorldQuaternion(turn); if (fp) { at.set(.12, -.42, -.45).applyMatrix4(cam.matrixWorld); turn.copy(cam.quaternion); } const p = b.push && !part ? b.push : null, k = p ? p.power * .35 : 0;
  props.drop(hold, at, turn, V(who.vx * .8 + (p ? p.x * k : 0), part ? -.4 : .8, who.vz * .8 + (p ? p.z * k : 0)), part ? { size: .015, life: 9, spin: 3 } : { size: .025, life: 9, spin: 3.5 });
}
function handle() {
  for (const b of bodies) b.now = sim.time;
  for (const e of sim.events) {
    const who = sim.ents[e.id], b = bodies[e.id], mine = who === me;
    if (e.t === 'shot') {
      const g = b.gun?.userData, fp = mine && !third, eye = who.y + eyeHeight(who); let mz;
      if (fp) { const p = (arms.muzzle || V(.1, -.1, -.6)).clone(); mz = p.applyMatrix4(cam.matrixWorld); arms.fire(e.gun === 'knife'); if (e.gun !== 'knife') { kickUp += GUNS[e.gun].kick * .22; kickSide += (Math.random() - .5) * GUNS[e.gun].kick * .2; } } else if (b.gun) { mz = V(0, .05, g.muzzle).applyMatrix4(b.gun.matrixWorld); } else mz = V(who.x, eye, who.z);
      const near = (who.x - cam.position.x) ** 2 + (who.z - cam.position.z) ** 2 < 400; if (e.gun !== 'knife' && near) { const back = fp ? .34 : .22, d0 = e.hits[0]; props.shell(mz.x - d0.dx * back, mz.y - .01, mz.z - d0.dz * back, who.yaw, who); }
      const pw = e.gun === 'knife' ? 1.4 : { pistol: 1.3, smg: 1.1, rifle: 1.7, shotgun: .75, sniper: 3.4 }[e.gun] || 1.5, tally = new Map(); for (const h of e.hits) if (h.who >= 0) { const q = tally.get(h.who) || { h, n: 0 }; q.n++; tally.set(h.who, q); } for (const [id, { h, n }] of tally) bodies[id].struck(h.dx, h.dy, h.dz, Math.min(4.6, pw * n), h.y, sim.time);
      b.kick = 1; if (e.gun === 'knife') { b.stab = .3; Sound.gun('knife', mine ? undefined : who.x, who.z); }
      else { const h0 = e.hits[0]; if (fp) { fx.glow(mz.x, mz.y, mz.z, 6, 22); fx.muzzle(mz.x + h0.dx * .1, mz.y, mz.z + h0.dz * .1, h0.dx, h0.dy, h0.dz); } else fx.muzzle(mz.x, mz.y, mz.z, h0.dx, h0.dy, h0.dz); Sound.gun(e.gun, mine ? undefined : who.x, who.z); }
      const bled = new Map(); for (const h of e.hits) { if (e.gun !== 'knife') fx.tracer(mz.x, mz.y, mz.z, h.x, h.y, h.z); if (h.who >= 0) { const o = sim.ents[h.who]; if (o === me && !third) continue; const n = (bled.get(o) || 0) + 1; bled.set(o, n); if (n > 2) continue; fx.hit(h, M.heightAt(h.x, h.z) > o.y + .5 ? o.y : M.heightAt(h.x, h.z), M.trace(h.x, h.y, h.z, h.dx, h.dy, h.dz, 2.4)); } else if (h.n) { fx.wall(h); if (Math.random() < .5) Sound.hiss('bandpass', 1800, 500, .07, .25, h.x, h.z); } }
    }
    if (e.t === 'hurt') { if (who === me) { buzz(30); flash('pain', 260 + e.n * 14); const o = sim.ents[e.by]; if (o) { const a = Math.atan2(-(o.x - me.x), -(o.z - me.z)); $('from').style.transform = `rotate(${yaw - a}rad)`; flash('from', 900); } Sound.hiss('lowpass', 700, 200, .12, .7); shake = Math.min(.5, shake + e.n * .006); } else if (e.by === me.id) { flash('hit', e.fatal ? 420 : 180, e.fatal ? 'kill' : ''); Sound.tone('triangle', e.head ? 1700 : 950, e.head ? 1300 : 700, .07, .3); } }
    if (e.t === 'die') letGo(b, false, who);
    if (e.t === 'die') { const k = sim.ents[e.by]; feed(k ? [[k.name + '  ', team(k)], [`${GUNS[e.gun]?.name || (CAUSE[e.gun] || 'Grenade')}${e.head ? ', headshot' : ''}  `], [who.name, team(who)]] : [[who.name, team(who)], [e.gun === 'storm' ? ' was lost in the storm' : ' died']], who === me || e.by === me.id); Sound.hiss('lowpass', 420, 90, .25, .5, who.x, who.z); if (who === me) { watch = k && k !== me ? k : null; toggle('tAim', 'aim', false); toggle('tDuck', 'duck', false); } }
    if (e.t === 'spawn' && mine) { yaw = e.yaw; pitch = 0; watch = null; }
    if (e.t === 'step') Sound.step(mine ? undefined : who.x, who.z, mine ? .05 : .13); if (e.t === 'jump' || e.t === 'slide') Sound.step(mine ? undefined : who.x, who.z, e.t === 'slide' ? .25 : .1); if (e.t === 'land') { const v = e.v || 5; Sound.step(mine ? undefined : who.x, who.z, Math.min(.4, .04 + v * .025)); if (mine) arms.landed(v); if (v > 4) for (let k = 0; k < 5; k++) fx.puff(who.x + Math.random() * .4 - .2, who.y + .05, who.z + Math.random() * .4 - .2, Math.random() - .5, .3, Math.random() - .5, .78, .66, .48, .22, .15, .4, .5, 0, 3); }
    if (e.t === 'reload') { letGo(b, true, who); const l = GUNS[who.guns[who.slot].id].reload; if (mine) arms.span = l; Sound.reload(l, mine ? undefined : who.x, who.z); } if (e.t === 'dry' && mine) Sound.click(); if (e.t === 'swap' && mine) Sound.click();
    if (e.t === 'got' && mine) { Sound.click(); Sound.tone('triangle', 520, 780, .1, .15); feed([['Picked up ' + (e.gun ? (e.gold ? 'gold ' : '') + GUNS[e.gun].name : { med: 'medkit, +50 health', armor: style === 'shields' ? 'shield, +50' : 'body armor', ammo: 'ammo', nade: 'grenade' }[e.kind])]]); }
    if (e.t === 'boom') { props.shove(e.x, e.y, e.z, e.big ? 14 : 8, e.big ? 14 : 7); for (const q of sim.ents) { const s = bodies[q.id], R = e.big ? 14 : 7, dx = q.x - e.x, dy = q.y + 1 - e.y, dz = q.z - e.z, l = Math.hypot(dx, dy, dz); if (l < R) { if (s.limp) s.limp.shove(e.x, e.y, e.z, e.big ? 9 : 6, R); else if (q.hp <= 0 || !q.alive || l < R * .8) s.struck(dx / l, dy / l * .6 + .45, dz / l, (e.big ? 6 : 3.4) * (1 - l / R), q.y + .9, sim.time); } } fx.boom(e.x, e.y, e.z, e.big); Sound.boom(e.x, e.z, e.big); shake = Math.min(1, shake + 9 / (3 + Math.hypot(cam.position.x - e.x, cam.position.z - e.z))); } if (e.t === 'clink') Sound.tone('triangle', 2400, 1500, .05, Math.min(.2, .03 + (e.v || 4) * .02), e.x, e.z); if (e.t === 'beep') Sound.tone('square', 1500, 1500, .08, .3, e.x, e.z); if (e.t === 'work') Sound.click(who.x, who.z);
    if (e.t === 'ready') { fx.clear(); const atk = sim.attacking(me); banner(['bomb', 'royale', 'outbreak'].includes(mode) ? `Round ${e.round}` : MODES[mode].name, mode === 'bomb' ? atk ? 'You are attacking' : 'You are defending' : mode === 'outbreak' ? e.h.includes(me.id) ? 'You are a hunter. Catch everyone' : 'Survive 90 seconds' : mode === 'royale' ? 'One life. Find a gun and stay ahead of the storm' : MODES[mode].about, mode === 'outbreak' ? e.h.includes(me.id) ? 'them' : 'us' : '', 3); }
    if (e.t === 'wave') banner(`Wave ${e.wave} of 8`, `${sim.left} enemies incoming`); if (e.t === 'rung' && mine) { banner(GUNS[e.gun].name, `Weapon ${me.rung + 1} of ${LADDER.length}`, '', 1.4); Sound.tone('triangle', 600, 1200, .16, .25); }
    if (e.t === 'plant') { banner('Bomb planted', `Site ${M.SITES[e.site].name}`, who.side ? 'them' : 'us', 2.5); Sound.tone('square', 900, 900, .3, .2); } if (e.t === 'drop') feed([['The bomb was dropped']]);
    if (e.t === 'round') { const win = e.team === me.team; banner(mode === 'coop' ? win ? 'Position held' : 'Overrun' : win ? 'Round won' : 'Round lost', e.why, win ? 'us' : 'them', 4.6); for (const [i, f] of (win ? [440, 554, 659] : [440, 370, 294]).entries()) Sound.tone('triangle', f, f, .35, .22, undefined, undefined, i * .15); }
    if (e.t === 'medal' && mine) { buzz(20); medal(e.n, e.got); }
    if (e.t === 'streak') {
      const ours = !sim.foe(me, who) || mine, n = { scan: 3, crate: 5, mortar: 8 }[e.what];
      if (mine) banner(`${n} in a row`, { scan: 'Radar scan: every enemy shows on your map', crate: 'A gold weapon landed next to you', mortar: 'Mortars are on the way' }[e.what], 'us', 2.2); else feed([[who.name, team(who)], [{ scan: ' scanned the map', crate: ' earned a gold weapon', mortar: ' called in mortars' }[e.what]]]);
      if (e.what === 'mortar') { for (let k = 0; k < 6; k++) Sound.tone('sine', 1500, 420, 1.5, .12, undefined, undefined, .5 + k * .5); if (!ours) banner('Mortars incoming', 'Get next to a wall', 'them', 2.4); }
    }
    if (e.t === 'storm') { const n = sim.map.storm; if (e.on === 0) { banner(`${n} coming`, 'In 6 seconds nobody can see far, and radar goes dark', '', 3); Sound.tone('sawtooth', 300, 420, 1.1, .09); Sound.tone('sawtooth', 300, 420, 1.1, .09, undefined, undefined, 1.3); } if (e.on === 1) feed([[`${n}: gold weapons dropped, marked on the ground`]]); if (e.on === 2) feed([[`${n} has passed`]]); }
    if (e.t === 'zone' && sim.phase === 'live') { banner('New point', 'Follow the marker', '', 1.8); Sound.tone('triangle', 500, 760, .25, .2); }
    if (e.t === 'turned') { if (mine) banner('You were caught', 'Now hunt the others with your knife', 'them', 2.6); else feed([[who.name, 't'], [' is now a hunter']]); Sound.tone('sawtooth', 190, 70, .5, .16); }
    if (e.t === 'heavy') { banner('Heavy incoming', 'Slow, armored, and carrying a shotgun', 'them', 2.6); Sound.tone('sawtooth', 90, 60, .9, .25); }
    if (e.t === 'ping' && (mine || !sim.foe(me, who))) { pings = pings.filter(q => q.id !== e.id); pings.push({ id: e.id, x: e.x, y: e.y + .4, z: e.z, name: who.name, until: performance.now() + 6000 }); Sound.tone('triangle', 1250, 1250, .07, .16); Sound.tone('triangle', 1650, 1650, .1, .16, undefined, undefined, .09); }
    if (e.t === 'over') board(true);
  }
  sim.events.length = 0;
}

// ---------- drawing ----------
const radarBase = document.createElement('canvas'); radarBase.width = 252; radarBase.height = 192;
function drawRadar() { const g = radarBase.getContext('2d'); g.clearRect(0, 0, 252, 192); g.fillStyle = '#0d1c1ed0'; g.fillRect(0, 0, 252, 192); for (let j = 0; j < M.GD; j++) for (let i = 0; i < M.GW; i++) { const h = M.cellHeight(i, j); if (h > 2.4) continue; g.fillStyle = M.isOpen(i, j) ? h ? '#a8926b' : '#8a7755' : '#54482f'; g.fillRect(i * 6, j * 6, 6, 6); } }
function radar() {
  const g = $('radar').getContext('2d'), k = 3, dark = sim.storm.state === 'on' && mode !== 'royale', spotted = new Set(); g.clearRect(0, 0, 252, 192); g.globalAlpha = dark ? .35 : 1; g.drawImage(radarBase, 0, 0); g.globalAlpha = 1; g.textAlign = 'center';
  if (mode === 'bomb') { g.fillStyle = '#ffffffd0'; g.font = '800 26px "Barlow Condensed",sans-serif'; for (const s of M.SITES) g.fillText(s.name, (s.x + s.w / 2) * 6, (s.z + s.d / 2) * 6 + 9); }
  if (sim.zone) { g.fillStyle = OWNER[sim.zone.own] + '70'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(sim.zone.x * k, sim.zone.z * k, sim.zone.r * k, 0, 7); g.fill(); g.stroke(); }
  if (sim.ring) { g.fillStyle = '#c9803b99'; g.beginPath(); g.rect(0, 0, 252, 192); g.arc(sim.ring.x * k, sim.ring.z * k, sim.ring.r * k, 0, 7, true); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(sim.ring.x * k, sim.ring.z * k, sim.ring.r * k, 0, 7); g.stroke(); }
  if (dark) { g.fillStyle = '#ffffffc0'; g.font = '600 24px "Barlow Condensed",sans-serif'; g.fillText('No signal', 126, 30); }
  else { const all = sim.scans[me.team] > 0; for (const e of sim.ents) if (all && sim.foe(me, e)) spotted.add(e); else if (e.alive && e.bot && !sim.foe(me, e) && e.brain.visible && e.brain.target) spotted.add(e.brain.target); }
  for (const l of sim.loot) if (!(l.off > 0) && l.kind === 'gun' && (!dark || l.gold)) { const q = l.gold ? 3 : 1.5; g.fillStyle = l.gold ? '#ffc21f' : '#ffe08a'; g.fillRect(l.x * k - q, l.z * k - q, q * 2, q * 2); }
  for (const e of sim.ents) { if (!e.alive || (sim.foe(me, e) ? !spotted.has(e) : dark && e !== me)) continue; g.save(); g.translate(e.x * k, e.z * k); g.rotate(-e.yaw); g.fillStyle = e === me ? '#fff' : sim.foe(me, e) ? '#ff4a32' : '#ff9d3c'; g.beginPath(); g.moveTo(0, -8); g.lineTo(5.5, 6); g.lineTo(0, 3); g.lineTo(-5.5, 6); g.fill(); g.restore(); }
  const b = sim.bomb; if (b.state === 'dropped' || b.state === 'planted' || (b.state === 'carried' && sim.attacking(me))) if (b.state === 'planted' || sim.attacking(me)) { const c = b.state === 'carried' ? sim.ents[b.by] : b; g.strokeStyle = '#ff3020'; g.lineWidth = 2.5; g.beginPath(); g.arc(c.x * k, c.z * k, 8, 0, 7); g.stroke(); }
}
const OWNER = { '-1': '#ffffff', 0: '#f08a24', 1: '#3fa4e6', 2: '#ffd84a' };
const wall = curtain(34, true), zoneMark = curtain(1.6, false); scene.add(wall, zoneMark);
// Storm light, wind, the closing ring and the zone to hold
function weather(dt) {
  const q = sim.ring, z = sim.zone, out = q && Math.hypot(cam.position.x - q.x, cam.position.z - q.z) > q.r, want = q ? out ? .8 : 0 : sim.storm.state === 'on' ? .88 : sim.storm.state === 'warn' ? .22 : 0;
  thick += (want - thick) * Math.min(1, dt * (q ? 3 : .7)); if (thick < .004) thick = 0; town.storm(thick); Sound.wind(thick); if (thick > .05 && dt) fx.gust(cam.position, thick, town.dust);
  wall.visible = !!q; if (q) { wall.position.set(q.x, 0, q.z); wall.scale.set(q.r, 1, q.r); wall.material.uniforms.col.value.setRGB(...town.dust); wall.material.uniforms.time.value = sim.time; wall.material.uniforms.wide.value = Math.max(6, Math.round(q.r)); }
  zoneMark.visible = !!z; if (z) { zoneMark.position.set(z.x, M.heightAt(z.x, z.z) + .02, z.z); zoneMark.scale.set(z.r, 1, z.r); zoneMark.material.uniforms.col.value.set(OWNER[z.own]); zoneMark.material.uniforms.time.value = sim.time; zoneMark.material.uniforms.wide.value = 30; }
}
// Labels that float over a place in the world and stay on the edge of the screen when it is behind you
function pin(el, x, y, z, text) { const v = V(x, y, z).applyMatrix4(cam.matrixWorldInverse), back = v.z > -.1; if (back) v.z = -.1; v.applyMatrix4(cam.projectionMatrix); let px = v.x, py = v.y; const m = Math.max(Math.abs(px) / .86, Math.abs(py) / .7); if (m > 1 || back) { px /= m; py /= m; } if (el.textContent !== text) el.textContent = text; const half = el.offsetWidth / 2 + 6; el.style.transform = `translate(${Math.max(half, Math.min(innerWidth - half, (px * .5 + .5) * innerWidth))}px,${(-py * .5 + .5) * innerHeight}px) translate(-50%,-50%)`; }
function marks() {
  const now = performance.now(), z = sim.zone, away = (x, q) => Math.round(Math.hypot(x - me.x, q - me.z)); $('mark').hidden = !z || !me.alive || away(z.x, z.z) < z.r; if (!$('mark').hidden) pin($('mark'), z.x, 3, z.z, `Point ${away(z.x, z.z)} m`);
  pings = pings.filter(q => q.until > now); const box = $('pings'); while (box.children.length < pings.length) box.append(document.createElement('div')); [...box.children].forEach((d, i) => { const q = pings[i]; d.hidden = !q; if (q) pin(d, q.x, q.y, q.z, `${q.name} marked this, ${away(q.x, q.z)} m`); });
}
const last = {}; const set = (id, v) => { if (last[id] !== v) { last[id] = v; $(id).textContent = v; } };
function job() {                                               // one line saying what to do right now
  if (sim.phase === 'end') return '';
  if (sim.zone) { const q = sim.zone, t = Math.max(0, Math.ceil(q.t)); return `${q.own === 2 ? 'The point is contested' : q.own < 0 ? 'Nobody holds the point' : q.own === me.team ? 'Your team holds the point' : 'Take the point back'}. It moves in ${t}`; }
  if (sim.ring) { const q = sim.ring, d = Math.hypot(me.x - q.x, me.z - q.z) - q.r, n = sim.ents.filter(e => e.alive).length; return d > 0 ? `You are in the storm. Get inside, ${Math.ceil(d)} m` : `${n} players left`; }
  if (mode === 'outbreak') return me.hunter ? `${sim.score[0]} left to catch` : `${sim.score[0]} still standing`; return '';
}
function hud() {
  const w = me.guns[me.slot], g = GUNS[w.id], b = sim.bomb, left = Math.max(0, Math.ceil(b.state === 'planted' ? b.t : sim.clock)); set('scoreUs', mode === 'gun' ? me.rung + 1 : mode === 'royale' ? me.wins : sim.score[0]); set('scoreThem', mode === 'gun' ? Math.max(...sim.ents.filter(e => e !== me).map(e => e.rung)) + 1 : mode === 'royale' ? Math.max(...sim.ents.filter(e => e !== me).map(e => e.wins)) : mode === 'coop' ? sim.left + sim.ents.filter(e => e.side && e.alive).length : sim.score[1]);
  set('clock', mode === 'coop' && sim.phase === 'live' ? `Wave ${sim.wave}` : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`); $('clock').classList.toggle('hot', b.state === 'planted' || (sim.phase === 'live' && left <= 10));
  for (const [id, s] of [['pipsUs', 0], ['pipsThem', 1]]) { const t = mode === 'bomb' || (mode === 'coop' && !s) ? sim.ents.filter(e => e.side === s).map(e => e.alive ? 1 : 0).join('') : ''; if (last[id] !== t) { last[id] = t; $(id).replaceChildren(...[...t].map(c => { const i = document.createElement('i'); if (c === '0') i.className = 'out'; return i; })); } }
  set('hpn', Math.ceil(me.hp)); $('hp').style.width = me.hp / me.max * 100 + '%'; $('hp').style.background = me.hp < 30 ? '#ff4a32' : ''; $('arm').hidden = me.armor <= 0 && style !== 'shields'; set('arn', Math.ceil(me.armor)); $('ar').style.width = me.armor + '%';
  set('gun', g.name); set('mag', me.reload > 0 ? '...' : g.mag ? w.ammo : ''); set('spare', g.mag ? w.spare > 900 ? '' : w.spare : ''); set('slots', me.guns.map((q, i) => q && i !== me.slot && !TOUCH ? `${i + 1} ${GUNS[q.id].name.split(' ').pop()}` : '').filter(Boolean).concat(me.nades ? [`${TOUCH ? '' : 'G '}${me.nades} grenade${me.nades > 1 ? 's' : ''}`] : []).join('   ')); $('tNade').hidden = !me.nades;
  const atk = sim.attacking(me), site = M.SITES[sim.plan]?.name; set('goal', !me.alive ? sim.phase === 'live' && me.wait > 0 ? `Back in ${Math.ceil(me.wait)}` : watch ? `Watching ${watch.name}` : '' : mode !== 'bomb' ? job() : b.state === 'planted' ? atk ? 'Guard the bomb' : `Defuse the bomb at ${M.SITES[b.site].name}` : atk ? b.state === 'carried' && b.by === me.id ? `You have the bomb. Your team is pushing ${site}` : b.state === 'dropped' ? 'Pick up the bomb' : `Push site ${site}` : 'Stop them planting at A or B');
  $('sky').hidden = sim.storm.state === 'clear' || mode === 'royale'; if (!$('sky').hidden) set('sky', `${sim.map.storm} ${sim.storm.state === 'warn' ? 'in' : 'for'} ${Math.max(0, Math.ceil(sim.storm.t))}`); set('streak', me.streak > 1 && mode !== 'royale' ? `${me.streak} in a row` : ''); $('tMark').hidden = sim.ffa; marks();
  if (TOUCH) weaponBar();
  const E = TOUCH ? 'Hold Use' : 'Hold E'; let p = me.work ? '' : me.can === 'plant' ? `${E} to plant the bomb` : me.can === 'defuse' ? `${E} to defuse` : ''; if (!p && me.alive && !me.can && me.guns[0] && me.guns[1]) for (const l of sim.loot) if (l.kind === 'gun' && !(l.off > 0) && Math.hypot(l.x - me.x, l.z - me.z) < 1.3 && !me.guns.some(q => q?.id === l.gun)) p = `${TOUCH ? 'Tap Use' : 'E'} to swap for ${GUNS[l.gun].name}`; $('prompt').hidden = !p; set('prompt', p); $('tUse').hidden = !p && !me.work;
  $('work').hidden = !me.work; if (me.work) { const pl = me.can === 'plant'; $('work').firstElementChild.textContent = pl ? 'Planting' : 'Defusing'; $('work').querySelector('i').style.width = me.work / (pl ? 3 : 5) * 100 + '%'; }
  const sc = g.scope && input.ads && me.alive; $('scope').hidden = !sc; $('cross').hidden = !me.alive || sc || (input.ads && !third) || (g.scope && !third); $('cross').style.setProperty('--g', `${5 + (g.pellets ? 16 : 0) + Math.hypot(me.vx, me.vz) * 1.3 + me.bloom * 130 + (me.ground ? 0 : 14)}px`);
  const tags = sim.ents.filter(e => e !== me && e.alive && !sim.foe(me, e)), box = $('tags'); while (box.children.length < tags.length) box.append(document.createElement('div')); [...box.children].forEach((d, i) => { const e = tags[i]; if (!e) { d.hidden = true; return; } const v = V(e.x, e.y + 2.1 - e.duck * .5, e.z).project(cam); d.hidden = v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1; if (d.textContent !== e.name) d.textContent = e.name; d.style.transform = `translate(${(v.x * .5 + .5) * innerWidth}px,${(-v.y * .5 + .5) * innerHeight}px) translate(-50%,-50%)`; });
}
function things(t) {
  const live = new Set(); for (const l of sim.loot) { if (l.off > 0) continue; live.add(l.id); let m = lootView.get(l.id); if (!m) { m = makeLoot(l.kind, l.gun, l.gold); scene.add(m); lootView.set(l.id, m); } m.position.set(l.x, l.y, l.z); const it = m.userData.item; it.rotation.y = t * 1.1 + l.id; it.position.y = .66 + Math.sin(t * 2 + l.id) * .05; }
  for (const [id, m] of lootView) if (!live.has(id)) { scene.remove(m); lootView.delete(id); }
  const up = new Set(sim.nades.map(n => n.id)); for (const n of sim.nades) { let m = nadeView.get(n.id); if (!m) { m = makeNade(); scene.add(m); nadeView.set(n.id, m); } const px = n.x - m.position.x, pz = n.z - m.position.z, go = Math.hypot(px, pz); m.position.set(n.x, n.y, n.z); if (go > 1e-4 && go < 2) m.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(V(pz / go, 0, -px / go), go / .09)); } for (const [id, m] of nadeView) if (!up.has(id)) { scene.remove(m); nadeView.delete(id); }
  const b = sim.bomb; bomb.visible = b.state === 'planted' || b.state === 'dropped' || b.state === 'safe'; if (bomb.visible) { bomb.position.set(b.x, b.y, b.z); bomb.userData.lamp.visible = b.state === 'planted' && (b.t * (b.t > 10 ? 1 : b.t > 4 ? 2 : 5)) % 1 > .6; }
}
// Behind the menu: three soldiers standing in the chosen map
const MENU = { town: { at: [42, 47], yaw: 0 }, port: { at: [12, 40], yaw: -.9 }, fort: { at: [42, 47], yaw: .2 } }, POSE = [['rifle', 0, 0, 3.3, -.5], ['sniper', 1, -1.25, 4.3, .55], ['shotgun', 2, 1.3, 4.5, -.75]]; let squad = [];
function showSquad(on) { if (!on) { for (const q of squad) scene.remove(q.s.root); squad = []; } else if (!squad.length) squad = POSE.map(([gun, coat, side, ahead, turned]) => { const s = new Soldier(coat); s.act.Idle.time = Math.random() * 3; s.hold(gun); scene.add(s.root); return { s, side, ahead, turned, e: { vx: 0, vy: 0, vz: 0, y: 0, pitch: -.12, duck: 0, alive: true, ground: true, reload: 0, slideT: 0 } }; }); }
function menuScene(dt) {
  menuT += dt; const q = MENU[M.MAP.theme], calm = matchMedia('(prefers-reduced-motion:reduce)').matches, a = q.yaw + (calm ? 0 : Math.sin(menuT * .25) * .035), up = innerWidth < innerHeight, sn = Math.sin(q.yaw), cs = Math.cos(q.yaw);
  cam.position.set(q.at[0], 1.35, q.at[1]); cam.rotation.set(.0, a, 0, 'YXZ'); setFov(up ? 58 : 44);
  for (const m of squad) { m.e.x = q.at[0] - sn * m.ahead + cs * m.side; m.e.z = q.at[1] - cs * m.ahead - sn * m.side; m.e.y = M.heightAt(m.e.x, m.e.z); m.e.yaw = q.yaw + Math.PI + m.turned; m.s.update(m.e, dt, true); }
  const r = $('menu').hidden ? null : $('menu').getBoundingClientRect(), w = innerWidth, h = innerHeight; cam.setViewOffset(w, h, r && !up ? -r.width / 2 : 0, r && up ? r.height / 2 : 0, w, h);   // keep them in the part the menu leaves free
}
function camera(dt) {
  if (!sim) return void menuScene(dt);
  rush += ((me.alive && me.sprint ? 6 : 0) - rush) * Math.min(1, dt * 5); shake *= Math.exp(-dt * 6); const g = GUNS[me.guns[me.slot].id], w = !me.alive && watch?.alive ? watch : null, z = me.alive && input.ads ? g.zoom || 1 : 1, wide = innerWidth < innerHeight ? 88 : 74; fov += (wide / (third && !g.scope ? 1 + (z - 1) * .6 : z) + rush - fov) * Math.min(1, dt * 14); setFov(fov);
  const inside = me.alive && (!third || (g.scope && input.ads)); let e = w || me, y = w ? w.yaw : yaw, p = w ? w.pitch * .5 : me.alive ? pitch : -.35; const r = shake * .03; cam.rotation.set(p + (Math.random() - .5) * r, y + (Math.random() - .5) * r, 0, 'YXZ');
  if (Math.abs(me.y - footY) > .6 || !me.ground && !me.climb) footY = me.y; else footY += (me.y - footY) * Math.min(1, dt * 16);
  if (inside) { trail.at = null; // a slow, small, rounded step motion, and steps in the ground are climbed smoothly
    cam.position.set(me.x, footY + eyeHeight(me) + Math.sin(arms.t) * .007 * arms.stride - (arms.dip || 0) * .55, me.z); }
  else { const goal = V(e.x, (e === me ? footY : e.y) + (e.alive ? eyeHeight(e) + .12 : .9), e.z), aim = input.ads && e === me ? .6 : 1, back = V((e.alive ? .52 : 0), 0, (e.alive ? 2.5 : 3.6) * aim).applyEuler(cam.rotation), l = back.length();
    // The camera follows a touch behind, so starts, stops and side steps look soft instead of nailed to the soldier
    if (!trail.at || trail.at.distanceTo(goal) > 1.6) { trail.at = goal.clone(); trail.v = V(); } else if (dt > 0) { const w = 30, x = trail.at.clone().sub(goal), q = trail.v.clone().addScaledVector(x, w).multiplyScalar(dt), f = Math.exp(-w * dt); trail.v.addScaledVector(q, -w).multiplyScalar(f); trail.at.copy(goal).addScaledVector(x.add(q), f); if (M.solid(trail.at.x, trail.at.y, trail.at.z)) { trail.at.copy(goal); trail.v.set(0, 0, 0); } }
    const o = trail.at.clone(); back.normalize(); const h = M.trace(o.x, o.y, o.z, back.x, back.y, back.z, l + .25), want = h ? Math.max(.1, h.d - .25) : l; boom = want < boom ? Math.max(want, boom + (want - boom) * Math.min(1, dt * 30)) : boom + (want - boom) * Math.min(1, dt * 5); const d = Math.min(boom, h ? h.d - .08 : l * 1.5); cam.position.copy(o).addScaledVector(back, d); }
  cam.updateMatrixWorld(); return inside;
}
function setFov(f) { if (Math.abs(cam.fov - f) > .01) { cam.fov = f; cam.updateProjectionMatrix(); } }

const sunRay = { value: V(0, 1, 0) }; let frame = 0, baked = false, sunny = 1, bask = 1;
function tick(dt) {
  if (sim && (state === 'play' || (room && state === 'pause'))) { if (state === 'play') readInput(dt); for (let left = dt; left > 1e-5; left -= 1 / 40) sim.step(Math.min(left, 1 / 40)); room?.sync(sim, dt); handle(); }
  const run = state === 'play' || state === 'over' || room ? dt : 0, inside = camera(state === 'pause' && !room ? 0 : dt); frame++;
  if (sim) {
    weather(run); arms.s.wear(skin(me)); const ahead = V(0, 0, -1).applyEuler(cam.rotation);
    sim.ents.forEach((e, i) => { const s = bodies[i], show = !(e === me && inside) && (e.alive || s.dead); s.root.visible = show; if (!e.alive && !s.dead && e.deaths === 0) { s.root.visible = false; return; } if (e.alive && s.dead) s.revive(); if (e.alive) { const w = e.guns[e.slot]; if (w) s.hold(w.id, w.gold); s.wear(skin(e), e.heavy ? 1.15 : 1); } const ex = e.x - cam.position.x, ez = e.z - cam.position.z, d = Math.hypot(ex, ez); if (!opt.sharp && e.alive && d > 5 && ex * ahead.x + ez * ahead.z < d * .1 && e !== me) { s.root.visible = false; if (blobs[i]) blobs[i].visible = false; return; } if (e === me && inside && !opt.sharp) return; if (opt.sharp || d < 28 || (frame + i) % 2 === 0) s.update(e, opt.sharp || d < 28 ? run : run * 2, true); else if (e.alive) s.root.position.set(e.x, s.high ?? e.y, e.z); s.root.visible = show || (e === me && e.alive && opt.sharp && !inside); if (e === me && e.alive && !inside && d < .8) s.root.visible = false; if (blobs[i]) { const r = sunRay.value, y = M.heightAt(e.x, e.z); if ((frame + i) % 5 === 0 || s.basks === undefined) s.inSun = M.trace(e.x, y + 1, e.z, r.x, r.y, r.z, 40) ? 0 : 1; s.basks ??= s.inSun; s.basks += (s.inSun - s.basks) * Math.min(1, dt * 7); s.shadow(d < 30 ? .66 * s.basks * Math.min(1, town.sun.intensity / 3.4) : 0, y); blobs[i].visible = e.alive && show; blobs[i].position.set(e.x, M.heightAt(e.x, e.z) + .02, e.z); } });
    Sound.ear = { x: cam.position.x, z: cam.position.z, yaw: cam.rotation.y }; things(sim.time); if (state === 'play') { hud(); if (frame % 3 === 0) radar(); }
    arms.update(me, run, look, input.ads); look[0] = look[1] = 0;
    // The gun in your hands stands in the same sun and shade as you do
    const sun = town.sun, to = V().subVectors(sun.position, sun.target.position).normalize(); if (frame % 4 === 0) sunny = M.trace(cam.position.x, cam.position.y - .1, cam.position.z, to.x, to.y, to.z, 40) ? 0 : 1; bask += (sunny - bask) * Math.min(1, dt * 7);
    arms.light.color.copy(sun.color); arms.light.intensity = sun.intensity * bask; arms.light.position.copy(to.applyQuaternion(cam.quaternion.clone().invert())).multiplyScalar(4); held.hAt.value.copy(cam.position).addScaledVector(ahead, .3); held.hTurn.value.setFromMatrix4(cam.matrixWorld);
  }
  props?.update(sim ? run : 0, clatter); fx.update(run || (sim ? 0 : dt)); town.sun.castShadow = true; renderer.shadowMap.autoUpdate = opt.sharp; if (!opt.sharp && !baked) { for (const s of bodies) s.root.visible = false; renderer.shadowMap.needsUpdate = true; baked = true; } if (opt.sharp) baked = false;
  renderer.clear(); renderer.render(scene, cam); if (sim && inside && !(GUNS[me.guns[me.slot].id].scope && input.ads)) { renderer.clearDepth(); const sh = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; held.hOn.value = 1; renderer.render(arms.scene, gunCam); held.hOn.value = 0; renderer.shadowMap.autoUpdate = sh; }
}
setInterval(() => { if (document.hidden && room?.hosting && sim && !window.dustline.hold) { const now = performance.now(), dt = Math.min(1.2, (now - clock) / 1000); clock = now; for (let l = dt; l > 1e-4; l -= 1 / 30) sim.step(Math.min(l, 1 / 30)); room.sync(sim, dt); sim.events.length = 0; } }, 50);
// Screens refresh evenly, but the browser's clock wobbles. Even steps, with the difference paid back slowly, keep motion from shivering
let even = 1 / 60, owed = 0, odd = false;
function loop(now) { requestAnimationFrame(loop); if (half && (odd = !odd)) return; const dt = Math.min(.1, (now - clock) / 1000); clock = now; if (window.dustline.hold) return; if (state === 'play') pace(dt); let step = dt; if (Math.abs(dt - even) < even * .45) { even += (dt - even) * .05; owed += dt - even; const back = owed * .1; owed -= back; step = even + back; } else { even += (dt - even) * .15; owed = 0; } tick(step); }

// ---------- playing with friends ----------
const say = t => { $('roomNote').textContent = t; };
selects('r-', () => { note(); room?.setup(rules()); });
function lobby() {
  arranged(false);
  if (sim) { state = 'menu'; clearView(); baked = false; showSquad(true); sim = null; me = null; $('hud').hidden = true; } state = 'lobby'; if (document.pointerLockElement) document.exitPointerLock(); for (const p of ['menu', 'pause', 'board']) $(p).hidden = true; $('lobby').hidden = false;
  const on = !!room?.ready; $('door').hidden = on; $('inside').hidden = !on; if (!on) { $('nick').value = opt.name; return; }
  $('code').textContent = room.code; for (const k of Object.keys(LISTS)) { $('r-' + k).value = room.set[k]; $('r-' + k).disabled = !room.hosting; } $('rModeRow').hidden = SHOWN.length < 2; $('rNote').textContent = MODES[room.set.mode].about; $('begin').hidden = !room.hosting; const sides = SPLIT.has(room.set.mode); $('sideRow').hidden = !sides; for (const k of [0, 1]) $('side' + k).setAttribute('aria-checked', room.mySide === k);
  $('crew').replaceChildren(...room.people.map(q => { const li = document.createElement('li'); li.textContent = q.name + (q.host ? ' (host)' : ''); if (sides) li.className = q.side ? 'them' : 'us'; return li; })); say(room.hosting ? 'Share the code. Bots fill any empty places.' : 'Waiting for the host to start.');
}
const openRoom = async (join) => {
  opt.name = $('nick').value.trim().slice(0, 14) || 'Player'; save(); const code = join ? cleanCode($('joinCode').value) : ''; if (join && code.length !== 6) return say('Type the six letters of the room code.'); say(join ? 'Joining' : 'Opening a room'); $('create').disabled = $('join').disabled = true;
  try { const r = new Room({ name: opt.name, side: opt.side, code, settings: rules(), on: { lobby, play, message: t => feed([[t]]), closed: t => { if (room !== r) return; room = null; lobby(); say(t); } } }); room = r; await r.open(); lobby(); } catch (e) { room?.close(); room = null; say(e.message); } $('create').disabled = $('join').disabled = false;
};
$('friends').onclick = () => { say(/claude/.test(location.hostname) ? 'Rooms do not work inside this Claude preview. They work on the game\'s own web address.' : ''); lobby(); }; $('create').onclick = () => openRoom(false); $('join').onclick = () => openRoom(true); $('leave').onclick = toMenu; $('begin').onclick = () => room.begin();
for (const k of [0, 1]) $('side' + k).onclick = () => { opt.side = k; save(); room.pickSide(k); };
$('copy').onclick = async () => { const link = `${location.origin}${location.pathname}#${room.code}`; try { await navigator.clipboard.writeText(link); say('Link copied. Send it to your friends.'); } catch { say(link); } };
const invited = cleanCode(location.hash);

window.dustline = { look: turn, get room() { return room; }, get state() { return state; }, hold: false, tick, start, get sim() { return sim; }, get me() { return me; }, input: () => input, aim: (y, p) => { yaw = y; pitch = p; }, view: v => { third = v; }, cam, renderer, opt, keys, scene, bodies: () => bodies, arms: () => arms, bodies: () => bodies, props: () => props, free: (x, y, z, ry, rx, f = 62) => { cam.position.set(x, y, z); cam.rotation.set(rx, ry, 0, 'YXZ'); setFov(f); cam.updateMatrixWorld(); renderer.clear(); renderer.render(scene, cam); } };
(async () => {
  try {
    await new Promise(r => setTimeout(r, 30)); M.loadMap(opt.map); scenery(); fx = new Effects(scene); bomb = makeBomb(); bomb.visible = false; scene.add(bomb); sharpness(); $('play').textContent = 'Loading soldiers'; await Promise.all([loadSoldier(opt.sharp), surfacesReady()]); for (const id of Object.keys(GUNS)) { makeGun(id); makeGun(id, false, true); }
    showSquad(true); state = 'menu'; record(); menuMap(); $('play').disabled = $('friends').disabled = false; $('play').textContent = 'Play'; if (invited.length === 6) { lobby(); $('joinCode').value = invited; say('You were invited. Type a name, then press Join.'); } requestAnimationFrame(loop);
  } catch (err) { console.error(err); $('play').textContent = 'Could not load'; $('record').textContent = 'The game could not start. Check your connection, then reload the page.'; }
})();
