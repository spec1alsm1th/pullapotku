import { Game, DT, W, BALL_R, BASE_R, MUG_W, MUG_H, MUG_TILT, HOT_TIME, COFFEE } from './game.js?v=6';
import { nets, stepNets, drawStadium, drawFootball, drawCard } from './stadium.js?v=6';

const SIDE = 100, FULL = W + SIDE * 2; // kentän ulkopuolella näkyvät mukien pohjat
const $ = (id) => document.getElementById(id);
const canvas = $('c'), ctx = canvas.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let touch = matchMedia('(pointer: coarse)').matches;
let theme = 'kitchen';
try { if (localStorage.getItem('pullapotku-theme') === 'stadium') theme = 'stadium'; } catch {}
const stadium = () => theme === 'stadium';
function newGame(a, b) { const g = new Game(a, b); g.net = stadium(); return g; }
let game = newGame('normal', 'normal'); // valikon taustalla pelaa kaksi tekoälyä
let mode = null, paused = false, shake = 0, bits = [], camX = W / 2;
let jolt = 0, reveal = 0, zoom = 1; // maalihidastuksen tila
let view = { w: 1, h: 1, s: 1, under: 60, vw: W };

/* ---------- Koko ja kamera ---------- */
function resize() {
  const vw = innerWidth, vh = innerHeight, tall = vh > vw;
  const padH = touch && tall ? Math.min(230, vh * 0.3) : 0;
  const h = vh - padH, dpr = Math.min(devicePixelRatio || 1, 2);
  // Pystyasennossa näytetään osa kentästä ja kamera seuraa peliä.
  let s = Math.min(vw / (tall ? 640 : FULL), h / 500);
  if (tall && !touch) s = vw / FULL;
  const under = touch && !tall ? Math.max(60, 84 / s) : 62;
  if (touch && !tall) s = Math.min(vw / FULL, h / (410 + under));
  canvas.width = vw * dpr; canvas.height = h * dpr;
  canvas.style.width = vw + 'px'; canvas.style.height = h + 'px';
  view = { w: vw, h, s, dpr, under, vw: vw / s };
  document.body.classList.toggle('touch', touch);
  document.body.style.setProperty('--pad', (tall ? padH : 84) + 'px');
  document.body.style.setProperty('--key', (tall ? Math.min(84, (vw - 60) / 4) : 70) + 'px');
}
addEventListener('resize', resize);

/* ---------- Ohjaus ---------- */
const keys = new Set(), fingers = new Set();
const MAP = [
  { left: 'KeyA', right: 'KeyD', jump: 'KeyW', grab: 'KeyS' },
  { left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowUp', grab: 'ArrowDown' },
];
const read = (m) => Object.fromEntries(Object.entries(m).map(([k, code]) => [k, keys.has(code)]));
function applyInput() {
  if (!mode) return;
  const a = read(MAP[0]), b = read(MAP[1]);
  if (mode === 'two') { game.players[0].input = a; game.players[1].input = b; return; }
  if (keys.has('Space')) a.jump = true;
  for (const k in a) a[k] = a[k] || b[k] || fingers.has(k);
  game.players[0].input = a;
}
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (mode && !e.repeat && (e.code === 'Escape' || e.code === 'KeyP') && game.phase !== 'over') return setPaused(!paused);
  if (mode && !paused && (e.code.startsWith('Arrow') || e.code === 'Space')) e.preventDefault();
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); fingers.clear(); });

const pad = $('pad');
function readFingers(e) {
  e.preventDefault();
  fingers.clear();
  for (const t of e.touches) {
    const k = document.elementFromPoint(t.clientX, t.clientY)?.dataset?.k;
    if (k) fingers.add(k);
  }
  for (const b of pad.querySelectorAll('b')) b.classList.toggle('on', fingers.has(b.dataset.k));
}
for (const t of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) pad.addEventListener(t, readFingers, { passive: false });
addEventListener('touchstart', () => { if (!touch) { touch = true; resize(); if (mode && !paused) pad.hidden = false; } }, { passive: true });

/* ---------- Äänet: oletuksena pois ---------- */
let sound = false, ac = null;
try { sound = localStorage.getItem('pullapotku-sound') === '1'; } catch {}
function showSound() { $('mute').textContent = sound ? 'Äänet päällä' : 'Äänet pois'; }
$('mute').onclick = (e) => {
  sound = !sound; showSound(); e.currentTarget.blur();
  try { localStorage.setItem('pullapotku-sound', sound ? '1' : '0'); } catch {}
  if (sound) { wake(); tone(520, 700, 0.12, 0.15); }
};
function wake() { if (sound) { ac ??= new AudioContext(); ac.resume(); } }
function tone(from, to, len, vol, type = 'sine', delay = 0) {
  if (!sound || !ac || !mode) return;
  const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len);
}

/* ---------- Pelin kulku ---------- */
const SUB = { kitchen: 'Karpalo mukiin. Viisi maalia voittaa.', stadium: 'Pallo verkkoon. Viisi maalia voittaa.' };
const WARN = { kitchen: 'Älä jää omaan mukiisi, siellä on kuumaa kahvia.', stadium: 'Älä jää omaan maaliisi, tai tuomari viheltää sinut ulos.' };
function setTheme(name) {
  theme = name; game.net = stadium(); bits = [];
  for (const b of document.querySelectorAll('[data-theme]')) b.setAttribute('aria-pressed', b.dataset.theme === name);
  $('warn').textContent = WARN[name];
  if (!mode) $('sub').textContent = SUB[name];
  try { localStorage.setItem('pullapotku-theme', name); } catch {}
}
for (const b of document.querySelectorAll('[data-theme]')) b.onclick = () => setTheme(b.dataset.theme);
let shoutTimer;
function shout(text, ms = 1300) {
  $('shout').textContent = text; $('shout').classList.add('on');
  clearTimeout(shoutTimer); shoutTimer = setTimeout(() => $('shout').classList.remove('on'), ms);
}
function panel(title, sub, inGame, canResume = true) {
  $('shout').classList.remove('on');
  $('title').textContent = title; $('sub').textContent = sub;
  $('start').hidden = $('themes').hidden = inGame; $('paused').hidden = !inGame; $('resume').hidden = !canResume;
  document.body.classList.remove('playing'); pad.hidden = true;
}
function start(m) {
  mode = m; paused = false; bits = [];
  game = newGame(null, m === 'two' ? null : m);
  document.activeElement?.blur(); keys.clear(); fingers.clear();
  wake(); document.body.classList.add('playing');
  $('hud').hidden = false; pad.hidden = !touch; camX = W / 2; showScore();
  $('shout').classList.remove('on');
}
function setPaused(on) {
  paused = on; keys.clear(); fingers.clear();
  if (on) { panel('Tauko', `Tilanne ${game.score.join(' - ')}`, true); $('resume').focus(); }
  else { document.body.classList.add('playing'); pad.hidden = !touch; document.activeElement?.blur(); }
}
function toMenu() {
  mode = null; paused = false; game = newGame('normal', 'normal');
  $('hud').hidden = true; panel('Pullapotku', SUB[theme], false);
}
function showScore() { $('s0').textContent = game.score[0]; $('s1').textContent = game.score[1]; }
for (const b of document.querySelectorAll('[data-level]')) b.onclick = () => start(b.dataset.level);
$('pause').onclick = () => { if (game.phase !== 'over') setPaused(true); };
$('resume').onclick = () => setPaused(false);
$('again').onclick = () => start(mode);
$('quit').onclick = toMenu;
document.addEventListener('visibilitychange', () => { if (document.hidden && mode && !paused && game.phase !== 'over') setPaused(true); });

function puff(x, y, n, colors, speed) {
  if (calm) n = Math.ceil(n / 4);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random());
    bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.6, life: 0.5 + Math.random() * 0.7, r: 2 + Math.random() * 4, c: colors[i % colors.length] });
  }
}
const CRUMB = ['#f0ad57', '#c9792f', '#fbe3b5'], BERRY = ['#e5264b', '#ff7a94', '#eef4ff'], FLOUR = ['#eef4ff', '#cfdcf5'];
const GRASS = ['#1f7a39', '#4cc26b', '#2f9a4c'], CONFETTI = ['#f0ad57', '#ff7fa6', '#ffd23f', '#ffffff', '#6fd3ff'];
// Yleisön kohahdus: suodatettua kohinaa
function cheer() {
  if (!sound || !ac || !mode) return;
  const t = ac.currentTime, len = 2.4, buf = ac.createBuffer(1, ac.sampleRate * len, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = buf; f.type = 'bandpass'; f.Q.value = 0.8; f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(1100, t + 0.5);
  g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(0.28, t + 0.3); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  s.connect(f).connect(g).connect(ac.destination); s.start(t);
}
const COFFEE_DROPS = ['#6b3d22', '#8a5230', '#4a2815', '#c79a6b'];
// Kahvi lentää mukin suusta kentälle päin
function spray(x, y, dir, n, speed) {
  if (calm) n = Math.ceil(n / 4);
  for (let i = 0; i < n; i++) {
    const a = -0.15 - Math.random() * 1.25, v = speed * (0.25 + Math.random());
    bits.push({ x, y: y - Math.random() * 40, vx: Math.cos(a) * v * dir, vy: Math.sin(a) * v, life: 0.7 + Math.random() * 0.8, r: 2 + Math.random() * 6, c: COFFEE_DROPS[i % 4] });
  }
}
function handle(e) {
  const v = Math.min(1, (e.v || 0) / 900);
  if (e.type === 'hit') { puff(e.x, e.y, 3 + v * 9, CRUMB, 90 + v * 170); tone(170 + v * 160, 90, 0.12, 0.12 + v * 0.2, 'triangle'); if (v > 0.8 && !calm) shake = 5; }
  if (e.type === 'bounce') tone(240, 150, 0.07, 0.07 + v * 0.1);
  if (e.type === 'clink' && stadium()) { nets[e.x < W / 2 ? 0 : 1].bump(e.x, 120 + v * 420); tone(420, 260, 0.14, 0.08 + v * 0.1, 'triangle'); }
  else if (e.type === 'clink') { tone(1500, 1250, 0.25, 0.08 + v * 0.1); tone(2300, 2200, 0.18, 0.04); }
  if (e.type === 'jump') tone(210, 390, 0.11, 0.06);
  if (e.type === 'land') puff(e.x, -2, 5, stadium() ? GRASS : FLOUR, 70);
  if (e.type === 'grab') { puff(e.x, e.y, 6, ['#fff6d8', '#ffd98a'], 90); tone(300, 170, 0.1, 0.14, 'triangle'); }
  if (e.type === 'pop') { puff(e.x, e.y + 14, 8, CRUMB, 110); tone(240, 560, 0.1, 0.13, 'triangle'); }
  if (e.type === 'release') tone(190, 420, 0.09, 0.1, 'triangle');
  if (e.type === 'hot' && stadium()) { puff(e.x, -10, 14, GRASS, 220); tone(2100, 2000, 0.16, 0.12, 'square'); tone(2100, 1900, 0.35, 0.12, 'square', 0.2); if (mode) shout('Ulos maalista!', 800); }
  else if (e.type === 'hot') { puff(e.x, -40, 18, FLOUR, 220); tone(700, 180, 0.35, 0.12, 'sawtooth'); if (mode) shout('Kuumaa!', 700); }
  if (e.type === 'goal') {
    const left = e.side === 1, mouth = left ? MUG_W : W - MUG_W;
    if (stadium()) {
      for (let k = 0; k < 5; k++) puff(mouth + (left ? 1 : -1) * k * 70, -230 - (k % 2) * 60, 16, CONFETTI, 230);
      cheer();
    } else { spray(mouth, -35, left ? 1 : -1, 80, 560); puff(mouth, -60, 24, BERRY, 260); }
    if (!calm) shake = 12;
    if (mode) { showScore(); shout('Maali!', 2100); }
    if (stadium()) tone(190, 60, 0.35, 0.25, 'triangle'); else tone(620, 70, 0.5, 0.25);
    [392, 523, 659].forEach((f, i) => tone(f, f, 0.22, 0.16, 'triangle', 0.25 + i * 0.13));
  }
  if (e.type === 'splash') { puff(e.x, e.y, 26, COFFEE_DROPS, 190); tone(330, 110, 0.25, 0.16); }
  if (e.type === 'over') {
    if (!mode) { game = newGame('normal', 'normal'); return; }
    const text = mode === 'two' ? (e.side ? 'Vadelma voitti!' : 'Kaneli voitti!') : (e.side ? 'Hävisit' : 'Voitit!');
    panel(text, `Lopputulos ${game.score.join(' - ')}`, true, false); $('again').focus();
  }
}

/* ---------- Piirto ---------- */
const flakes = Array.from({ length: 46 }, () => ({ x: Math.random(), y: Math.random(), v: 0.03 + Math.random() * 0.05, r: 1.2 + Math.random() * 2.2 }));
function round(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

function drawRoom(t, top) {
  const L = -600, R = W + 600;
  ctx.fillStyle = '#1b2c52'; ctx.fillRect(L, top, R - L, -top);
  ctx.fillStyle = '#20345f';
  for (let x = L; x < R; x += 80) ctx.fillRect(x, top, 40, -top);
  // Ikkuna ja lumisade
  const wx = 320, wy = -440, ww = 360, wh = 285;
  ctx.fillStyle = '#0a1226'; round(wx, wy, ww, wh, 10); ctx.fill();
  ctx.save(); ctx.clip();
  ctx.fillStyle = '#f7e7a6'; ctx.beginPath(); ctx.arc(wx + 285, wy + 66, 25, 0, 7); ctx.fill();
  ctx.fillStyle = '#17294c';
  for (let i = 0; i < 7; i++) {
    const x = wx + 10 + i * 58, h = 80 + (i * 37) % 60;
    ctx.beginPath(); ctx.moveTo(x - 36, wy + wh); ctx.lineTo(x, wy + wh - h); ctx.lineTo(x + 36, wy + wh); ctx.fill();
  }
  ctx.fillStyle = '#eef4ff';
  for (const f of flakes) {
    const y = calm ? f.y : (f.y + t * f.v) % 1;
    ctx.beginPath(); ctx.arc(wx + ((f.x + Math.sin(t * 0.5 + f.y * 9) * 0.015) % 1) * ww, wy + y * wh, f.r, 0, 7); ctx.fill();
  }
  ctx.beginPath(); ctx.ellipse(wx + ww / 2, wy + wh + 8, ww * 0.6, 24, 0, 0, 7); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#d7e2f7'; ctx.lineWidth = 12; round(wx, wy, ww, wh, 10); ctx.stroke();
  ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(wx + ww / 2, wy); ctx.lineTo(wx + ww / 2, wy + wh); ctx.moveTo(wx, wy + wh / 2); ctx.lineTo(wx + ww, wy + wh / 2); ctx.stroke();
  // Yläkaapit rajaavat kentän sivut, joten pallo kimpoaa niistä
  for (const d of [0, 1]) {
    ctx.save(); if (d) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    ctx.fillStyle = '#35507f'; ctx.fillRect(-700, top, 700, -top - 236);
    ctx.fillStyle = '#42619a'; ctx.fillRect(-700, top, 686, -top - 250);
    ctx.fillStyle = '#eef4ff'; round(-34, -310, 8, 40, 4); ctx.fill();
    ctx.restore();
  }
  // Pöytäliina
  ctx.fillStyle = '#1f6f6b'; ctx.fillRect(L, 0, R - L, 900);
  ctx.fillStyle = '#eef4ff20';
  for (let x = L; x < R; x += 100) ctx.fillRect(x, 0, 50, 900);
  for (let y = 22; y < 900; y += 80) ctx.fillRect(L, y, R - L, 40);
  ctx.fillStyle = '#eef4ff'; ctx.fillRect(L, 0, R - L, 7);
}

// Kyljellään oleva kahvimuki: suuaukko kentälle, pohja ja kahva kentän ulkopuolella.
const MUG_BACK = -72, MOUTH = 19;
const scoredMug = (side) => reveal > 0.01 && game.lastScorer === 1 - side;
function coffee(t) {
  const wave = calm ? 0 : 5 * reveal;
  ctx.beginPath(); ctx.moveTo(-90, 4);
  for (let x = -90; x <= 110; x += 8) ctx.lineTo(x, -COFFEE + Math.sin(x * 0.07 + t * 5) * wave);
  ctx.lineTo(110, 4); ctx.closePath(); ctx.fill();
}
function mugBody() {
  const back = -MUG_H - MUG_TILT * 1.6;
  ctx.beginPath(); ctx.moveTo(MUG_W, -MUG_H - 4); ctx.lineTo(MUG_BACK + 24, back);
  ctx.quadraticCurveTo(MUG_BACK, back, MUG_BACK, back + 24); ctx.lineTo(MUG_BACK, -24);
  ctx.quadraticCurveTo(MUG_BACK, 0, MUG_BACK + 24, 0); ctx.lineTo(MUG_W, 0);
}
function mug(side, front, t) {
  const color = side ? '#d9386c' : '#d98e3f', cy = -(MUG_H + 4) / 2, ry = (MUG_H + 4) / 2;
  ctx.save();
  if (side) { ctx.translate(W, 0); ctx.scale(-1, 1); }
  if (scoredMug(side) && !calm) {
    // Muki heilahtaa osumasta
    ctx.translate(MUG_BACK, 0); ctx.rotate(-Math.abs(Math.sin(jolt * 9)) * Math.exp(-jolt * 4) * 0.09); ctx.translate(-MUG_BACK, 0);
  }
  if (!front) {
    // Kahva
    ctx.strokeStyle = color; ctx.lineWidth = 15; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-56, -150); ctx.bezierCurveTo(-60, -218, 2, -218, -4, -146); ctx.stroke();
    mugBody(); ctx.ellipse(MUG_W, cy, MOUTH, ry, 0, Math.PI / 2, -Math.PI / 2, true); ctx.closePath();
    ctx.fillStyle = '#eef4ff'; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.fillStyle = '#c3d1ec'; ctx.fillRect(-100, -30, 220, 30);
    ctx.fillStyle = color; ctx.fillRect(-52, -220, 13, 220);
    ctx.restore();
    // Kahvipapu mukin kyljessä
    ctx.save(); ctx.translate(2, -84); ctx.rotate(0.5);
    ctx.fillStyle = '#6b3d22'; ctx.beginPath(); ctx.ellipse(0, 0, 18, 26, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#eef4ff'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(0, -24); ctx.bezierCurveTo(-12, -8, 12, 8, 0, 24); ctx.stroke();
    ctx.restore();
    if (scoredMug(side)) {
      // Kylki avautuu läpileikkaukseksi, jotta mukiin jäänyt karpalo näkyy
      ctx.save(); mugBody(); ctx.closePath(); ctx.clip();
      ctx.globalAlpha = reveal; ctx.fillStyle = '#26324f'; ctx.fillRect(MUG_BACK + 9, -MUG_H - 4, 200, MUG_H - 4);
      ctx.fillStyle = '#6b3d22'; coffee(t); ctx.restore();
    }
    // Suuaukko, kahvi sen pohjalla ja läikkynyt lammikko
    ctx.beginPath(); ctx.ellipse(MUG_W, cy, MOUTH, ry, 0, 0, 7); ctx.fillStyle = '#26324f'; ctx.fill();
    ctx.save(); ctx.clip(); ctx.fillStyle = '#6b3d22'; ctx.fillRect(MUG_W - 30, -36, 60, 40); ctx.restore();
    ctx.fillStyle = '#6b3d22'; ctx.beginPath(); ctx.ellipse(MUG_W + 22, 5, 52, 7, 0, 0, 7); ctx.fill();
    // Höyry voimistuu, kun muki alkaa polttaa
    const hot = Math.min(1, game.players[side].hot / HOT_TIME);
    ctx.strokeStyle = `rgba(238,244,255,${0.3 + hot * 0.65})`; ctx.lineWidth = 5 + hot * 4;
    for (let i = 0; i < 2; i++) {
      ctx.beginPath();
      for (let k = 0; k <= 9; k++) ctx.lineTo(MUG_W + 2 + i * 20 + Math.sin((calm ? 0 : t * 3) + k * 0.8 + i * 2) * 6, -MUG_H - 16 - k * 8);
      ctx.stroke();
    }
  } else {
    // Läpikuultava kylki pitää mukiin menneen pullan ja pallon näkyvissä
    mugBody(); ctx.ellipse(MUG_W, cy, MOUTH, ry, 0, Math.PI / 2, -Math.PI / 2, false); ctx.closePath();
    const open = scoredMug(side) ? reveal : 0;
    ctx.globalAlpha = 0.45 * (1 - open * 0.85); ctx.fillStyle = '#eef4ff'; ctx.fill();
    if (open) { ctx.save(); ctx.clip(); ctx.globalAlpha = open * 0.6; ctx.fillStyle = '#7d4a2b'; coffee(t + 0.4); ctx.restore(); }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.ellipse(MUG_W, cy, MOUTH, ry, 0, 0, 7); ctx.stroke();
  }
  ctx.restore();
}

function bun(p, t) {
  const ball = game.ball, r = p.r, sq = calm ? 0 : p.squash + Math.sin(t * 4 + p.side * 2) * 0.012;
  ctx.fillStyle = '#0d173055'; ctx.beginPath(); ctx.ellipse(p.x, 5, r * (1 + p.y / 500), 7, 0, 0, 7); ctx.fill();
  ctx.save(); ctx.translate(p.x, p.y); ctx.scale(1 + sq * 0.5, 1 - sq);
  ctx.rotate(Math.max(-0.1, Math.min(0.1, p.vx / 5000)));
  const dome = () => { ctx.beginPath(); ctx.arc(0, 0, r, Math.PI, 0); ctx.quadraticCurveTo(r, 3, r - 8, 3); ctx.lineTo(-r + 8, 3); ctx.quadraticCurveTo(-r, 3, -r, 0); ctx.closePath(); };
  dome(); ctx.fillStyle = p.side ? '#e9b872' : '#d98e3f'; ctx.fill();
  ctx.save(); dome(); ctx.clip();
  if (p.side) {
    // Vadelmakuorrutus ja raesokeri
    ctx.fillStyle = '#ff7fa6'; ctx.beginPath(); ctx.moveTo(-r - 5, -r * 0.42);
    for (let i = 0; i < 5; i++) { const x = -r + (i * 2 * r) / 5; ctx.quadraticCurveTo(x + r / 5, -r * (i % 2 ? 0.06 : 0.3), x + (2 * r) / 5, -r * 0.46); }
    ctx.lineTo(r + 5, -r * 2); ctx.lineTo(-r - 5, -r * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    for (const [x, y] of [[-0.55, -0.6], [-0.2, -0.84], [0.22, -0.8], [0.55, -0.62], [0.02, -0.64]]) ctx.fillRect(x * r - 3, y * r - 3, 6, 6);
  } else {
    // Kanelikierre
    ctx.strokeStyle = '#7a3f18'; ctx.lineWidth = r * 0.11; ctx.lineCap = 'round'; ctx.beginPath();
    for (let a = 0; a < 15; a += 0.2) ctx.lineTo(-r * 0.12 + Math.cos(a) * a * r * 0.062, -r * 0.42 + Math.sin(a) * a * r * 0.058);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffffff38'; ctx.beginPath(); ctx.ellipse(-r * 0.4, -r * 0.74, r * 0.24, r * 0.09, -0.6, 0, 7); ctx.fill();
  ctx.restore();
  if (p.input.grab && !p.stun) {
    ctx.strokeStyle = '#fff0b8'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, r + 1, Math.PI * 1.02, Math.PI * 1.98); ctx.stroke();
    ctx.fillStyle = '#fff0b8';
    for (const [x, l] of [[-0.8, 15], [-0.45, 9], [0.5, 11], [0.83, 16]]) { round(x * r - 4, -Math.sqrt(1 - x * x) * r, 8, l, 4); ctx.fill(); }
  }
  const face = p.side ? -1 : 1;
  for (const off of [0.2, 0.62]) {
    const ex = face * r * off, ey = -r * 0.46, a = Math.atan2(ball.y - p.y - ey, ball.x - p.x - ex);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(ex, ey, r * 0.17, p.stun ? r * 0.06 : r * 0.21, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#0d1730'; ctx.beginPath(); ctx.arc(ex + Math.cos(a) * r * 0.07, ey + Math.sin(a) * r * 0.08, r * (p.stun ? 0.05 : 0.09), 0, 7); ctx.fill();
  }
  ctx.strokeStyle = '#0d1730'; ctx.lineWidth = 3.5; ctx.lineCap = 'round'; ctx.beginPath();
  const happy = game.phase === 'goal' && game.lastScorer === p.side, sad = game.phase === 'goal' && !happy;
  if (sad) ctx.arc(face * r * 0.42, -r * 0.04, r * 0.12, Math.PI * 1.15, Math.PI * 1.85);
  else ctx.arc(face * r * 0.42, -r * 0.22, r * (happy ? 0.16 : 0.1), 0.15, Math.PI - 0.15);
  ctx.stroke(); ctx.restore();
}

function berry(b) {
  ctx.fillStyle = '#0d173055'; ctx.beginPath(); ctx.ellipse(b.x, 5, Math.max(5, BALL_R * (1 + b.y / 600)), 5, 0, 0, 7); ctx.fill();
  ctx.save(); ctx.translate(b.x, b.y);
  ctx.fillStyle = '#e5264b'; ctx.beginPath(); ctx.arc(0, 0, BALL_R, 0, 7); ctx.fill();
  ctx.strokeStyle = '#ffd3dc'; ctx.lineWidth = 2; ctx.stroke();
  ctx.save(); ctx.rotate(b.rot); ctx.fillStyle = '#7d0f2a'; ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5, q = i % 2 ? 2.5 : 7; ctx.lineTo(Math.cos(a) * q, -8 + Math.sin(a) * q); }
  ctx.fill(); ctx.restore();
  ctx.fillStyle = '#ffffffa0'; ctx.beginPath(); ctx.ellipse(-6, -7, 5, 3, -0.7, 0, 7); ctx.fill();
  ctx.restore();
}

function draw(t, dt, simDt) {
  const { s, dpr, vw, h, under } = view, b = game.ball, me = game.players[0];
  let want = W / 2;
  if (vw < FULL) want = Math.max(vw / 2 - SIDE, Math.min(W + SIDE - vw / 2, mode && mode !== 'two' ? b.x * 0.6 + me.x * 0.4 : b.x));
  const goal = game.phase === 'goal', gx = game.lastScorer === 1 ? -90 : W + 90;
  if (goal && vw < FULL) want = Math.max(vw / 2 - SIDE, Math.min(W + SIDE - vw / 2, gx));
  const ease = 1 - Math.exp(-5 * dt), close = goal && game.timer > 0.45;
  zoom += ((close && !calm ? 1.5 : 1) - zoom) * ease;
  reveal = goal ? reveal + (1 - reveal) * (1 - Math.exp(-9 * dt)) : 0;
  jolt = goal ? jolt + simDt : 0;
  camX += (want - camX) * (1 - Math.exp(-6 * dt));
  shake *= Math.exp(-9 * dt);
  const left = camX - vw / 2, base = h / s - under;
  ctx.setTransform(dpr * s, 0, 0, dpr * s, (-left + (Math.random() - 0.5) * shake) * s * dpr, (base + (Math.random() - 0.5) * shake) * s * dpr);
  ctx.translate(gx, -50); ctx.scale(zoom, zoom); ctx.translate(-gx, 50);
  if (stadium()) drawStadium(ctx, t, -base - 20, game, reveal, left - 60, left + vw + 60, calm);
  else drawRoom(t, -base - 20);
  if (reveal && !stadium()) {
    // Himmennetty keittiö ja paineaalto mukin suulta
    ctx.fillStyle = `rgba(8,14,32,${0.5 * reveal * Math.min(1, game.timer * 2)})`; ctx.fillRect(-900, -2200, W + 1800, 3200);
    const ring = 30 + jolt * 620, mx = game.lastScorer === 1 ? MUG_W : W - MUG_W;
    ctx.strokeStyle = `rgba(255,240,184,${Math.max(0, 0.8 - jolt * 1.7)})`; ctx.lineWidth = 12 * Math.max(0.1, 1 - jolt * 1.7);
    ctx.beginPath(); ctx.arc(mx, -60, ring, 0, 7); ctx.stroke();
  }
  const goals = (front) => { for (const d of [0, 1]) if (stadium()) nets[d].draw(ctx, front); else mug(d, front, t); };
  goals(false);
  for (const p of game.players) bun(p, t);
  if (stadium()) drawFootball(ctx, b); else berry(b);
  goals(true);
  if (stadium()) for (const p of game.players) drawCard(ctx, p, p.hot / HOT_TIME);
  bits = bits.filter((q) => (q.life -= simDt) > 0);
  for (const q of bits) {
    q.vy += 900 * simDt; q.x += q.vx * simDt; q.y = Math.min(-2, q.y + q.vy * simDt);
    ctx.globalAlpha = Math.min(1, q.life * 2.5); ctx.fillStyle = q.c; ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Nuoli, kun pallo on näkymän ulkopuolella
  const px = Math.max(left + 24, Math.min(left + vw - 24, b.x)), py = Math.max(-base + 24, b.y);
  if (!goal && zoom < 1.05 && (Math.abs(px - b.x) > 35 || py - b.y > 35)) {
    ctx.save(); ctx.translate(px, py); ctx.rotate(Math.atan2(b.y - py, b.x - px));
    ctx.fillStyle = '#e5264b'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-10, -13); ctx.lineTo(-10, 13); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  }
}

let last = performance.now(), acc = 0, slowFor = 0;
// Maalin jälkeen aika kulkee hetken viidesosavauhtia ja kiihtyy sitten takaisin normaaliksi.
function pace(dt) {
  if (game.phase !== 'goal') { slowFor = 0; return 1; }
  slowFor += dt;
  return 0.2 + 0.8 * Math.max(0, Math.min(1, (slowFor - 1.2) / 0.6));
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  let simDt = 0;
  if (!paused) {
    applyInput(); acc += dt;
    const speed = pace(dt); simDt = dt * speed;
    // Askel lyhenee hidastuksessa, joten liike pysyy sulavana.
    while (acc >= DT) { game.step(DT * speed); acc -= DT; }
    for (const e of game.events.splice(0)) handle(e);
    if (stadium()) stepNets(simDt, game);
  }
  draw(now / 1000, paused ? 0 : dt, simDt);
  requestAnimationFrame(frame);
}
setTheme(theme); showSound(); resize(); requestAnimationFrame(frame);
