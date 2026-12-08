import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as S from './shaders.js';
import { createClient } from '@supabase/supabase-js';
import { initMusic, setInside, motion, lean, station, satellite, launch } from './music.js';

const VERSION = '20261208m';
const FAMOUS = 'drircade';
const SITES = [
  { slug: 'drircade', name: 'drircade', about: 'Arcade de mini-jogos', lat: 41.44, lon: -8.29, color: 0xffc35a },
  { slug: 'worstanswerwins', name: 'Worst Answer Wins', about: 'Jogo de festa com código de sala', lat: 18.2, lon: 42.6, color: 0xff5f8f },
  { slug: 'streakwall', name: 'Streak Wall', about: 'Streaks diárias de código', lat: -24.8, lon: 112.4, color: 0x7dff9b },
  { slug: 'roomdesigner', name: 'The Room Designer', about: 'Desenha o teu quarto em 3D', lat: -31.6, lon: -68.3, color: 0xa98bff },
  { slug: 'driprints', name: 'DriPrints', about: 'Objetos úteis, impressos em 3D', lat: 6.4, lon: -141.7, color: 0x5ee7ff },
];
const FAMOUS_I = SITES.findIndex((s) => s.slug === FAMOUS);

const D2R = Math.PI / 180;
const dirFrom = (lat, lon) => {
  const a = lat * D2R, b = lon * D2R;
  return new THREE.Vector3(Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b));
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const coord = (s) => `${Math.abs(s.lat).toFixed(2)}${s.lat >= 0 ? 'N' : 'S'} ${Math.abs(s.lon).toFixed(2)}${s.lon >= 0 ? 'E' : 'W'}`;
const $ = (q) => document.querySelector(q);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------------- renderer ---------------- */
const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const PR = Math.min(devicePixelRatio || 1, 1.75);
renderer.setPixelRatio(PR);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 200);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.28;

const SUN = new THREE.Vector3(-1.0, 0.32, 0.42).normalize();
const sunLight = new THREE.DirectionalLight(0xfff3e4, 3.2);
sunLight.position.copy(SUN).multiplyScalar(10);
scene.add(sunLight, new THREE.AmbientLight(0x6080ff, 0.08));

/* ---------------- baked textures ---------------- */
function bake(frag, w, h, uniforms = {}, type = THREE.UnsignedByteType) {
  const rt = new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  rt.texture.wrapS = THREE.RepeatWrapping;
  const mat = new THREE.ShaderMaterial({ vertexShader: S.QUAD_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const sc = new THREE.Scene();
  sc.add(quad);
  const tm = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(rt);
  renderer.render(sc, new THREE.Camera());
  renderer.setRenderTarget(null);
  renderer.toneMapping = tm;
  mat.dispose(); quad.geometry.dispose();
  return rt.texture;
}
const siteDirs = SITES.map((s) => dirFrom(s.lat, s.lon));
const planetTex = bake(S.BAKE_PLANET, 2048, 1024, { sites: { value: siteDirs } }, THREE.HalfFloatType);
const cloudTex = bake(S.BAKE_CLOUDS, 2048, 1024);
const skyTex = bake(S.BAKE_NEBULA, 1024, 512);

/* ---------------- sky ---------------- */
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(90, 48, 24),
  new THREE.ShaderMaterial({ vertexShader: S.SKY_VERT, fragmentShader: S.SKY_FRAG, uniforms: { map: { value: skyTex } }, side: THREE.BackSide, depthWrite: false })
);
scene.add(sky);

const starU = { time: { value: 0 }, pr: { value: PR } };
{
  const N = 5200, pos = new Float32Array(N * 3), size = new Float32Array(N), seed = new Float32Array(N), tint = new Float32Array(N * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    v.randomDirection().multiplyScalar(80);
    pos.set([v.x, v.y, v.z], i * 3);
    const r = Math.random();
    size[i] = r > 0.985 ? 3.6 + Math.random() * 2 : 0.9 + Math.pow(Math.random(), 3) * 2.4;
    seed[i] = Math.random();
    const c = new THREE.Color().setHSL(0.55 + (Math.random() - 0.5) * 0.25, 0.4 * Math.random(), 0.75 + Math.random() * 0.25);
    tint.set([c.r, c.g, c.b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  g.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
  scene.add(new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: S.STAR_VERT, fragmentShader: S.STAR_FRAG, uniforms: starU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
}

/* ---------------- planet ---------------- */
const planet = new THREE.Group();
scene.add(planet);
const sphereGeo = new THREE.SphereGeometry(1, 192, 128);

const planetU = { map: { value: planetTex }, sunObj: { value: new THREE.Vector3() }, camObj: { value: new THREE.Vector3() }, time: { value: 0 }, lightsBoost: { value: 1 } };
const surface = new THREE.Mesh(sphereGeo, new THREE.ShaderMaterial({ vertexShader: S.PLANET_VERT, fragmentShader: S.PLANET_FRAG, uniforms: planetU }));
planet.add(surface);

const cloudU = { map: { value: cloudTex }, sunObj: { value: new THREE.Vector3() } };
const clouds = new THREE.Mesh(sphereGeo, new THREE.ShaderMaterial({ vertexShader: S.PLANET_VERT, fragmentShader: S.CLOUD_FRAG, uniforms: cloudU, transparent: true, depthWrite: false }));
clouds.scale.setScalar(1.014);
planet.add(clouds);

const atmo = new THREE.Mesh(
  new THREE.SphereGeometry(1, 96, 64),
  new THREE.ShaderMaterial({ vertexShader: S.ATMO_VERT, fragmentShader: S.ATMO_FRAG, uniforms: { sunDir: { value: SUN } }, side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })
);
atmo.scale.setScalar(1.11);
scene.add(atmo);

const ringU = { sunDir: { value: SUN }, inner: { value: 1.55 }, outer: { value: 2.35 }, time: { value: 0 } };
const ring = new THREE.Mesh(
  new THREE.RingGeometry(1.55, 2.35, 256, 1),
  new THREE.ShaderMaterial({ vertexShader: S.RING_VERT, fragmentShader: S.RING_FRAG, uniforms: ringU, transparent: true, depthWrite: false, side: THREE.DoubleSide })
);
ring.rotation.x = -Math.PI / 2;
planet.add(ring);

/* orbital traffic */
const trafficU = { time: { value: 0 }, pr: { value: PR } };
{
  const N = 520, orbit = new Float32Array(N * 4), speed = new Float32Array(N), tint = new Float32Array(N * 3), pos = new Float32Array(N * 3);
  const lanes = [[1.12, 0.35, 0.2], [1.2, -0.5, 1.6], [1.34, 1.1, 2.6], [1.45, 0.08, 0.0], [1.95, 0.0, 0.0]];
  for (let i = 0; i < N; i++) {
    const l = lanes[i % lanes.length];
    orbit.set([l[0] + (Math.random() - 0.5) * 0.015, l[1], l[2], Math.random() * Math.PI * 2], i * 4);
    speed[i] = (0.05 + Math.random() * 0.04) * (i % 2 ? 1 : 0.8) / l[0];
    const c = Math.random() < 0.7 ? [0.4, 0.9, 1.0] : [1.0, 0.75, 0.4];
    tint.set(c, i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('orbit', new THREE.BufferAttribute(orbit, 4));
  g.setAttribute('speed', new THREE.BufferAttribute(speed, 1));
  g.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
  const pts = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: S.TRAFFIC_VERT, fragmentShader: S.TRAFFIC_FRAG, uniforms: trafficU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  pts.frustumCulled = false;
  scene.add(pts);
}

/* satellites */
const metal = new THREE.MeshStandardMaterial({ color: 0xd9dee5, metalness: 0.85, roughness: 0.28 });
const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2a2f37, metalness: 0.8, roughness: 0.4 });
const panelMat = new THREE.MeshStandardMaterial({ color: 0x14306a, metalness: 0.6, roughness: 0.25, emissive: 0x0a1a40, emissiveIntensity: 0.6 });
const sats = [];
function makeSat(scale) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.04, 12), metal);
  body.rotation.z = Math.PI / 2;
  g.add(body);
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.001, 0.022), panelMat);
    p.position.x = s * 0.058;
    g.add(p);
  }
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.003, 8, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.4, 0.3) }));
  light.position.y = 0.014;
  g.add(light);
  g.userData.light = light;
  g.scale.setScalar(scale);
  return g;
}
for (const [r, inc, node, sp, sc] of [[1.28, 0.6, 0.4, 0.09, 1], [1.62, -0.3, 2.1, 0.06, 1.4], [1.18, 1.3, 4.0, 0.11, 0.8]]) {
  const s = makeSat(sc);
  s.userData.orbit = { r, inc, node, sp, ph: Math.random() * 6.28 };
  scene.add(s);
  sats.push(s);
}

/* ---------------- player satellites (one per drircade player) ---------------- */
// The Supabase key is never stored in this repo: it is read at runtime from drircade's own live lb.js.
const players = [];
const playerGroup = new THREE.Group();
scene.add(playerGroup);
const hashF = (str, k) => { let h = 2166136261 ^ k; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return ((h >>> 0) % 100000) / 100000; };
const satGeo = {
  body: new THREE.BoxGeometry(0.012, 0.012, 0.016),
  panel: new THREE.BoxGeometry(0.03, 0.0008, 0.01),
  light: new THREE.SphereGeometry(0.0028, 6, 6),
};
const liveCol = new THREE.Color(0.4, 3.2, 1.2), idleCol = new THREE.Color(1.4, 1.1, 0.6);
function makePlayerSat(p) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(satGeo.body, metal));
  for (const s of [-1, 1]) { const pn = new THREE.Mesh(satGeo.panel, panelMat); pn.position.x = s * 0.022; g.add(pn); }
  const light = new THREE.Mesh(satGeo.light, new THREE.MeshBasicMaterial({ color: p.live ? liveCol : idleCol, toneMapped: false }));
  light.position.y = 0.008;
  g.add(light);
  const id = p.player;
  g.userData = { p, light, orbit: { r: 1.16 + hashF(id, 1) * 0.72, inc: (hashF(id, 2) - 0.5) * 2.4, node: hashF(id, 3) * 6.283, sp: (0.05 + hashF(id, 4) * 0.05) * (hashF(id, 5) < 0.5 ? 1 : -1), ph: hashF(id, 6) * 6.283 } };
  g.scale.setScalar(0.001);
  g.userData.grow = 0;
  playerGroup.add(g);
  players.push(g);
}
const playerChip = document.createElement('div');
playerChip.id = 'players';
playerChip.innerHTML = '<i></i><b>—</b><span>jogadores em órbita</span><em></em><em class="now"></em>';
document.body.appendChild(playerChip);
const playerTip = document.createElement('div');
playerTip.id = 'ptip';
document.body.appendChild(playerTip);
// the public (publishable) key is read from drircade's own file, never stored in this repo
let sbCfg = null;
function sbConfig() {
  sbCfg ??= (async () => {
    const js = await (await fetch('./drircade/lb.js', { cache: 'no-store' })).text();
    const key = (js.match(/sb_publishable_[\w-]+/) || [])[0];
    const url = (js.match(/https:\/\/[a-z0-9]+\.supabase\.co/) || [])[0];
    if (!key || !url) throw new Error('no key');
    return { key, url };
  })().catch((e) => { sbCfg = null; throw e; });
  return sbCfg;
}
// online now: everyone with driorbit open, counted live with Realtime presence (nothing is saved)
async function startOnline() {
  try {
    const { key, url } = await sbConfig();
    const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const me = (crypto.randomUUID && crypto.randomUUID()) || String(Math.random()).slice(2);
    const ch = sb.channel('driorbit-online', { config: { presence: { key: me } } });
    const nowEl = playerChip.querySelector('.now');
    ch.on('presence', { event: 'sync' }, () => {
      const n = Object.keys(ch.presenceState()).length;
      nowEl.textContent = `${n} online agora`;
      playerChip.classList.add('on');
    });
    ch.subscribe((st) => { if (st === 'SUBSCRIBED') ch.track({ at: Date.now() }); else console.warn('[driorbit] online:', st); });
  } catch (e) { console.warn('[driorbit] online:', e.message); setTimeout(startOnline, 15000); }
}
startOnline();
async function loadPlayers() {
  try {
    const { key, url } = await sbConfig();
    const res = await fetch(`${url}/rest/v1/rpc/drc_orbit_players`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: '{}' });
    if (!res.ok) throw new Error('rpc ' + res.status);
    const rows = await res.json();
    const seen = new Map();
    for (const r of rows) if (r.id && !seen.has(r.id)) seen.set(r.id, { player: r.id, name: r.name, updated_at: r.last_seen });
    const day = Date.now() - 864e5;
    const known = new Set(players.map((g) => g.userData.p.player));
    let live = 0;
    for (const r of seen.values()) {
      const isLive = Date.parse(r.updated_at) > day;
      if (isLive) live++;
      const ex = players.find((g) => g.userData.p.player === r.player);
      if (ex) { ex.userData.p.live = isLive; ex.userData.p.name = (r.name || 'Jogador').slice(0, 24); }
      else if (players.length < 1000) makePlayerSat({ player: r.player, name: (r.name || 'Jogador').slice(0, 24), live: isLive });
    }
    playerChip.querySelector('b').textContent = seen.size;
    playerChip.querySelector('em').textContent = live ? `${live} ativos hoje` : '';
    playerChip.classList.add('on');
  } catch (e) { console.warn('[driorbit] players:', e.message); }
}
loadPlayers();
setInterval(loadPlayers, 60000);
const mouse = { x: -1e4, y: -1e4 };
let mouseSpeed = 0;
addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') {
    if (mouse.x > -1e3) mouseSpeed = Math.min(1, mouseSpeed + Math.hypot(e.clientX - mouse.x, e.clientY - mouse.y) / 900);
    mouse.x = e.clientX; mouse.y = e.clientY;
    lean((e.clientX / innerWidth) * 2 - 1);
  }
});
canvas.addEventListener('pointerleave', () => { mouse.x = mouse.y = -1e4; });
let pinned = null, pinUntil = 0, lastSatHover = null;
// click / tap a satellite: pin its name for a few seconds
canvas.addEventListener('pointerup', (e) => {
  setTimeout(() => {
    if (dragged || mode !== 'orbit') return;
    let best = null, bd = e.pointerType === 'mouse' ? 18 : 30;
    for (const s of players) {
      const u = s.userData;
      if (!u.vis) continue;
      const d = Math.hypot(u.sx - e.clientX, u.sy - e.clientY);
      if (d < bd) { bd = d; best = s; }
    }
    pinned = best;
    pinUntil = performance.now() + 5000;
    if (best) satellite(true);
  }, 0);
});
const pv = new THREE.Vector3(), camDir = new THREE.Vector3(), XA = new THREE.Vector3(1, 0, 0);
function showTip(s) {
  const u = s.userData, p = u.p;
  playerTip.textContent = p.name + (p.live ? ' · online hoje' : '');
  playerTip.style.transform = `translate3d(${(u.sx + 12).toFixed(0)}px, ${(u.sy - 26).toFixed(0)}px, 0)`;
  playerTip.classList.add('on');
}
function stepPlayers(T, dt) {
  let hover = null, bd = 16;
  camDir.copy(camera.position).normalize();
  if (pinned && performance.now() > pinUntil) pinned = null;
  for (const s of players) {
    const u = s.userData, o = u.orbit;
    u.grow = Math.min(1, u.grow + dt * 0.8);
    u.pop = (u.pop || 0) + ((s === pinned ? 1 : 0) - (u.pop || 0)) * Math.min(1, dt * 10);
    s.scale.setScalar(Math.max(0.001, easeOut(u.grow)) * (1 + u.pop * 0.8));
    const a = o.ph + T * o.sp;
    pv.set(Math.cos(a) * o.r, 0, Math.sin(a) * o.r).applyAxisAngle(XA, o.inc).applyAxisAngle(UP, o.node);
    s.position.copy(pv);
    s.lookAt(0, 0, 0);
    u.light.visible = s === pinned || (u.p.live ? Math.sin(T * 4 + o.ph) > -0.2 : Math.sin(T * 2 + o.ph) > 0.7);
    // hidden behind the planet?
    u.vis = !(pv.dot(camDir) < 0 && pv.clone().projectOnPlane(camDir).length() < 1.02);
    pv.project(camera);
    u.sx = (pv.x * 0.5 + 0.5) * view.w; u.sy = (-pv.y * 0.5 + 0.5) * view.h;
    if (!u.vis) continue;
    const d = Math.hypot(u.sx - mouse.x, u.sy - mouse.y);
    if (d < bd) { bd = d; hover = s; }
  }
  if (hover !== lastSatHover) { lastSatHover = hover; if (hover && mode === 'orbit') satellite(false); }
  if (pinned && pinned.userData.vis && mode === 'orbit') showTip(pinned);
  else if (hover && mode === 'orbit') showTip(hover);
  else playerTip.classList.remove('on');
  canvas.style.cursor = hover && mode === 'orbit' ? 'pointer' : '';
}

/* ---------------- stations (site pads) ---------------- */
const UP = new THREE.Vector3(0, 1, 0);
const pads = SITES.map((site, i) => {
  const famous = i === FAMOUS_I;
  const col = new THREE.Color(site.color);
  const g = new THREE.Group();
  g.position.copy(siteDirs[i]).multiplyScalar(1.0);
  g.quaternion.setFromUnitVectors(UP, siteDirs[i]);
  planet.add(g);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(famous ? 0.05 : 0.032, famous ? 0.056 : 0.036, 0.006, 40), darkMetal);
  base.position.y = 0.002;
  g.add(base);
  const ringMat = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(3), transparent: true, side: THREE.DoubleSide, toneMapped: false });
  const glow = new THREE.Mesh(new THREE.RingGeometry(famous ? 0.056 : 0.038, famous ? 0.061 : 0.042, 64), ringMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.0055;
  g.add(glow);
  // landing H-markings for the famous pad
  if (famous) {
    const markMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.6, 0.6), toneMapped: false });
    for (const [w, d, x] of [[0.004, 0.034, -0.011], [0.004, 0.034, 0.011], [0.022, 0.004, 0]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.001, d), markMat);
      m.position.set(x, 0.0056, 0);
      g.add(m);
    }
    // pad edge lights
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 8, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.6, 0.8), toneMapped: false }));
      l.position.set(Math.cos(a) * 0.047, 0.006, Math.sin(a) * 0.047);
      g.add(l);
    }
  }
  const beamU = { color: { value: col.clone() }, strength: { value: famous ? 1.6 : 1.1 }, time: { value: 0 } };
  const bh = famous ? 0.5 : 0.32;
  const beamGeo = new THREE.CylinderGeometry(famous ? 0.006 : 0.004, famous ? 0.006 : 0.004, bh, 12, 1, true);
  beamGeo.translate(0, bh / 2, 0);
  const beam = new THREE.Mesh(beamGeo, new THREE.ShaderMaterial({ vertexShader: S.BEAM_VERT, fragmentShader: S.BEAM_FRAG, uniforms: beamU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  if (famous) beam.position.x = 0.075;
  g.add(beam);

  // famous: rotating crown rings
  const crowns = [];
  if (famous) {
    for (let k = 0; k < 3; k++) {
      const c = new THREE.Mesh(new THREE.TorusGeometry(0.03 + k * 0.008, 0.0009, 6, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.2, 0.7), toneMapped: false, transparent: true }));
      c.rotation.x = Math.PI / 2;
      c.position.set(0.075, 0.27 + k * 0.035, 0);
      g.add(c);
      crowns.push(c);
    }
  } else {
    // small tower for regular stations
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.007, 0.05, 8), metal);
    tower.position.set(0.018, 0.028, 0.0);
    g.add(tower);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.004, 10, 10), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(4), toneMapped: false }));
    tip.position.set(0.018, 0.055, 0);
    g.add(tip);
  }
  return { g, glow, ringMat, beam, beamU, crowns, anchor: new THREE.Vector3(famous ? 0.0 : 0.0, famous ? 0.26 : 0.1, 0), hover: 0 };
});

/* ---------------- rocket ---------------- */
const rocket = new THREE.Group();
const rocketBody = new THREE.Group();
rocket.add(rocketBody);
pads[FAMOUS_I].g.add(rocket);
rocketBody.position.y = 0.013;
{
  const white = new THREE.MeshStandardMaterial({ color: 0xf1f3f6, metalness: 0.55, roughness: 0.32 });
  const prof = [[0, 0], [0.0125, 0], [0.0135, 0.004], [0.0135, 0.1], [0.0128, 0.118], [0.0102, 0.136], [0.0062, 0.152], [0.0022, 0.162], [0, 0.164]].map(([x, y]) => new THREE.Vector2(x, y));
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), white);
  rocketBody.add(body);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0137, 0.0137, 0.012, 48, 1, true), darkMetal);
  band.position.y = 0.088;
  rocketBody.add(band);
  const band2 = band.clone();
  band2.position.y = 0.02;
  band2.scale.y = 0.5;
  rocketBody.add(band2);
  const win = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 16, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.2, 3.2), toneMapped: false }));
  win.position.set(0, 0.112, 0.0118);
  win.scale.z = 0.5;
  rocketBody.add(win);
  const winRim = new THREE.Mesh(new THREE.TorusGeometry(0.0045, 0.0008, 8, 24), darkMetal);
  winRim.position.copy(win.position);
  rocketBody.add(winRim);
  // fins
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0); finShape.lineTo(0.016, -0.006); finShape.lineTo(0.016, 0.006); finShape.lineTo(0, 0.04); finShape.lineTo(0, 0);
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.0016, bevelEnabled: false });
  finGeo.translate(0, 0, -0.0008);
  const finMat = new THREE.MeshStandardMaterial({ color: 0xe23b3b, metalness: 0.4, roughness: 0.35 });
  for (let k = 0; k < 3; k++) {
    const f = new THREE.Mesh(finGeo, finMat);
    const piv = new THREE.Group();
    piv.rotation.y = (k / 3) * Math.PI * 2;
    f.position.set(0.012, 0.012, 0);
    piv.add(f);
    rocketBody.add(piv);
  }
  // engine bell
  const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.0105, 0.013, 32, 1, true), new THREE.MeshStandardMaterial({ color: 0x3a3f47, metalness: 0.9, roughness: 0.35, side: THREE.DoubleSide }));
  bell.position.y = -0.0065;
  rocketBody.add(bell);
  // top beacon
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 10, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.6, 0.4), toneMapped: false }));
  beacon.position.y = 0.165;
  rocketBody.add(beacon);
  rocket.userData.beacon = beacon;
  // legs
  const legs = [];
  const legGeo = new THREE.CylinderGeometry(0.0011, 0.0011, 0.046, 6);
  legGeo.translate(0, -0.023, 0);
  for (let k = 0; k < 3; k++) {
    const holder = new THREE.Group();
    holder.rotation.y = (k / 3) * Math.PI * 2 + Math.PI / 3;
    const piv = new THREE.Group();
    piv.position.set(0.0125, 0.03, 0);
    const leg = new THREE.Mesh(legGeo, darkMetal);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.0012, 12), darkMetal);
    foot.position.y = -0.046;
    piv.add(leg, foot);
    holder.add(piv);
    rocketBody.add(holder);
    legs.push({ piv, foot });
  }
  rocket.userData.legs = legs;
}
const flameU = { time: { value: 0 }, power: { value: 0 } };
const flameGeo = new THREE.ConeGeometry(0.0095, 0.09, 24, 1, true);
flameGeo.rotateX(Math.PI);
flameGeo.translate(0, -0.045, 0);
const flame = new THREE.Mesh(flameGeo, new THREE.ShaderMaterial({ vertexShader: S.FLAME_VERT, fragmentShader: S.FLAME_FRAG, uniforms: flameU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
flame.position.y = -0.0125;
rocketBody.add(flame);
const flameLight = new THREE.PointLight(0xff9a50, 0, 0.5, 2);
flameLight.position.y = -0.03;
rocketBody.add(flameLight);

/* exhaust + dust particles, in pad space */
const PN = 700;
const pPos = new Float32Array(PN * 3), pLife = new Float32Array(PN), pKind = new Float32Array(PN), pVel = new Float32Array(PN * 3), pTtl = new Float32Array(PN);
const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
pGeo.setAttribute('life', new THREE.BufferAttribute(pLife, 1).setUsage(THREE.DynamicDrawUsage));
pGeo.setAttribute('kind', new THREE.BufferAttribute(pKind, 1));
const particles = new THREE.Points(pGeo, new THREE.ShaderMaterial({ vertexShader: S.PARTICLE_VERT, fragmentShader: S.PARTICLE_FRAG, uniforms: { pr: { value: PR } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
particles.frustumCulled = false;
pads[FAMOUS_I].g.add(particles);
let pCursor = 0;
function emit(x, y, z, vx, vy, vz, ttl, kind) {
  const i = pCursor; pCursor = (pCursor + 1) % PN;
  pPos.set([x, y, z], i * 3); pVel.set([vx, vy, vz], i * 3);
  pTtl[i] = ttl; pLife[i] = 1; pKind[i] = kind;
}
function stepParticles(dt) {
  for (let i = 0; i < PN; i++) {
    if (pLife[i] <= 0) continue;
    pLife[i] -= dt / pTtl[i];
    const k = i * 3;
    pPos[k] += pVel[k] * dt; pPos[k + 1] += pVel[k + 1] * dt; pPos[k + 2] += pVel[k + 2] * dt;
    if (pPos[k + 1] < 0.006 && pVel[k + 1] < 0) {
      // hit the ground: spread sideways
      pPos[k + 1] = 0.006;
      const r = Math.hypot(pPos[k], pPos[k + 2]) || 1e-4;
      const sp = Math.abs(pVel[k + 1]) * 0.9;
      pVel[k] = (pPos[k] / r) * sp + pVel[k] * 0.3; pVel[k + 2] = (pPos[k + 2] / r) * sp + pVel[k + 2] * 0.3; pVel[k + 1] = 0.004;
      pKind[i] = 1;
    }
    pVel[k] *= 1 - dt * 1.6; pVel[k + 2] *= 1 - dt * 1.6;
    if (pKind[i] > 0.5) pVel[k + 1] += dt * 0.01;
    if (pLife[i] < 0) pLife[i] = 0;
  }
  pGeo.attributes.position.needsUpdate = true;
  pGeo.attributes.life.needsUpdate = true;
  pGeo.attributes.kind.needsUpdate = true;
}

/* ---------------- post ---------------- */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.55, 0.82);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ---------------- view state ---------------- */
const view = {
  yaw: 0, pitch: 0, vy: 0, vp: 0,
  dist: 4.3, target: new THREE.Vector3(), camPos: new THREE.Vector3(0, 0, 4.3),
  shiftX: 0, shiftY: 0, w: 1, h: 1,
};
const blend = { ib: 1, shift: 0 };
const zoom = { d: 2.25 };
let mode = 'intro'; // intro | orbit | portal
let hoverI = -1;
let lastInput = 0;
const tweens = [];
function tween(obj, to, dur, ease = easeInOut) {
  const from = {};
  for (const k in to) from[k] = obj[k];
  return new Promise((res) => tweens.push({ obj, from, to, dur, t: 0, ease, res }));
}
function stepTweens(dt) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    tw.t += dt;
    const k = tw.ease(clamp(tw.t / tw.dur, 0, 1));
    for (const key in tw.to) tw.obj[key] = tw.from[key] + (tw.to[key] - tw.from[key]) * k;
    if (tw.t >= tw.dur) { tweens.splice(i, 1); tw.res(); }
  }
}
function killTweens(obj) { for (let i = tweens.length - 1; i >= 0; i--) if (tweens[i].obj === obj) tweens.splice(i, 1); }
function faceAngles(i, pitchOffset = 0) {
  const s = SITES[i];
  const yaw = -s.lon * D2R;
  return { yaw: view.yaw + wrap(yaw - view.yaw), pitch: clamp(s.lat * D2R + pitchOffset, -1.25, 1.25) };
}
function face(i, dur = 1.2) {
  killTweens(view);
  return tween(view, faceAngles(i, -0.18), dur);
}

function resize() {
  const w = innerWidth, h = innerHeight;
  view.w = w; view.h = h;
  camera.aspect = w / h;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  bloom.resolution.set(w, h);
  camera.aspect = w / h;
  const desktop = w >= 900;
  view.shiftX = desktop ? -Math.min(250, w * 0.17) : 0;
  view.shiftY = desktop ? 0 : h * 0.2;
  camera.setViewOffset(w, h, view.shiftX, view.shiftY, w, h);
  const halfH = Math.atan(Math.tan((camera.fov * D2R) / 2) * camera.aspect);
  view.baseDist = Math.max(4.3, 1.22 / Math.tan(halfH));
  if (mode === 'orbit' && !tweens.some((t) => t.obj === zoom)) zoom.d = view.baseDist;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

/* ---------------- input ---------------- */
let drag = null;
let dragged = false;
canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'orbit') return;
  killTweens(view);
  drag = { x: e.clientX, y: e.clientY, t: performance.now() };
  dragged = false;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.abs(dx) + Math.abs(dy) > 4) dragged = true;
  const now = performance.now();
  const dt = Math.max(1, now - drag.t) / 1000;
  view.yaw += dx * 0.0055;
  view.pitch = clamp(view.pitch + dy * 0.0055, -1.25, 1.25);
  view.vy = (dx * 0.0055) / dt; view.vp = (dy * 0.0055) / dt;
  drag.x = e.clientX; drag.y = e.clientY; drag.t = now;
  lastInput = now;
});
const endDrag = () => { drag = null; lastInput = performance.now(); setTimeout(() => (dragged = false), 0); };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

/* ---------------- UI ---------------- */
const tagsEl = $('#tags');
const listEl = $('#list');
const status = Object.fromEntries(SITES.map((s) => [s.slug, 'checking']));
const tagEls = SITES.map((s, i) => {
  const b = document.createElement('button');
  b.className = 'tag' + (i === FAMOUS_I ? ' famous' : '');
  b.tabIndex = -1;
  b.setAttribute('aria-hidden', 'true');
  b.style.setProperty('--c', '#' + new THREE.Color(s.color).getHexString());
  b.innerHTML = `${i === FAMOUS_I ? '<span class="badge">o mais jogado</span>' : ''}<span class="ping"></span><span class="label">${s.name}</span>`;
  b.addEventListener('click', () => go(s.slug));
  b.addEventListener('mouseenter', () => setHover(i));
  b.addEventListener('mouseleave', () => setHover(-1));
  tagsEl.appendChild(b);
  return b;
});
SITES.forEach((s, i) => {
  const li = document.createElement('li');
  li.innerHTML = `<button class="row${i === FAMOUS_I ? ' is-famous' : ''}" style="--c:#${new THREE.Color(s.color).getHexString()}">
    <span class="idx">0${i + 1}</span>
    <span class="meta">
      ${i === FAMOUS_I ? '<span class="chip">o mais jogado</span>' : ''}
      <span class="name">${s.name}</span>
      <span class="about">${s.about}</span>
    </span>
    <span class="right"><span class="seen" hidden>última visita</span><span class="co">${coord(s)}</span><span class="dot" data-s="checking"></span></span>
  </button>`;
  const btn = li.firstElementChild;
  btn.addEventListener('click', () => go(s.slug));
  btn.addEventListener('mouseenter', () => { setHover(i); if (mode === 'orbit') face(i, 1.2); });
  btn.addEventListener('mouseleave', () => setHover(-1));
  btn.addEventListener('focus', () => { setHover(i); if (mode === 'orbit') face(i, 1.2); });
  btn.addEventListener('blur', () => setHover(-1));
  listEl.appendChild(li);
});
/* ---------------- last visited ---------------- */
const LAST_KEY = 'driorbit_last';
const lastGet = () => { try { return localStorage.getItem(LAST_KEY); } catch { return null; } };
const lastSet = (v) => { try { localStorage.setItem(LAST_KEY, v); } catch {} };
function markLast() {
  const last = lastGet();
  listEl.querySelectorAll('.row').forEach((r, k) => {
    const on = SITES[k].slug === last;
    r.classList.toggle('last', on);
    r.querySelector('.seen').hidden = !on;
  });
}
markLast();

/* ---------------- preview card ---------------- */
const peek = document.createElement('div');
peek.id = 'peek';
peek.setAttribute('aria-hidden', 'true');
peek.innerHTML = '<div class="pk-img"><img alt="" decoding="async"></div><div class="pk-t"><b></b><span></span></div>';
document.body.appendChild(peek);
const peekImg = peek.querySelector('img');
let peekI = -1;
function showPeek(i, anchor) {
  if (i < 0 || mode !== 'orbit' || innerWidth < 900 || matchMedia('(pointer: coarse)').matches) { hidePeek(); return; }
  const s = SITES[i];
  if (peekI !== i) {
    peekI = i;
    peekImg.src = `./assets/previews/${s.slug}.webp?v=${VERSION}`;
    peek.querySelector('b').textContent = s.name;
    peek.querySelector('span').textContent = status[s.slug] === 'offline' ? 'Fora de órbita por agora' : 'Clica para entrar';
    peek.style.setProperty('--c', '#' + new THREE.Color(s.color).getHexString());
  }
  const r = anchor.getBoundingClientRect(), W = 280, H = 214;
  let x, y;
  if (anchor.classList.contains('row')) { x = r.right + 20; y = r.top + r.height / 2 - H / 2; }
  else { x = r.left + 14; y = r.bottom + 14; }
  x = clamp(x, 12, innerWidth - W - 12); y = clamp(y, 64, innerHeight - H - 12);
  peek.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  peek.classList.add('on');
}
function hidePeek() { peek.classList.remove('on'); }
tagEls.forEach((t, i) => { t.addEventListener('mouseenter', () => showPeek(i, t)); t.addEventListener('mouseleave', hidePeek); });
listEl.querySelectorAll('.row').forEach((r, i) => {
  r.addEventListener('mouseenter', () => showPeek(i, r));
  r.addEventListener('mouseleave', hidePeek);
  r.addEventListener('focus', () => showPeek(i, r));
  r.addEventListener('blur', hidePeek);
});

/* ---------------- keyboard: 1-5 open a site, arrows walk the stations ---------------- */
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || mode === 'portal' || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= SITES.length) { e.preventDefault(); go(SITES[n - 1].slug); return; }
  if (['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) {
    if (mode === 'intro') finishIntro(false);
    const rows = [...listEl.querySelectorAll('.row')];
    const at = rows.indexOf(document.activeElement);
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
    const next = at < 0 ? (step > 0 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length;
    e.preventDefault();
    rows[next].focus({ preventScroll: innerWidth >= 900 });
  }
});

function setHover(i) {
  hoverI = i;
  if (mode === 'orbit') station(i);
  tagEls.forEach((t, k) => t.toggleAttribute('data-on', k === i));
  listEl.querySelectorAll('.row').forEach((r, k) => r.toggleAttribute('data-on', k === i));
}
function renderStatus() {
  const dots = listEl.querySelectorAll('.dot');
  SITES.forEach((s, i) => {
    dots[i].dataset.s = status[s.slug];
    dots[i].title = status[s.slug] === 'offline' ? 'Ainda não está nesta pasta' : 'Online';
  });
  const on = Object.values(status).filter((v) => v === 'online').length;
  $('#count').textContent = `${SITES.length} sites · ${on} em órbita`;
}
renderStatus();
SITES.forEach(async (s) => {
  try {
    const r = await fetch(`./${s.slug}/`, { cache: 'no-store' });
    const txt = r.ok ? await r.text() : '';
    status[s.slug] = r.ok && !txt.includes('driorbit-placeholder') ? 'online' : 'offline';
  } catch { status[s.slug] = 'offline'; }
  renderStatus();
});

/* ---------------- portal ---------------- */
const portal = $('#portal');
const frameWrap = $('#frame');
let portalR = 0, portalAnim = null, current = null;
function setPortalR(r) { portalR = r; portal.style.setProperty('--r', r + '%'); }
function animPortal(to, dur, ease) {
  cancelAnimationFrame(portalAnim);
  const from = portalR, t0 = performance.now();
  return new Promise((res) => {
    const f = (now) => {
      const k = clamp((now - t0) / (dur * 1000), 0, 1);
      setPortalR(from + (to - from) * ease(k));
      if (k < 1) portalAnim = requestAnimationFrame(f); else res();
    };
    portalAnim = requestAnimationFrame(f);
  });
}
const _v = new THREE.Vector3();
function screenOf(i, local = new THREE.Vector3(0, 0.01, 0)) {
  _v.copy(local);
  pads[i].g.localToWorld(_v);
  _v.project(camera);
  return { x: (_v.x * 0.5 + 0.5) * view.w, y: (-_v.y * 0.5 + 0.5) * view.h };
}
const routeSlug = () => { const m = location.hash.match(/^#\/([\w-]+)/); return m && SITES.some((s) => s.slug === m[1]) ? m[1] : null; };
function go(slug) { if (dragged) return; location.hash = `#/${slug}`; }
async function open(slug) {
  const i = SITES.findIndex((s) => s.slug === slug);
  if (i < 0) return;
  if (mode === 'intro') finishIntro(true);
  current = slug;
  launch(i);
  const s = SITES[i];
  $('#pname').textContent = s.name;
  $('#pco').textContent = coord(s);
  $('#popen').href = `./${s.slug}/`;
  frameWrap.innerHTML = '';
  lastSet(slug); markLast(); hidePeek();
  portal.style.setProperty('--sc', '#' + new THREE.Color(s.color).getHexString());
  portal.classList.add('loading');
  if (status[slug] === 'offline') {
    // site folder missing on the host: say so instead of showing a raw server error page
    portal.classList.remove('loading');
    const d = document.createElement('div');
    d.className = 'down';
    d.innerHTML = '<b></b><p>Esta estação está fora de órbita por agora. Volta daqui a pouco.</p><button type="button">Voltar à órbita</button>';
    d.querySelector('b').textContent = s.name;
    d.querySelector('button').addEventListener('click', () => (location.hash = ''));
    frameWrap.appendChild(d);
  } else {
    const f = document.createElement('iframe');
    f.addEventListener('load', () => { if (current === slug) portal.classList.remove('loading'); }, { once: true });
    f.src = `./${s.slug}/?v=${VERSION}`;
    f.title = s.name;
    f.allow = 'fullscreen; xr-spatial-tracking; autoplay; clipboard-write; web-share; gamepad';
    frameWrap.appendChild(f);
  }
  document.documentElement.style.overflow = 'hidden';
  mode = 'portal';
  killTweens(view);
  killTweens(zoom);
  await Promise.all([tween(view, faceAngles(i, 0), 1.0), tween(zoom, { d: 2.1 }, 1.0)]);
  if (current !== slug) return;
  const p = screenOf(i);
  portal.style.setProperty('--px', p.x + 'px');
  portal.style.setProperty('--py', p.y + 'px');
  setInside(true);
  portal.style.clipPath = '';
  portal.style.visibility = 'visible';
  portal.setAttribute('aria-hidden', 'false');
  await animPortal(150, 0.75, (t) => t * t);
  if (current !== slug) return;
  running = false;
  // a clip-path left on the open portal makes Chrome stop repainting parts of the
  // site's WebGL iframe (half the screen shows the frozen planet), so drop it
  portal.style.clipPath = 'none';
}
async function close() {
  if (!current) return;
  current = null;
  setInside(false);
  document.documentElement.style.overflow = '';
  running = true; loop.last = performance.now(); requestAnimationFrame(loop);
  portal.style.clipPath = '';
  await animPortal(0, 0.55, easeOut);
  if (current) return;
  portal.style.visibility = 'hidden';
  portal.setAttribute('aria-hidden', 'true');
  frameWrap.innerHTML = '';
  mode = 'orbit';
  killTweens(view);
  killTweens(zoom);
  tween(zoom, { d: view.baseDist }, 1.1);
}
initMusic($('#sound'));
function onRoute() { const s = routeSlug(); if (s) open(s); else close(); }
addEventListener('hashchange', onRoute);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && location.hash) location.hash = ''; });
$('#back').addEventListener('click', () => (location.hash = ''));
// share the site you're in: phones get the share sheet, everything else copies the link
$('#pshare').addEventListener('click', async () => {
  const s = SITES.find((x) => x.slug === current); if (!s) return;
  const url = `${location.origin}${location.pathname}#/${s.slug}`;
  const btn = $('#pshare'), label = btn.querySelector('span');
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: `${s.name} · driorbit`, url }); return; }
    await navigator.clipboard.writeText(url);
    label.textContent = 'Copiado';
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    label.textContent = 'Não deu para copiar';
  }
  clearTimeout(btn._t); btn._t = setTimeout(() => (label.textContent = 'Copiar link'), 1800);
});

/* ---------------- intro: rocket landing ---------------- */
const intro = { t: 0, dur: 8.2, touch: 5.6, landed: false, done: false };
const hud = $('#hud'), hudAlt = $('#alt'), hudVel = $('#vel'), hudState = $('#state');
const famousDir = siteDirs[FAMOUS_I];
function rocketPose(t) {
  const s = clamp(t / intro.touch, 0, 1);
  const alt = 1.5 * Math.pow(1 - s, 2.35);
  const lat = 0.55 * Math.pow(1 - s, 3);
  const tilt = 0.75 * Math.pow(1 - s, 2.2);
  return { alt, lat, tilt, s };
}
function applyRocket(t) {
  const { alt, lat, tilt, s } = rocketPose(t);
  rocket.position.set(lat, alt, -lat * 0.4);
  rocket.rotation.set(tilt * 0.4, 0, tilt);
  const legsK = smooth(0.62, 0.82, s);
  for (const l of rocket.userData.legs) l.piv.rotation.z = -0.05 - 0.5 * legsK;
  return { alt, s };
}
function startIntro() {
  // planet oriented so the pad sits high, rocket comes in across the sky
  const s = SITES[FAMOUS_I];
  view.yaw = -s.lon * D2R + 0.35;
  view.pitch = s.lat * D2R - 1.1;
  zoom.d = 2.25;
  planetU.lightsBoost.value = 1;
  applyRocket(0);
}
function finishIntro(instant = false) {
  if (intro.done) return;
  intro.done = true;
  intro.landed = true;
  intro.t = Math.max(intro.t, intro.touch + 0.01);
  applyRocket(intro.touch);
  flameU.power.value = 0;
  flameLight.intensity = 0;
  document.body.classList.add('ready');
  hud.classList.add('gone');
  mode = current ? 'portal' : 'orbit';
  if (!instant) {
    killTweens(view);
    const to = faceAngles(FAMOUS_I, -0.18);
    tween(view, { yaw: to.yaw + 0.35, pitch: 0.42 }, 2.4);
    tween(zoom, { d: view.baseDist }, 2.4);
    tween(blend, { ib: 0, shift: 1 }, 2.4);
  } else {
    blend.ib = 0; blend.shift = 1;
  }
  if (instant && !current) {
    zoom.d = view.baseDist;
    const to = faceAngles(FAMOUS_I, -0.18);
    view.yaw = to.yaw + 0.35; view.pitch = 0.42;
  }
  lastInput = performance.now();
}
$('#skip').addEventListener('click', () => finishIntro(false));

function stepIntro(dt) {
  intro.t += dt;
  const t = intro.t;
  const { alt, s } = applyRocket(t);
  // burn profile
  let power = 0;
  if (t < intro.touch) power = 0.45 + 0.55 * smooth(0.45, 0.7, s) + 0.08 * Math.sin(t * 40);
  else power = Math.max(0, 1 - (t - intro.touch) * 4);
  flameU.power.value = power;
  flame.scale.set(1, 0.6 + power * 0.9, 1);
  flameLight.intensity = power * 0.12;
  // exhaust
  if (power > 0.05) {
    const n = Math.floor(14 * power);
    const m = rocketBody.matrixWorld;
    for (let k = 0; k < n; k++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 0.004, -0.02, (Math.random() - 0.5) * 0.004).applyMatrix4(m);
      pads[FAMOUS_I].g.worldToLocal(v);
      const spread = 0.05;
      emit(v.x, v.y, v.z, (Math.random() - 0.5) * spread, -0.25 - Math.random() * 0.2, (Math.random() - 0.5) * spread, 0.35 + Math.random() * 0.4, 0);
    }
  }
  // touchdown dust burst
  if (!intro.landed && t >= intro.touch) {
    intro.landed = true;
    for (let k = 0; k < 180; k++) {
      const a = Math.random() * Math.PI * 2, sp = 0.08 + Math.random() * 0.18;
      emit(Math.cos(a) * 0.01, 0.008, Math.sin(a) * 0.01, Math.cos(a) * sp, 0.006 + Math.random() * 0.02, Math.sin(a) * sp, 1.2 + Math.random() * 1.4, 1);
    }
    pads[FAMOUS_I].flash = 1;
    shake = 1;
    hudState.textContent = 'ATERRAGEM CONFIRMADA';
    hud.classList.add('ok');
  }
  // HUD
  if (t < intro.touch) {
    const k = rocketPose(t + 0.05).alt;
    hudAlt.textContent = (alt * 1000).toFixed(0).padStart(4, '0');
    hudVel.textContent = (((alt - k) / 0.05) * 1000).toFixed(0).padStart(3, '0');
    hudState.textContent = s > 0.45 ? 'QUEIMA DE ATERRAGEM' : 'DESCIDA';
  } else {
    hudAlt.textContent = '0000'; hudVel.textContent = '000';
  }
  // camera drift during descent
  if (t > intro.touch + 0.9) finishIntro(false);
}
let shake = 0;

/* ---------------- loop ---------------- */
const tmpM = new THREE.Matrix4();
const tmpV = new THREE.Vector3();
let running = true;
const clock = { t: 0 };
function loop(now) {
  if (!running) return;
  const dt = Math.min(0.05, (now - (loop.last || now)) / 1000);
  loop.last = now;
  clock.t += dt;
  const T = clock.t;

  stepTweens(dt);
  if (mode === 'intro') stepIntro(dt);

  // inertia + idle spin
  if (mode === 'orbit' && !drag) {
    view.yaw += view.vy * dt; view.pitch = clamp(view.pitch + view.vp * dt, -1.25, 1.25);
    view.vy *= Math.pow(0.04, dt); view.vp *= Math.pow(0.04, dt);
    if (now - lastInput > 3500 && hoverI < 0 && !tweens.length && !reduced) view.yaw += dt * 0.035;
  }

  if (mode === 'orbit') {
    // music energy: spinning the planet counts most, moving the mouse a little
    mouseSpeed *= Math.pow(0.05, dt);
    const still = drag && now - drag.t > 120; // holding the planet without moving it
    const spin = still ? 0 : Math.min(1, (Math.abs(view.vy) + Math.abs(view.vp)) / 3);
    motion(Math.max(spin, mouseSpeed * 0.45));
  }
  planet.rotation.set(view.pitch, view.yaw, 0, 'XYZ');
  clouds.rotation.y = T * 0.006;

  // camera: orbit view blended with the landing cam
  planet.updateMatrixWorld(true);
  const oc = new THREE.Vector3(0, 0, zoom.d), ot = new THREE.Vector3();
  if (blend.ib > 0.0001) {
    const padW = pads[FAMOUS_I].g.getWorldPosition(new THREE.Vector3());
    const rw = rocketBody.getWorldPosition(new THREE.Vector3());
    const k = smooth(0, 1, intro.t / intro.touch);
    const tgt = rw.clone().lerp(padW, 0.3 + 0.55 * k);
    const cp = padW.clone().add(new THREE.Vector3(0.12 - 0.17 * k, 0.75 - 0.48 * k, 2.6 - 1.2 * k));
    oc.lerp(cp, blend.ib); ot.lerp(tgt, blend.ib);
  }
  view.camPos.copy(oc); view.target.copy(ot);
  const sk = blend.shift;
  camera.setViewOffset(view.w, view.h, view.shiftX * sk, view.shiftY * sk, view.w, view.h);
  camera.position.copy(view.camPos);
  if (shake > 0) {
    camera.position.x += (Math.random() - 0.5) * 0.012 * shake;
    camera.position.y += (Math.random() - 0.5) * 0.012 * shake;
    shake = Math.max(0, shake - dt * 2.2);
  }
  camera.lookAt(view.target);
  camera.updateMatrixWorld();

  // object-space light for shaders
  planet.updateMatrixWorld();
  tmpM.copy(planet.matrixWorld).invert();
  planetU.sunObj.value.copy(SUN).transformDirection(tmpM);
  planetU.camObj.value.copy(camera.position).applyMatrix4(tmpM);
  planetU.time.value = T;
  tmpM.copy(clouds.matrixWorld).invert();
  cloudU.sunObj.value.copy(SUN).transformDirection(tmpM);
  ringU.time.value = T;
  starU.time.value = T;
  trafficU.time.value = T;
  flameU.time.value = T;
  sky.position.copy(camera.position);

  for (const s of sats) {
    const o = s.userData.orbit;
    const a = o.ph + T * o.sp;
    tmpV.set(Math.cos(a) * o.r, 0, Math.sin(a) * o.r);
    tmpV.applyAxisAngle(new THREE.Vector3(1, 0, 0), o.inc).applyAxisAngle(UP, o.node);
    s.position.copy(tmpV);
    s.lookAt(0, 0, 0);
    s.userData.light.visible = Math.sin(T * 5 + o.ph) > 0.6;
  }
  stepPlayers(T, dt);
  rocket.userData.beacon.visible = intro.landed ? Math.sin(T * 4) > 0 : true;
  if (intro.landed && Math.random() < dt * 3) emit((Math.random() - 0.5) * 0.01, 0.02, (Math.random() - 0.5) * 0.01, (Math.random() - 0.5) * 0.01, 0.03, (Math.random() - 0.5) * 0.01, 2.0, 1);
  stepParticles(dt);

  // pads
  pads.forEach((p, i) => {
    const on = i === hoverI ? 1 : 0;
    p.hover += (on - p.hover) * (1 - Math.pow(0.001, dt));
    p.flash = Math.max(0, (p.flash || 0) - dt * 0.8);
    const pulse = 1 + 0.12 * Math.sin(T * 3 + i);
    p.glow.scale.setScalar(pulse + p.hover * 0.4 + (p.flash || 0) * 2.5);
    p.ringMat.opacity = 0.75 + 0.25 * Math.sin(T * 3 + i);
    p.beamU.time.value = T;
    p.beamU.strength.value = (i === FAMOUS_I ? 1.6 : 1.1) * (1 + p.hover * 1.4);
    p.beam.scale.set(1 + p.hover, 1 + p.hover * 0.4, 1 + p.hover);
    p.crowns.forEach((c, k) => { c.rotation.z = T * (0.8 + k * 0.5) * (k % 2 ? -1 : 1); c.material.opacity = 0.55 + 0.45 * Math.sin(T * 2 + k); });
  });

  // labels
  const showTags = mode !== 'intro';
  pads.forEach((p, i) => {
    tmpV.copy(p.anchor);
    p.g.localToWorld(tmpV);
    const n = siteDirs[i].clone().applyQuaternion(planet.quaternion);
    const toCam = camera.position.clone().sub(tmpV).normalize();
    const vis = showTags ? smooth(0.08, 0.32, n.dot(toCam)) : 0;
    tmpV.project(camera);
    const x = (tmpV.x * 0.5 + 0.5) * view.w, y = (-tmpV.y * 0.5 + 0.5) * view.h;
    const el = tagEls[i];
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    el.style.opacity = vis.toFixed(3);
    el.style.pointerEvents = vis > 0.5 ? 'auto' : 'none';
  });

  watchQuality(now);
  composer.render(dt);
  requestAnimationFrame(loop);
}

/* ---------------- adaptive quality ----------------
   Weak phones and laptops step down (sharper -> lighter -> no bloom) instead of stuttering. */
const QUALITY = [
  { pr: PR, bloom: true },
  { pr: Math.min(PR, 1), bloom: true },
  { pr: Math.min(PR, 0.8), bloom: false },
];
let qLevel = 0, qEma = 1 / 60, qSlowFor = 0, qLast = 0, qSince = 0;
function setQuality(l) {
  qLevel = l;
  const q = QUALITY[l];
  renderer.setPixelRatio(q.pr);
  composer.setPixelRatio(q.pr);
  bloom.enabled = q.bloom;
  starU.pr.value = trafficU.pr.value = particles.material.uniforms.pr.value = q.pr;
  resize();
}
function watchQuality(now) {
  const ft = Math.min(0.1, (now - (qLast || now)) / 1000);
  qLast = now;
  if (document.hidden || mode === 'portal' || qLevel >= QUALITY.length - 1) return;
  if (now - qSince < 2500) return; // give each level a moment to settle
  qEma += (ft - qEma) * 0.05;
  qSlowFor = qEma > 1 / 38 ? qSlowFor + ft : 0;
  if (qSlowFor > 2.5) { setQuality(qLevel + 1); qSlowFor = 0; qEma = 1 / 60; qSince = now; }
}
document.addEventListener('visibilitychange', () => { qLast = 0; });

/* ---------------- boot ---------------- */
startIntro();
if (routeSlug() || reduced) {
  finishIntro(true);
  if (routeSlug()) setTimeout(onRoute, 200);
} else {
  document.body.classList.add('intro');
}
requestAnimationFrame((t) => { loop.last = t; requestAnimationFrame(loop); });
document.body.classList.add('booted');
