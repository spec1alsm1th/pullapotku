// Pelin simulaatio ilman piirtoa. Lattia on y = 0 ja ylöspäin on negatiivinen.
export const W = 1000, CEIL = -700, BALL_R = 17, BASE_R = 50;
export const MUG_W = 80, MUG_H = 138, MUG_TILT = 12, WIN = 5, HOT_TIME = 2.5;
// Napattu pallo kulkee pullan kaarta pitkin. Kulma 0 = oikea reuna, PI = vasen reuna.
const HOLD_R = BASE_R + BALL_R, HOLD_MIN = Math.asin(BALL_R / HOLD_R), ROLL = 1.5;
export const DT = 1 / 120;
export const NET_BACK = 40, NET_TOP = MUG_H + MUG_TILT; // stadionin maaliverkon mitat
export const COFFEE = 32; // kahvin pinta mukissa

export const LEVELS = {
  easy:   { speed: 0.66, think: 0.30, error: 75, jump: 0.45, grab: 0.1 },
  normal: { speed: 0.86, think: 0.15, error: 34, jump: 0.8,  grab: 0.5 },
  hard:   { speed: 1.0,  think: 0.05, error: 8,  jump: 1,    grab: 0.95 },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const noInput = () => ({ left: false, right: false, jump: false, grab: false });

function newPlayer(side) {
  return { side, x: side ? 730 : 270, y: 0, vx: 0, vy: 0, r: BASE_R,
    slip: 0, hot: 0, stun: 0, squash: 0, input: noInput(),
    ai: null, think: 0, noise: 0, held: 0 };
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
    this.net = false; // true = pallo jää verkkoon, false = pallo jää kahviin
    this.kickoff(Math.random() < 0.5 ? 0 : 1);
  }

  emit(type, data = {}) { this.events.push({ type, ...data }); }

  kickoff(side) {
    for (const p of this.players) {
      Object.assign(p, newPlayer(p.side), { ai: p.ai, input: p.input });
    }
    // Maalin päästänyt saa pallon hieman omalle puolelleen.
    this.ball = { x: side ? 560 : 440, y: -300, vx: 0, vy: 0, rot: 0, holder: null, angle: 0, spin: 0, under: null };
    this.phase = 'ready';
    this.timer = 0.8;
    this.still = 0;
  }

  step(dt = DT) {
    if (this.phase === 'over') return;
    if (this.phase === 'ready') {
      this.timer -= dt;
      if (this.timer <= 0) { this.phase = 'play'; this.emit('start'); }
      return;
    }
    for (const p of this.players) { if (p.ai) this.think(p, dt); this.movePlayer(p, dt); }
    if (this.phase === 'goal') {
      if (this.net) this.netBall(dt); else this.floatBall(dt);
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.winner >= 0) { this.phase = 'over'; this.emit('over', { side: this.winner }); }
        else this.kickoff(1 - this.lastScorer);
      }
      return;
    }
    this.moveBall(dt);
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

    p.slip = Math.max(0, p.slip - dt);
    p.x = clamp(p.x, p.r * 0.8, W - p.r * 0.8);

    // Omassa mukissa ei voi asua: kahvi polttaa ja pulla lentää ulos.
    const inMug = p.side ? p.x > W - MUG_W - 22 : p.x < MUG_W + 22;
    p.hot = inMug ? p.hot + dt : Math.max(0, p.hot - dt * 2);
    if (p.hot > HOT_TIME) {
      if (this.ball.holder === p) this.release();
      p.hot = 0; p.stun = 0.45; p.vx = p.side ? -620 : 620; p.vy = -620;
      this.emit('hot', { x: p.x });
    }
  }

  moveBall(dt) {
    const b = this.ball;
    if (b.holder) { this.carryBall(dt); return; }
    if (b.under) { this.slipThrough(dt); return; }
    b.vy += 1150 * dt;
    b.vx *= 1 - 0.12 * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.rot += (b.vx / BALL_R) * dt * 0.7;
    for (let k = 0; k < 3; k++) {
      for (const p of this.players) { this.hitPlayer(p); if (b.holder || b.under) return; }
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

  // Maalin jälkeen pallo jää mukiin kellumaan kahviin, eikä kukaan voi potkaista sitä ulos.
  floatBall(dt) {
    const b = this.ball, dir = this.lastScorer === 1 ? 1 : -1, x0 = dir > 0 ? 0 : W;
    let u = (b.x - x0) * dir, vu = b.vx * dir;
    if (b.y > -COFFEE - 4) {
      if (!b.wet) { b.wet = true; this.emit('splash', { x: b.x, y: -COFFEE }); }
      b.vy += (-COFFEE - b.y) * 130 * dt;
      b.vy *= Math.exp(-3.5 * dt);
      vu *= Math.exp(-2.5 * dt);
    } else b.vy += 1150 * dt;
    u += vu * dt; b.y += b.vy * dt;
    if (u < -44) { u = -44; vu = Math.abs(vu) * 0.4; }
    if (u > MUG_W - BALL_R - 4) { u = MUG_W - BALL_R - 4; vu = -Math.abs(vu) * 0.4; }
    if (b.y < -MUG_H + BALL_R + 8) { b.y = -MUG_H + BALL_R + 8; b.vy = Math.abs(b.vy) * 0.4; }
    if (b.y > -BALL_R) { b.y = -BALL_R; b.vy = -Math.abs(b.vy) * 0.4; }
    b.x = x0 + u * dir; b.vx = vu * dir;
    b.rot += (b.vx / BALL_R) * dt * 0.7;
  }

  // Verkko antaa periksi kuin jousi ja syö vauhdin, joten pallo putoaa maalin pohjalle.
  netBall(dt) {
    const b = this.ball, dir = this.lastScorer === 1 ? 1 : -1, x0 = dir > 0 ? 0 : W;
    let u = (b.x - x0) * dir, vu = b.vx * dir;
    b.vy += 1150 * dt;
    const back = -NET_BACK * (1 + clamp(b.y / NET_TOP, -1, 0)) + BALL_R - u;
    if (back > 0) {
      vu += back * 72 * dt;
      vu *= Math.exp(-(vu > 0 ? 10 : 1.5) * dt);
      b.vy *= Math.exp(-5 * dt);
    }
    const roof = -MUG_H + BALL_R - b.y;
    if (roof > 0) { b.vy += roof * 160 * dt; b.vy *= Math.exp(-4 * dt); }
    u += vu * dt; b.y += b.vy * dt;
    if (u > MUG_W - BALL_R - 4) { u = MUG_W - BALL_R - 4; vu = -Math.abs(vu) * 0.3; }
    if (b.y > -BALL_R) { b.y = -BALL_R; b.vy = b.vy > 60 ? -b.vy * 0.45 : 0; vu *= Math.exp(-2 * dt); }
    b.x = x0 + u * dir; b.vx = vu * dir;
    b.rot += (b.vx / BALL_R) * dt * 0.7;
  }

  carryBall(dt) {
    const b = this.ball, p = b.holder, other = this.players[1 - p.side];
    if (!p.input.grab || p.stun) { this.release(); return; }
    // Pallo jää liikkeestä jälkeen: oikealle juostessa se vierii kaarta vasemmalle.
    b.spin += ((p.vx * ROLL) / HOLD_R - b.spin) * (1 - Math.exp(-14 * dt));
    // Seinän vieressä pallo ei mahdu pullan ja seinän väliin.
    const lo = p.x + HOLD_R > W - BALL_R ? Math.acos(clamp((W - BALL_R - p.x) / HOLD_R, -1, 1)) : 0;
    const hi = p.x - HOLD_R < BALL_R ? Math.acos(clamp((BALL_R - p.x) / HOLD_R, -1, 1)) : Math.PI;
    const a = clamp(b.angle + b.spin * dt, Math.max(HOLD_MIN, lo), Math.min(Math.PI - HOLD_MIN, hi));
    b.spin = (a - b.angle) / dt;
    b.angle = a;
    b.x = p.x + Math.cos(a) * HOLD_R;
    b.y = p.y - Math.sin(a) * HOLD_R;
    b.rot -= b.spin * dt * 2;
    const along = clamp(b.spin, -9, 9) * HOLD_R;
    b.vx = p.vx - Math.sin(a) * along;
    b.vy = p.vy - Math.cos(a) * along;
    this.still = 0;
    // Vastustajan tai mukin osuma irrottaa pallon.
    const near = Math.hypot(b.x - other.x, b.y - other.y) < other.r + BALL_R && b.y <= other.y;
    if (near) { this.release(0.35); this.hitPlayer(other); return; }
    if (this.hitRim(0, 1) || this.hitRim(W, -1)) this.release(0.2);
  }

  slipThrough(dt) {
    const b = this.ball, p = b.under;
    let dx = clamp(b.x - p.x, -p.r, p.r) * (1 - 5 * dt);
    dx = clamp(p.x + dx, BALL_R, W - BALL_R) - p.x;
    const top = p.y - Math.sqrt(HOLD_R * HOLD_R - dx * dx);
    b.x = p.x + dx;
    b.y = Math.max(top, Math.min(b.y, p.y - BALL_R) - 1100 * dt);
    b.vx = p.vx; b.vy = p.vy;
    if (b.y > top) return;
    b.under = null;
    b.vx = p.vx * 0.6 + dx * 1.5;
    b.vy = Math.min(0, p.vy) - 190;
    this.emit('pop', { x: b.x, y: b.y });
  }

  release(slip = 0.12) {
    const b = this.ball;
    if (!b.holder) return;
    b.holder.slip = slip;
    b.holder = null;
    this.emit('release', { x: b.x, y: b.y });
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
      // Pallon päälle laskeutuva pulla ei pysähdy, vaan pallo pujahtaa sen läpi päälle.
      if (depth > 0 && Math.abs(dx) < p.r && (p.vy > 0 || p.y >= 0 || b.y >= -BALL_R - 1)) {
        b.under = p;
        return;
      }
    }
    if (p.input.grab && !p.slip && !p.stun && !b.holder && dy <= 0 && depth > -4 && this.phase === 'play') {
      b.holder = p; b.angle = Math.atan2(-dy, dx); b.spin = 0; p.held = 0;
      this.emit('grab', { x: b.x, y: b.y, side: p.side });
      return;
    }
    if (depth <= 0) return;
    b.x += nx * depth; b.y += ny * depth;
    const rel = (b.vx - p.vx) * nx + (b.vy - p.vy) * ny;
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
    if (depth <= 0) return false;
    const nx = dx / d, ny = dy / d, rel = b.vx * nx + b.vy * ny;
    b.x += nx * depth; b.y += ny * depth;
    if (rel < 0) {
      b.vx -= 1.6 * rel * nx; b.vy -= 1.6 * rel * ny;
      if (rel < -120) this.emit('clink', { v: -rel, x: b.x });
    }
    return true;
  }

  checkGoal() {
    const b = this.ball;
    if (b.y < -MUG_H) return;
    const scorer = b.x < MUG_W - BALL_R ? 1 : b.x > W - MUG_W + BALL_R ? 0 : -1;
    if (scorer < 0) return;
    this.release();
    b.under = null; b.wet = false;
    const into = scorer === 1 ? -1 : 1; // vauhtia mukin perälle päin
    b.vx = into * clamp(b.vx * into, this.net ? 330 : 190, 560);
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

    if (b.holder === p) {
      // Vedä pallo ensin pois oman maalin luota, sitten pyöräytä se pullan yli eteen.
      p.held += p.think;
      const i = noInput(), front = bx < me - 22;
      i.grab = !front && p.held < 2.2;
      if (i.grab) i[(me <= 790) !== flip ? 'right' : 'left'] = true;
      p.input = i;
      return;
    }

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
    // Nappaa, kun pallo on karkaamassa selän taakse omaan maaliin.
    if (bx > 690 && near > -30 && Math.abs(near) < 110 && high < 130 && Math.random() < L.grab) i.grab = true;
    p.input = i;
  }
}
