// MONSOON COURIER — a storm-wind kite-plane delivery game.
// Hook: dive through monsoon gusts to charge your kite-plane, then spend
// that charge lighting harbour beacons before the tide closes the runway.
//
// Chase view over a delta/coast world projected from real route state:
// 60 routes, 16 aircraft, 10 weathers, 4 times of day, 300 logbook stamps,
// 60 upgrades/contracts, 16 landing strips, 6 modes (see data.js).
// Controls: arrows/WASD pitch & bank, Q/E throttle, SPACE light a beacon /
// drop the parcel, mouse drag steers, ENTER start, H hangar, ESC pause,
// M mute. Everything is drawn with canvas paths — no images, no network.

import { REGIONS, ROUTES, AIRCRAFT, WEATHERS, TIMES, STRIPS, UPGRADES, CONTRACTS, STAMPS, MODES, RIVALS, COUNTS } from './data.js';

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// ---------- deterministic RNG ----------
function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const fmtTime = (s) => {
  s = Math.max(0, Math.ceil(s));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};

// ---------- persistent progress (guarded: file:// may refuse) ----------
const save = { stamps: {}, medals: {}, coins: 120, route: 0, aircraft: 4, muted: false };
try {
  const raw = localStorage.getItem('monsoon-courier');
  if (raw) Object.assign(save, JSON.parse(raw));
} catch (e) { /* private mode: play without saving */ }
function persist() {
  try { localStorage.setItem('monsoon-courier', JSON.stringify(save)); } catch (e) { /* ignore */ }
}

// ---------- game state ----------
const G = {
  screen: 'title',          // title | hangar | flight | grade
  paused: false,
  frozen: false,            // screenshot staging: render one fixed state
  t: 0,
  mode: 'campaign',
  routeIdx: clamp(save.route | 0, 0, ROUTES.length - 1),
  aircraftIdx: clamp(save.aircraft | 0, 0, AIRCRAFT.length - 1),
  weatherIdx: 4,            // Monsoon Gusts — the game's namesake
  timeIdx: 0,               // Dawn
  hangarRegion: 0,
  buttons: [],
  mouse: { x: 0, y: 0, down: false, dragX: 0, dragY: 0 },
  keys: {},
  toast: '',
  toastT: 0,
  // flight state, (re)built by startFlight()
  f: null,
  result: null,
};

function route() { return ROUTES[G.routeIdx]; }
function aircraft() { return AIRCRAFT[G.aircraftIdx]; }
function weather() { return WEATHERS[G.weatherIdx]; }
function timeOfDay() { return TIMES[G.timeIdx]; }

// ---------- world generation (seeded per route) ----------
// Terrain is a function of (x, dist): a sinuous river, field patchwork,
// harbour water on one side, island sand, terrace steps. Features (houses,
// lighthouse, cranes, boats, turbines, trees) are placed once per route.
function buildWorld(rt) {
  const rnd = mulberry(rt.seed);
  const features = [];
  const endDist = 700 + rt.rings * 260 + rt.beacons * 160;
  for (let d = 110; d < endDist + 1400; d += 19 + rnd() * 34) {
    const side = rnd() < 0.5 ? -1 : 1;
    const x = side * (34 + rnd() * 190);
    let type = 'tree';
    const roll = rnd();
    if (rt.region === 'harbour') type = roll < 0.3 ? 'crane' : roll < 0.5 ? 'stack' : roll < 0.68 ? 'boat' : roll < 0.85 ? 'house' : 'turbine';
    else if (rt.region === 'islands') type = roll < 0.35 ? 'palm' : roll < 0.6 ? 'boat' : roll < 0.8 ? 'hut' : 'tree';
    else if (rt.region === 'terraces') type = roll < 0.4 ? 'tree' : roll < 0.65 ? 'house' : roll < 0.85 ? 'pagoda' : 'turbine';
    else if (rt.region === 'storm') type = roll < 0.4 ? 'tree' : roll < 0.65 ? 'hut' : roll < 0.85 ? 'turbine' : 'house';
    else type = roll < 0.35 ? 'tree' : roll < 0.6 ? 'house' : roll < 0.78 ? 'hut' : roll < 0.9 ? 'boat' : 'pagoda';
    features.push({ x, d, type, s: 0.8 + rnd() * 0.7, hue: Math.floor(rnd() * 360), phase: rnd() * 6.28 });
  }
  // One lighthouse guards every harbour/island approach; delta gets a pagoda.
  features.push({ x: 88, d: endDist * 0.55, type: 'lighthouse', s: 1.6, hue: 0, phase: 0 });
  features.push({ x: -96, d: endDist * 0.3, type: 'pagoda', s: 1.5, hue: 20, phase: 0 });

  const rings = [];
  for (let i = 0; i < rt.rings; i++) {
    rings.push({
      d: 420 + i * ((endDist - 900) / Math.max(1, rt.rings - 1 || 1)),
      x: Math.sin(i * 1.7 + rt.seed) * 34,
      alt: 62 + ((i * 37 + rt.seed) % 70),
      got: false, missed: false,
    });
  }
  const beacons = [];
  for (let i = 0; i < rt.beacons; i++) {
    beacons.push({
      d: 700 + i * ((endDist - 1300) / Math.max(1, rt.beacons)),
      x: (i % 2 === 0 ? 1 : -1) * (26 + (i * 13) % 30),
      lit: false, passed: false,
    });
  }
  const strip = STRIPS[G.routeIdx % STRIPS.length];
  return { features, rings, beacons, endDist, strip, stripX: 0 };
}

function terrainKind(rt, x, d) {
  // Returns a palette key for the ground quad at (x, d).
  const riverX = Math.sin(d * 0.0016 + rt.seed) * 55 + Math.sin(d * 0.00043) * 30;
  const riverW = rt.region === 'harbour' ? 0 : 26 + Math.sin(d * 0.002) * 7;
  if (riverW > 0 && Math.abs(x - riverX) < riverW) return 'river';
  if (rt.region === 'harbour' && x > 46) return 'sea';
  if (rt.region === 'islands') {
    const isl = Math.sin(d * 0.0011 + x * 0.008) + Math.sin(x * 0.02 - d * 0.0006);
    if (isl < -0.55) return 'sea';
    if (isl < -0.25) return 'sand';
    return (Math.floor(x / 34) + Math.floor(d / 90)) % 2 ? 'fieldA' : 'fieldB';
  }
  if (rt.region === 'terraces') {
    const step = Math.floor((Math.abs(x) + d * 0.05) / 30) % 4;
    return ['fieldA', 'fieldB', 'paddy', 'fieldC'][step];
  }
  const cell = Math.floor((x + 400) / 38) * 7 + Math.floor(d / 110) * 13;
  const pick = ((cell * 2654435761) >>> 8) % 5;
  return ['fieldA', 'fieldB', 'paddy', 'fieldC', 'fieldA'][pick];
}

const GROUND = {
  river: '#1d7f8c', sea: '#14607e', sand: '#e6cf94',
  fieldA: '#4da653', fieldB: '#79b34a', fieldC: '#c9b458', paddy: '#8fd0c2',
};

// ---------- flight setup ----------
function startFlight(mode) {
  G.mode = mode || G.mode;
  if (G.mode === 'daily') {
    const day = Math.floor(Date.now() / 86400000);
    G.routeIdx = day % ROUTES.length;
  }
  const rt = route();
  const world = buildWorld(rt);
  const ac = aircraft();
  const tide = G.mode === 'free' ? Infinity
    : G.mode === 'landing' ? world.strip.tide
    : G.mode === 'beacon' ? Math.round(rt.tide * 0.8)
    : rt.tide;
  G.f = {
    world, rt,
    dist: 0, x: 0, alt: G.mode === 'landing' ? 120 : 46,
    speed: 0, throttle: 0, bank: 0, pitch: 0, vs: 0,
    heading: (G.routeIdx * 37) % 360,
    charge: 55 + ac.charge * 3, hull: 100,
    tide, elapsed: 0, score: 0,
    ringsGot: 0, beaconsLit: 0, parcels: rt.beacons,
    airborne: G.mode === 'landing' || G.mode === 'free',
    landed: false, crashed: false, stall: false,
    gust: 0, shake: 0, msg: '', msgT: 0,
    rivals: RIVALS.map((r, i) => ({ ...r, dist: -40 - i * 60, x: (i - 1) * 22, alt: 70 + i * 16 })),
    trail: [],
  };
  if (G.f.airborne) { G.f.speed = 88; G.f.throttle = 0.62; }
  G.screen = 'flight';
  G.paused = false;
  toast(modeName() + ' — ' + rt.name + ' (' + rt.regionName + ')');
}
function modeName() { return MODES.find((m) => m.id === G.mode).name; }
function toast(text) { G.toast = text; G.toastT = 3.2; }

// ---------- tiny synth (gesture-started, mutable) ----------
let audioCtx = null;
function beep(freq, dur, type) {
  if (save.muted) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.08, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) { /* no audio: fine */ }
}

// ---------- projection ----------
// Chase camera behind/above the plane. World units are metres; the plane
// sits ~30 m ahead of the camera so it fills the lower centre of frame.
const FOCAL = 880;
function project(f, x, alt, d) {
  const dz = d - f.dist + 30;
  if (dz < 4) return null;
  const s = FOCAL / dz;
  const camX = f.x * 0.8, camAlt = f.alt + 15;
  return { x: W / 2 + (G.viewOffsetX || 0) + (x - camX) * s, y: 318 + (camAlt - alt) * s, s, dz };
}

function drawSky() {
  const tod = timeOfDay(), wth = weather();
  const grad = ctx.createLinearGradient(0, 0, 0, 340);
  grad.addColorStop(0, tod.sky[0]); grad.addColorStop(0.62, tod.sky[1]); grad.addColorStop(1, tod.sky[2]);
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  // sun / moon
  const sunX = 980, sunY = 300 - tod.sun * 300;
  if (tod.sun > -0.05) {
    const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 150);
    glow.addColorStop(0, 'rgba(255,236,180,0.95)'); glow.addColorStop(0.25, 'rgba(255,190,110,0.55)'); glow.addColorStop(1, 'rgba(255,170,90,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(sunX, sunY, 150, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff3cf'; ctx.beginPath(); ctx.arc(sunX, sunY, 30, 0, 7); ctx.fill();
  } else {
    ctx.fillStyle = '#e8eef7'; ctx.beginPath(); ctx.arc(sunX, 84, 24, 0, 7); ctx.fill();
    ctx.fillStyle = tod.sky[0]; ctx.beginPath(); ctx.arc(sunX + 12, 76, 20, 0, 7); ctx.fill();
    const rnd = mulberry(42);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 130; i++) ctx.fillRect(rnd() * W, rnd() * 280, 2, 2);
  }
  // distant ridge silhouette
  ctx.fillStyle = 'rgba(38,64,84,0.55)';
  ctx.beginPath(); ctx.moveTo(0, 322);
  for (let x = 0; x <= W; x += 64) ctx.lineTo(x, 322 - 26 - 34 * Math.abs(Math.sin(x * 0.004 + 2)) - 18 * Math.sin(x * 0.011));
  ctx.lineTo(W, 322); ctx.closePath(); ctx.fill();
  // storm front wall on the right when the weather is wild
  if (wth.gust > 0.55) {
    const sg = ctx.createLinearGradient(880, 0, W, 0);
    sg.addColorStop(0, 'rgba(30,42,66,0)'); sg.addColorStop(1, 'rgba(24,34,58,0.88)');
    ctx.fillStyle = sg; ctx.fillRect(880, 0, W - 880, 330);
    ctx.fillStyle = 'rgba(40,54,82,0.9)';
    for (let i = 0; i < 7; i++) {
      const cx = 960 + i * 48, cy = 58 + (i % 3) * 34;
      ctx.beginPath(); ctx.ellipse(cx, cy, 86, 30, 0, 0, 7); ctx.fill();
    }
    // rain curtain under the front
    ctx.strokeStyle = 'rgba(180,205,235,0.35)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < 60; i++) {
      const rx = 950 + ((i * 53 + G.t * 260) % 320), ry = 120 + ((i * 97 + G.t * 420) % 200);
      ctx.moveTo(rx, ry); ctx.lineTo(rx - 5, ry + 16);
    }
    ctx.stroke();
  }
  // drifting clouds
  const cloudRnd = mulberry(7);
  ctx.fillStyle = tod.sun < 0 ? 'rgba(30,44,74,0.9)' : 'rgba(255,252,246,0.92)';
  for (let i = 0; i < 9; i++) {
    const baseX = cloudRnd() * (W + 300), baseY = 36 + cloudRnd() * 150, sc = 0.6 + cloudRnd();
    const cx = ((baseX + G.t * (6 + wth.wind)) % (W + 300)) - 150;
    ctx.beginPath();
    ctx.ellipse(cx, baseY, 74 * sc, 20 * sc, 0, 0, 7);
    ctx.ellipse(cx + 44 * sc, baseY + 6, 52 * sc, 16 * sc, 0, 0, 7);
    ctx.ellipse(cx - 48 * sc, baseY + 8, 46 * sc, 14 * sc, 0, 0, 7);
    ctx.fill();
  }
}

function drawGround(f) {
  const rt = f.rt;
  const rows = [];
  for (let dz = 16; dz < 6200; dz *= 1.15) rows.push(dz);
  const xSteps = [-1700, -1150, -780, -530, -360, -250, -175, -125, -88, -60, -38, -19, 0,
    19, 38, 60, 88, 125, 175, 250, 360, 530, 780, 1150, 1700];
  for (let r = rows.length - 2; r >= 0; r--) {
    const dNear = f.dist + rows[r] - 30, dFar = f.dist + rows[r + 1] - 30;
    for (let c = 0; c < xSteps.length - 1; c++) {
      const x0 = xSteps[c], x1 = xSteps[c + 1];
      const kind = terrainKind(rt, (x0 + x1) / 2, (dNear + dFar) / 2);
      const p1 = project(f, x0, 0, dNear), p2 = project(f, x1, 0, dNear);
      const p3 = project(f, x1, 0, dFar), p4 = project(f, x0, 0, dFar);
      if (!p1 || !p2 || !p3 || !p4) continue;
      const fogAmt = clamp(rows[r] / 2600, 0, 1) * (0.55 + weather().fog * 0.5);
      ctx.fillStyle = shade(GROUND[kind], (1 - fogAmt * 0.5) * ((kind === 'sea' || kind === 'river') && (c + r) % 2 ? 1.13 : 1));
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y);
      ctx.closePath(); ctx.fill();
      if (kind === 'river' || kind === 'sea' || kind === 'paddy') {
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y);
        ctx.closePath(); ctx.fill();
      }
    }
  }
  // landing strip with threshold, centreline and glide-path lights
  drawStrip(f);
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(((n >> 16) & 255) * k, 0, 255) | 0;
  const g = clamp(((n >> 8) & 255) * k, 0, 255) | 0;
  const b = clamp((n & 255) * k, 0, 255) | 0;
  return 'rgb(' + r + ',' + g + ',' + b + ')';
}

function drawStrip(f) {
  const start = Math.max(f.world.endDist, f.dist - 24), len = f.world.strip.length;
  const corners = [
    project(f, -13, 0, start), project(f, 13, 0, start),
    project(f, 13, 0, start + len), project(f, -13, 0, start + len),
  ];
  if (corners.some((p) => !p)) return;
  const [a, b, c, d] = corners;
  if (a.y < 300 && c.y < 300) return; // still beyond the horizon line
  ctx.fillStyle = '#3c4148';
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); ctx.fill();
  // tide water creeping over the far end as the timer runs out
  const tideFrac = f.tide === Infinity ? 0 : clamp(1 - f.tide / f.rt.tide, 0, 1);
  if (tideFrac > 0.45) {
    const floodD = start + len * (1 - (tideFrac - 0.45) * 1.4);
    const f1 = project(f, -15, 0, floodD), f2 = project(f, 15, 0, floodD);
    if (f1 && f2) {
      ctx.fillStyle = 'rgba(28,120,160,0.75)';
      ctx.beginPath(); ctx.moveTo(f1.x, f1.y); ctx.lineTo(f2.x, f2.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); ctx.fill();
    }
  }
  // threshold bars + centreline dashes
  ctx.fillStyle = '#f4f6f8';
  for (let i = -2; i <= 2; i++) {
    const p1 = project(f, i * 4.6 - 1.1, 0, start + 6), p2 = project(f, i * 4.6 + 1.1, 0, start + 6);
    const p3 = project(f, i * 4.6 + 1.1, 0, start + 26), p4 = project(f, i * 4.6 - 1.1, 0, start + 26);
    if (p1 && p2 && p3 && p4) { ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y); ctx.closePath(); ctx.fill(); }
  }
  for (let dd = 44; dd < len - 20; dd += 44) {
    const p1 = project(f, -0.8, 0, start + dd), p2 = project(f, 0.8, 0, start + dd);
    const p3 = project(f, 0.8, 0, start + dd + 20), p4 = project(f, -0.8, 0, start + dd + 20);
    if (p1 && p2 && p3 && p4) { ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y); ctx.closePath(); ctx.fill(); }
  }
  // glide-path lights (PAPI-style): white = on glide, red = low
  const glideAlt = clamp((start - f.dist) * 0.052, 0, 200);
  const onGlide = f.alt >= glideAlt - 6;
  for (let i = 0; i < 4; i++) {
    const p = project(f, -19 - i * 3.4, 1.2, start + 10);
    if (!p) continue;
    ctx.fillStyle = i < (onGlide ? 2 : 1) ? '#ffffff' : '#ff4040';
    ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(2, p.s * 0.55), 0, 7); ctx.fill();
  }
  // edge lights
  ctx.fillStyle = '#ffd76a';
  for (let dd = 0; dd <= len; dd += 40) {
    for (const ex of [-14.5, 14.5]) {
      const p = project(f, ex, 0.8, start + dd);
      if (p) { ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.6, p.s * 0.4), 0, 7); ctx.fill(); }
    }
  }
}

function drawFeature(f, feat) {
  const p = project(f, feat.x, 0, feat.d);
  if (!p || p.x < -160 || p.x > W + 160) return;
  const s = p.s * feat.s * 1.45;
  if (s < 0.4) return;
  const x = p.x, y = p.y;
  ctx.save();
  if (feat.type === 'tree' || feat.type === 'palm') {
    ctx.strokeStyle = '#5a4632'; ctx.lineWidth = Math.max(1, s * 0.5);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (feat.type === 'palm' ? s * 1.6 : 0), y - s * 5); ctx.stroke();
    ctx.fillStyle = feat.type === 'palm' ? '#2e8f57' : '#2f7d3e';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + feat.phase;
      ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * s * 1.7, y - s * 5.6 + Math.sin(a) * s * 0.9, s * 1.9, s * 0.85, a, 0, 7); ctx.fill();
    }
  } else if (feat.type === 'house' || feat.type === 'hut') {
    const w = s * 7, h = s * 4.2;
    ctx.fillStyle = feat.type === 'hut' ? '#c9a86a' : '#f0e2c8';
    ctx.fillRect(x - w / 2, y - h, w, h);
    ctx.fillStyle = 'hsl(' + feat.hue + ',55%,42%)';
    ctx.beginPath(); ctx.moveTo(x - w * 0.62, y - h); ctx.lineTo(x, y - h - s * 3); ctx.lineTo(x + w * 0.62, y - h); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    ctx.fillRect(x - w * 0.28, y - h * 0.66, s * 1.1, s * 1.1);
    ctx.fillRect(x + w * 0.14, y - h * 0.66, s * 1.1, s * 1.1);
  } else if (feat.type === 'pagoda') {
    ctx.fillStyle = '#8c4a34';
    for (let i = 0; i < 4; i++) {
      const w = s * (8 - i * 1.5), yy = y - i * s * 3.4;
      ctx.fillRect(x - w * 0.32, yy - s * 3.2, w * 0.64, s * 3.2);
      ctx.fillStyle = '#5e3226';
      ctx.beginPath(); ctx.moveTo(x - w / 2, yy - s * 3.2); ctx.lineTo(x, yy - s * 5); ctx.lineTo(x + w / 2, yy - s * 3.2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#8c4a34';
    }
  } else if (feat.type === 'lighthouse') {
    const h = s * 17;
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 ? '#e8e4da' : '#d23b2e';
      const wBot = s * (3.4 - i * 0.32), wTop = s * (3.4 - (i + 1) * 0.32);
      ctx.beginPath();
      ctx.moveTo(x - wBot, y - (h / 5) * i); ctx.lineTo(x + wBot, y - (h / 5) * i);
      ctx.lineTo(x + wTop, y - (h / 5) * (i + 1)); ctx.lineTo(x - wTop, y - (h / 5) * (i + 1));
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#2c3440'; ctx.fillRect(x - s * 1.7, y - h - s * 2.2, s * 3.4, s * 2.2);
    const beam = 0.5 + 0.5 * Math.sin(G.t * 1.4);
    ctx.fillStyle = 'rgba(255,240,170,' + (0.25 + beam * 0.5) + ')';
    ctx.beginPath(); ctx.arc(x, y - h - s * 1.1, s * 1.15, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,240,170,0.13)';
    ctx.beginPath(); ctx.moveTo(x, y - h - s * 1.1);
    ctx.lineTo(x - s * 46, y - h + s * 6); ctx.lineTo(x - s * 46, y - h - s * 10); ctx.closePath(); ctx.fill();
  } else if (feat.type === 'crane') {
    ctx.strokeStyle = '#d97b29'; ctx.lineWidth = Math.max(1.4, s * 0.55);
    ctx.beginPath();
    ctx.moveTo(x - s * 3, y); ctx.lineTo(x - s * 3, y - s * 15);
    ctx.moveTo(x + s * 3, y); ctx.lineTo(x + s * 3, y - s * 15);
    ctx.moveTo(x - s * 3, y - s * 15); ctx.lineTo(x + s * 13, y - s * 15);
    ctx.moveTo(x - s * 3, y - s * 15); ctx.lineTo(x + s * 3, y - s * 9);
    ctx.moveTo(x + s * 10, y - s * 15); ctx.lineTo(x + s * 10, y - s * 8);
    ctx.stroke();
    ctx.fillStyle = 'hsl(' + feat.hue + ',60%,45%)';
    ctx.fillRect(x + s * 7.4, y - s * 8, s * 5.2, s * 2.6);
  } else if (feat.type === 'stack') {
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = 'hsl(' + ((feat.hue + i * 70) % 360) + ',58%,' + (40 + i * 6) + '%)';
      ctx.fillRect(x - s * 4.5 + (i % 2) * s * 1.2, y - s * 2.7 * (i + 1), s * 9, s * 2.7);
    }
  } else if (feat.type === 'boat') {
    ctx.fillStyle = '#7a4a2e';
    ctx.beginPath(); ctx.moveTo(x - s * 5, y); ctx.lineTo(x + s * 5, y); ctx.lineTo(x + s * 3.4, y + s * 1.6); ctx.lineTo(x - s * 3.4, y + s * 1.6); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#4a3423'; ctx.lineWidth = Math.max(1, s * 0.35);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - s * 7); ctx.stroke();
    ctx.fillStyle = 'rgba(250,246,235,0.95)';
    ctx.beginPath(); ctx.moveTo(x, y - s * 7); ctx.lineTo(x, y - s * 0.6); ctx.lineTo(x + s * 3.6, y - s * 0.6); ctx.closePath(); ctx.fill();
  } else if (feat.type === 'turbine') {
    ctx.strokeStyle = '#e8edf2'; ctx.lineWidth = Math.max(1.2, s * 0.5);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - s * 12); ctx.stroke();
    ctx.lineWidth = Math.max(1, s * 0.42);
    for (let i = 0; i < 3; i++) {
      const a = G.t * 2.2 + feat.phase + (i * Math.PI * 2) / 3;
      ctx.beginPath(); ctx.moveTo(x, y - s * 12);
      ctx.lineTo(x + Math.cos(a) * s * 5.4, y - s * 12 + Math.sin(a) * s * 5.4); ctx.stroke();
    }
  }
  ctx.restore();
}

function drawRingsAndBeacons(f) {
  // beacons: light pillars on harbour posts
  for (const b of f.world.beacons) {
    const base = project(f, b.x, 0, b.d);
    if (!base || base.dz > 1000) continue;
    const top = project(f, b.x, 34, b.d);
    if (!top) continue;
    ctx.strokeStyle = '#3a4450'; ctx.lineWidth = Math.max(1.4, base.s * 0.5);
    ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
    const col = b.lit ? '255,214,90' : '120,200,255';
    const pulse = 0.65 + 0.35 * Math.sin(G.t * 3 + b.d);
    const glow = ctx.createRadialGradient(top.x, top.y, 1, top.x, top.y, base.s * 7 * pulse);
    glow.addColorStop(0, 'rgba(' + col + ',0.95)'); glow.addColorStop(1, 'rgba(' + col + ',0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(top.x, top.y, base.s * 7 * pulse, 0, 7); ctx.fill();
    ctx.fillStyle = b.lit ? '#ffe9a8' : '#cfeaff';
    ctx.beginPath(); ctx.arc(top.x, top.y, Math.max(2, base.s * 1.15), 0, 7); ctx.fill();
    if (!b.lit && !b.passed) {
      ctx.fillStyle = 'rgba(8,20,34,0.72)';
      const label = 'BEACON';
      ctx.font = '700 ' + clamp(base.s * 2.6, 10, 19) + 'px system-ui';
      const tw = ctx.measureText(label).width;
      ctx.fillRect(top.x - tw / 2 - 6, top.y - base.s * 5.4 - 8, tw + 12, clamp(base.s * 2.6, 10, 19) + 8);
      ctx.fillStyle = '#bfe6ff'; ctx.textAlign = 'center';
      ctx.fillText(label, top.x, top.y - base.s * 5.4 + clamp(base.s * 2.6, 10, 19) - 4);
    }
  }
  // rings: glowing charge gates
  for (const r of f.world.rings) {
    if (r.got || r.missed) continue;
    const p = project(f, r.x, r.alt, r.d);
    if (!p || p.dz > 1050) continue;
    const rad = 11 * p.s;
    const next = nextRing(f) === r;
    ctx.save();
    ctx.strokeStyle = next ? 'rgba(255,190,60,0.35)' : 'rgba(90,220,255,0.22)';
    ctx.lineWidth = rad * 0.34;
    ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, 7); ctx.stroke();
    ctx.strokeStyle = next ? '#ffc23c' : '#5ad8ff';
    ctx.lineWidth = Math.max(2, rad * 0.13);
    ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, 7); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = Math.max(1, rad * 0.045);
    ctx.beginPath(); ctx.arc(p.x, p.y, rad * 0.9, 0, 7); ctx.stroke();
    // chevrons pointing through
    ctx.fillStyle = next ? '#ffc23c' : '#5ad8ff';
    for (let i = 0; i < 4; i++) {
      const a = G.t * 1.6 + (i * Math.PI) / 2;
      const cx = p.x + Math.cos(a) * rad, cy = p.y + Math.sin(a) * rad;
      ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, rad * 0.09), 0, 7); ctx.fill();
    }
    ctx.restore();
  }
}
function nextRing(f) { return f.world.rings.find((r) => !r.got && !r.missed) || null; }
function nextBeacon(f) { return f.world.beacons.find((b) => !b.lit && !b.passed) || null; }

// The kite-plane, drawn large from behind-above: curved sail wing with
// panel shading, fuselage, tail, spinning prop blur, nav lights, mail pod.
function drawPlane(f, opts) {
  const o = opts || {};
  const cx = o.x !== undefined ? o.x : W / 2 + (G.viewOffsetX || 0) + (G.planeOffsetX || 0) + f.x * 1.15;
  const cy = o.y !== undefined ? o.y : 470 - f.pitch * 46 + Math.sin(G.t * 2.1) * 3;
  const scale = o.scale || 1;
  const bank = o.bank !== undefined ? o.bank : f.bank;
  const hue = o.hue !== undefined ? o.hue : aircraft().hue;
  // ground shadow
  if (!o.noShadow) {
    const sh = project(f, f.x, 0, f.dist + 30);
    if (sh && sh.y < 640) {
      ctx.fillStyle = 'rgba(10,30,20,0.30)';
      ctx.beginPath(); ctx.ellipse(cx, Math.min(sh.y, 636), 150 * scale, 17 * scale, 0, 0, 7); ctx.fill();
    }
  }
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(bank * 0.55);
  ctx.scale(scale, scale);
  const flap = Math.sin(G.t * 3.2) * 4 * (0.4 + weather().gust);
  // ribbon trail from the wingtips
  ctx.strokeStyle = 'hsla(' + hue + ',85%,62%,0.55)';
  ctx.lineWidth = 5; ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 208, -34 + flap * side);
    for (let i = 1; i <= 5; i++) {
      ctx.lineTo(side * (208 + i * 14), -34 + flap * side + i * 15 + Math.sin(G.t * 6 + i * 1.4) * 7);
    }
    ctx.stroke();
  }
  // main sail wing (two panels per side, shaded)
  for (const side of [-1, 1]) {
    const tipY = -46 + flap * side * 0.6;
    const panels = [
      { x0: 8, x1: 108, l: 58 }, { x0: 108, x1: 212, l: 46 },
    ];
    for (const pan of panels) {
      const y0 = -16 - (pan.x0 / 212) * 30, y1 = -16 - (pan.x1 / 212) * 30 + (pan.x1 > 200 ? flap * side * 0.6 : 0);
      const grad = ctx.createLinearGradient(0, -70, 0, 26);
      grad.addColorStop(0, 'hsl(' + hue + ',82%,' + (pan.l + 14) + '%)');
      grad.addColorStop(1, 'hsl(' + hue + ',78%,' + (pan.l - 12) + '%)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(side * pan.x0, y0);
      ctx.quadraticCurveTo(side * ((pan.x0 + pan.x1) / 2), Math.min(y0, y1) - 17, side * pan.x1, y1);
      ctx.lineTo(side * pan.x1, y1 + 30);
      ctx.quadraticCurveTo(side * ((pan.x0 + pan.x1) / 2), Math.max(y0, y1) + 34, side * pan.x0, y0 + 34);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(20,26,38,0.35)'; ctx.lineWidth = 1.6; ctx.stroke();
    }
    // spar lines
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(side * 10, -14); ctx.quadraticCurveTo(side * 110, -58, side * 210, tipY); ctx.stroke();
    // nav light
    const blink = Math.sin(G.t * 5.2) > 0.25;
    ctx.fillStyle = side < 0 ? (blink ? '#ff4444' : '#7a2020') : (blink ? '#3dff7a' : '#1d6b38');
    ctx.beginPath(); ctx.arc(side * 212, tipY + 8, 6, 0, 7); ctx.fill();
  }
  // tailplane + fin
  ctx.fillStyle = 'hsl(' + hue + ',75%,40%)';
  ctx.beginPath();
  ctx.moveTo(-72, 62); ctx.quadraticCurveTo(0, 44, 72, 62); ctx.lineTo(64, 80); ctx.quadraticCurveTo(0, 66, -64, 80);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'hsl(' + ((hue + 40) % 360) + ',80%,52%)';
  ctx.beginPath();
  ctx.moveTo(-7, 78); ctx.lineTo(0, 18); ctx.lineTo(9, 78); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(1, 52, 5.5, 0, 7); ctx.fill();
  // fuselage (shaded teardrop, nose away from camera)
  const body = ctx.createLinearGradient(-34, 0, 34, 0);
  body.addColorStop(0, '#8a5a38'); body.addColorStop(0.32, '#e8c898'); body.addColorStop(0.55, '#f7e3bc'); body.addColorStop(1, '#7c4f30');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -86);
  ctx.bezierCurveTo(30, -70, 36, -18, 30, 34);
  ctx.bezierCurveTo(26, 66, 14, 86, 0, 90);
  ctx.bezierCurveTo(-14, 86, -26, 66, -30, 34);
  ctx.bezierCurveTo(-36, -18, -30, -70, 0, -86);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(60,36,18,0.45)'; ctx.lineWidth = 2; ctx.stroke();
  // canopy with pilot silhouette
  const canopy = ctx.createLinearGradient(0, -64, 0, -6);
  canopy.addColorStop(0, '#bfe9ff'); canopy.addColorStop(1, '#2c6ea8');
  ctx.fillStyle = canopy;
  ctx.beginPath(); ctx.ellipse(0, -34, 19, 30, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(24,32,48,0.85)';
  ctx.beginPath(); ctx.arc(0, -40, 9.5, 0, 7); ctx.fill();
  ctx.fillStyle = 'hsl(' + hue + ',85%,55%)';
  ctx.beginPath(); ctx.arc(0, -44, 10, Math.PI, 0); ctx.fill(); // helmet cap
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.beginPath(); ctx.ellipse(-7, -48, 5, 12, -0.4, 0, 7); ctx.fill();
  // mail pod + guild stripe
  ctx.fillStyle = 'hsl(' + hue + ',80%,48%)';
  ctx.fillRect(-29, 6, 58, 11);
  ctx.fillStyle = '#a8732f';
  ctx.beginPath(); ctx.roundRect(-20, 26, 40, 26, 7); ctx.fill();
  ctx.strokeStyle = '#6e4517'; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.fillStyle = '#fff7e0'; ctx.font = '800 13px system-ui'; ctx.textAlign = 'center';
  ctx.fillText('MAIL', 0, 44);
  // charge coils glow with stored charge
  const chargeFrac = f ? clamp(f.charge / 100, 0, 1) : 0.7;
  ctx.strokeStyle = 'rgba(120,225,255,' + (0.25 + chargeFrac * 0.75) + ')';
  ctx.lineWidth = 3.4;
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.arc(side * 40, -2, 13, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.arc(side * 40, -2, 7, 0, 7); ctx.stroke();
  }
  // propeller blur at the nose (seen over the top)
  ctx.save();
  ctx.translate(0, -88);
  ctx.fillStyle = 'rgba(30,34,44,0.20)';
  ctx.beginPath(); ctx.ellipse(0, 0, 46, 7, 0, 0, 7); ctx.fill();
  ctx.rotate(Math.sin(G.t * 40) * 0.12);
  ctx.fillStyle = 'rgba(30,34,44,0.55)';
  ctx.beginPath(); ctx.ellipse(0, 0, 46, 3.6, 0, 0, 7); ctx.fill();
  ctx.restore();
  ctx.restore();
}

function drawRivals(f) {
  for (const r of f.rivals) {
    const p = project(f, r.x, r.alt, r.dist);
    if (!p || p.dz < 46 || p.dz > 620) continue;
    const sc = clamp(p.s / 29, 0.12, 0.85);
    drawPlane(f, { x: p.x, y: p.y, scale: sc, hue: r.hue, bank: Math.sin(G.t + r.dist * 0.01) * 0.3, noShadow: true });
    ctx.fillStyle = 'rgba(8,20,34,0.7)';
    ctx.font = '700 12px system-ui'; ctx.textAlign = 'center';
    const tw = ctx.measureText(r.name).width;
    ctx.fillRect(p.x - tw / 2 - 5, p.y - 66 * sc - 16, tw + 10, 17);
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText(r.name, p.x, p.y - 66 * sc - 3);
  }
}

function drawRain() {
  const wth = weather();
  if (wth.rain <= 0) return;
  ctx.strokeStyle = 'rgba(190,220,250,' + (0.16 + wth.rain * 0.3) + ')';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  const n = Math.floor(wth.rain * 170);
  for (let i = 0; i < n; i++) {
    const rx = ((i * 173 + G.t * 620) % (W + 80)) - 40;
    const ry = ((i * 311 + G.t * 980) % H);
    ctx.moveTo(rx, ry); ctx.lineTo(rx - 7, ry + 22);
  }
  ctx.stroke();
}

function drawWorld(f) {
  drawSky();
  drawGround(f);
  // features far-to-near
  const visible = f.world.features.filter((ft) => ft.d > f.dist - 40 && ft.d < f.dist + 1150);
  visible.sort((a, b) => b.d - a.d);
  for (const ft of visible) drawFeature(f, ft);
  drawRingsAndBeacons(f);
  drawRivals(f);
  drawPlane(f);
  drawRain();
  if (weather().fog > 0.12) {
    const fg = ctx.createLinearGradient(0, 180, 0, 460);
    fg.addColorStop(0, 'rgba(226,238,244,' + weather().fog * 0.75 + ')');
    fg.addColorStop(1, 'rgba(226,238,244,0)');
    ctx.fillStyle = fg; ctx.fillRect(0, 180, W, 280);
  }
}

// ---------- HUD & instruments ----------
function panel(x, y, w, h, alpha) {
  ctx.fillStyle = 'rgba(7,18,32,' + (alpha === undefined ? 0.78 : alpha) + ')';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(140,210,255,0.35)'; ctx.lineWidth = 1.4; ctx.stroke();
}
function bigStat(x, y, label, value, unit, warn) {
  panel(x, y, 148, 74);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#8fd8ff'; ctx.font = '800 15px system-ui';
  ctx.fillText(label, x + 14, y + 24);
  ctx.fillStyle = warn ? '#ff6a5e' : '#ffffff';
  ctx.font = '800 37px system-ui';
  ctx.fillText(value, x + 13, y + 62);
  if (unit) {
    const valueW = ctx.measureText(value).width;
    ctx.fillStyle = '#b9d9ee'; ctx.font = '700 15px system-ui';
    ctx.fillText(unit, x + 20 + valueW, y + 62);
  }
}

function drawHUD(f) {
  const rt = f.rt;
  // objective panel (top-left)
  panel(16, 14, 348, 118);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd76a'; ctx.font = '800 19px system-ui';
  ctx.fillText(rt.name.toUpperCase(), 32, 42);
  ctx.fillStyle = '#cfe9f7'; ctx.font = '600 14.5px system-ui';
  ctx.fillText(modeName() + ' · ' + rt.regionName + ' · ' + weather().name, 32, 65);
  const ring = nextRing(f), beacon = nextBeacon(f);
  ctx.font = '700 16px system-ui';
  ctx.fillStyle = '#ffffff';
  let objective;
  if (!f.airborne && !f.landed) objective = 'Throttle up (E) to take off';
  else if (G.mode === 'landing') objective = 'Land on ' + f.world.strip.name + ' — mind the crosswind';
  else if (ring) objective = 'Ring ' + (f.ringsGot + 1) + '/' + rt.rings + ' in ' + Math.max(0, Math.round(ring.d - f.dist)) + ' m';
  else if (beacon) objective = 'Light the beacon (SPACE) — ' + Math.max(0, Math.round(beacon.d - f.dist)) + ' m';
  else objective = 'Final approach: land on ' + f.world.strip.name;
  ctx.fillText(objective, 32, 92);
  ctx.fillStyle = '#9fd8a8'; ctx.font = '700 15px system-ui';
  ctx.fillText('Rings ' + f.ringsGot + '/' + rt.rings + '   Beacons ' + f.beaconsLit + '/' + rt.beacons + '   Score ' + f.score, 32, 116);

  // big flight numbers (top-centre): the brief's ALT / SPD / HDG
  bigStat(372, 14, 'ALTITUDE', String(Math.max(0, Math.round(f.alt))), 'm');
  bigStat(532, 14, 'SPEED', String(Math.round(f.speed)), 'kt', f.stall);
  bigStat(692, 14, 'HEADING', String(Math.round(((f.heading % 360) + 360) % 360)).padStart(3, '0'), '°');
  bigStat(852, 14, 'CHARGE', String(Math.round(f.charge)), '%', f.charge < 18);

  // tide + par (top-right)
  panel(1016, 14, 248, 118);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#8fd8ff'; ctx.font = '800 15px system-ui';
  ctx.fillText('TIDE CLOSES STRIP', 1032, 38);
  ctx.fillStyle = f.tide < 30 ? '#ff6a5e' : '#ffffff';
  ctx.font = '800 40px system-ui';
  ctx.fillText(f.tide === Infinity ? '--:--' : fmtTime(f.tide), 1030, 80);
  ctx.fillStyle = '#cfe9f7'; ctx.font = '700 15px system-ui';
  ctx.fillText('Time ' + fmtTime(f.elapsed) + '  ·  Par ' + fmtTime(rt.par), 1032, 106);
  ctx.fillText('Crosswind ' + rt.crosswind + ' kt', 1032, 126);

  if (f.stall) {
    ctx.fillStyle = 'rgba(160,20,14,0.88)';
    ctx.beginPath(); ctx.roundRect(520, 104, 240, 44, 10); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '800 26px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('STALL — DIVE!', 640, 135);
  }
  if (f.msgT > 0 && f.msg) {
    ctx.font = '800 27px system-ui'; ctx.textAlign = 'center';
    const tw = ctx.measureText(f.msg).width;
    ctx.fillStyle = 'rgba(7,18,32,0.82)';
    ctx.beginPath(); ctx.roundRect(640 - tw / 2 - 18, 156, tw + 36, 44, 11); ctx.fill();
    ctx.fillStyle = '#ffd76a';
    ctx.fillText(f.msg, 640, 187);
  }
  drawInstruments(f);
}

function drawInstruments(f) {
  const y = 606;
  panel(16, y, 1248, 100, 0.86);
  // attitude ball
  const ax = 78, ay = y + 50;
  ctx.save();
  ctx.beginPath(); ctx.arc(ax, ay, 38, 0, 7); ctx.clip();
  ctx.translate(ax, ay); ctx.rotate(-f.bank * 0.7);
  ctx.fillStyle = '#3d8fd1'; ctx.fillRect(-60, -60 + f.pitch * 26, 120, 60);
  ctx.fillStyle = '#8a6a42'; ctx.fillRect(-60, f.pitch * 26, 120, 60);
  ctx.fillStyle = '#fff'; ctx.fillRect(-60, f.pitch * 26 - 1, 120, 2);
  ctx.restore();
  ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(ax - 24, ay); ctx.lineTo(ax - 7, ay); ctx.lineTo(ax, ay + 7); ctx.lineTo(ax + 7, ay); ctx.lineTo(ax + 24, ay); ctx.stroke();
  ctx.fillStyle = '#8fd8ff'; ctx.font = '700 12px system-ui'; ctx.textAlign = 'center';
  ctx.fillText('ATTITUDE', ax, y + 96);

  // compass tape
  const cx0 = 150, cw = 300;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(cx0, y + 14, cw, 44, 8); ctx.clip();
  ctx.fillStyle = '#0d2238'; ctx.fillRect(cx0, y + 14, cw, 44);
  ctx.textAlign = 'center';
  for (let deg = -60; deg <= 60; deg += 10) {
    const heading = ((Math.round(f.heading / 10) * 10 + deg) % 360 + 360) % 360;
    const x = cx0 + cw / 2 + (deg - (f.heading % 10)) * 4.4;
    if (heading % 30 !== 0) {
      ctx.fillStyle = '#7fa8c4'; ctx.fillRect(x - 1, y + 48, 2, 6);
      continue;
    }
    const label = heading === 0 ? 'N' : heading === 90 ? 'E' : heading === 180 ? 'S' : heading === 270 ? 'W' : String(heading / 10).padStart(2, '0');
    ctx.fillStyle = label.length === 1 && isNaN(label) ? '#ffd76a' : '#cfe9f7';
    ctx.font = '800 17px system-ui';
    ctx.fillText(label, x, y + 42);
    ctx.fillRect(x - 1, y + 48, 2, 7);
  }
  ctx.restore();
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath(); ctx.moveTo(cx0 + cw / 2 - 7, y + 10); ctx.lineTo(cx0 + cw / 2 + 7, y + 10); ctx.lineTo(cx0 + cw / 2, y + 20); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#8fd8ff'; ctx.font = '700 12px system-ui'; ctx.textAlign = 'center';
  ctx.fillText('COMPASS · ' + aircraft().name.toUpperCase(), cx0 + cw / 2, y + 80);

  // vertical speed + throttle bars
  bar(486, y + 16, 170, 'VERT SPEED', clamp((f.vs + 14) / 28, 0, 1), (f.vs >= 0 ? '+' : '') + f.vs.toFixed(1) + ' m/s', '#5ad8ff');
  bar(486, y + 56, 170, 'THROTTLE', f.throttle, Math.round(f.throttle * 100) + '%', '#ffb36b');
  bar(690, y + 16, 190, 'CHARGE (FUEL)', clamp(f.charge / 100, 0, 1), Math.round(f.charge) + '%', f.charge < 18 ? '#ff6a5e' : '#54e0ff');
  bar(690, y + 56, 190, 'HULL', clamp(f.hull / 100, 0, 1), Math.round(f.hull) + '%', f.hull < 35 ? '#ff6a5e' : '#7ee08a');

  // minimap: route line with rings, beacons, strip, rivals, player
  const mx = 918, mw = 330;
  ctx.fillStyle = '#0d2238';
  ctx.beginPath(); ctx.roundRect(mx, y + 12, mw, 62, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(140,210,255,0.4)'; ctx.stroke();
  const total = f.world.endDist + f.world.strip.length;
  const mapX = (d) => mx + 14 + clamp(d / total, 0, 1) * (mw - 28);
  ctx.strokeStyle = '#3f7ea6'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(mapX(0), y + 48); ctx.lineTo(mapX(total), y + 48); ctx.stroke();
  for (const r of f.world.rings) {
    ctx.fillStyle = r.got ? '#ffd76a' : r.missed ? '#5a6a78' : '#5ad8ff';
    ctx.beginPath(); ctx.arc(mapX(r.d), y + 48, 4.4, 0, 7); ctx.fill();
  }
  for (const b of f.world.beacons) {
    ctx.fillStyle = b.lit ? '#ffe9a8' : '#7ab8e8';
    ctx.fillRect(mapX(b.d) - 3, y + 30, 6, 10);
  }
  ctx.fillStyle = '#e8edf2';
  ctx.fillRect(mapX(f.world.endDist), y + 42, Math.max(8, mapX(total) - mapX(f.world.endDist)), 5);
  for (const r of f.rivals) {
    ctx.fillStyle = 'hsl(' + r.hue + ',80%,65%)';
    ctx.beginPath(); ctx.arc(mapX(r.dist), y + 62, 4, 0, 7); ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(mapX(f.dist), y + 34); ctx.lineTo(mapX(f.dist) - 6, y + 48); ctx.lineTo(mapX(f.dist) + 6, y + 48);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#8fd8ff'; ctx.font = '700 12px system-ui'; ctx.textAlign = 'left';
  ctx.fillText('ROUTE MAP · rings ● beacons ▮ strip ▬ rivals ●', mx + 4, y + 92);
}

function bar(x, y, w, label, frac, value, colour) {
  ctx.textAlign = 'left';
  ctx.fillStyle = '#8fd8ff'; ctx.font = '700 12px system-ui';
  ctx.fillText(label, x, y + 4);
  ctx.fillStyle = '#0d2238';
  ctx.beginPath(); ctx.roundRect(x, y + 9, w, 13, 6); ctx.fill();
  ctx.fillStyle = colour;
  if (frac > 0.01) { ctx.beginPath(); ctx.roundRect(x, y + 9, Math.max(10, w * frac), 13, 6); ctx.fill(); }
  ctx.fillStyle = '#ffffff'; ctx.font = '800 14px system-ui'; ctx.textAlign = 'right';
  ctx.fillText(value, x + w, y + 4);
  ctx.textAlign = 'left';
}

// ---------- buttons ----------
function button(x, y, w, h, label, action, opts) {
  const o = opts || {};
  const hover = G.mouse.x >= x && G.mouse.x <= x + w && G.mouse.y >= y && G.mouse.y <= y + h;
  ctx.fillStyle = o.selected ? '#c96a1e' : hover ? 'rgba(38,92,140,0.95)' : 'rgba(10,32,54,0.88)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 11); ctx.fill();
  ctx.strokeStyle = o.selected ? '#ffd76a' : 'rgba(140,210,255,0.55)';
  ctx.lineWidth = o.selected ? 2.6 : 1.4; ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
  ctx.font = '800 ' + (o.font || 19) + 'px system-ui';
  ctx.fillText(label, x + w / 2, y + h / 2 + (o.font || 19) * 0.36);
  if (o.sub) {
    ctx.fillStyle = '#b9d9ee'; ctx.font = '600 12.5px system-ui';
    ctx.fillText(o.sub, x + w / 2, y + h - 8);
  }
  G.buttons.push({ x, y, w, h, action });
}

// ---------- title screen (live demo flight behind) ----------
function demoFlight() {
  if (!G.f || G.screen === 'title' && !G.demoReady) {
    const keepMode = G.mode, keepRoute = G.routeIdx, keepScreen = G.screen;
    G.routeIdx = 13; // Crane Row, harbour coast
    startFlight('campaign');
    G.routeIdx = keepRoute; G.mode = keepMode; G.screen = keepScreen;
    const f = G.f;
    f.dist = 1150; f.x = -6; f.alt = 92; f.speed = 94; f.throttle = 0.66;
    f.charge = 74; f.heading = 42; f.airborne = true;
    f.ringsGot = 3; f.beaconsLit = 1; f.score = 1450;
    f.world.rings.forEach((r, i) => { r.got = i < 3; });
    f.world.beacons.forEach((b, i) => { b.lit = i < 1; });
    G.demoReady = true;
    G.toastT = 0;
  }
  return G.f;
}

function drawTitle() {
  const f = demoFlight();
  drawWorld(f);
  // title block
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(6,16,30,0.55)';
  ctx.beginPath(); ctx.roundRect(36, 30, 806, 196, 18); ctx.fill();
  ctx.fillStyle = '#ffd76a'; ctx.font = '800 24px system-ui';
  ctx.fillText('THE GUILD OF STORM-WIND COURIERS PRESENTS', 62, 72);
  ctx.font = '900 72px system-ui';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('MONSOON', 58, 142);
  ctx.fillStyle = '#5ad8ff';
  ctx.fillText('COURIER', 66 + ctx.measureText('MONSOON').width, 142);
  ctx.fillStyle = '#eaf6ff'; ctx.font = '600 20.5px system-ui';
  ctx.fillText('Dive through monsoon gusts to charge your kite-plane, then spend', 62, 178);
  ctx.fillText('that charge lighting harbour beacons before the tide closes the runway.', 62, 204);
  // volume strip — counted live from data.js
  panel(36, 240, 806, 56, 0.88);
  ctx.fillStyle = '#ffffff'; ctx.font = '800 22px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(
    COUNTS.routes + ' ROUTES  ·  ' + COUNTS.aircraft + ' AIRCRAFT  ·  ' + COUNTS.weathers + ' WEATHERS  ·  ' +
    COUNTS.stamps + ' STAMPS  ·  ' + COUNTS.upgrades + ' UPGRADES',
    439, 276);
  // mode buttons
  ctx.fillStyle = 'rgba(7,18,32,0.82)';
  ctx.beginPath(); ctx.roundRect(36, 318, 596, 38, 10); ctx.fill();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff'; ctx.font = '800 19px system-ui';
  ctx.fillText('CHOOSE A MODE — or press H for the hangar & route map', 52, 344);
  MODES.forEach((m, i) => {
    const x = 36 + (i % 3) * 256, y = 366 + Math.floor(i / 3) * 84;
    button(x, y, 240, 70, m.name, () => { G.demoReady = false; startFlight(m.id); },
      { selected: G.mode === m.id, font: 21, sub: m.id === 'campaign' ? '60 routes · 5 regions' : m.id === 'landing' ? '16 strips · graded' : m.id === 'beacon' ? 'beat the tide' : m.id === 'trial' ? 'par times · medals' : m.id === 'daily' ? 'one seeded route' : 'no clock, just fly' });
  });
  panel(36, 548, 806, 118, 0.82);
  ctx.textAlign = 'left'; ctx.fillStyle = '#cfe9f7'; ctx.font = '600 17px system-ui';
  ctx.fillText('Fly:  ← → bank & turn    ↑ ↓ climb / dive (diving charges the coils)', 58, 580);
  ctx.fillText('Throttle Q / E   ·   SPACE light beacon   ·   mouse drag steers   ·   ESC pause', 58, 608);
  ctx.fillStyle = '#ffd76a'; ctx.font = '700 17px system-ui';
  ctx.fillText('Stamps earned ' + Object.keys(save.stamps).length + '/' + COUNTS.stamps + '   ·   Guild coins ' + save.coins + '   ·   Next route: ' + route().name, 58, 640);
  button(1010, 572, 234, 50, 'HANGAR & MAP (H)', () => { G.screen = 'hangar'; }, { font: 19 });
  button(1010, 632, 234, 42, save.muted ? 'SOUND: OFF (M)' : 'SOUND: ON (M)', () => { save.muted = !save.muted; persist(); }, { font: 17 });
}

// ---------- hangar / route map ----------
function drawHangar() {
  const f = demoFlight();
  drawSky();
  ctx.fillStyle = 'rgba(6,16,30,0.72)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff'; ctx.font = '900 40px system-ui';
  ctx.fillText('HANGAR & ROUTE MAP', 36, 54);
  ctx.fillStyle = '#ffd76a'; ctx.font = '800 20px system-ui';
  ctx.fillText(COUNTS.routes + ' ROUTES · ' + COUNTS.aircraft + ' AIRCRAFT · ' + COUNTS.weathers + ' WEATHERS · ' +
    COUNTS.times + ' TIMES OF DAY · ' + COUNTS.strips + ' STRIPS · ' + COUNTS.stamps + ' STAMPS', 36, 86);

  // region tabs
  REGIONS.forEach((r, i) => {
    button(36 + i * 180, 102, 168, 42, r.name, () => { G.hangarRegion = i; },
      { selected: G.hangarRegion === i, font: 16.5 });
  });
  button(956, 102, 288, 42, 'Weather: ' + weather().name, () => { G.weatherIdx = (G.weatherIdx + 1) % WEATHERS.length; }, { font: 16.5 });

  // route list (12 in the chosen region)
  panel(36, 158, 452, 404);
  ctx.fillStyle = '#8fd8ff'; ctx.font = '800 17px system-ui'; ctx.textAlign = 'left';
  ctx.fillText('ROUTES — ' + REGIONS[G.hangarRegion].name.toUpperCase() + '  (click to select)', 54, 186);
  ROUTES.filter((r) => r.region === REGIONS[G.hangarRegion].id).forEach((r, i) => {
    const y = 196 + i * 30;
    const sel = r.id === G.routeIdx;
    if (sel) { ctx.fillStyle = 'rgba(201,106,30,0.85)'; ctx.beginPath(); ctx.roundRect(48, y, 428, 27, 7); ctx.fill(); }
    ctx.fillStyle = '#ffffff'; ctx.font = (sel ? '800' : '600') + ' 15.5px system-ui';
    ctx.fillText((r.id + 1) + '. ' + r.name, 58, y + 19);
    ctx.fillStyle = '#b9d9ee'; ctx.font = '600 13.5px system-ui'; ctx.textAlign = 'right';
    ctx.fillText(r.rings + ' rings · ' + r.beacons + ' bcns · par ' + fmtTime(r.par) + ' ' + '★'.repeat(r.difficulty), 468, y + 19);
    ctx.textAlign = 'left';
    G.buttons.push({ x: 48, y, w: 428, h: 27, action: () => { G.routeIdx = r.id; save.route = r.id; persist(); } });
  });

  // aircraft list (16, two columns of 8)
  panel(508, 158, 736, 404);
  ctx.fillStyle = '#8fd8ff'; ctx.font = '800 17px system-ui';
  ctx.fillText('AIRCRAFT — click to select · stats: speed / agility / charge / cargo', 526, 186);
  AIRCRAFT.forEach((ac, i) => {
    const col = Math.floor(i / 8), row = i % 8;
    const x = 522 + col * 364, y = 196 + row * 40;
    const sel = i === G.aircraftIdx;
    if (sel) { ctx.fillStyle = 'rgba(201,106,30,0.85)'; ctx.beginPath(); ctx.roundRect(x, y, 352, 36, 8); ctx.fill(); }
    ctx.fillStyle = 'hsl(' + ac.hue + ',80%,55%)';
    ctx.beginPath(); ctx.arc(x + 16, y + 18, 8, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = (sel ? '800' : '600') + ' 16.5px system-ui';
    ctx.fillText(ac.name, x + 32, y + 23);
    ctx.fillStyle = '#b9d9ee'; ctx.font = '700 14.5px system-ui'; ctx.textAlign = 'right';
    ctx.fillText(ac.speed + ' / ' + ac.agility + ' / ' + ac.charge + ' / ' + ac.cargo, x + 340, y + 23);
    ctx.textAlign = 'left';
    G.buttons.push({ x, y, w: 352, h: 36, action: () => { G.aircraftIdx = i; save.aircraft = i; persist(); } });
  });
  const ac = aircraft();
  ctx.fillStyle = '#ffd76a'; ctx.font = '700 16.5px system-ui';
  ctx.fillText(ac.name + ' — ' + ac.note, 526, 542);

  // bottom strip: upgrades/contracts ticker + start
  panel(36, 578, 900, 108);
  ctx.fillStyle = '#8fd8ff'; ctx.font = '800 16px system-ui';
  ctx.fillText(COUNTS.upgrades + ' UPGRADES & CONTRACTS AT THE GUILD DESK', 54, 606);
  ctx.fillStyle = '#eaf6ff'; ctx.font = '600 15.5px system-ui';
  const tick = Math.floor(G.t / 2.4) % UPGRADES.length;
  for (let i = 0; i < 3; i++) {
    const up = UPGRADES[(tick + i) % UPGRADES.length];
    const ct = CONTRACTS[(tick + i) % CONTRACTS.length];
    ctx.fillText('⚙ ' + up.name + ' (' + up.effect + ', ' + up.cost + ' coins)', 54, 632 + i * 24);
    ctx.fillText('✉ ' + ct.name + ' — ' + ct.pay + ' coins', 500, 632 + i * 24);
  }
  button(956, 578, 288, 62, 'FLY ' + route().name.toUpperCase(), () => { G.demoReady = false; startFlight(G.mode); }, { font: 19, selected: true });
  button(956, 650, 288, 40, 'Time: ' + timeOfDay().name + '  ·  BACK (ESC)', () => { G.timeIdx = (G.timeIdx + 1) % TIMES.length; }, { font: 15.5 });
}

// ---------- landing grade ----------
function drawGrade() {
  const f = G.f, r = G.result;
  drawWorld(f);
  panel(566, 74, 678, 500, 0.9);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#8fd8ff'; ctx.font = '800 20px system-ui';
  ctx.fillText(r.crashed ? 'ROUGH ARRIVAL' : 'LANDING GRADE — ' + f.world.strip.name.toUpperCase(), 905, 122);
  ctx.fillStyle = r.grade === 'S' ? '#ffd76a' : r.grade === 'A' ? '#7ee08a' : r.grade === 'B' ? '#5ad8ff' : '#ffb36b';
  ctx.font = '900 118px system-ui';
  ctx.fillText(r.grade, 905, 238);
  ctx.fillStyle = '#ffffff'; ctx.font = '700 21px system-ui';
  ctx.fillText(r.verdict, 905, 272);
  ctx.font = '600 18.5px system-ui'; ctx.fillStyle = '#cfe9f7';
  const lines = [
    'Touchdown ' + r.touchdown + ' m past threshold · descent ' + r.descent + ' m/s · ' + r.touchSpeed + ' kt',
    'Crosswind ' + f.rt.crosswind + ' kt · hull ' + Math.round(f.hull) + '% · charge left ' + Math.round(f.charge) + '%',
    'Rings ' + f.ringsGot + '/' + f.rt.rings + ' · Beacons lit ' + f.beaconsLit + '/' + f.rt.beacons +
      ' · Time ' + fmtTime(f.elapsed) + ' (par ' + fmtTime(f.rt.par) + ')',
    'Tide ' + (f.tide === Infinity ? '—' : fmtTime(f.tide) + ' to spare') + ' · Score ' + f.score + ' · Medal ' + r.medal,
  ];
  lines.forEach((line, i) => ctx.fillText(line, 905, 312 + i * 30));
  if (r.stamps.length) {
    ctx.fillStyle = '#ffd76a'; ctx.font = '800 17.5px system-ui';
    ctx.fillText('Logbook stamps: ' + r.stamps.join('  ·  '), 905, 448);
  }
  ctx.fillStyle = '#9fd8a8'; ctx.font = '700 16.5px system-ui';
  ctx.fillText('Guild coins +' + r.coins + '  (balance ' + save.coins + ')  ·  Stamps ' +
    Object.keys(save.stamps).length + '/' + COUNTS.stamps, 905, 480);
  button(606, 502, 240, 54, 'NEXT ROUTE', () => {
    G.routeIdx = (G.routeIdx + 1) % ROUTES.length; save.route = G.routeIdx; persist();
    G.demoReady = false; startFlight(G.mode);
  }, { selected: true, font: 20 });
  button(862, 502, 150, 54, 'FLY AGAIN', () => { G.demoReady = false; startFlight(G.mode); }, { font: 18 });
  button(1028, 502, 176, 54, 'HANGAR', () => { G.screen = 'hangar'; }, { font: 18 });
}

// ---------- flight update ----------
function flightMsg(f, text) { f.msg = text; f.msgT = 2.4; }

function finishFlight(crashed, touchdown, descent, touchSpeed) {
  const f = G.f, rt = f.rt;
  const centre = clamp(1 - Math.abs(f.x) / 13, 0, 1);
  const soft = clamp(1 - descent / 6, 0, 1);
  const spot = clamp(1 - Math.abs(touchdown - 90) / 220, 0, 1);
  const slow = clamp(1 - Math.max(0, touchSpeed - 55) / 70, 0, 1);
  let quality = crashed ? 0.12 : centre * 0.3 + soft * 0.32 + spot * 0.2 + slow * 0.18;
  if (f.tide !== Infinity && f.tide <= 0) quality *= 0.55;
  const grade = quality > 0.86 ? 'S' : quality > 0.7 ? 'A' : quality > 0.52 ? 'B' : quality > 0.34 ? 'C' : 'D';
  const medal = f.elapsed <= rt.par * 0.92 ? 'GOLD' : f.elapsed <= rt.par ? 'SILVER' : f.elapsed <= rt.par * 1.25 ? 'BRONZE' : '—';
  f.score += Math.round(quality * 600) + (medal === 'GOLD' ? 300 : medal === 'SILVER' ? 180 : medal === 'BRONZE' ? 90 : 0);
  const stamps = [];
  const award = (feat) => {
    const key = rt.id + ':' + feat;
    if (!save.stamps[key]) { save.stamps[key] = 1; stamps.push(feat); }
  };
  if (!crashed) award('First Delivery');
  if (f.ringsGot === rt.rings) award('All Rings');
  if (f.beaconsLit === rt.beacons) award('Beacons Lit');
  if (grade === 'S' || grade === 'A') award('Gold Landing');
  if (f.elapsed <= rt.par) award('Beat Par');
  const coins = Math.round(f.score / 12) + stamps.length * 25;
  save.coins += coins;
  save.medals[rt.id] = medal;
  persist();
  G.result = {
    crashed, grade, medal, coins, stamps,
    touchdown: Math.max(0, Math.round(touchdown)),
    descent: descent.toFixed(1),
    touchSpeed: Math.round(touchSpeed),
    verdict: crashed ? 'The mail survived. The kite-plane… mostly.'
      : grade === 'S' ? 'A guildmaster landing. The harbour cheers!'
      : grade === 'A' ? 'Smooth as river silk.'
      : grade === 'B' ? 'A solid courier arrival.'
      : grade === 'C' ? 'Down safely, if not gracefully.'
      : 'The tide nearly had you.',
  };
  G.screen = 'grade';
  G.toastT = 0;
  beep(crashed ? 140 : 660, 0.35, 'triangle');
  if (!crashed) setTimeout(() => beep(880, 0.3, 'triangle'), 160);
}

function updateFlight(dt) {
  const f = G.f, ac = aircraft(), wth = weather();
  const k = G.keys;
  f.elapsed += dt;
  if (f.tide !== Infinity) f.tide -= dt;
  if (f.msgT > 0) f.msgT -= dt;

  // throttle Q/E (or Shift/Ctrl-free: W/S are pitch)
  if (k['q']) f.throttle = clamp(f.throttle - dt * 0.55, 0, 1);
  if (k['e']) f.throttle = clamp(f.throttle + dt * 0.55, 0, 1);
  if (k['shift']) f.throttle = clamp(f.throttle + dt * 0.8, 0, 1);

  // bank & pitch from keys or mouse drag
  let bankIn = (k['arrowright'] || k['d'] ? 1 : 0) - (k['arrowleft'] || k['a'] ? 1 : 0);
  let pitchIn = (k['arrowup'] || k['w'] ? 1 : 0) - (k['arrowdown'] || k['s'] ? 1 : 0);
  if (G.mouse.down) {
    bankIn += clamp(G.mouse.dragX / 130, -1, 1);
    pitchIn += clamp(-G.mouse.dragY / 110, -1, 1);
  }
  const agility = 0.55 + ac.agility * 0.09;
  f.bank = lerp(f.bank, clamp(bankIn, -1, 1) * 0.95, dt * 3.4 * agility);
  f.pitch = lerp(f.pitch, clamp(pitchIn, -1, 1), dt * 2.8 * agility);

  // crosswind pushes the plane sideways; bank counters it
  const windPush = (f.rt.crosswind + wth.wind) * 0.055 * Math.sin(f.dist * 0.001 + 1);
  f.x += (f.bank * (14 + ac.agility * 2.4) + windPush * 6) * dt;
  f.x = clamp(f.x, -120, 120);
  f.heading += f.bank * dt * 16;

  // speed: throttle vs drag, charge is the fuel, diving trades height
  const maxSpeed = 62 + ac.speed * 11;
  const chargeFactor = f.charge > 0.5 ? 1 : 0.42;
  const target = f.throttle * maxSpeed * chargeFactor - f.pitch * 13;
  f.speed = lerp(f.speed, Math.max(0, target), dt * 0.5);
  f.charge = clamp(f.charge - f.throttle * dt * (2.6 - ac.charge * 0.13), 0, 100);

  // gusts: monsoon air charges the coils and shakes the sail
  f.gust = Math.max(0, Math.sin(f.dist * 0.004 + G.t * 0.7)) * wth.gust;
  if (f.airborne && f.gust > 0.45) {
    f.charge = clamp(f.charge + dt * wth.chargeRate * (2 + ac.charge * 0.5), 0, 100);
    f.shake = Math.min(1, f.shake + dt * 2);
  } else f.shake = Math.max(0, f.shake - dt * 1.6);
  // diving charges too — the hook of the game
  if (f.pitch < -0.25 && f.speed > 60) {
    f.charge = clamp(f.charge + dt * (-f.pitch) * 7.5, 0, 100);
  }

  // vertical: pitch, lift from speed, stall
  const lift = clamp((f.speed - 44) / 46, 0, 1.15);
  f.stall = f.airborne && f.speed < 46 && f.alt > 4;
  const targetVs = f.pitch * 13 * lift - (1 - lift) * 7 - (f.stall ? 6.5 : 0) + f.gust * 2.4;
  f.vs = lerp(f.vs, targetVs, dt * 2.2);
  if (!f.airborne && f.speed > 52 && f.pitch > 0.15) {
    f.airborne = true;
    flightMsg(f, 'Airborne! Chase the gold ring');
    beep(520, 0.18, 'triangle');
  }
  f.alt += f.vs * dt;
  const groundSpeed = f.speed * 0.514; // knots -> m/s
  f.dist += groundSpeed * dt * (f.airborne ? 1 : 0.85);

  // rings
  for (const r of f.world.rings) {
    if (r.got || r.missed || f.dist < r.d) continue;
    const dx = f.x - r.x, dy = f.alt - r.alt;
    if (Math.sqrt(dx * dx + dy * dy) < 12.5) {
      r.got = true; f.ringsGot++;
      f.charge = clamp(f.charge + 16, 0, 100);
      f.score += 150;
      flightMsg(f, 'Ring! +16 charge · ' + f.ringsGot + '/' + f.rt.rings);
      beep(880, 0.16);
    } else {
      r.missed = true;
      flightMsg(f, 'Ring missed — the next one glows gold');
      beep(220, 0.14, 'square');
    }
  }
  // beacons passed unlit
  for (const b of f.world.beacons) {
    if (!b.lit && !b.passed && f.dist > b.d + 130) {
      b.passed = true;
      flightMsg(f, 'Beacon left dark behind you');
    }
  }
  // rivals fly the same route at their own pace
  for (const r of f.rivals) {
    r.dist += groundSpeed * r.pace * dt + 6 * dt;
    r.x = Math.sin(r.dist * 0.002 + r.hue) * 30;
    r.alt = 74 + Math.sin(r.dist * 0.003 + r.hue) * 22;
  }

  // ground contact: landing, scrape or crash
  if (f.alt <= 1.2 && f.airborne) {
    const onStrip = f.dist >= f.world.endDist - 6 && f.dist <= f.world.endDist + f.world.strip.length && Math.abs(f.x) < 15;
    const descent = Math.max(0, -f.vs);
    if (onStrip && descent < 7.5 && f.speed < 118) {
      f.alt = 1.2; f.landed = true;
      finishFlight(false, f.dist - f.world.endDist, descent, f.speed);
      return;
    }
    if (descent >= 7.5 || f.speed >= 118) {
      f.hull = clamp(f.hull - 34, 0, 100);
      f.alt = 1.2; f.landed = true;
      finishFlight(true, Math.max(0, f.dist - f.world.endDist), descent, f.speed);
      return;
    }
    // gentle touchdown off-strip: scrape, bounce back up with damage
    f.hull = clamp(f.hull - 9, 0, 100);
    f.alt = 7; f.vs = 4.5;
    flightMsg(f, 'Scraped the ground! Hull ' + Math.round(f.hull) + '%');
    beep(160, 0.2, 'sawtooth');
    if (f.hull <= 0) { finishFlight(true, 0, descent, f.speed); return; }
  }
  if (f.alt < 1.2) f.alt = 1.2;
  if (f.alt > 240) { f.alt = 240; f.vs = Math.min(f.vs, 0); }

  // tide expiry while still flying: strip floods, forced rough arrival
  if (f.tide !== Infinity && f.tide <= 0 && !f.landed) {
    flightMsg(f, 'The tide has closed the runway!');
    f.tide = 0;
    if (f.dist > f.world.endDist - 500) {
      // one last splashdown chance, graded harshly
      f.tide = -999; // stop re-triggering; grade applies the flood penalty
    }
  }
  // flew past everything: turn the grade in as a missed strip
  if (f.dist > f.world.endDist + f.world.strip.length + 700 && !f.landed) {
    finishFlight(true, f.world.strip.length, 4, f.speed);
  }
}

function lightBeacon() {
  const f = G.f;
  if (!f || G.screen !== 'flight') return;
  const b = nextBeacon(f);
  if (b && Math.abs(b.d - f.dist) < 240 && Math.abs(b.x - f.x) < 46) {
    if (f.charge < 18) {
      flightMsg(f, 'Not enough charge — dive through a gust first!');
      beep(196, 0.18, 'square');
      return;
    }
    f.charge -= 18;
    b.lit = true; f.beaconsLit++;
    f.score += 260;
    flightMsg(f, 'Beacon lit! ' + f.beaconsLit + '/' + f.rt.beacons + ' · −18 charge');
    beep(1174, 0.3, 'triangle');
    return;
  }
  flightMsg(f, b ? 'Beacon ' + Math.max(0, Math.round(b.d - f.dist)) + ' m ahead — get closer' : 'All beacons lit — land before the tide!');
}

// ---------- input ----------
window.addEventListener('keydown', (ev) => {
  const key = ev.key.toLowerCase();
  G.keys[key] = true;
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) ev.preventDefault();
  if (key === 'm') { save.muted = !save.muted; persist(); return; }
  if (G.screen === 'title') {
    if (key === 'enter') { G.demoReady = false; startFlight(G.mode); }
    if (key === 'h') G.screen = 'hangar';
    const modeIdx = ['1', '2', '3', '4', '5', '6'].indexOf(key);
    if (modeIdx >= 0) { G.demoReady = false; startFlight(MODES[modeIdx].id); }
  } else if (G.screen === 'hangar') {
    if (key === 'escape') G.screen = 'title';
    if (key === 'enter') { G.demoReady = false; startFlight(G.mode); }
    if (key === 'arrowdown' || key === 'arrowup') {
      const dir = key === 'arrowdown' ? 1 : -1;
      G.routeIdx = clamp(G.routeIdx + dir, 0, ROUTES.length - 1);
      G.hangarRegion = REGIONS.findIndex((r) => r.id === route().region);
    }
  } else if (G.screen === 'flight') {
    if (key === ' ') lightBeacon();
    if (key === 'escape' || key === 'p') G.paused = !G.paused;
    if (key === 'h' && G.paused) { G.screen = 'hangar'; G.demoReady = false; }
    if (key === 'r' && G.paused) { G.demoReady = false; startFlight(G.mode); }
  } else if (G.screen === 'grade') {
    if (key === 'enter') {
      G.routeIdx = (G.routeIdx + 1) % ROUTES.length;
      G.demoReady = false; startFlight(G.mode);
    }
    if (key === 'h') G.screen = 'hangar';
    if (key === 'escape') { G.screen = 'title'; G.demoReady = false; }
  }
});
window.addEventListener('keyup', (ev) => { G.keys[ev.key.toLowerCase()] = false; });

function canvasPos(ev) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (ev.clientX - rect.left) * (W / rect.width),
    y: (ev.clientY - rect.top) * (H / rect.height),
  };
}
canvas.addEventListener('mousemove', (ev) => {
  const p = canvasPos(ev);
  if (G.mouse.down) {
    G.mouse.dragX = p.x - G.mouse.startX;
    G.mouse.dragY = p.y - G.mouse.startY;
  }
  G.mouse.x = p.x; G.mouse.y = p.y;
});
canvas.addEventListener('mousedown', (ev) => {
  const p = canvasPos(ev);
  G.mouse.x = p.x; G.mouse.y = p.y;
  G.mouse.down = true; G.mouse.startX = p.x; G.mouse.startY = p.y;
  G.mouse.dragX = 0; G.mouse.dragY = 0;
  beep(0, 0.01); // unlock audio on first gesture (silent)
  for (const b of G.buttons) {
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) { b.action(); break; }
  }
});
window.addEventListener('mouseup', () => { G.mouse.down = false; G.mouse.dragX = 0; G.mouse.dragY = 0; });
canvas.addEventListener('dblclick', () => { if (G.screen === 'flight') lightBeacon(); });

// ---------- screenshot staging (?shot=title|flight|hangar|grade) ----------
// Stages a real game state (same code paths, fixed clock) so screenshots
// show the game's own rendering with numbers that match its state.
function stageShot(name) {
  G.frozen = true;
  save.coins = 120; save.stamps = {}; save.medals = {};
  G.t = 12.4;
  if (name === 'title') {
    G.screen = 'title'; G.demoReady = false;
    G.weatherIdx = 4; G.timeIdx = 0;
    demoFlight();
  } else if (name === 'flight') {
    G.routeIdx = 13; // Crane Row — harbour coast
    G.weatherIdx = 4; G.timeIdx = 1; // monsoon gusts, noon
    startFlight('campaign');
    const f = G.f;
    const ring = f.world.rings[3];
    f.dist = ring.d - 285; f.x = ring.x - 16; f.alt = ring.alt - 13;
    f.speed = 97; f.throttle = 0.68;
    f.charge = 68; f.heading = 42; f.bank = -0.22; f.pitch = 0.08; f.vs = 2.4;
    f.airborne = true; f.elapsed = 64; f.tide = 134; f.score = 1730; f.alt = Math.round(f.alt);
    f.ringsGot = 3; f.beaconsLit = 1;
    f.world.rings.forEach((r, i) => { r.got = i < 3; });
    f.world.beacons.forEach((b, i) => { b.lit = i < 1; });
    f.rivals[0].dist = f.dist + 210; f.rivals[0].x = 26; f.rivals[0].alt = 108;
    f.rivals[1].dist = f.dist + 430; f.rivals[1].x = -34; f.rivals[1].alt = 122;
    f.rivals[2].dist = f.dist - 120;
    flightMsg(f, 'Ring! +16 charge · 3/' + f.rt.rings);
    G.screen = 'flight';
  } else if (name === 'hangar') {
    G.screen = 'hangar'; G.hangarRegion = 1; G.routeIdx = 13;
    G.weatherIdx = 4; G.timeIdx = 0;
    demoFlight();
  } else if (name === 'grade') {
    G.routeIdx = 13; G.weatherIdx = 3; G.timeIdx = 2; // shower at dusk
    startFlight('campaign');
    const f = G.f;
    f.dist = f.world.endDist + 96; f.x = 2; f.alt = 3; f.speed = 54;
    f.throttle = 0.08; f.charge = 31; f.heading = 42; f.bank = 0.04; f.pitch = -0.06;
    f.airborne = true; f.landed = true; f.elapsed = 118; f.tide = 47;
    f.ringsGot = f.rt.rings - 1; f.beaconsLit = f.rt.beacons; f.score = 2860; f.hull = 94;
    f.world.rings.forEach((r, i) => { r.got = i < f.ringsGot; r.missed = i === f.ringsGot; });
    f.world.beacons.forEach((b) => { b.lit = true; });
    finishFlight(false, 96, 1.8, 54);
    G.screen = 'grade';
  }
}

// ---------- main loop ----------
let lastTs = 0;
function frame(ts) {
  const dt = G.frozen ? 0 : clamp((ts - lastTs) / 1000, 0, 0.05);
  lastTs = ts;
  if (!G.frozen) G.t += dt;
  if (G.toastT > 0) G.toastT -= dt;
  G.buttons = [];
  G.viewOffsetX = G.screen === 'grade' ? -315 : 0;
  G.planeOffsetX = G.screen === 'title' ? 345 : 0;

  if (G.screen === 'title') {
    const f = demoFlight();
    if (!G.frozen) {
      // gentle autopilot for the living title backdrop
      f.dist += 46 * dt;
      f.x = Math.sin(G.t * 0.24) * 18;
      f.alt = 92 + Math.sin(G.t * 0.4) * 9;
      f.bank = Math.cos(G.t * 0.24) * 0.34;
      f.heading = 42 + Math.sin(G.t * 0.24) * 9;
      if (f.dist > f.world.endDist - 700) { G.demoReady = false; demoFlight(); }
    }
    drawTitle();
  } else if (G.screen === 'hangar') {
    drawHangar();
  } else if (G.screen === 'flight') {
    if (!G.paused && !G.frozen) updateFlight(dt);
    const f = G.f;
    ctx.save();
    if (f.shake > 0.02 && !G.frozen) {
      ctx.translate((Math.random() - 0.5) * 7 * f.shake, (Math.random() - 0.5) * 6 * f.shake);
    }
    drawWorld(f);
    ctx.restore();
    drawHUD(f);
    if (G.paused) {
      ctx.fillStyle = 'rgba(6,16,30,0.66)'; ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff'; ctx.font = '900 54px system-ui';
      ctx.fillText('PAUSED', 640, 300);
      ctx.font = '600 21px system-ui'; ctx.fillStyle = '#cfe9f7';
      ctx.fillText('ESC resume · R restart route · H hangar · M mute', 640, 344);
      button(520, 380, 240, 56, 'RESUME', () => { G.paused = false; }, { selected: true });
      button(520, 450, 240, 50, 'HANGAR', () => { G.screen = 'hangar'; G.demoReady = false; });
    }
  } else if (G.screen === 'grade') {
    drawGrade();
  }

  if (G.toastT > 0 && G.toast && G.screen !== 'flight') {
    ctx.font = '700 19px system-ui'; ctx.textAlign = 'center';
    const tw = ctx.measureText(G.toast).width;
    ctx.fillStyle = 'rgba(7,18,32,0.85)';
    ctx.beginPath(); ctx.roundRect(640 - tw / 2 - 16, 664, tw + 32, 40, 10); ctx.fill();
    ctx.fillStyle = '#ffd76a'; ctx.fillText(G.toast, 640, 690);
  }
  requestAnimationFrame(frame);
}

// ---------- boot ----------
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot) stageShot(shot);
window.__monsoon = { G, COUNTS, startFlight, lightBeacon, stageShot };
requestAnimationFrame(frame);
