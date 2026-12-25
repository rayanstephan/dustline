// Builds the place that map.js describes: textures, buildings, props, light and sky.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as M from './map.js';

let seed = 7; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647, rr = (a, b) => a + rand() * (b - a);

// ---------- noise, used for the shading and to vary the shapes ----------
const lattice = Array.from({ length: 4096 }, rand);
function noise(x, y, p) { const xi = Math.floor(x), yi = Math.floor(y), a = x - xi, b = y - yi, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b), g = (i, j) => lattice[(((i % p + p) % p) * 57 + ((j % p + p) % p) * 131) & 4095]; return (g(xi, yi) * (1 - u) + g(xi + 1, yi) * u) * (1 - v) + (g(xi, yi + 1) * (1 - u) + g(xi + 1, yi + 1) * u) * v; }
const fbm = (x, y, p, o = 4) => { let s = 0, a = .5, t = 0; for (let k = 0; k < o; k++) { s += noise(x * p, y * p, p) * a; t += a; a *= .5; p *= 2; } return s / t; };

// ---------- photo surfaces ----------
// Photos of real materials, evened out to a neutral tone so that vertex colours can tint them. Each has a picture
// and a normal map in surfaces/, in two sizes. Phones get the small size, except for what fills most of the screen.
const PHOTOS = {        // rep: times the photo repeats per unit of texture coordinate, bump: depth of the relief, mixed: hide the repeats (on phones only for ground), tone: colour until it loads
  plaster: { rep: .9, bump: 1, mixed: true, big: true, tone: 0xece7dd }, sand: { rep: 2.4, bump: .9, mixed: true, ground: true, big: true, tone: 0xceac80 }, yard: { rep: 1.2, bump: .8, mixed: true, ground: true, big: true, tone: 0xb2b0a9 }, rock: { rep: 1.2, bump: 1.5, mixed: true, tone: 0xccbaac },
  brick: { rep: .8, bump: 1.2, tone: 0xc4a07a }, stone: { rep: .9, bump: 1.1, tone: 0xccb28c }, blocks: { rep: .9, bump: 1.2, tone: 0xc8ae8c }, paving: { rep: 1.6, bump: 1, tone: 0xc4aa86 }, concrete: { rep: 1, bump: 1, tone: 0xb8b6af },
  wood: { rep: 1, bump: 1, turn: true, tone: 0xa68864 }, cloth: { rep: 2.5, bump: .7, tone: 0xd6d0c4 }, metal: { rep: 1, bump: .8, tone: 0xd8d8d8 }, ribs: { rep: 1, bump: 1.6, tone: 0xdedad4 },
};
const photos = {}, waiting = new Set();
function photo(name, low, bumps) {
  const o = PHOTOS[name], key = `${name}${bumps ? '-n' : ''}-${low && !o.big ? 512 : 1024}`; if (photos[key]) return photos[key];
  // One flat pixel stands in until the photo arrives, or for good if it never does
  const px = document.createElement('canvas'); px.width = px.height = 1; const g = px.getContext('2d'); g.fillStyle = bumps ? '#8080ff' : '#' + o.tone.toString(16).padStart(6, '0'); g.fillRect(0, 0, 1, 1);
  const t = photos[key] = new THREE.Texture(px); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.setScalar(o.rep); if (o.turn) t.rotation = Math.PI / 2; t.anisotropy = low ? 2 : 8; if (!bumps) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  const job = new THREE.ImageLoader().loadAsync(`surfaces/${key}.webp`).then(i => { t.dispose(); t.image = i; t.needsUpdate = true; }, () => { delete photos[key]; }).finally(() => waiting.delete(job)); waiting.add(job); return t;
}
// Settles when every photo asked for so far has arrived, or after eight seconds on a slow connection
export const surfacesReady = () => Promise.race([Promise.all(waiting), new Promise(r => setTimeout(r, 8000))]);
function torn() {       // ragged outline for the patches of bare masonry
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), d = g.createImageData(n, n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const e = .47 - Math.hypot(x / n - .5, y / n - .5) - fbm(x / n + .3, y / n, 5, 4) * .3 + .08, k = (y * n + x) * 4; d.data[k] = d.data[k + 1] = d.data[k + 2] = Math.max(0, Math.min(1, .5 + e * 12)) * 255; d.data[k + 3] = 255; } g.putImageData(d, 0, 0); return new THREE.CanvasTexture(c);
}

// ---------- soft shading ----------
// Corners, the foot of walls and the ground around cover get less sky light. The shade comes from one small
// top-down picture of the map, so it costs a single texture read and works on phones too. A second picture of
// slow noise breaks up the repeating textures and puts dust on the lower walls.
// Light that has bounced between the ground and the walls, worked out ahead of time for every metre of each map
// (tools: path traced from the map's own shapes). One small picture holds ten layers: brightness and colour on the
// left half, the direction it mostly comes from on the right.
const glow = { gVol: { value: null }, gOn: { value: 0 }, gOut: { value: new THREE.Vector3() } }, GX = M.GW * 2 + 8, GZ = M.GD * 2 + 8, GY = 10;
const GLOW = `uniform sampler2D gVol;uniform float gOn;uniform vec3 gOut;
vec4 gRead(vec2 a,float y,float s){return texture2D(gVol,vec2((a.x+s)*.5,(a.y+y)*${(1 / GY).toFixed(3)}));}
vec3 bounced(vec3 p,vec3 n){vec2 a=(p.xz+4.)/vec2(${GX}.,${GZ}.);vec2 e=vec2(${(.5 / GX).toFixed(6)},${(.5 / GZ).toFixed(6)});float inside=step(0.,a.x)*step(a.x,1.)*step(0.,a.y)*step(a.y,1.);a=clamp(a,e,1.-e);
  float y=clamp(p.y-.25,0.,${GY - 1}.),y0=min(floor(y),${GY - 2}.),k=y-y0;vec3 c=mix(gRead(a,y0,0.).rgb,gRead(a,y0+1.,0.).rgb,k),d=mix(gRead(a,y0,1.).rgb,gRead(a,y0+1.,1.).rgb,k)*2.-1.;
  c*=c;c=mix(vec3(dot(c,vec3(.3,.59,.11)))*vec3(.98,1.,1.06),c,.5);return mix(gOut*(1.+.75*n.y),c*8.8*max(.12,1.+2.*dot(d,n)),inside);}`;
// With that light in hand, the costly look-ups of the sky's own light are skipped: the soft one always, and the reflection on matt surfaces too
const lean = (matt) => THREE.ShaderChunk.lights_fragment_maps.replace(/iblIrradiance \+= getIBLIrradiance/, 'if(gOn<.5) iblIrradiance += getIBLIrradiance').replace(/radiance \+= getIBLRadiance/, matt ? 'if(gOn<.5) radiance += getIBLRadiance' : '$&');
const volumes = {};
function setGlow(kind, th) {
  glow.gOn.value = 0; glow.gOut.value.set(...th.open); const job = (volumes[kind] ||= new THREE.TextureLoader().loadAsync(`surfaces/light-${kind}.webp`).then(t => { t.flipY = false; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.colorSpace = THREE.NoColorSpace; return t; })).then(t => { if (M.MAP.theme === kind) { glow.gVol.value = t; glow.gOn.value = 1; } }, () => { delete volumes[kind]; }).finally(() => waiting.delete(job)); waiting.add(job);
}
// Soldiers, guns and loot stand in the same light. Things held in front of the camera are drawn in a space of their own,
// so while they are drawn `held.hOn` is 1, with the player's place in `hAt` and how the view is turned in `hTurn`.
export const held = { hOn: { value: 0 }, hAt: { value: new THREE.Vector3() }, hTurn: { value: new THREE.Matrix3() } };
export function lit(m, lift = 1) {
  m.onBeforeCompile = q => { Object.assign(q.uniforms, glow, held); q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\n' + GLOW + 'uniform float hOn;uniform vec3 hAt;uniform mat3 hTurn;').replace('#include <lights_fragment_maps>', lean()).replace('#include <aomap_fragment>', `#include <aomap_fragment>
if(gOn>.5){ vec3 gN=inverseTransformDirection(normal,viewMatrix),gP=(vec4(-vViewPosition,0.)*viewMatrix).xyz+cameraPosition;if(hOn>.5){gP=hAt;gN=hTurn*gN;}
  vec3 e=bounced(gP+gN*.25,gN)*${lift.toFixed(2)};reflectedLight.indirectDiffuse=e*BRDF_Lambert(material.diffuseColor);reflectedLight.indirectSpecular*=clamp(dot(e,vec3(.33)),.12,1.2); }`); };
  m.customProgramCacheKey = () => 'lit' + lift; return m;
}
const shade = { near: { value: null }, grain: { value: null }, dirt: { value: new THREE.Color() } }, PX = 4;
function shadeMap() {
  const w = M.GW * 2 * PX, h = M.GD * 2 * PX, blur = (src, rad) => { for (let pass = 0; pass < 2; pass++) for (const [n, m, a, b] of [[h, w, w, 1], [w, h, 1, w]]) for (let i = 0; i < n; i++) { const line = new Float32Array(m); let sum = 0; const at = k => src[i * a + Math.max(0, Math.min(m - 1, k)) * b]; for (let k = -rad; k <= rad; k++) sum += at(k); for (let k = 0; k < m; k++) { line[k] = sum / (rad * 2 + 1); sum += at(k + rad + 1) - at(k - rad); } for (let k = 0; k < m; k++) src[i * a + k * b] = line[k]; } return src; };
  const tall = new Float32Array(w * h), low = new Float32Array(w * h), out = new Uint8Array(w * h * 4); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const y = M.cellHeight(Math.floor(i / PX / 2), Math.floor(j / PX / 2)), k = j * w + i; out[k * 4 + 2] = Math.min(255, y > 2.2 ? 0 : M.isOpen(Math.floor(i / PX / 2), Math.floor(j / PX / 2)) ? y * 64 : 0); tall[k] = y > 2.2 ? 1 : 0; low[k] = y > .5 && y <= 2.2 && !out[k * 4 + 2] ? 1 : 0; }
  blur(tall, 5); blur(low, 2); for (let k = 0; k < w * h; k++) { out[k * 4] = tall[k] * 255; out[k * 4 + 1] = low[k] * 255; out[k * 4 + 3] = 255; }
  shade.near.value?.dispose(); const t = shade.near.value = new THREE.DataTexture(out, w, h); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  if (!shade.grain.value) { const n = 128, d = new Uint8Array(n * n * 4); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j * n + i) * 4; d[k] = fbm(i / n, j / n, 4, 5) * 255; d[k + 1] = fbm(i / n + .37, j / n + .61, 9, 4) * 255; d[k + 3] = 255; } const g = shade.grain.value = new THREE.DataTexture(d, n, n); g.wrapS = g.wrapT = THREE.RepeatWrapping; g.magFilter = THREE.LinearFilter; g.minFilter = THREE.LinearMipmapLinearFilter; g.generateMipmaps = true; g.needsUpdate = true; }
}
function shaded(m, mixed, name, low) {
  const second = name === 'plaster' ? photo('brick', low) : name === 'paving' ? photo('sand', low) : null;
  m.onBeforeCompile = q => {
    Object.assign(q.uniforms, glow, { sNear: shade.near, sGrain: shade.grain, sDirt: shade.dirt }, second && { sSecond: { value: second } });
    q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 sP;varying vec3 sN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nsP=(modelMatrix*vec4(position,1.)).xyz;sN=normal;');
    q.fragmentShader = q.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 sP;varying vec3 sN;uniform sampler2D sNear,sGrain;uniform vec3 sDirt;float sAo,sLow;${second ? 'uniform sampler2D sSecond;' : ''}
${GLOW}`).replace('#include <color_fragment>', `#include <color_fragment>
{ vec3 n=normalize(sN);float wall=1.-abs(n.y);vec2 size=vec2(${M.GW * 2}.,${M.GD * 2}.),at=(sP.xz+n.xz*.55)/size;vec4 q=texture2D(sNear,at);
  vec2 side=abs(n.x)>abs(n.z)?sP.zy:sP.xy;vec2 g=mix(sP.xz,side,step(.5,wall));float a=texture2D(sGrain,g*.021).r,b=texture2D(sGrain,g*.093).g;
  float inside=step(0.,at.x)*step(at.x,1.)*step(0.,at.y)*step(at.y,1.),y=max(0.,sP.y-q.b*4.*inside);
  float tall=smoothstep(.04,.62,q.r)*exp(-y*.22),low=smoothstep(.05,.6,q.g)*exp(-y*1.3),foot=wall*exp(-y*2.1);
  sAo=mix(1.,(1.-.62*tall)*(1.-.5*low)*(1.-.42*foot)*(n.y<-.5?.6:1.),inside);sLow=mix(1.,(1.-.45*low)*(1.-.35*foot),inside);
  ${name === 'plaster' ? `// Where the plaster has come off, the masonry behind shows, in the shade of the broken edge above it
  { vec2 u=g*.05+.31,v=g*.27;float th=.7-.1*exp(-y*.55),c=texture2D(sGrain,u).r*.62+texture2D(sGrain,v).g*.38,o=wall*step(-.5,n.y)*inside,off=smoothstep(th,th+.012,c)*o;
    if(off>0.){ float up=texture2D(sGrain,u+vec2(0.,.0022)).r*.62+texture2D(sGrain,v+vec2(0.,.0119)).g*.38,lip=1.-smoothstep(th-.004,th+.012,up);diffuseColor.rgb=mix(diffuseColor.rgb,texture2D(sSecond,g*.4).rgb*vec3(.84,.76,.66)*(1.-.62*lip),off); }
    else diffuseColor.rgb*=1.+.16*smoothstep(th-.02,th,c)*o; }` : name === 'paving' ? `// Sand lies in the joints first, then over whole stones, and most of all along the walls
  { float c=dot(diffuseColor.rgb,vec3(.33)),d=texture2D(sGrain,sP.xz*.013+.2).r+.45*smoothstep(.02,.5,q.r)+.25*(b-.5);float k=smoothstep(.68,.95,d+(.42-c)*.6);diffuseColor.rgb=mix(diffuseColor.rgb,texture2D(sSecond,sP.xz*.4).rgb*vec3(.8,.74,.66),k*.92); }` : name === 'yard' || name === 'concrete' ? `{ float s=texture2D(sGrain,sP.xz*.017+.4).r,t=texture2D(sGrain,sP.xz*.061).g;diffuseColor.rgb*=mix(1.18,.62,smoothstep(.45,.72,s*.7+t*.3)*step(.5,n.y)); }` : ''}
  diffuseColor.rgb*=.8+.42*mix(a,b,.4);
  float run=texture2D(sGrain,vec2(g.x*.31,g.y*.017)).g;diffuseColor.rgb*=1.-wall*inside*.34*smoothstep(.5,.78,run)*smoothstep(.35,.62,a);
  diffuseColor.rgb=mix(diffuseColor.rgb,sDirt*(.55+.5*b),wall*inside*.6*smoothstep(1.25,0.,y+(a-.5)*2.4)); }`).replace('#include <aomap_fragment>', `#include <aomap_fragment>
if(gOn>.5){ vec3 gN=inverseTransformDirection(normal,viewMatrix),e=bounced(sP+normalize(sN)*.55,gN)*sLow;reflectedLight.indirectDiffuse=e*BRDF_Lambert(material.diffuseColor);reflectedLight.indirectSpecular*=clamp(dot(e,vec3(.33)),.1,1.);reflectedLight.directDiffuse*=mix(1.,sLow,.3); }
else { reflectedLight.indirectDiffuse*=sAo;reflectedLight.indirectSpecular*=sAo;reflectedLight.directDiffuse*=mix(1.,sAo,.4); }`).replace('#include <lights_fragment_maps>', lean(m.metalness < .3));
    // The same photo again, larger and turned, in patches: the eye stops finding the repeats
    if (mixed) q.fragmentShader = q.fragmentShader.replace('#include <map_fragment>', `{ vec2 w=abs(normalize(sN).y)>.5?sP.xz:sP.xy+sP.zy;float k=smoothstep(.42,.58,texture2D(sGrain,w*.037).r);
  diffuseColor*=mix(texture2D(map,vMapUv),texture2D(map,mat2(.52,.19,-.19,.52)*vMapUv+.37),k); }`);
  }; m.customProgramCacheKey = () => (mixed ? 'mixed' : 'plain') + (second || /yard|concrete/.test(name) ? name : '') + (m.metalness < .3); return m;
}
// Steel folded into ribs, worked out for each point of a flat sheet: where the line of sight meets the folds, which way the
// steel faces there and whether the sun reaches it. It looks like real folds and costs far less than building them.
function ribbed(m, paint) {
  const inner = m.onBeforeCompile, key = m.customProgramCacheKey, shift = paint ? 'vec2(rGo*vColor.r,0.)' : 'vec2(rGo*.5,0.)';
  m.onBeforeCompile = q => {
    q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 rP;varying vec3 rN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nrP=(modelMatrix*vec4(position,1.)).xyz;rN=normal;');
    q.fragmentShader = q.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 rP;varying vec3 rN;const float RP=.3,RD=.045;
float fold(float u){float t=fract(u/RP);return RD*(clamp((t-.32)/.18,0.,1.)-clamp((t-.82)/.18,0.,1.));}`).replace('#include <map_fragment>', `vec3 rF=normalize(rN),rT=vec3(rF.z,0.,-rF.x),rV=normalize(rP-cameraPosition);
float rU=dot(rP,rT),rGo=0.,rZ=0.,rK=clamp(dot(rV,rT)/max(.05,-dot(rV,rF)),-4.,4.),rW=fwidth(rU)/RP,rNear=1.-smoothstep(.2,.45,rW);
if(rNear>0.){ float g0=fold(rU),z0=0.;if(g0>0.)for(int i=1;i<=6;i++){ float z=RD*float(i)/6.,g=fold(rU+rK*z)-z;if(g<=0.){ rZ=mix(z0,z,g0/max(1e-5,g0-g));break; } z0=z;g0=g;rZ=z; } rGo=rK*rZ; }
float rH=rU+rGo,rE=max(.004,rW*RP*.6),rTilt=(fold(rH+rE)-fold(rH-rE))/(2.*rE)*rNear*smoothstep(0.,.008,rZ),rSun=1.;
${THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', `textureGrad( map, vMapUv+${shift}, dFdx( vMapUv ), dFdy( vMapUv ) )`)}`)
      .replace('#include <color_fragment>', `${paint ? '' : '#include <color_fragment>\n'}diffuseColor.rgb*=mix(.88,mix(1.,.76,rZ/RD),rNear);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal=normalize(normal+normalize((viewMatrix*vec4(rT,0.)).xyz)*rTilt);
#if NUM_DIR_LIGHTS > 0
{ vec3 l=inverseTransformDirection(directionalLights[0].direction,viewMatrix);float n=dot(l,rF);if(n>.02&&rZ>.004){ float k=clamp(dot(l,rT)/n,-5.,5.);for(int i=1;i<=4;i++){ float up=rZ*float(i)/4.4;rSun=min(rSun,1.-smoothstep(0.,.016,rZ-up-fold(rH+k*up))); } } rSun=mix(.85,rSun,rNear); }
#endif`).replace('#include <aomap_fragment>', 'reflectedLight.directDiffuse*=rSun;reflectedLight.directSpecular*=rSun;\n#include <aomap_fragment>');
    inner(q);
  }; m.customProgramCacheKey = () => key.call(m) + (paint ? 'ribs-paint' : 'ribs'); return m;
}
const made = {};
function material(name, low) {
  const key = name + (low ? '-low' : ''); if (made[key]) return made[key];
  if (name === 'dark') return made[key] = new THREE.MeshStandardMaterial({ color: 0x1b1713, roughness: .35, vertexColors: true });
  if (name === 'glass') return made[key] = new THREE.MeshStandardMaterial({ color: 0x2a3236, roughness: .1, metalness: .1, vertexColors: true });
  if (name === 'folds') { const m = shaded(new THREE.MeshStandardMaterial({ map: photo('metal', low), normalMap: photo('metal', low, true), vertexColors: true, roughness: .62, metalness: .3 }), false, 'folds', low); m.normalScale.setScalar(PHOTOS.metal.bump); m.userData.tone = PHOTOS.metal.tone; return made[key] = ribbed(m); }
  if (name === 'marks') return made[key] = ribbed(lit(new THREE.MeshStandardMaterial({ map: markings(), transparent: true, depthWrite: false, roughness: .8, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1 })), true);
  if (name === 'leaf') return made[key] = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, envMapIntensity: .45, side: THREE.DoubleSide, vertexColors: true });
  if (name === 'grass') {
    const t = new THREE.Texture(); t.colorSpace = THREE.SRGBColorSpace; const m = made[key] = lit(new THREE.MeshStandardMaterial({ map: t, alphaTest: .42, side: THREE.DoubleSide, roughness: 1, vertexColors: true })); m.visible = false; const glowing = m.onBeforeCompile;
    m.onBeforeCompile = q => { glowing(q); q.fragmentShader = q.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal), nonPerturbedNormal = normal;float faceDirection = 1.;'); }; m.customProgramCacheKey = () => 'grass';   // both sides face up
    const job = new THREE.ImageLoader().loadAsync('surfaces/grass.webp').then(i => { t.image = i; t.needsUpdate = true; m.visible = true; }, () => { delete made[key]; }).finally(() => waiting.delete(job)); waiting.add(job); return m;
  }
  const o = PHOTOS[name], extra = { ribs: { roughness: .6, metalness: .25 }, metal: { roughness: .6, metalness: .35 }, cloth: { side: THREE.DoubleSide }, brick: { alphaMap: name === 'brick' ? torn() : null, alphaTest: .5, polygonOffset: true, polygonOffsetFactor: -1 } }[name];
  const m = new THREE.MeshStandardMaterial({ map: photo(name, low), normalMap: photo(name, low, true), vertexColors: true, roughness: .93, metalness: 0, ...extra }); m.normalScale.setScalar(o.bump); m.userData.tone = o.tone;
  return made[key] = name === 'cloth' ? lit(m) : shaded(m, o.mixed && (!low || o.ground), name, low);
}

// ---------- geometry is gathered per material, then merged into a handful of draw calls ----------
const bins = {}, V = (x, y, z) => new THREE.Vector3(x, y, z), tmp = new THREE.Object3D();
const PLASTER = ['#eadcc6', '#dcc4a8', '#ebe5da'];
function add(mat, geo, x, y, z, color = '#ffffff', ry = 0, rx = 0, rz = 0, s = null) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone(); tmp.position.set(x, y, z); tmp.rotation.set(rx, ry, rz, 'YXZ'); tmp.scale.set(...(s || [1, 1, 1])); tmp.updateMatrix(); g.applyMatrix4(tmp.matrix);
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3); const own = g.attributes.color?.array; for (let i = 0; i < n; i++) { a[i * 3] = c.r * (own ? own[i * 3] : 1); a[i * 3 + 1] = c.g * (own ? own[i * 3 + 1] : 1); a[i * 3 + 2] = c.b * (own ? own[i * 3 + 2] : 1); }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k); g.morphAttributes = {}; g.clearGroups(); (bins[mat] ||= []).push(g);
}
// Turns what was gathered into meshes. Anything with a lot of detail is split into six parts of the map, so that what is
// behind the camera costs nothing.
function pour(scene, look) {
  for (const [k, list] of Object.entries(bins)) {
    const parts = {}, heavy = list.reduce((n, g) => n + g.attributes.position.count, 0) > 12000;
    for (const g of list) { const p = g.attributes.position, cell = (v, size, n) => Math.max(0, Math.min(n - 1, Math.floor(v / size * n))); (parts[heavy ? cell(p.getX(0), M.GW * 2, 3) + 3 * cell(p.getZ(0), M.GD * 2, 2) : 0] ||= []).push(g); }
    // Whatever stands on the ground reaches a little way into it, or a thin line of sunlight shows underneath
    for (const g of list) { const p = g.attributes.position; g.computeBoundingBox(); if (g.boundingBox.max.y - g.boundingBox.min.y > .1) for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i)) < .045) p.setY(i, -.2); }
    for (const part of Object.values(parts)) { const m = new THREE.Mesh(mergeGeometries(part), look(k)); m.castShadow = k !== 'grass' && k !== 'marks'; m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m); } delete bins[k];
  }
}
function box(w, h, d, tile = 4, turn = false) {              // texture coordinates in metres
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, n = g.attributes.normal, ou = rand(), ov = turn ? rand() : 0;
  for (let i = 0; i < uv.count; i++) { const nx = Math.abs(n.getX(i)) > .5, ny = Math.abs(n.getY(i)) > .5; let a = uv.getX(i) * (nx ? d : w) / tile, b = uv.getY(i) * (ny ? d : h) / tile; uv.setXY(i, (turn ? b : a) + ou, (turn ? a : b) + ov); } return g;
}
// Cloth that hangs from its upper edge: folds that grow towards the hem, an uneven hem, and woven bands if `bands` lists
// colours. The middle of the shape is at 0, like a box.
function drape(w, h, folds = .05, bands = null) {
  const nx = Math.max(4, Math.round(w / .09)), rows = [0], q = rand() * 40, P = [], U = [], C = []; const weave = [];
  if (bands) for (let y = 0; y < 1;) { const t = [.035, .05, .11, .05, .035, .16][weave.length % 6]; weave.push([y = Math.min(1, y + t), new THREE.Color(bands[[0, 1, 2, 1, 0, 3][weave.length % 6] % bands.length])]); rows.push(y); } else for (let k = 1; k <= 7; k++) rows.push(k / 7);
  const at = (u, v) => [(u - .5) * w * (1 - .03 * v * v) + (noise(q + v * 3, 1.7, 64) - .5) * .05 * v, h / 2 - v * h * (.965 + .035 * Math.sin(u * 7 + q)), (Math.sin(u * w * 8.5 + q + Math.sin(v * 2.2 + q) * .7) * .6 + Math.sin(u * w * 17 + q * 2) * .25) * folds * (.25 + .75 * v) + folds * .8];
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < nx; i++) for (const [a, b] of [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]]) { const u = (i + a) / nx, v = rows[j + b], c = weave[j]?.[1]; P.push(...at(u, v)); U.push(u * w / 2 + q, -v * h / 2); C.push(...(c ? [c.r, c.g, c.b] : [1, 1, 1])); }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals();
  // Smooth over the folds: neighbours share the direction they face
  const n = g.attributes.normal, seen = {}; const key = i => `${P[i * 3].toFixed(4)},${P[i * 3 + 1].toFixed(4)}`; for (let i = 0; i < n.count; i++) { const e = seen[key(i)] ||= V(0, 0, 0); e.x += n.getX(i); e.y += n.getY(i); e.z += n.getZ(i); } for (const e of Object.values(seen)) e.normalize(); for (let i = 0; i < n.count; i++) { const e = seen[key(i)]; n.setXYZ(i, e.x, e.y, e.z); }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return g;
}
const RUGS = [['#5a1f1a', '#c9b48c', '#8a3324', '#26323f'], ['#23404a', '#cbbd9c', '#7c3a28', '#1c2a33'], ['#8a5a24', '#d2c09a', '#5b2a1e', '#a87432']];
// A tuft of dry grass: three pictures of real grass standing across each other. It faces up, so it is lit like the ground.
function tuft(x, y, z, size, color) {
  const P = [], U = [], N = [], n = Math.floor(roll() * 4), turn = roll() * 3; for (let k = 0; k < 3; k++) { const a = turn + k * 1.05, cs = Math.cos(a) * .5, sn = Math.sin(a) * .5, up = among(.42, .52), mid = among(-.06, .06); for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { const s = u * 2 - 1; P.push(cs * s - sn * (mid + v * .12), v * up, sn * s + cs * (mid + v * .12)); U.push((n % 2 + .01 + u * .98) / 2, (1 - (n >> 1) + .01 + v * .97) / 2); N.push(0, 1, 0); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); add('grass', g, x, y - .015, z, color, 0, 0, 0, [size, size, size]);
}
const openAt = (x, z) => M.isOpen(Math.floor(x / 2), Math.floor(z / 2));

const doors = [];
// A building whose corners have been knocked and worn: each upright edge is cut back a little, by a different amount every
// hand's breadth. The walls themselves stay flat and where they were.
function worn(w, h, d, tile = 4) {
  const rows = Math.ceil(h / .3), P = [], N = [], U = [], hw = w / 2, hd = d / 2, sides = [[1, 1], [-1, 1], [-1, -1], [1, -1]], q = rand() * 40, ou = rand();
  const cut = (c, j) => { const y = j * h / rows, n = noise(q + c * 9 + y * .7, 3.3, 64), m = noise(q + c * 9 + y * 2.6, 7.7, 64); return .035 + .13 * Math.max(0, n - .42) + .12 * Math.max(0, m - .5); }, ring = j => { const y = j * h / rows - h / 2, out = []; sides.forEach(([sx, sz], c) => { const e = cut(c, j), a = [sx * hw, y, sz * (hd - e)], b = [sx * (hw - e), y, sz * hd], m = [sx * (hw - e * .36), y, sz * (hd - e * .36)], na = [sx, 0, 0], nb = [0, 0, sz], nm = [sx * .707, 0, sz * .707]; out.push(...(c % 2 ? [[b, nb], [m, nm], [a, na]] : [[a, na], [m, nm], [b, nb]])); }); return out; };
  const along = [0]; for (let k = 0; k < 12; k++) along.push(along[k] + (k % 3 === 2 ? (k === 2 || k === 8 ? w : d) : .07)); let low = ring(0);
  for (let j = 0; j < rows; j++) { const up = ring(j + 1); for (let k = 0; k < 12; k++) { const l = (k + 1) % 12, y0 = j * h / rows / tile, y1 = (j + 1) * h / rows / tile, a = along[k] / tile + ou, b = along[k + 1] / tile + ou; for (const [[p, n], u, v] of [[low[k], a, y0], [up[k], a, y1], [up[l], b, y1], [low[k], a, y0], [up[l], b, y1], [low[l], b, y0]]) { P.push(...p); N.push(...n); U.push(u, v); } } low = up; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); return g;
}
const hang = (...a) => put(...a.slice(0, 7));
function facade(cx, cz, w, d, h, tint) {
  const faces = [[0, 1, w, cx, cz + d / 2], [0, -1, w, cx, cz - d / 2], [1, 0, d, cx + w / 2, cz], [-1, 0, d, cx - w / 2, cz]];
  for (const [nx, nz, len, fx, fz] of faces) {
    const ry = Math.atan2(nx, nz), at = t => [fx + nz * t, fz - nx * t], n = Math.floor(len / 4);
    for (let k = 0; k < n; k++) {
      const t = -len / 2 + (k + .5) * len / n, [x, z] = at(t); if (!openAt(x + nx, z + nz)) continue;
      const put = (m, g, off, y, out, c, rx = 0) => add(m, g, x + nz * off + nx * out, y, z - nx * off + nz * out, c, ry, rx);
      const set = (g, off, y, out, c, turn = 0, s = 1) => hang(g, x + nz * off + nx * out, y, z - nx * off + nz * out, ry + turn, s, c), leaf = [9, 10, 11, 9][Math.floor(rand() * 4)];
      if (h >= 5) {                                           // upper window with shutters
        const y = h - 1.75; put('dark', box(.9, 1.2, .04), 0, y, .01); put('stone', box(1.3, .12, .3), 0, y - .68, .1, '#e4dacb'); put('stone', box(1.3, .16, .2), 0, y + .7, .07, '#e4dacb'); for (const s of [-1, 1]) put('stone', box(.1, 1.24, .17), s * .5, y, .06, '#e4dacb');
        for (const s of [-1, 1]) { set(board(leaf, .5, 1.24, .05), s * .83, y, .1, '#ffffff', s * -.13); for (const e of [-.42, .42]) set(board(leaf, .44, .07, .03), s * .83, y + e, .14, '#cfcfcf', s * -.13); put('wood', box(.05, 1.2, .07, 1), s * .23, y, .03, '#8d7355'); put('wood', box(.06, 1.2, .1, 1), s * .43, y, .03, '#8d7355'); } put('wood', box(.05, 1.2, .07, 1), 0, y, .03, '#8d7355'); for (const e of [-.22, .24]) put('wood', box(.9, .04, .06, 1), 0, y + e, .03, '#8d7355');
        if (rand() < .3) put('cloth', box(1.9, .03, 1.1, 2), 0, y + 1.0, .5, ['#b5523a', '#d9c49a', '#4d7a86'][Math.floor(rand() * 3)], .42);
      }
      const r = rand(); if (r < .55) doors.push([x, z, 2.3]);
      if (r < .4) {
        for (const s of [-1, 1]) put('stone', box(.24, 2.5, .24, 2), s * .74, 1.25, .06, '#e6dccb'); put('stone', box(1.8, .3, .28, 2), 0, 2.56, .07, '#e6dccb'); put('stone', box(1.76, .12, .5, 2), 0, .06, .25, '#d8ccb8'); put('wood', box(1.3, 2.4, .03), 0, 1.2, .01, '#2a2018');
        if (rand() < .3) set('large_castle_door-0', 0, .1, .07, one(['#ffffff', '#e8dccb', '#d9c9b4']), 0, [.64, .79, .6]), put('wood', box(1.28, .5, .04, 1.5), 0, .36, .04, '#6b5340'), put('wood', box(1.28, .5, .04, 1.5), 0, 2.2, .04, '#6b5340'); else { const n = one([5, 9, 10, 11]); for (const s of [-1, 1]) { set(board(n, .6, 2.3, .06), s * .31, 1.27, .07, '#ffffff'); for (const e of [.55, 1.95]) set(board(n, .56, .13, .03), s * .31, e, .115, '#c8c8c8'); put('metal', new THREE.TorusGeometry(.055, .012, 6, 14), s * .08, 1.15, .13, '#5a5148'); } }
        if (rand() < .6) set('industrial_wall_lamp-0', 0, 2.78, .1, '#ffffff', 0, .9);
      }
      else if (r < .55) { put('cloth', drape(1.5, 2, .035, RUGS[Math.floor(rand() * 3)]), 0, 1.7, .01, '#ffffff'); put('wood', box(1.7, .06, .06, 1), 0, 2.72, .06, '#7a5230'); }
      
      else if (r < .68) { put('dark', box(.7, .8, .05), 0, 1.75, .01); for (const o of [-.21, 0, .21]) put('metal', new THREE.CylinderGeometry(.017, .017, .8, 6), o, 1.75, .06, '#554a3c'); put('stone', box(.95, .1, .2), 0, 1.3, .06); }
    }
    if (h >= 5) for (let t = -len / 2 + .8; t < len / 2 - .4; t += 1.35) { const [x, z] = at(t); if (openAt(x + nx, z + nz)) add('wood', new THREE.CylinderGeometry(.085, .085, .7, 8), x + nx * .25, h - .62, z + nz * .25, '#8d6a44', ry, Math.PI / 2); }
  }
}

function archway({ x0, x1, z0, z1, lo, hi }, tint, mat) {
  const alongX = x1 - x0 > z1 - z0, span = alongX ? x1 - x0 : z1 - z0, thick = alongX ? z1 - z0 : x1 - x0, rise = Math.min(span / 2, hi - lo - .45), s = new THREE.Shape();
  s.moveTo(-span / 2, lo); for (let k = 0; k <= 20; k++) { const a = Math.PI * (1 - k / 20); s.lineTo(Math.cos(a) * span / 2, lo + Math.sin(a) * rise); } s.lineTo(span / 2, hi); s.lineTo(-span / 2, hi); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 2 }); g.translate(0, 0, -thick / 2); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
  const x = (x0 + x1) / 2, z = (z0 + z1) / 2, ry = alongX ? 0 : Math.PI / 2; add(mat, g, x, 0, z, tint, ry);
  add('stone', box(span + .1, .22, thick + .22, 2), x, hi + .1, z, '#e8ddca', ry);
  const n = Math.ceil(span / .42), P = k => { const a = Math.PI * k / n; return [-Math.cos(a) * (span / 2 + .12), lo + Math.sin(a) * (rise + .12)]; };
  for (const e of [-1, 1]) for (let k = 0; k < n; k++) { const [ax, ay] = P(k), [bx, by] = P(k + 1), c = (ax + bx) / 2, o = e * thick / 2; add('stone', box(Math.hypot(bx - ax, by - ay) * .97, .34, .1, 2), x + (alongX ? c : o), (ay + by) / 2, z + (alongX ? o : -c), k % 2 ? '#e4d8c4' : '#d6c8b0', ry, 0, Math.atan2(by - ay, bx - ax)); }
}

function palm(x, z, y, h) {
  const lean = rr(-.12, .12), lz = rr(-.12, .12); let px = x, pz = z, py = y;
  for (let k = 0; k < 9; k++) { const s = h / 9; for (let q = 0; q < 3; q++) { const r = .17 - (k + q / 3) * .006; put(onTile(new THREE.CylinderGeometry(r + .022, r - .012, s / 3 * 1.1, 10), 15, (u, v) => [u, (k * 3 + q) % 6 / 6 + v / 6]), px + lean * s * k * .16 * q / 3, py + s * (q + .5) / 3, pz + lz * s * k * .16 * q / 3, k * 3 + q, 1, q % 2 ? '#c9b8a2' : '#a8977f', lz * .6, -lean * .6); } px += lean * s * (k * .16); pz += lz * s * (k * .16); py += s; }
  const plain = () => { add('sand', new THREE.CylinderGeometry(.1, .16, h, 9), x, y + h / 2, z, '#8f7450'); }; let first = true;
  for (let k = 0; k < 26; k++) {
    const a = k * 2.4, high = k / 26, len = among(2.3, 3), lift = .95 - high * 1.55, bend = among(.9, 1.5), pos = [], uv = [], n = 7, line = []; let ox = 0, oy = 0; for (let i = 0; i <= n; i++) { line.push([ox, oy]); const s = lift - bend * (i / n) ** 1.2 * 1.35; ox += len / n * Math.cos(s); oy += len / n * Math.sin(s); }
    const twist = among(-.12, .12); for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const at = j => { const [px, py] = line[j], w = .62; return [[px, py, 0, j / n, .5], [px, py - w * .34 + s * twist, s * w, j / n, .5 + s * .5]]; }, [p, q] = at(i), [r, u] = at(i + 1); for (const [X, Y, Z, U, W] of s > 0 ? [p, q, u, p, u, r] : [p, u, q, p, r, u]) { pos.push(X, Y, Z); uv.push(U, W); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); onTile(g, 14, (u, v) => [u, v]); g.userData.leaf = true; put(g, px, py, pz, a, 1, new THREE.Color().setHSL(high > .85 ? .12 : .2, .25, among(.72, .95)), 0, 0, first ? plain : null); first = false;
  }
}

const crate = (x, y, z, s, ry) => { const c = ['#e8c793', '#d6b07a', '#c79c68'][Math.floor(rand() * 3)], t = s * .09; add('wood', box(s * .94, s * .94, s * .94, 1.9), x, y + s / 2, z, c, ry); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const cs = Math.cos(ry), sn = Math.sin(ry), p = (u, v) => [x + u * cs + v * sn, z - u * sn + v * cs], e = s / 2 - t / 2, q = p(a * e, b * e); add('wood', box(t, s, t, 1.4, true), q[0], y + s / 2, q[1], '#a9814f', ry); for (const r of [p(0, b * e), p(a * e, 0)].entries()) add('wood', r[0] ? box(t, t, s, 1.4) : box(s, t, t, 1.4), r[1][0], y + (a * b > 0 ? s - t / 2 : t / 2), r[1][1], '#a9814f', ry); } };
const plainBarrel = (x, z, h, c) => { add('metal', new THREE.CylinderGeometry(.31, .31, h, 20), x, h / 2, z, c, rr(0, 6)); for (const y of [.03, h * .34, h * .67, h - .03]) add('metal', new THREE.TorusGeometry(.312, .02, 6, 22), x, y, z, c, 0, Math.PI / 2); };
function plainBarrier(x, z, along) { const s = new THREE.Shape([[-.42, 0], [.42, 0], [.36, .28], [.16, .5], [.12, 1.05], [-.12, 1.05], [-.16, .5], [-.36, .28]].map(([a, b]) => new THREE.Vector2(a, b))), g = new THREE.ExtrudeGeometry(s, { depth: 1.94, bevelEnabled: false }); g.translate(0, 0, -.97); add('concrete', g, x, 0, z, '#d8d4c6', along ? Math.PI / 2 : 0); }

// ---------- scans of real things ----------
// props.glb holds the shapes, and all of them share one picture, so everything placed on a map is a single draw call.
// Things that stand in the way (barrels, barriers) have plain versions, in case the scans cannot be loaded.
const scans = {}, wanted = []; let scanJob = null, dice = 1; const roll = () => (dice = (dice * 48271) % 2147483647) / 2147483647, among = (a, b) => a + roll() * (b - a), one = list => list[Math.floor(roll() * list.length)];
const put = (name, x, y, z, ry = 0, size = 1, color = '#ffffff', rx = 0, rz = 0, plain = null) => wanted.push([name, x, y, z, ry, size, color, rx, rz, plain]);
function loadScans() {
  const tidy = set => m => { m.scene.updateMatrixWorld(true); m.scene.traverse(o => { if (!o.isMesh) return; const g = new THREE.BufferGeometry(), n = o.geometry.attributes.position.count, v = new THREE.Vector3(), turn = new THREE.Matrix3().getNormalMatrix(o.matrixWorld); for (const [k, d] of [['position', 3], ['normal', 3], ['uv', 2]]) { const s = o.geometry.attributes[k], a = new Float32Array(n * d); for (let i = 0; i < n; i++) { if (d === 2) { a[i * 2] = s.getX(i); a[i * 2 + 1] = s.getY(i); continue; } v.fromBufferAttribute(s, i); if (k === 'normal') v.applyMatrix3(turn).normalize(); else v.applyMatrix4(o.matrixWorld); v.toArray(a, i * 3); } g.setAttribute(k, new THREE.BufferAttribute(a, d)); } g.setIndex(o.geometry.index); g.userData.set = set; scans[o.name] = g; }); };
  return scanJob ||= Promise.all([new GLTFLoader().loadAsync('props.glb').then(tidy('scans')), new GLTFLoader().loadAsync('props2.glb').then(tidy('scans2'))]).then(() => true, () => { scanJob = null; return false; });
}
function scanLook(set, low) {
  // Leaves need see-through edges and both sides drawn, which is slow, so they are kept apart from everything solid
  const key = set + (low ? 1 : 0); if (made[key]) return made[key]; if (set.endsWith('-leaf')) { const m = made[key] = scanLook(set.slice(0, -5), low).clone(); m.alphaTest = .4; m.side = THREE.DoubleSide; return lit(m); } const file = set === 'scans' ? 'props' : 'props2', get = (n, colour) => { const t = new THREE.Texture(); t.flipY = false; t.anisotropy = low ? 2 : 8; if (colour) t.colorSpace = THREE.SRGBColorSpace; const job = new THREE.ImageLoader().loadAsync(`surfaces/${file}-${n}.webp`).then(i => { t.image = i; t.needsUpdate = true; }, () => { delete made[key]; }).finally(() => waiting.delete(job)); waiting.add(job); return t; };
  const rough = get('r'); return made[key] = lit(new THREE.MeshStandardMaterial({ map: get(low ? 1024 : 2048, true), normalMap: get('n'), roughnessMap: rough, metalnessMap: rough, metalness: .4, vertexColors: true, }));
}
// Flat things made from one of the photos in the second picture: `n` is its place, counted from the top left
const onTile = (g, n, fit) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) { const [u, v] = fit(uv.getX(i), uv.getY(i), i); uv.setXY(i, (n % 4 + .01 + .98 * u) / 4, ((n >> 2) + .01 + .98 * (1 - v)) / 4); } return g; };
function board(n, w, h, d, size = 1.6) { const g = new THREE.BoxGeometry(w, h, d), N = g.attributes.normal, a = Math.min(1, w / size), b = Math.min(1, h / (size * 1.5)), ou = roll() * (1 - a), ov = roll() * (1 - b); return onTile(g, n, (u, v, i) => [ou + u * (Math.abs(N.getX(i)) > .5 ? .04 : a), ov + v * (Math.abs(N.getY(i)) > .5 ? .04 : b)]); }
// The shape of a scanned rock, covered in the rock photo so that it stays sharp at any size
function rocky(name, size, span) {
  let g = scans[name].clone(); g.scale(...size); g.computeVertexNormals(); g = g.toNonIndexed(); const p = g.attributes.position, uv = g.attributes.uv, a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0);
  for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2); const n = b.clone().sub(a).cross(c.clone().sub(a)), x = Math.abs(n.x), y = Math.abs(n.y), z = Math.abs(n.z); [a, b, c].forEach((q, k) => uv.setXY(i + k, (y > x && y > z ? q.x : x > z ? q.z : q.x) / span, (y > x && y > z ? q.z : q.y) / span)); } return g;
}

// Everyday clutter where nobody walks: at the foot of walls, on walls out of reach, and small stones on the ground
function clutter(kind) {
  const taken = doors.slice();
  for (let j = 1; j < M.GD - 1; j++) for (let i = 1; i < M.GW - 1; i++) {
    if (!M.isOpen(i, j)) continue; const y = M.cellHeight(i, j), x = i * 2 + 1, z = j * 2 + 1;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const wall = M.cellHeight(i + a, j + b); if (M.isOpen(i + a, j + b) || wall < 2.5 || M.MAP.cover.some(([cx, cz, w, d]) => i + a >= cx && i + a < cx + w && j + b >= cz && j + b < cz + d)) continue;
      const ry = Math.atan2(-a, -b), t = among(-.6, .6), at = out => [x + a * (1 - out) + (b ? t : 0), z + b * (1 - out) + (a ? t : 0)], spot = (n, out, up, turn, size, c) => { const [px, pz] = at(out); put(n, px, y + up, pz, ry + turn, size, c); };
      if (noise(x * .21, z * .21, 64) > (kind === 'port' ? .5 : .4)) for (let q = 0; q < 3; q++) if (roll() < .72) { const [px, pz] = at(among(.02, .2)), along = among(-.45, .45); tuft(px + (b ? along : 0), y, pz + (a ? along : 0), among(.6, 1.35) * (kind === 'port' ? .7 : 1), one(kind === 'port' ? ['#c4cc98', '#d6cc9c', '#aab88a'] : ['#efe0b4', '#dccb98', '#cfc590'])); }
      if (roll() < .5) { const [px, pz] = at(among(.06, .2)); put('namaqualand_rocks_01-' + Math.floor(roll() * 4), px, y - .02, pz, among(0, 6), among(.4, 1), kind === 'port' ? '#c8c8c4' : '#ffe9c8'); }
      if (taken.some(([q, w, near]) => Math.hypot(q - x - a, w - z - b) < (near || 4.6))) continue; const r = roll(); if (r > .62) continue; taken.push([x + a, z + b]);
      if (wall >= 5 && kind !== 'fort' && r < .2) { spot('exterior_aircon_unit-0', .17, wall - 3.55, 0, 1, one(['#ffffff', '#efe6d4', '#e6d8bd'])); continue; }
      if (kind === 'fort') { if (r < .16) spot('planter_pot_clay-0', .24, 0, among(0, 6), among(1.4, 2.1)); else if (r < .34) spot('old_military_crate-0', .24, 0, among(-.08, .08), 1); else if (r < .5) spot(one(['shrub_02-0', 'shrub_02-1', 'shrub_02-3']), .1, -.05, among(0, 6), among(.4, .7), '#e8d8a8'); else spot('metal_jerrycan-0', .2, 0, among(-.3, .3), 1, '#8c9470'); continue; }
      if (r < .28) spot(r < .1 ? 'utility_box_02-0' : r < .16 ? 'metal_trash_can-0' : r < .2 ? 'wooden_ladder-0' : r < .24 ? 'ammo_box-0' : 'utility_box_02-0', .24, 0, 0, 1, one(['#ffffff', '#e8e0cc'])); else if (r < .34) { spot('propane_tank-0', .2, 0, among(0, 6), 1.1, one(['#ffffff', '#a8c0d8'])); } else if (r < .4) spot('metal_jerrycan-0', .16, 0, among(-.3, .3), 1, one(['#ffffff', '#8c9470']));
      else if (r < .46) { spot('cardboard_box_01-0', .24, 0, among(-.2, .2), 1.05); if (roll() < .6) spot('cardboard_box_01-0', .22, .355, among(-.5, .5), .85); } else if (r < .5) spot('plastic_crate_02-0', .24, 0, among(-.1, .1), 1); else if (r < .54) { const [px, pz] = at(.16); put('old_tyre-0', px, y, pz, ry, 1.1, '#ffffff', -.22); }
      else if (kind === 'port') spot('old_military_crate-0', .24, 0, 0, 1); else if (r < .59) { spot('planter_pot_clay-0', .24, 0, among(0, 6), 1.7); spot('shrub_02-3', .24, .3, among(0, 6), .5, '#f0e8a0'); } else spot('plastic_monobloc_chair_01-0', .34, 0, among(-.3, .3), .95);
    }
    if (kind !== 'port' && roll() < .3) put('namaqualand_rocks_01-' + Math.floor(roll() * 4), x + among(-.9, .9), y - .015, z + among(-.9, .9), among(0, 6), among(.18, .4), '#ffe9c8'); if (kind !== 'port' && noise(x * .13 + 9, z * .13, 64) > .56 && roll() < .5) tuft(x + among(-.9, .9), y, z + among(-.9, .9), among(.45, .8), one(['#e6d6a8', '#d8c690'])); if (roll() < .035) put('dry_branches_medium_01-' + Math.floor(roll() * 3), x + among(-.8, .8), y - .01, z + among(-.8, .8), among(0, 6), among(.4, .7));
  }
  if (kind !== 'port') for (const [cx, cz, , , h, k] of M.COVER) if (k === 'palm') for (let q = 0; q < 3; q++) put('shrub_02-' + q, cx * 2 + 1 + among(-.5, .5), h - .05, cz * 2 + 1 + among(-.5, .5), among(0, 6), among(.4, .6), '#f0e8a0');
}
// Puts everything asked for on the map, once the scans are here
function placeScans(scene, low, stale) {
  const list = wanted.splice(0), build = ok => {
    if (stale()) return; for (const [what, x, y, z, ry, size, c, rx, rz, plain] of list) {
      const s = Array.isArray(size) ? size : [size, size, size]; if (!ok) { plain?.(); continue; }
      if (typeof what !== 'string') add(what.userData.leaf ? 'scans2-leaf' : 'scans2', what, x, y, z, c, ry, rx, rz, s); else if (what[0] === '=') add('rock', rocky(what.slice(1), s, 7), x, y, z, c, ry, rx, rz); else if (scans[what]) add(scans[what].userData.set + (what.startsWith('shrub') ? '-leaf' : ''), scans[what], x, y, z, c, ry, rx, rz, s);
    }
    pour(scene, k => k.startsWith('scans') ? scanLook(k, low) : material(k, low));
  };
  if (scans['barrel_03-0'] && scans['cement_bag-0']) return build(true); const job = loadScans().then(build).finally(() => waiting.delete(job)); waiting.add(job); scanLook('scans', low); scanLook('scans2', low);
}

function cover([cx, cz, w, d, h, kind]) {
  const x = (cx + w / 2) * 2, z = (cz + d / 2) * 2, W = w * 2, D = d * 2;
  if (kind === 'rock') { for (let i = 0; i < w; i++) { const bx = cx * 2 + 1 + i * 2; put('namaqualand_boulder_03-0', bx, -.08, z, Math.PI / 2 * Math.floor(roll() * 4) + among(-.15, .15), [.8, (h + .15) / 1.45 * among(.96, 1.06), .68], one(['#f2e9e0', '#e4d8cc']), 0, 0, () => boulder(bx, h * .38, z, 1.18, '#c99a80', h * .62, 3)); } put('namaqualand_boulder_05-0', x + .8, -.06, z + .75, among(0, 6), among(.5, .8), '#e8c4ac'); put('namaqualand_boulder_02-0', x - .5, -.1, z - .55, among(0, 6), .55, '#f0d2be'); }
  if (kind === 'barrier') { const long = W > D, L = Math.max(W, D), n = L / 2; for (const row of [-.6, .6]) for (let k = 0; k < n; k++) { const q = -L / 2 + 1 + k * 2, bx = long ? x + q : x + row, bz = long ? z + row : z + q; put('concrete_road_barrier_02-0', bx, 0, bz, (long ? 0 : Math.PI / 2) + (row > 0 ? Math.PI : 0) + among(-.02, .02), [1.25, .98, 1.5], '#ffffff', 0, 0, () => plainBarrier(bx, bz, long)); } }
  if (kind === 'crate') { const s = 1.78; crate(x, 0, z, s, rr(-.06, .06)); if (h > 2) crate(x + .1, s, z - .1, .92, rr(-.4, .4)); else if (roll() < .55) put('old_military_crate-' + (roll() < .4 ? 1 : 0), x + among(-.3, .3), s, z + among(-.3, .3), among(-.5, .5)); else put('cardboard_box_01-0', x + among(-.4, .4), s, z + among(-.4, .4), among(0, 6), 1.1); }
  if (kind === 'barrel') { for (let i = 0; i < w * 2; i++) for (let j = 0; j < 2; j++) if (i + j < 3 || roll() < .5) { const bx = cx * 2 + .52 + i * .94 + among(-.03, .03), bz = cz * 2 + .52 + j * .94 + among(-.03, .03), blue = roll() < .5; put(blue ? 'barrel_03-0' : 'Barrel_01-0', bx, 0, bz, among(0, 6), blue ? h / .93 : h / .9, blue ? one(['#ffffff', '#c9d0b0', '#ffffff']) : one(['#ffffff', '#e8d8c8']), 0, 0, () => plainBarrel(bx, bz, h, '#4f7f8c')); } }
  if (kind === 'sand') { const g = new THREE.CapsuleGeometry(.17, .42, 3, 8); for (let r = 0; r < 5; r++) for (const row of [-1, 0, 1]) for (let i = 0, n = Math.ceil(W / .62 - (r % 2)); i < n; i++) { if (!row && r < 4 && i && i < n - 1) continue; const bx = cx * 2 + .36 + i * .62 + (r % 2) * .31, by = (h > 1.5 ? .9 : 0) + r * .215, bz = z + row * (.52 - r * .06), c = one(['#ffffff', '#ece4d6', '#ddd3c2', '#f6ecd8']); put('cement_bag-0', bx, by - .012, bz, Math.PI / 2 + among(-.15, .15) + (roll() < .5 ? Math.PI : 0), [among(.98, 1.1), among(1.32, 1.42), among(.93, 1)], c, among(-.05, .05), among(-.04, .04), () => add('cloth', g, bx, by + .13, bz, '#cdb185', 0, 0, Math.PI / 2, [.82, 1, 1.35])); } }
  if (kind === 'palm') { add('blocks', box(1.96, h, 1.96, 2), x, h / 2, z, '#e4dacb'); add('sand', box(1.6, .04, 1.6, 4), x, h + .01, z, '#a98f68'); palm(x, z, h - .1, 5); }
  if (kind === 'stall') {
    add('wood', box(W - .3, .08, D - .3, 1.6), x, 1, z, '#c39a66'); add('cloth', box(W - .4, .96, D - .4, 2), x, .48, z, '#8d3f2e');
    for (const a of [-1, 1]) for (const b of [-1, 1]) add('wood', new THREE.CylinderGeometry(.05, .05, 2.4 + b * .15, 8), x + a * (W / 2 - .12), 1.2, z + b * (D / 2 - .12), '#8a6440');
    const n = 8; for (let i = 0; i < n; i++) add('cloth', box((W + .5) / n, .03, D + .7, 3), x - W / 2 - .25 + (i + .5) * (W + .5) / n, 2.42, z, i % 2 ? '#efe2c4' : '#b4472f', 0, -.12);
    for (let i = 0; i < 5; i++) { const px = x - W / 2 + .5 + i * .75; add('wood', box(.62, .16, .9, 1), px, 1.12, z, '#a77d4b'); for (let k = 0; k < 12; k++) add('leaf', new THREE.SphereGeometry(.085, 8, 6), px + rr(-.22, .22), 1.24 + rr(0, .05), z + rr(-.36, .36), ['#d9732a', '#b83a24', '#cfae3a', '#7c8f3a', '#5b2f45'][i]); }
    add('wood', box(W - .5, 1.3, .06, 1.6), x, 1.7, z, '#9a7347');
  }
}

// ---------- other building kinds ----------
const PAINT = ['#b5482f', '#2f6f8f', '#c9962f', '#4c7a53'];
// A flat sheet standing upright and facing forward, for steel that `ribbed` folds while drawing. `fit` places a picture over the whole sheet.
function sheet(w, h, fit = null) {
  const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv, off = rand(); for (let i = 0; i < 4; i++) uv.setXY(i, fit ? fit[0] + uv.getX(i) * fit[2] : off + uv.getX(i) * w / 2, fit ? fit[1] + uv.getY(i) * fit[3] : uv.getY(i) * h / 2);
  if (fit) g.setAttribute('color', new THREE.Float32BufferAttribute([0, 1, 2, 3].flatMap(() => [fit[2] / w, 1, 1]), 3)); return g;
}
// What is painted on containers: a shipping line (all made up), a number, and rust that has run down from scrapes
function markings() {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d'); let s = 99; const R = () => (s = s * 48271 % 2147483647) / 2147483647;
  ['OSTREN', 'VALMORA', 'KESTRA', 'DUNMARR'].forEach((name, k) => { g.save(); g.translate(0, k * 256); g.fillStyle = 'rgba(238,236,226,.86)'; g.textBaseline = 'top'; g.font = 'bold 92px Arial, Helvetica, sans-serif'; [...name].reduce((x, l) => { g.fillText(l, x, 34); return x + g.measureText(l).width + 9; }, 40); g.font = 'bold 30px Arial, Helvetica, sans-serif'; const id = `${name.slice(0, 3)}U ${100000 + Math.floor(R() * 899999)} ${Math.floor(R() * 9)}`; g.fillText(id, 730, 26); g.fillText('22G1', 730, 62); g.font = '17px Arial, Helvetica, sans-serif'; ['MAX GROSS   30480 KG', 'TARE              2220 KG', 'NET             28260 KG', 'CU CAP          33.2 CBM'].forEach((t, i) => g.fillText(t, 730, 108 + i * 22));
    g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 260; i++) { g.globalAlpha = R() * .8; g.fillRect(R() * 1024, R() * 256, 1 + R() * 26, 1 + R() * 2.5); } g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 24; i++) { const x = R() * 1010, y = R() ** 2 * 190, w = 2 + R() * 9, l = 30 + R() * 150, q = g.createLinearGradient(0, y, 0, y + l); q.addColorStop(0, `rgba(96,46,22,${.35 + R() * .5})`); q.addColorStop(1, 'rgba(96,46,22,0)'); g.globalAlpha = 1; g.fillStyle = q; g.fillRect(x, y, w, Math.min(l, 254 - y)); g.fillStyle = 'rgba(70,34,18,.7)'; g.beginPath(); g.ellipse(x + w / 2, y, w * .6 + R() * 5, 1 + R() * 2, 0, 0, 7); g.fill(); } g.restore(); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const faded = (hex, k) => { const c = new THREE.Color(hex), l = c.r * .3 + c.g * .5 + c.b * .2; return c.lerp(new THREE.Color(l + .12, l + .11, l + .09), k); };
function container(x, z, W, D, y, h, c, far = false) {
  const tint = far ? PAINT[c % 4] : faded(PAINT[c % 4], .12 + rand() * .3), long = W >= D; if (far) add('ribs', box(W - .08, h - .12, D - .08, 2.4), x, y + h / 2, z, tint); else {
    add('metal', box(W - .1, .04, D - .1, 2), x, y + h - .06, z, tint); for (const [nx, nz, len, out] of [[0, 1, W, D / 2], [0, -1, W, D / 2], [1, 0, D, W / 2], [-1, 0, D, W / 2]]) { const ry = Math.atan2(nx, nz), at = q => [x + nx * (out - q), y + h / 2, z + nz * (out - q)]; add('folds', sheet(len - .24, h - .26), ...at(.02), tint, ry); { const q = at(.05); add('concrete', box(nx ? .092 : len - .2, .012, nx ? len - .2 : .092, 1), q[0], y + .142, q[2], '#5a4a3a'); }   // dirt that gathers on the bottom rail
    if ((len === Math.max(W, D)) && len > 3) add('marks', sheet(len - .24, h - .26, [0, c % 4 / 4, 1, .25]), ...at(.014), '#ffffff', ry); }
  } for (const a of [-1, 1]) for (const b of [-1, 1]) add('metal', box(.14, h, .14, 1), x + a * (W / 2 - .07), y + h / 2, z + b * (D / 2 - .07), tint);
  for (const q of [.07, h - .07]) { for (const b of [-1, 1]) { add('metal', box(W, .14, .1, 2), x, y + q, z + b * (D / 2 - .05), tint); add('metal', box(.1, .14, D, 2), x + b * (W / 2 - .05), y + q, z, tint); } }
  for (const s of [-.55, -.2, .2, .55]) add('metal', new THREE.CylinderGeometry(.022, .022, h - .3, 6), long ? x + W / 2 + .02 : x + s, y + h / 2, long ? z + s : z + D / 2 + .02, '#' + new THREE.Color(tint).multiplyScalar(.7).getHexString());
}
function shed(x, z, W, D, h, c) {
  const tint = ['#9fb0b3', '#8a9a86', '#b3a488'][c % 3]; for (const [nx, nz, len, out] of [[0, 1, W, D / 2], [0, -1, W, D / 2], [1, 0, D, W / 2], [-1, 0, D, W / 2]]) add('folds', sheet(len, h - 1), x + nx * out, h / 2 + .5, z + nz * out, tint, Math.atan2(nx, nz)); add('concrete', box(W + .12, 1, D + .12, 3), x, .5, z, '#c9c5b8'); add('metal', box(W + .3, .3, D + .3, 2), x, h, z, '#5d686a'); add('concrete', box(W - .2, .1, D - .2, 4), x, h + .16, z, '#8f8d85');
  for (const [nx, nz, len, fx, fz] of [[0, 1, W, x, z + D / 2], [0, -1, W, x, z - D / 2], [1, 0, D, x + W / 2, z], [-1, 0, D, x - W / 2, z]]) { const ry = Math.atan2(nx, nz), n = Math.max(1, Math.floor(len / 5)); for (let k = 0; k < n; k++) { const t = -len / 2 + (k + .5) * len / n, px = fx + nz * t, pz = fz - nx * t; if (!openAt(px + nx, pz + nz)) continue; const o = q => [px + nx * q, pz + nz * q]; add('glass', box(2.4, .8, .04), o(.02)[0], h - 1.1, o(.02)[1], ['#ffffff', '#c8d4d0', '#9aa4a0'][k % 3], ry); for (const m of [-1.2, -.4, .4, 1.2]) add('metal', box(.07, .94, .12, 1), o(.06)[0] + nz * m, h - 1.1, o(.06)[1] - nx * m, '#a9ada6', ry); for (const v of [-.44, .44]) add('metal', box(2.6, .07, v < 0 ? .2 : .14, 1), o(.07)[0], h - 1.1 + v, o(.07)[1], '#a9ada6', ry); if (rand() < .5) { const [a, b] = o(.05); const c = PAINT[k % 4], tone = ['#a05a4a', '#5f8296', '#b0985c', '#6d8a72', '#b9b9b4'][(k + Math.floor(rand() * 5)) % 5]; for (const s of [-1, 0, 1]) put('rollershutter_door-0', a + nz * s * 1.02 + nx * .1, 0, b - nx * s * 1.02 + nz * .1, ry, [.945, 1.3, .8], tone, 0, 0, s ? null : () => add('ribs', box(3, 3, .1, 1.4, true), a, 1.5, b, c, ry)); } else { const [a, b] = o(.2); add('metal', new THREE.CylinderGeometry(.09, .09, h - .4, 8), a, h / 2, b, '#707a78'); } } }
}
function rampart(x, z, W, D, h, c) {
  const tint = ['#cfc3b6', '#c2b4a5'][c % 2]; add('blocks', box(W, h, D, 2.6), x, h / 2, z, tint); add('stone', box(W + .24, .3, D + .24, 2.6), x, h - .75, z, tint); add('blocks', box(W + .16, .7, D + .16, 2.6), x, .35, z, '#b3a290');
  if (h > 4) { const m = (px, pz) => add('stone', box(.72, .75, .72, 2), px, h + .37, pz, tint); for (let t = -W / 2 + .36; t <= W / 2 - .3; t += 1.32) for (const s of [-1, 1]) m(x + t, z + s * (D / 2 - .36)); for (let t = -D / 2 + 1.68; t <= D / 2 - 1; t += 1.32) for (const s of [-1, 1]) m(x + s * (W / 2 - .36), z + t); }
  for (const [nx, nz, len, fx, fz] of [[0, 1, W, x, z + D / 2], [0, -1, W, x, z - D / 2], [1, 0, D, x + W / 2, z], [-1, 0, D, x - W / 2, z]]) for (let t = -len / 2 + 3; t < len / 2 - 1; t += 6) { const px = fx + nz * t, pz = fz - nx * t; if (!openAt(px + nx, pz + nz)) continue; const ry = Math.atan2(nx, nz); if (rand() < .5) add('dark', box(.24, 1.1, .05), px + nx * .01, Math.min(h - 1.4, 2.9), pz + nz * .01, '#ffffff', ry); else { add('cloth', drape(1.1, 1.9, .06, rand() < .4 ? RUGS[0] : null), px + nx * .02, Math.min(h - 1.3, 2.7), pz + nz * .02, ['#8c3a2c', '#c2935a'][Math.floor(rand() * 2)], ry); add('wood', box(1.4, .07, .07, 1), px + nx * .07, Math.min(h - 1.3, 2.7) + .98, pz + nz * .07, '#6b452a', ry); } }
}
const boulder = (x, y, z, r, tint, sy = 1, fine = 2) => { let g = new THREE.IcosahedronGeometry(1, fine); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); const p = g.attributes.position, q = rand() * 50; for (let i = 0; i < p.count; i++) { const a = p.getX(i), b = p.getY(i), c = p.getZ(i), n = .78 + noise(a * 1.7 + q + 9, b * 1.7 + c * 1.3 + 9, 64) * .34 + noise(a * 4 + q + 20, (b + c) * 4 + 20, 64) * .12; p.setXYZ(i, a * n, b * n, c * n); g.attributes.uv.setXY(i, (a + c * .7) * r / 5, (b + c * .3) * r / 5); } g.computeVertexNormals(); add('rock', g, x, y, z, tint, 0, 0, 0, [r, r * sy, r]); };
const plainCliff = (x, z, W, D, h, along, len, out) => { add('rock', box(W, h, D, 7), x, h / 2, z, '#c99a80'); for (let t = -len / 2; t <= len / 2; t += 2.6) for (const [y, r] of [[1.2, 2.2], [4.4, 2.9], [7.6, 3.4]]) { const o = out * (r * 1.02 - .95 + rr(0, .5)); boulder(along ? x + t + rr(-.6, .6) : x + o, y, along ? z + o : z + t + rr(-.6, .6), r, ['#c99a80', '#bc8a70', '#d3a78c'][Math.floor(rand() * 3)], 1.05); } };
function cliff(x, z, W, D, h) {
  const along = W > D, len = along ? W : D, out = along ? Math.sign(z - 32) : Math.sign(x - 42), n = Math.ceil(len / 15); put(new THREE.BufferGeometry(), 0, 0, 0, 0, 1, '#ffffff', 0, 0, () => plainCliff(x, z, W, D, h, along, len, out)); wanted.at(-1)[0] = 'none';
  add('rock', box(W, 6, D, 7), along ? x : x + out * 1.7, 2.6, along ? z + out * 1.7 : z, '#a08c7e');
  for (let k = 0; k < n; k++) for (const up of [0, 1]) { const t = -len / 2 + (k + .5 + up * .4) * len / n, o = out * (2.35 + up * 3.4); put('=namaqualand_cliff_02-0', along ? x + t : x + o, up ? 5.4 : -.7, along ? z + o : z + t, along ? (out > 0 ? Math.PI : 0) : (out > 0 ? -Math.PI / 2 : Math.PI / 2), [(k + up) % 2 ? .95 : 1.02, up ? 1.05 : 1.3, 1.05], ['#cbb6a6', '#c0aa9a', '#d2c0b2'][(k + up) % 3]); }
}

// A photo of a real sky, turned so that its sun sits where the light comes from. It melts into the haze at the
// horizon. The computed sky behind it lights the scene, and shows until the photo has arrived.
const skies = {};
function clouds(scene, sky, kind, th, root) {
  const t = skies[kind] ||= (() => { const x = new THREE.Texture(); x.colorSpace = THREE.SRGBColorSpace; x.wrapS = THREE.RepeatWrapping; x.generateMipmaps = false; x.minFilter = THREE.LinearFilter; const job = x.job = new THREE.ImageLoader().loadAsync(`surfaces/sky-${kind}.webp`).then(i => { x.image = i; x.needsUpdate = true; return true; }, () => { delete skies[kind]; }).finally(() => waiting.delete(job)); waiting.add(job); return x; })();
  const m = new THREE.Mesh(new THREE.SphereGeometry(420, 40, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { map: { value: t }, haze: { value: root.fog.color }, sun: { value: new THREE.Vector2(...th.photo) }, at: { value: THREE.MathUtils.degToRad(th.sunAt) } },
    vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;uniform sampler2D map;uniform vec3 haze;uniform vec2 sun;uniform float at;void main(){vec3 n=normalize(d);float h=asin(clamp(n.y,-1.,1.))*.63662;
vec3 c=texture2D(map,vec2(sun.x-(atan(n.x,n.z)-at)*.159155,clamp(h,.004,.998))).rgb*sun.y;gl_FragColor=vec4(mix(haze,c,smoothstep(-.01,.16,h)),1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` })); m.position.set(M.GW, 0, M.GD); m.frustumCulled = false; m.renderOrder = -1; m.visible = false; scene.add(m); t.job.then(ok => { if (ok) { m.visible = true; sky.visible = false; } });
}

const NEAR = 18;                     // where the haze in the air starts, in metres
const THEMES = {
  town: { expose: 0.57, open: [1.5, 1.45, 1.5], sunUp: 43, sunAt: 38, photo: [.595, 2.7], haze: 3.2, blue: 1.1, fog: 0xdccfb6, far: 420, light: 0xfff0d8, power: 5.2, sky: 1, ground: ['sand', '#e9e6e2'], floor: ['paving', '#dcdad6'], tint: PLASTER, dirt: '#b08a58', dust: [.86, .7, .47] },
  port: { expose: 0.74, open: [1.4, 1.5, 1.6], sunUp: 34, sunAt: -40, photo: [.602, 1.9], haze: 7, blue: 1.6, fog: 0xc3d0d4, far: 380, light: 0xfff4e6, power: 4.6, sky: 1, ground: ['yard', '#c9c8c0'], floor: ['concrete', '#a9aba6'], tint: PLASTER, dirt: '#6f6c62', dust: [.78, .83, .85] },
  fort: { expose: 0.58, open: [1.7, 1.3, 1.1], sunUp: 36, sunAt: 58, photo: [.625, 1.9], haze: 5, blue: 2.4, fog: 0xd6b9a2, far: 400, light: 0xffeed8, power: 5.4, sky: 1, ground: ['sand', '#d6ccc2'], floor: ['paving', '#d2ccc4'], tint: ['#c9c2ba', '#bdb3a8', '#d2ccc4'], dirt: '#93806c', dust: [.8, .47, .3] },
};
export function buildTown(root, renderer, low) {
  seed = 7; dice = 4321; wanted.length = doors.length = 0; let gone = false; const scene = new THREE.Group(), th = THEMES[M.MAP.theme], kind = M.MAP.theme; setGlow(kind, th); root.add(scene); shadeMap(); shade.dirt.value.set(th.dirt);
  const LX = M.GW * 2, LZ = M.GD * 2;
  // Sky and light
  renderer.toneMappingExposure = th.expose;
  root.fog = new THREE.Fog(th.fog, NEAR, th.far);
  const sky = new Sky(), dir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - th.sunUp), THREE.MathUtils.degToRad(th.sunAt)), u = sky.material.uniforms; sky.scale.setScalar(900); u.turbidity.value = th.haze; u.rayleigh.value = th.blue; u.mieCoefficient.value = .004; u.mieDirectionalG.value = .8; u.sunPosition.value.copy(dir);
  const es = new THREE.Scene(); es.add(sky); const ground = new THREE.Mesh(new THREE.CircleGeometry(400, 24), new THREE.MeshBasicMaterial({ color: 0x9a7b54 })); ground.rotation.x = -Math.PI / 2; ground.position.y = -3; es.add(ground);
  const pm = new THREE.PMREMGenerator(renderer); const env = pm.fromScene(es, 0, .1, 1000); root.environment = env.texture; pm.dispose(); scene.add(sky); clouds(scene, sky, kind, th, root);
  const sun = new THREE.DirectionalLight(th.light, th.power); sun.position.set(LX / 2 + dir.x * 90, dir.y * 90, LZ / 2 + dir.z * 90); sun.target.position.set(LX / 2, 0, LZ / 2); scene.add(sun, sun.target);
  sun.castShadow = true; sun.shadow.mapSize.setScalar(low ? 2048 : 4096); sun.shadow.bias = -.00008; sun.shadow.normalBias = .04; Object.assign(sun.shadow.camera, { left: -54, right: 54, top: 46, bottom: -46, near: 20, far: 170 });

  // Ground: sand everywhere, worn paving in the spawn squares and the middle
  const flat = (w, d, tile) => { const g = new THREE.PlaneGeometry(w, d), uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) * w / tile, uv.getY(i) * d / tile); return g; };
  add(th.ground[0], flat(700, 700, 6), LX / 2, -.02, LZ / 2, th.ground[1], 0, -Math.PI / 2);
  for (const [x, z, w, d] of { town: [[15, 7, 12, 12], [2, 4, 6, 5], [9, 17, 24, 2], [15, 22, 12, 4]], port: [[13, 9, 16, 14], [1, 15, 40, 2]], fort: [[15, 10, 12, 11], [19, 21, 4, 5], [19, 6, 4, 4]] }[kind]) add(th.floor[0], flat(w * 2, d * 2, 5), (x + w / 2) * 2, 0, (z + d / 2) * 2, th.floor[1], 0, -Math.PI / 2);

  for (const [cx, cz, w, d, h, c, k] of M.BUILDINGS) {
    const x = (cx + w / 2) * 2, z = (cz + d / 2) * 2, W = w * 2, D = d * 2, tint = PLASTER[c];
    if (k === 'box') { for (let y = 0; y < h - .5; y += 2.6) container(x + (y ? .12 : 0), z, W, D, y, 2.6, c + (y ? 1 : 0)); continue; } if (k === 'shed') { shed(x, z, W, D, h, c); continue; } if (k === 'wall') { rampart(x, z, W, D, h, c); continue; } if (k === 'cliff') { cliff(x, z, W, D, h); continue; }
    add('plaster', worn(W, h, D), x, h / 2, z, tint); add('blocks', worn(W + .1, .5, D + .1, 2.4), x, .25, z, '#d8ccb8');
    add('plaster', box(W + .24, .3, D + .24), x, h + .1, z, tint); add('plaster', box(W - .5, .06, D - .5), x, h + .26, z, '#c9ab7a'); facade(x, z, W, D, h, tint);
    if (h >= 6 && w > 3) { add('plaster', box(W * .5, 2.4, D * .55), x - W * .15, h + 1.2, z, PLASTER[(c + 1) % 3]); if (rand() < .6) add('metal', new THREE.CylinderGeometry(.6, .6, 1.2, 16), x + W * .28, h + .8, z + D * .2, '#8fa0a0'); }
  }
  M.SLABS.forEach((s, k) => archway(s, th.tint[M.ARCHES[k][6]], kind === 'fort' ? 'blocks' : 'plaster'));
  for (const [cx, cz, w, d, h] of M.PLATFORMS) add(kind === 'fort' ? 'blocks' : 'stone', box(w * 2, h, d * 2, 3), (cx + w / 2) * 2, h / 2, (cz + d / 2) * 2, { town: '#efdcb8', port: '#b9b6aa', fort: '#d2b29c' }[kind]);
  M.COVER.forEach(cover); M.PALMS.forEach(([x, z]) => palm(x * 2, z * 2, 0, rr(7, 9.5)));

  if (kind === 'town') {
  // Lines strung across the streets
  const line = (a, b, sag, flags) => { const mid = a.clone().lerp(b, .5); mid.y -= sag; const cv = new THREE.QuadraticBezierCurve3(a, mid, b); add('dark', new THREE.TubeGeometry(cv, 16, .014, 4), 0, 0, 0); if (flags) for (let k = 1; k < 12; k++) { const p = cv.getPoint(k / 12), g = drape(.42, .55, .05); add('cloth', g, p.x, p.y - .28, p.z, ['#b4472f', '#e9d9b4', '#3f7480', '#cf9434'][k % 4], Math.atan2(b.x - a.x, b.z - a.z) + Math.PI / 2, rr(-.15, .15)); } };
  line(V(30, 5, 26), V(38, 4.7, 27), .5, 1); line(V(46, 4.7, 28), V(54, 5.3, 27), .5, 1); line(V(30, 5, 42), V(54, 6, 43), .9, 1); line(V(2, 5, 40), V(18, 5, 41), .6, 1); line(V(66, 6, 42), V(82, 5, 43), .6, 1); line(V(2, 5.6, 31), V(18, 6, 30), .5); line(V(66, 5.5, 32), V(82, 6, 30), .5); line(V(26, 5.2, 12), V(56, 4.8, 13), 1.1);

  // Rooftops, domes and a tower beyond the walls
  for (let k = 0; k < 54; k++) { const a = k / 54 * 6.283 + rr(-.05, .05), r = rr(56, 104), x = LX / 2 + Math.cos(a) * r * 1.12, z = LZ / 2 + Math.sin(a) * r * .98, w = rr(8, 15), h = rr(5, 12); if (x > -8 && x < LX + 8 && z > -8 && z < LZ + 8) continue; add('plaster', box(w, h, rr(8, 14)), x, h / 2, z, PLASTER[k % 3], rr(-.2, .2)); add('plaster', box(w * .5, 2.6, 5), x, h + 1.3, z, PLASTER[(k + 1) % 3]); for (let q = -1; q < 2; q++) add('dark', box(.9, 1.2, 15), x + q * w * .28, h * .62, z); if (k % 9 === 4) { add('plaster', new THREE.SphereGeometry(w * .34, 24, 12, 0, 6.3, 0, 1.6), x, h, z, '#d8cfae'); } }
  const tx = LX / 2 + 16, tz = -30; add('plaster', new THREE.CylinderGeometry(2.3, 2.9, 24, 20), tx, 12, tz, '#ecd9b2'); add('stone', new THREE.CylinderGeometry(3.3, 2.7, 1, 20), tx, 24, tz); add('plaster', new THREE.CylinderGeometry(1.7, 1.8, 5, 16), tx, 27, tz, '#ecd9b2'); add('metal', new THREE.SphereGeometry(1.9, 20, 12, 0, 6.3, 0, 1.6), tx, 29.4, tz, '#7fa39b');
  }
  if (kind === 'port') {
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(700, 300), new THREE.MeshStandardMaterial({ color: 0x2f5963, roughness: .18, metalness: .1 })); sea.rotation.x = -Math.PI / 2; sea.position.set(LX / 2, .02, -164); scene.add(sea);
    for (const cx of [4, 46, 84]) { const c = '#b9713a', z = -12, rod = (x0, y0, z0, x1, y1, z1, t, col) => { const d = V(x1 - x0, y1 - y0, z1 - z0), g = box(t, d.length(), t, 1); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())); add('metal', g, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, col); }; for (const b of [-6, 6]) { rod(cx - 5, 13, z + b, cx + 5, 25, z + b, .4, c); rod(cx + 5, 13, z + b, cx - 5, 25, z + b, .4, c); } for (const a of [-5, 5]) { rod(cx + a, 9, z - 6, cx + a, 9, z + 6, .7, c); rod(cx + a, 9, z - 6, cx + a, 25, z + 6, .35, c); } for (const a of [-2.9, 2.9]) for (const y of [28.1, 28.7]) rod(cx + a, y, z - 41, cx + a, y, z + 17, .07, '#d8d2c0'); for (let q = -41; q <= 17; q += 2.9) for (const a of [-2.9, 2.9]) rod(cx + a, 27.4, z + q, cx + a, 28.7, z + q, .06, '#d8d2c0'); for (let q = -40; q < 16; q += 4) rod(cx - 2, 27, z + q, cx + 2, 27, z + q + 4, .25, c); for (const a of [-5, 5]) for (const b of [-6, 6]) add('concrete', box(.9, 26, .9, 2), cx + a, 13, z + b, c); for (const b of [-6, 6]) add('concrete', box(11, 1, 1, 2), cx, 25.5, z + b, c); for (const a of [-2, 2]) add('concrete', box(.8, 1.1, 58, 2), cx + a, 27, z - 12, c); add('concrete', box(5, 3, 4, 2), cx, 24, z + 4, '#e8e4d6'); add('concrete', box(.6, 13, .6, 2), cx, 33, z, c); for (const s of [-1, 1]) add('concrete', box(.14, .14, 32, 1), cx, 33, z - s * 14, '#444', 0, s * .42); }
    add('metal', box(110, 11, 18, 5), LX / 2 + 10, 3, -52, '#7a2f28'); add('metal', box(110, 1, 18.4, 5), LX / 2 + 10, 8.4, -52, '#e6e2d6'); add('concrete', box(9, 16, 16, 4), LX / 2 + 56, 16, -52, '#e6e2d6'); for (let i = 0; i < 14; i++) for (let j = 0; j < 4; j++) if (rand() < .85) container(LX / 2 - 38 + i * 6.3, -52, 6, 12, 9 + j * 2.6, 2.6, Math.floor(rand() * 4), true);
    for (let k = 0; k < 60; k++) { const s = k % 3, x = s === 0 ? rr(-46, -8) : s === 1 ? rr(LX + 8, LX + 46) : rr(-20, LX + 20), z = s === 2 ? rr(LZ + 8, LZ + 44) : rr(-2, LZ + 20); for (let j = 0; j < 1 + rand() * 4; j++) container(x, z, 6, 2.4, j * 2.6, 2.6, Math.floor(rand() * 4), true); }
    for (const [x, z] of [[14, 2.4], [70, 2.4], [2.4, 32], [81.6, 32], [30, 61.6], [56, 61.6]]) { add('metal', new THREE.CylinderGeometry(.1, .14, 11, 8), x, 5.5, z, '#8a9290'); add('metal', box(1.6, .3, .5, 1), x, 11, z, '#e8e4d6'); }
  }
  if (kind === 'fort') for (let k = 0; k < 34; k++) { const a = k / 34 * 6.283 + rr(-.06, .06), r = rr(86, 190), w = rr(12, 26), h = rr(18, 52), x = LX / 2 + Math.cos(a) * r, z = LZ / 2 + Math.sin(a) * r; for (let j = 0; j < 2; j++) put('=namaqualand_boulder_03-0', x + among(-8, 8), -2, z + among(-8, 8), among(0, 6), [w * among(.9, 1.3), h / 1.45 * (j ? .45 : .7), w * among(.7, 1)], ['#c0aa9a', '#cbb6a6'][j]); }
  if (kind !== 'port') for (let k = 0; k < 26; k++) { const a = k / 26 * 6.283, r = rr(230, 290); add('sand', new THREE.SphereGeometry(rr(34, 60), 14, 8), LX / 2 + Math.cos(a) * r, -14, LZ / 2 + Math.sin(a) * r, kind === 'fort' ? '#bc8a70' : '#d8b888', 0, 0, 0, [1.6, rr(.5, .85), 1]); }

  // Site letters painted on the floor
  for (const s of M.SITES) { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.strokeStyle = g.fillStyle = '#b5281c'; g.lineWidth = 16; g.beginPath(); g.arc(128, 128, 104, 0, 7); g.stroke(); g.font = '900 150px Impact, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.name, 128, 138); g.globalCompositeOperation = 'destination-out'; for (let k = 0; k < 900; k++) { g.globalAlpha = Math.random() * .8; g.fillRect(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 5, 2); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const x = (s.x + s.w / 2) * 2, z = (s.z + s.d / 2) * 2, m = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: 1 })); m.rotation.x = -Math.PI / 2; m.position.set(x, M.heightAt(x, z) + .012, z); m.receiveShadow = true; scene.add(m); }

  pour(scene, k => material(k, low));
  clutter(kind); placeScans(scene, low, () => gone);
  // Storm light: a sky-coloured shell that fades in while a storm passes
  const veil = new THREE.Mesh(new THREE.SphereGeometry(360, 20, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(...th.dust), side: THREE.BackSide, transparent: true, opacity: 0, depthWrite: false, fog: false })); veil.position.set(LX / 2, 0, LZ / 2); veil.visible = false; scene.add(veil);
  const clear = new THREE.Color(th.fog), thick = new THREE.Color(...th.dust);
  return { sun, dust: th.dust, map: M.MAP, storm(k) { veil.visible = k > .01; veil.material.opacity = k; root.fog.color.copy(clear).lerp(thick, k); root.fog.near = NEAR * (1 - k) + 1; root.fog.far = th.far * (1 - k) ** 2 + 24; sun.intensity = th.power * (1 - k * .75); }, dispose() { gone = true; root.remove(scene); scene.traverse(o => { if (o.geometry) o.geometry.dispose(); }); env.dispose(); sun.shadow.map?.dispose(); } };
}
