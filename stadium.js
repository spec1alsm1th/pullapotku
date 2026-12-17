// Stadion-tyyli: kenttä, yleisö, jalkapallo ja maalit, joiden verkko joustaa pallon mukana.
import { W, BALL_R, MUG_W as MOUTH, MUG_H as BAR, NET_BACK, NET_TOP } from './game.js?v=6';

const COLS = 9, ROWS = 11;
const NEAR = [-7, 11], FAR = [9, -15]; // maalin lähempi ja kauempi kylki
const TEAM = ['#f0ad57', '#ff7fa6'];

class Net {
  constructor(side) {
    this.side = side;
    this.nodes = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const h = r / (ROWS - 1), s = c / (COLS - 1), bx = -NET_BACK * (1 - h);
      this.nodes.push({ x: bx + (MOUTH - bx) * s, y: -(NET_TOP + (BAR - NET_TOP) * s) * h, dx: 0, dy: 0, vx: 0, vy: 0,
        fixed: c === COLS - 1, // etutolppa pitää verkon reunan paikallaan
        hold: r === 0 || r === ROWS - 1 ? 260 : 45 });
    }
  }
  at(r, c) { return this.nodes[r * COLS + c]; }
  bump(x, power) {
    const u = this.side ? W - x : x;
    for (let c = 0; c < COLS - 1; c++) { const n = this.at(ROWS - 1, c); n.vy += power * Math.exp(-(((n.x - u) / 26) ** 2)); }
  }
  step(dt, ball, inside) {
    const n = Math.ceil(dt * 120);
    for (let i = 0; i < n; i++) this.sub(dt / n, ball, inside);
  }
  sub(dt, ball, inside) {
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const a = this.at(r, c);
      if (a.fixed) continue;
      let fx = -a.hold * a.dx, fy = -a.hold * a.dy;
      for (const [q, w] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
        if (q < 0 || w < 0 || q >= ROWS || w >= COLS) continue;
        const b = this.at(q, w); fx += 850 * (b.dx - a.dx); fy += 850 * (b.dy - a.dy);
      }
      a.vx += fx * dt; a.vy += fy * dt;
    }
    const damp = Math.exp(-3.2 * dt);
    for (const a of this.nodes) { a.vx *= damp; a.vy *= damp; a.dx += a.vx * dt; a.dy += a.vy * dt; }
    if (!inside) return;
    // Pallo työntää takaverkkoa ja kattoverkkoa edellään; naapurit venyvät perässä suppiloksi.
    const bx = this.side ? W - ball.x : ball.x, R = BALL_R + 2;
    for (let r = 0; r < ROWS; r++) {
      const a = this.at(r, 0), d = a.y + a.dy - ball.y;
      if (Math.abs(d) >= R) continue;
      const limit = bx - Math.sqrt(R * R - d * d);
      if (a.x + a.dx > limit) { a.dx = limit - a.x; a.vx = Math.min(a.vx, 0); }
    }
    for (let c = 0; c < COLS - 1; c++) {
      const a = this.at(ROWS - 1, c), d = a.x + a.dx - bx;
      if (Math.abs(d) >= R) continue;
      const limit = ball.y - Math.sqrt(R * R - d * d);
      if (a.y + a.dy > limit) { a.dy = limit - a.y; a.vy = Math.min(a.vy, 0); }
    }
  }
  mesh(ctx, [ox, oy]) {
    ctx.beginPath();
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { const n = this.at(r, c); ctx[c ? 'lineTo' : 'moveTo'](n.x + n.dx + ox, n.y + n.dy + oy); }
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) { const n = this.at(r, c); ctx[r ? 'lineTo' : 'moveTo'](n.x + n.dx + ox, n.y + n.dy + oy); }
    ctx.stroke();
  }
  draw(ctx, front) {
    ctx.save();
    if (this.side) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    ctx.lineCap = ctx.lineJoin = 'round';
    const post = ([ox, oy], color) => {
      ctx.strokeStyle = color; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(MOUTH + ox, oy); ctx.lineTo(MOUTH + ox, -BAR + oy); ctx.stroke();
    };
    if (!front) {
      ctx.strokeStyle = '#ffffffcc'; ctx.lineWidth = 4; // maaliviiva
      ctx.beginPath(); ctx.moveTo(MOUTH + FAR[0], FAR[1]); ctx.lineTo(MOUTH + NEAR[0], NEAR[1]); ctx.stroke();
      ctx.strokeStyle = '#dfe9ff70'; ctx.lineWidth = 1.4; this.mesh(ctx, FAR);
      // Takaverkko ja kattoverkko kylkien välissä
      ctx.strokeStyle = '#eef4ffa0'; ctx.beginPath();
      const strip = (n) => { ctx.moveTo(n.x + n.dx + NEAR[0], n.y + n.dy + NEAR[1]); ctx.lineTo(n.x + n.dx + FAR[0], n.y + n.dy + FAR[1]); };
      for (let r = 0; r < ROWS; r++) strip(this.at(r, 0));
      for (let c = 0; c < COLS; c++) strip(this.at(ROWS - 1, c));
      ctx.stroke();
      post(FAR, '#c9d6ee');
    } else {
      ctx.strokeStyle = '#ffffffb8'; ctx.lineWidth = 1.7; this.mesh(ctx, NEAR);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(MOUTH + FAR[0], -BAR + FAR[1]); ctx.lineTo(MOUTH + NEAR[0], -BAR + NEAR[1]); ctx.stroke();
      post(NEAR, '#ffffff');
    }
    ctx.restore();
  }
}

export const nets = [new Net(0), new Net(1)];
export function stepNets(dt, game) {
  for (const n of nets) n.step(dt, game.ball, game.phase !== 'play' && game.phase !== 'ready' && game.lastScorer === 1 - n.side);
}

const fans = [];
for (let row = 0; row < 5; row++) for (let x = -640 + (row % 2) * 19; x < W + 640; x += 38) {
  fans.push({ x, y: -92 - row * 37, team: Math.sin(x * 12.9 + row * 78.2) > 0 ? 0 : 1, p: (x * 0.37 + row * 2.1) % 6.28 });
}
const BOARDS = ['PULLA FC', 'KARPALO', 'KANELI', 'VADELMA', 'UUNITUORE'];

export function drawStadium(ctx, t, top, game, joy, left, right, calm) {
  const L = -700, width = W + 1400;
  const sky = ctx.createLinearGradient(0, -700, 0, -240);
  sky.addColorStop(0, '#0c1836'); sky.addColorStop(1, '#2d4f8f');
  ctx.fillStyle = sky; ctx.fillRect(L, top, width, -top);
  // Valonheittimet
  for (const x of [190, W - 190]) {
    ctx.fillStyle = '#ffffff0d'; ctx.beginPath(); ctx.moveTo(x - 40, -420); ctx.lineTo(x + 40, -420); ctx.lineTo(x + 330, 0); ctx.lineTo(x - 330, 0); ctx.fill();
    ctx.fillStyle = '#0a142c'; ctx.fillRect(x - 5, -410, 10, 180); ctx.fillRect(x - 50, -446, 100, 44);
    ctx.fillStyle = '#fff8d6';
    for (let i = 0; i < 8; i++) { ctx.beginPath(); ctx.arc(x - 36 + (i % 4) * 24, -434 + (i >> 2) * 20, 7.5, 0, 7); ctx.fill(); }
  }
  // Katsomo, jossa hurraavat maalin tehneen kannattajat
  ctx.fillStyle = '#14234a'; ctx.fillRect(L, -272, width, 250);
  ctx.fillStyle = '#1b2f5e';
  for (let r = 0; r < 5; r++) ctx.fillRect(L, -92 - r * 37, width, 9);
  for (const team of [0, 1]) {
    const happy = joy && game.lastScorer === team ? joy : 0;
    const seen = fans.filter((f) => f.team === team && f.x > left - 20 && f.x < right + 20);
    const hop = (f) => f.y - (calm ? 0 : happy * Math.abs(Math.sin(t * 9 + f.p)) * 15);
    ctx.fillStyle = team ? '#b5597f' : '#a9743a'; ctx.beginPath();
    for (const f of seen) { const y = hop(f); ctx.moveTo(f.x + 13, y); ctx.arc(f.x, y, 13, 0, Math.PI, true); ctx.closePath(); }
    ctx.fill();
    ctx.fillStyle = '#0d1730'; ctx.beginPath();
    for (const f of seen) { const y = hop(f) - 6; ctx.rect(f.x - 5, y, 3, 3); ctx.rect(f.x + 2, y, 3, 3); }
    ctx.fill();
  }
  // Kameroiden salamat maalin hetkellä
  if (joy && !calm) {
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 7; i++) {
      const k = Math.floor(t * 7) * 13 + i * 37, f = fans[k % fans.length];
      ctx.globalAlpha = joy * (1 - ((t * 7) % 1)); ctx.beginPath(); ctx.arc(f.x, f.y - 10, 9, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // Päätykatsomot rajaavat kentän sivut, joten pallo kimpoaa niistä
  for (const d of [0, 1]) {
    ctx.save(); if (d) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    ctx.fillStyle = '#22386b'; ctx.fillRect(-700, top, 700, -top - 30);
    ctx.fillStyle = TEAM[d]; ctx.fillRect(-78, -560, 46, 300);
    ctx.beginPath(); ctx.moveTo(-78, -260); ctx.lineTo(-55, -238); ctx.lineTo(-32, -260); ctx.fill();
    ctx.fillStyle = '#eef4ff'; ctx.fillRect(-8, top, 8, -top - 30);
    ctx.restore();
  }
  // Mainoslaidat
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '800 21px ui-rounded, "Arial Rounded MT Bold", "Segoe UI", system-ui, sans-serif';
  for (let i = -4; i < 10; i++) {
    const x = i * 200, word = BOARDS[(i + 10) % BOARDS.length];
    if (x > right || x + 200 < left) continue;
    ctx.fillStyle = i % 2 ? '#eef4ff' : '#e5264b'; ctx.fillRect(x, -68, 200, 38);
    ctx.fillStyle = i % 2 ? '#14213d' : '#ffffff'; ctx.fillText(word, x + 100, -48);
  }
  // Nurmi ja rajaviivat
  ctx.fillStyle = '#2f9a4c'; ctx.fillRect(L, -30, width, 1000);
  ctx.fillStyle = '#37a956';
  for (let i = -7; i < 17; i += 2) {
    ctx.beginPath(); ctx.moveTo(i * 100, -30); ctx.lineTo(i * 100 + 100, -30);
    ctx.lineTo(500 + (i * 100 - 400) * 2.6, 970); ctx.lineTo(500 + (i * 100 - 500) * 2.6, 970); ctx.fill();
  }
  ctx.strokeStyle = '#ffffffb0'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(L, -26); ctx.lineTo(L + width, -26); ctx.moveTo(500, -26); ctx.lineTo(500, 900); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(500, 22, 130, 32, 0, 0, 7); ctx.stroke();
  for (const d of [1, -1]) { const x = d > 0 ? 0 : W; ctx.beginPath(); ctx.moveTo(x + d * 205, -26); ctx.lineTo(x + d * 178, 46); ctx.lineTo(x - d * 400, 46); ctx.stroke(); }
}

export function drawFootball(ctx, b) {
  ctx.fillStyle = '#0d173055'; ctx.beginPath(); ctx.ellipse(b.x, 5, Math.max(5, BALL_R * (1 + b.y / 600)), 5, 0, 0, 7); ctx.fill();
  ctx.save(); ctx.translate(b.x, b.y);
  ctx.beginPath(); ctx.arc(0, 0, BALL_R, 0, 7); ctx.fillStyle = '#ffffff'; ctx.fill();
  ctx.save(); ctx.clip(); ctx.rotate(b.rot);
  ctx.fillStyle = ctx.strokeStyle = '#1a2440'; ctx.lineWidth = 1.8;
  const five = (x, y, r, turn) => { ctx.beginPath(); for (let i = 0; i < 5; i++) { const a = turn + i * 1.2566; ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } ctx.closePath(); ctx.fill(); };
  five(0, 0, 6.5, 0);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.2566, x = Math.cos(a), y = Math.sin(a);
    ctx.beginPath(); ctx.moveTo(x * 6, y * 6); ctx.lineTo(x * 12, y * 12); ctx.stroke();
    five(x * 17.5, y * 17.5, 5, a + Math.PI);
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(0, 0, BALL_R, 0, 7); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.stroke();
  ctx.restore();
}

// Varoituskortti pullan yllä, kun se on viihtynyt omassa maalissaan liian kauan.
export function drawCard(ctx, p, part) {
  if (part < 0.35) return;
  ctx.save(); ctx.translate(p.x, p.y - p.r - 34); ctx.rotate(0.15 + Math.sin(part * 40) * 0.1 * part);
  ctx.fillStyle = part > 0.75 ? '#e5264b' : '#ffd23f'; ctx.strokeStyle = '#0d1730'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(-11, -15, 22, 30, 4); ctx.fill(); ctx.stroke(); ctx.restore();
}
