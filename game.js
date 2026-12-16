// Pelin simulaatio ilman piirtoa. Lattia on y = 0 ja ylöspäin on negatiivinen.
export const W = 1000, CEIL = -700, BALL_R = 17, BASE_R = 50, BIG_R = 74;
export const MUG_W = 80, MUG_H = 138, MUG_TILT = 24, WIN = 5, HOT_TIME = 2.5;
export const SWELL_TIME = 1.1, SWELL_COOLDOWN = 5;
export const DT = 1 / 120;

export const LEVELS = {
  easy:   { speed: 0.66, think: 0.30, error: 75, jump: 0.45, swell: 0 },
  normal: { speed: 0.86, think: 0.15, error: 34, jump: 0.8,  swell: 0.35 },
  hard:   { speed: 1.0,  think: 0.05, error: 8,  jump: 1,    swell: 0.9 },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const noInput = () => ({ left: false, right: false, jump: false, swell: false });

function newPlayer(side) {
  return { side, x: side ? 730 : 270, y: 0, vx: 0, vy: 0, r: BASE_R, dr: 0,
    swell: 0, cool: 0, hot: 0, stun: 0, squash: 0, input: noInput(),
    ai: null, think: 0, noise: 0, dice: 1, dice2: 1 };
}

export class Game {
  constructor(levelA = null, levelB = 'normal') {
    this.score = [0, 0];
    this.events = [];
    this.players = [newPlayer(0), newPlayer(1)];
    this.players[0].ai = levelA && LEVELS[levelA];
    this.players[1].ai = levelB && LEVELS[levelB];
    this.phase = 'ready'; // ready | play | goal | over
    this.winner = -1;
    this.kickoff(Math.random() < 0.5 ? 0 : 1);
  }

  emit(type, data = {}) { this.events.push({ type, ...data }); }

  kickoff(side) {
    for (const p of this.players) {
      Object.assign(p, newPlayer(p.side), { ai: p.ai, input: p.input });
    }
    // Maalin päästänyt saa pallon hieman omalle puolelleen.
    this.ball = { x: side ? 560 : 440, y: -300, vx: 0, vy: 0, rot: 0 };
    this.phase = 'ready';
    this.timer = 0.8;
    this.still = 0;
  }

  step() {
    const dt = DT;
    if (this.phase === 'over') return;
    if (this.phase === 'ready') {
      this.timer -= dt;
      if (this.timer <= 0) { this.phase = 'play'; this.emit('start'); }
      return;
    }
    for (const p of this.players) { if (p.ai) this.think(p, dt); this.movePlayer(p, dt); }
    this.separate();
    this.moveBall(dt);
    if (this.phase === 'goal') {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.winner >= 0) { this.phase = 'over'; this.emit('over', { side: this.winner }); }
        else this.kickoff(1 - this.lastScorer);
      }
      return;
    }
    this.checkGoal();
  }

  movePlayer(p, dt) {
    const i = p.input, max = 390 * (p.ai ? p.ai.speed : 1);
    p.stun = Math.max(0, p.stun - dt);
    if (!p.stun) {
      const want = ((i.right ? 1 : 0) - (i.left ? 1 : 0)) * max;
      p.vx += clamp(want - p.vx, -3600 * dt, 3600 * dt);
    }
    if (i.jump && p.y >= 0 && !p.stun) { p.vy = -800; p.squash = -0.22; this.emit('jump', { x: p.x }); }
    p.vy += 2050 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.y >= 0) {
      if (p.vy > 300) { p.squash = 0.24; this.emit('land', { x: p.x }); }
      p.y = 0; p.vy = 0;
    }
    p.squash *= Math.exp(-9 * dt);

    p.cool = Math.max(0, p.cool - dt);
    if (i.swell && !p.cool && !p.stun) {
      p.swell = SWELL_TIME; p.cool = SWELL_COOLDOWN; this.emit('swell', { x: p.x, y: p.y });
    }
    p.swell = Math.max(0, p.swell - dt);
    const old = p.r, goal = p.swell > 0 ? BIG_R : BASE_R;
    p.r += (goal - p.r) * (1 - Math.exp(-(p.swell > 0 ? 22 : 7) * dt));
    p.dr = (p.r - old) / dt;
    p.x = clamp(p.x, p.r * 0.8, W - p.r * 0.8);

    // Omassa mukissa ei voi asua: kahvi polttaa ja pulla lentää ulos.
    const inMug = p.side ? p.x > W - MUG_W - 22 : p.x < MUG_W + 22;
    p.hot = inMug ? p.hot + dt : Math.max(0, p.hot - dt * 2);
    if (p.hot > HOT_TIME) {
      p.hot = 0; p.stun = 0.45; p.vx = p.side ? -620 : 620; p.vy = -620;
      this.emit('hot', { x: p.x });
    }
  }

  separate() {
    const [a, b] = this.players, dy = a.y - b.y, sum = (a.r + b.r) * 0.96;
    const need = Math.sqrt(Math.max(0, sum * sum - dy * dy)), dx = b.x - a.x;
    if (Math.abs(dx) < need) {
      const dir = dx >= 0 ? 1 : -1, push = Math.min(5, (need - Math.abs(dx)) / 2);
      a.x = clamp(a.x - dir * push, a.r * 0.8, W - a.r * 0.8);
      b.x = clamp(b.x + dir * push, b.r * 0.8, W - b.r * 0.8);
    }
  }

  moveBall(dt) {
    const b = this.ball;
    b.vy += 1150 * dt;
    b.vx *= 1 - 0.12 * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.rot += (b.vx / BALL_R) * dt * 0.7;
    for (let k = 0; k < 3; k++) {
      for (const p of this.players) this.hitPlayer(p);
      this.hitRim(0, 1);
      this.hitRim(W, -1);
      this.hitWalls(dt);
    }
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 1080) { b.vx *= 1080 / sp; b.vy *= 1080 / sp; }

    // Varmistus: jos pallo jumittaa, pöytää tönäistään.
    this.still = sp < 25 ? this.still + dt : 0;
    if (this.still > 5) { this.still = 0; b.vy = -620; b.vx = b.x < W / 2 ? 170 : -170; this.emit('nudge'); }
  }

  hitWalls(dt) {
    const b = this.ball;
    if (b.y > -BALL_R) {
      b.y = -BALL_R;
      if (b.vy > 0) { if (b.vy > 160) this.emit('bounce', { v: b.vy, x: b.x }); b.vy *= -0.66; if (b.vy > -35) b.vy = 0; }
      b.vx *= 1 - 0.5 * dt;
    }
    if (b.y < CEIL) { b.y = CEIL; b.vy = Math.abs(b.vy) * 0.5; }
    if (b.x < BALL_R) { b.x = BALL_R; b.vx = Math.abs(b.vx) * 0.75; }
    if (b.x > W - BALL_R) { b.x = W - BALL_R; b.vx = -Math.abs(b.vx) * 0.75; }
  }

  // Pulla on puoliympyrä, jolla on litteä pohja.
  hitPlayer(p) {
    const b = this.ball;
    let nx, ny, depth;
    const dx = b.x - p.x, dy = b.y - p.y;
    if (dy <= 0) {
      const d = Math.hypot(dx, dy) || 0.001;
      depth = p.r + BALL_R - d; nx = dx / d; ny = dy / d;
    } else {
      const cx = clamp(dx, -p.r, p.r), d = Math.hypot(dx - cx, dy) || 0.001;
      depth = BALL_R - d; nx = (dx - cx) / d; ny = dy / d;
      if (depth > 0 && b.y >= -BALL_R - 1 && Math.abs(dx) < p.r) {
        // Karpalo jäi pullan alle: pulla ponnahtaa ja pallo luiskahtaa sivulle.
        p.y = Math.min(p.y, -2 * BALL_R - 1); p.vy = -260;
        b.vx = (dx >= 0 ? 1 : -1) * 420;
        return;
      }
    }
    if (depth <= 0) return;
    b.x += nx * depth; b.y += ny * depth;
    const grow = Math.max(0, p.dr) * 0.9;
    const rel = (b.vx - p.vx) * nx + (b.vy - p.vy) * ny - grow;
    if (rel < 0) {
      b.vx -= 1.62 * rel * nx; b.vy -= 1.62 * rel * ny;
      if (rel < -140) this.emit('hit', { v: -rel, x: b.x - nx * BALL_R, y: b.y - ny * BALL_R, side: p.side });
    }
  }

  // Mukin yläreuna viettää kentälle päin, joten pallo ei jää sen päälle.
  hitRim(x0, dir) {
    const b = this.ball, ax = x0, ay = -MUG_H - MUG_TILT, ex = dir * MUG_W, ey = MUG_TILT;
    const t = clamp(((b.x - ax) * ex + (b.y - ay) * ey) / (ex * ex + ey * ey), 0, 1);
    const dx = b.x - ax - ex * t, dy = b.y - ay - ey * t, d = Math.hypot(dx, dy) || 0.001;
    const depth = BALL_R + 6 - d;
    if (depth <= 0) return;
    const nx = dx / d, ny = dy / d, rel = b.vx * nx + b.vy * ny;
    b.x += nx * depth; b.y += ny * depth;
    if (rel < 0) {
      b.vx -= 1.6 * rel * nx; b.vy -= 1.6 * rel * ny;
      if (rel < -120) this.emit('clink', { v: -rel });
    }
  }

  checkGoal() {
    const b = this.ball;
    if (b.y < -MUG_H) return;
    const scorer = b.x < MUG_W - BALL_R ? 1 : b.x > W - MUG_W + BALL_R ? 0 : -1;
    if (scorer < 0) return;
    this.score[scorer]++;
    this.lastScorer = scorer;
    this.phase = 'goal';
    this.timer = 1.7;
    if (this.score[scorer] >= WIN) this.winner = scorer;
    this.emit('goal', { side: scorer, x: b.x, y: b.y });
  }

  // Tekoäly ajattelee aina kuin puolustaisi oikeaa maalia; vasemmalle peilataan.
  think(p, dt) {
    p.think -= dt;
    if (p.think > 0) return;
    const L = p.ai;
    p.think = L.think * (0.7 + Math.random() * 0.6);
    if (Math.random() < 0.15) p.noise = (Math.random() * 2 - 1) * L.error;
    const flip = !p.side, b = this.ball, mx = (x) => (flip ? W - x : x);
    const me = mx(p.x), bx = mx(b.x), bvx = flip ? -b.vx : b.vx;

    const h = Math.max(0, -b.y - 70);
    const t = clamp((b.vy + Math.sqrt(b.vy * b.vy + 2300 * h)) / 1150, 0, 1.1);
    let land = bx + bvx * t;
    if (land < 20) land = 40 - land;
    if (land > W - 20) land = 2 * (W - 20) - land;

    let target = land + 34 + p.noise;
    if (bx < 400 && bvx < 60) target = Math.max(target, 560 + p.noise);
    const behind = bx > me + 8;
    if (behind) target = bx + 85;
    if (p.hot > HOT_TIME * 0.6) target = W - 190;
    target = clamp(target, 60, W - 55);

    const go = target - me, near = bx - me, high = -b.y - -p.y;
    const i = noInput();
    if (Math.abs(go) > 12) i[(go > 0) !== flip ? 'right' : 'left'] = true;
    const dice = Math.random();
    if (near < 12 && near > -125 && high > 62 && high < 215 && dice < L.jump) i.jump = true;
    if (behind && near < 95 && high < 60 && dice < L.jump) i.jump = true;
    if (near < 0 && near > -90 && high < 110 && Math.random() < L.swell * 0.3) i.swell = true;
    if (bx > 840 && bvx > 120 && Math.abs(near) < 120 && Math.random() < L.swell) i.swell = true;
    p.input = i;
  }
}
