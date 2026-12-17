import assert from 'node:assert';
import { Game, DT, W, WIN } from './game.js';

const play = (a, b, maxSeconds = 1200) => {
  const g = new Game(a, b);
  let t = 0, nudges = 0;
  while (g.phase !== 'over' && t < maxSeconds) {
    g.step(); t += DT;
    const { x, y } = g.ball;
    assert(Number.isFinite(x + y) && (g.phase === 'goal' || g.phase === 'over' || (x >= 0 && x <= W)) && y <= 0, `pallo karkasi ${x},${y}`);
    for (const p of g.players) assert(Number.isFinite(p.x + p.y) && p.y <= 0);
    nudges += g.events.filter((e) => e.type === 'nudge').length;
    g.events.length = 0;
  }
  return { t, nudges, done: g.phase === 'over', winner: g.winner, score: g.score };
};

for (const [a, b] of [['normal', 'normal'], ['hard', 'hard'], ['hard', 'easy'], ['easy', 'hard'], ['normal', 'easy'], ['hard', 'normal']]) {
  const r = Array.from({ length: 30 }, () => play(a, b));
  const avg = (f) => (r.reduce((s, x) => s + f(x), 0) / r.length).toFixed(1);
  console.log(a, 'vs', b, '| kesto', avg((x) => x.t), 's | vasen voitti', r.filter((x) => x.winner === 0).length, '/ 30 | maalit', avg((x) => x.score[0]), '-', avg((x) => x.score[1]), '| tönäisyt', avg((x) => x.nudges));
  assert(r.every((x) => x.done && Math.max(...x.score) === WIN), 'ottelu ei päättynyt');
}

const idle = new Game(null, 'normal');
for (let t = 0; t < 600 && idle.phase !== 'over'; t += DT) idle.step();
assert.equal(idle.winner, 1, 'tekoäly ei voita paikallaan olevaa');

// Nappaus: pallo pelastuu oman maaliviivan tuntumasta ja vierii kaaren yli suunnan vaihtuessa.
{
  const g = new Game(null, null), p = g.players[0], b = g.ball;
  const run = (s, input) => { p.input = { left: false, right: false, jump: false, grab: false, ...input }; for (let t = 0; t < s; t += DT) g.step(); };
  g.phase = 'play'; g.players[1].x = 950;
  p.x = 140; Object.assign(b, { x: 80, y: -17, vx: -60, vy: 0 });
  run(0.05, { grab: true });
  assert.equal(b.holder, p, 'pallo ei tarttunut');
  run(0.9, { grab: true, right: true });
  assert(g.phase === 'play' && b.x > 250 && b.x < p.x, 'pallo ei seurannut pois maalilta');
  run(0.1, { grab: true, jump: true });
  assert(b.holder === p && b.y < -60, 'pallo ei pysynyt hypyssä');
  run(0.75, { grab: true, left: true });
  assert(b.x > p.x, 'pallo ei vierinyt kaaren yli');
  run(0.05, {});
  assert.equal(b.holder, null, 'pallo ei irronnut');
}

// Pallon päälle hyppääminen: pulla laskeutuu yhtä nopeasti kuin ilman palloa ja pallo päätyy sen päälle.
{
  const land = (ballX, grab) => {
    const g = new Game(null, null), p = g.players[0], b = g.ball;
    g.phase = 'play'; g.players[1].x = 900;
    Object.assign(p, { x: 400, y: -150, vy: 0 }); Object.assign(b, { x: ballX, y: -17, vx: 0, vy: 0 });
    p.input.grab = grab;
    let t = 0, popped = false;
    const step = () => { g.step(); t += DT; popped ||= g.events.some((e) => e.type === 'pop'); };
    while (p.y < 0 && t < 3) step();
    const down = t;
    while (!popped && t < 3) step();
    const above = b.y < p.y - 40;
    for (let k = 0; k < 60; k++) { step(); assert.equal(p.y, 0, 'pulla irtosi maasta'); }
    return { down, popped, above, held: b.holder === p };
  };
  const free = land(700, false).down;
  for (let x = 355; x <= 445; x += 5) {
    const r = land(x, false);
    assert.equal(r.down, free, `pallo hidasti laskeutumista (x ${x})`);
    assert(r.popped && r.above, `pallo ei noussut päälle (x ${x})`);
    assert(land(x, true).held, `pallo ei tarttunut pullan päälle (x ${x})`);
  }
}

// Maalin jälkeen pallo pysyy mukissa myös hidastettuna, vaikka pelaaja on vieressä.
for (const side of [0, 1]) for (const [vx, y] of [[900, -100], [60, -17], [400, -60]]) {
  const g = new Game(null, null), dir = side ? 1 : -1;
  g.phase = 'play'; g.players[side].x = side ? 900 : 100;
  Object.assign(g.ball, { x: side ? W - 60 : 60, y, vx: vx * dir, vy: 0 });
  g.step();
  assert.equal(g.phase, 'goal');
  while (g.phase === 'goal') {
    const u = side ? W - g.ball.x : g.ball.x;
    assert(u >= -45 && u <= 80 && g.ball.y <= -17 && g.ball.y > -138, `pallo karkasi mukista ${u},${g.ball.y}`);
    g.step(DT * 0.2);
  }
  assert.equal(g.score[1 - side], 1);
}
console.log('ok');
