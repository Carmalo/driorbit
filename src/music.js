// Orbit Drone: background music made live with the Web Audio API.
// No audio files. Slow space pads in D, never the same twice.
// Off until the visitor turns it on, and always silent while a site is open in the portal.

const KEY = 'dro_music';
const ROOT = 73.42; // D2
// D major pentatonic + 9ths, as semitones from the root
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const CHORDS = [
  [12, 16, 19], [14, 19, 21], [9, 12, 16], [7, 12, 14], [12, 14, 19], [16, 19, 24],
];
const hz = (st) => ROOT * Math.pow(2, st / 12);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

let ctx = null, master = null, verb = null, dry = null;
let tone = null, lift = null, panner = null, windF = null, windG = null;
const BASE_TONE = 2400;
let energy = 0, lastHoverStation = -1;
let wanted = false; // visitor turned it on
let inside = false; // a site is open in the portal
let hidden = false; // tab is in the background
let timers = [];
let lastChord = -1;
let btn = null;

function readPref() { try { return localStorage.getItem(KEY) === 'on'; } catch { return false; } }
function savePref(on) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch {} }

function impulse(seconds, decay) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

function build() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain();
  master.gain.value = 0;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -20; comp.ratio.value = 3;
  // energy goes up when the visitor moves things: brighter tone, a bit louder
  tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = BASE_TONE; tone.Q.value = 0.5;
  lift = ctx.createGain(); lift.gain.value = 1;
  panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  master.connect(tone).connect(lift);
  if (panner) lift.connect(panner).connect(comp); else lift.connect(comp);
  comp.connect(ctx.destination);
  // space wind: filtered noise that only shows up while things are moving
  const nb = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const nd = nb.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource(); noise.buffer = nb; noise.loop = true;
  windF = ctx.createBiquadFilter(); windF.type = 'bandpass'; windF.frequency.value = 500; windF.Q.value = 1.4;
  windG = ctx.createGain(); windG.gain.value = 0;
  noise.connect(windF).connect(windG).connect(master); noise.start();

  verb = ctx.createConvolver();
  verb.buffer = impulse(5, 2.6);
  const verbGain = ctx.createGain(); verbGain.gain.value = 0.85;
  verb.connect(verbGain).connect(master);
  dry = ctx.createGain(); dry.gain.value = 0.35;
  dry.connect(master);

  // low drone: root + fifth, slightly detuned, breathing filter
  const droneF = ctx.createBiquadFilter();
  droneF.type = 'lowpass'; droneF.frequency.value = 260; droneF.Q.value = 0.7;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.035;
  const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 140;
  lfo.connect(lfoAmt).connect(droneF.frequency); lfo.start();
  const droneG = ctx.createGain(); droneG.gain.value = 0.16;
  droneF.connect(droneG); droneG.connect(dry); droneG.connect(verb);
  [[ROOT, -4, 'sawtooth', 0.35], [ROOT, 5, 'sine', 1], [hz(7), 3, 'triangle', 0.45], [ROOT / 2, 0, 'sine', 0.8]].forEach(([f, det, type, g]) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det;
    const og = ctx.createGain(); og.gain.value = g;
    o.connect(og).connect(droneF); o.start();
  });
}

function voice(freq, { type = 'triangle', at = 3, hold = 3, rel = 6, vol = 0.06, cut = 1400, pan = 0, wet = 0.8 } = {}) {
  const t = ctx.currentTime;
  const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = rand(-6, 6);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + at);
  g.gain.setValueAtTime(vol, t + at + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t + at + hold + rel);
  const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  o.connect(f).connect(g);
  const out = p ? (p.pan.value = pan, g.connect(p), p) : g;
  const w = ctx.createGain(); w.gain.value = wet; out.connect(w).connect(verb);
  const d = ctx.createGain(); d.gain.value = 1 - wet; out.connect(d).connect(dry);
  o.start(t); o.stop(t + at + hold + rel + 0.1);
}

function pad() {
  let i; do { i = (Math.random() * CHORDS.length) | 0; } while (i === lastChord);
  lastChord = i;
  CHORDS[i].forEach((st, k) => voice(hz(st), { at: rand(2.5, 4), hold: rand(2, 4), rel: rand(5, 8), vol: 0.045, cut: rand(900, 1600), pan: (k - 1) * 0.5 }));
  later(pad, rand(7, 11));
}

function shimmer() {
  voice(hz(pick(SCALE) + 24), { type: 'sine', at: 0.02, hold: 0.05, rel: rand(3, 5), vol: 0.03, cut: 6000, pan: rand(-0.8, 0.8), wet: 0.92 });
  later(shimmer, rand(4, 13));
}

function later(fn, s) {
  const id = setTimeout(() => { timers = timers.filter((x) => x !== id); if (audible()) fn(); }, s * 1000);
  timers.push(id);
}
function stopLoops() { timers.forEach(clearTimeout); timers = []; }
const audible = () => wanted && !inside && !hidden;

function fade(to, s) {
  const t = ctx.currentTime;
  master.gain.cancelScheduledValues(t);
  master.gain.setValueAtTime(master.gain.value, t);
  master.gain.linearRampToValueAtTime(to, t + s);
}

let suspendTimer = 0;
function apply() {
  if (btn) {
    btn.setAttribute('aria-pressed', String(wanted));
    btn.dataset.on = wanted && !inside ? '1' : '';
  }
  if (!audible()) {
    if (!ctx) return;
    stopLoops();
    fade(0, inside ? 0.6 : 1.2);
    clearTimeout(suspendTimer);
    suspendTimer = setTimeout(() => { if (!audible() && ctx.state === 'running') ctx.suspend(); }, 1500);
    return;
  }
  if (!ctx) build();
  clearTimeout(suspendTimer);
  ctx.resume();
  fade(0.5, 3);
  if (!timers.length) { later(pad, 0.5); later(shimmer, 6); }
}

export function setInside(v) { inside = v; apply(); }

export function initMusic(button) {
  btn = button;
  wanted = readPref();
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    wanted = !wanted;
    savePref(wanted);
    apply();
  });
  document.addEventListener('visibilitychange', () => { hidden = document.hidden; apply(); });
  if (wanted) {
    // browsers only allow sound after a tap or key press, so wait for the first one
    btn.setAttribute('aria-pressed', 'true');
    const kick = () => { removeEventListener('pointerdown', kick, true); removeEventListener('keydown', kick, true); apply(); };
    addEventListener('pointerdown', kick, true);
    addEventListener('keydown', kick, true);
  }
}

/* ---------- reacting to the hub ---------- */
const live = () => ctx && audible() && ctx.state === 'running';

// 0..1, how much is moving right now (spinning the planet, moving the mouse)
export function motion(e) {
  if (!live()) return;
  e = Math.max(0, Math.min(1, e));
  if (Math.abs(e - energy) < 0.02) return;
  energy = e;
  const t = ctx.currentTime;
  tone.frequency.setTargetAtTime(BASE_TONE + e * 5200, t, 0.25);
  lift.gain.setTargetAtTime(1 + e * 0.45, t, 0.3);
  windG.gain.setTargetAtTime(e * 0.05, t, 0.2);
  windF.frequency.setTargetAtTime(400 + e * 1400, t, 0.3);
}

// -1..1, where the mouse is across the screen: the music leans that way a little
export function lean(x) {
  if (!live() || !panner) return;
  panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, x)) * 0.3, ctx.currentTime, 0.6);
}

// a soft bell for each station; every station has its own note
const STATION_NOTES = [12, 16, 19, 21, 14, 24, 9];
export function station(i) {
  if (i === lastHoverStation) return;
  lastHoverStation = i;
  if (i < 0 || !live()) return;
  const st = STATION_NOTES[i % STATION_NOTES.length] + 12;
  voice(hz(st), { type: 'sine', at: 0.01, hold: 0.08, rel: 2.6, vol: 0.05, cut: 5000, pan: 0, wet: 0.75 });
  voice(hz(st + 7), { type: 'sine', at: 0.03, hold: 0.05, rel: 2, vol: 0.018, cut: 5000, pan: 0.3, wet: 0.85 });
}

// tiny blip when you point at or tap a satellite
export function satellite(strong = false) {
  if (!live()) return;
  const st = pick(SCALE) + 36;
  voice(hz(st), { type: 'sine', at: 0.005, hold: 0.02, rel: strong ? 1.6 : 0.7, vol: strong ? 0.04 : 0.018, cut: 8000, pan: rand(-0.6, 0.6), wet: 0.6 });
  if (strong) voice(hz(st + 5), { type: 'sine', at: 0.12, hold: 0.02, rel: 1.4, vol: 0.022, cut: 8000, pan: rand(-0.6, 0.6), wet: 0.8 });
}

// clicking a station: the music rises as the camera flies in, then the portal fades it out
export function launch(i) {
  if (!live()) return;
  const t = ctx.currentTime;
  const base = STATION_NOTES[i % STATION_NOTES.length];
  [0, 4, 7, 12].forEach((iv, k) => voice(hz(base + iv), { type: 'triangle', at: 0.6 + k * 0.08, hold: 0.4, rel: 1.6, vol: 0.05, cut: 3200, pan: (k - 1.5) * 0.3, wet: 0.7 }));
  windG.gain.cancelScheduledValues(t);
  windG.gain.setValueAtTime(windG.gain.value, t);
  windG.gain.linearRampToValueAtTime(0.09, t + 0.9);
  windG.gain.linearRampToValueAtTime(0, t + 1.6);
  windF.frequency.cancelScheduledValues(t);
  windF.frequency.setValueAtTime(windF.frequency.value, t);
  windF.frequency.exponentialRampToValueAtTime(3200, t + 1);
  tone.frequency.setTargetAtTime(BASE_TONE + 4500, t, 0.3);
  energy = 1;
}
