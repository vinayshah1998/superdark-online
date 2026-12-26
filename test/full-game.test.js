// Whole games played by separate websocket connections against the real server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import * as engine from '../server/engine.js';
import { Client } from './client.js';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function play(port, n, { dropRate = 0 } = {}) {
  const players = [];
  for (let i = 0; i < n; i++) {
    const c = await Client.open(port);
    await c.send(i ? { type: 'join', code: players[0].seat.code, name: `P${i}` } : { type: 'create', name: 'P0' });
    players.push(c);
  }
  await players[0].send({ type: 'start' });
  const seats = players.map((p) => p.seat);
  const heard = seats.map(() => []);
  let drops = 0;
  await Promise.all(players.map(async (first, i) => {
    let c = first;
    await c.until((s) => s.game);
    while (c.state.game.phase !== 'over') {
      if (Math.random() < dropRate) {
        heard[i].push(...c.raw); c.drop(); drops++;
        await pause(Math.random() * 5);
        c = await Client.open(port);
        await c.send({ type: 'resume', code: seats[i].code, token: seats[i].token });
        continue;
      }
      const move = engine.botMove(c.state.game);
      if (move) await c.send({ type: 'act', action: move });
      else await c.until((s) => s.game.phase === 'over' || engine.botMove(s.game));
    }
    heard[i].push(...c.raw); players[i] = c;
  }));
  return { players, heard, seats, drops };
}

test('5, 6, 7 and 8 separate connections finish full games and agree on the result', async (t) => {
  const app = createApp({ engine }); const port = await app.listen(0, '127.0.0.1'); t.after(() => app.close());
  await Promise.all([5, 6, 7, 8, 5, 6, 7, 8].map(async (n) => {
    const { players, heard } = await play(port, n);
    const shared = players.map(({ state: { game } }) => JSON.stringify([game.winner, game.players, game.candidates, game.donations]));
    assert.equal(new Set(shared).size, 1);
    const truth = Object.fromEntries(players[0].state.game.players.map((p) => [p.id, p.role]));
    // Search every message each player ever received for things they should not have known.
    players.forEach((c, i) => {
      const me = c.state.you;
      for (const m of heard[i].map((r) => JSON.parse(r)).filter((x) => x.game && x.game.phase !== 'over')) {
        for (const p of m.game.players) {
          const allowed = p.id === me || m.game.exposed.includes(p.id) || (truth[me] === 'pac' && truth[p.id] === 'pac');
          assert.equal(p.role, allowed ? truth[p.id] : null);
        }
        assert.ok(m.game.candidates.every((x) => x.dark === null));
        assert.ok(m.game.donations.every((d) => d.round < m.game.round));
        assert.deepEqual(Object.keys(m.game).sort(), ['candidates', 'choice', 'discussUntil', 'donations', 'elected', 'exposed', 'first', 'goals', 'hand', 'me', 'minDonors', 'mustGiveDark', 'phase', 'players', 'results', 'role', 'round', 'split', 'superPacs', 'toWin', 'winner']);
      }
    });
  }));
});

test('games finish even when players keep dropping and coming back', async (t) => {
  const app = createApp({ engine }); const port = await app.listen(0, '127.0.0.1'); t.after(() => app.close());
  let drops = 0;
  for (const n of [5, 8, 6]) { const g = await play(port, n, { dropRate: 0.25 }); drops += g.drops; for (const p of g.players) assert.ok(p.state.game.winner); }
  assert.ok(drops > 10, `only ${drops} drops happened`);
});

test('one person can play a full game with computer players, then play again', async (t) => {
  const app = createApp({ engine, botDelay: 1 }); const port = await app.listen(0, '127.0.0.1'); t.after(() => app.close());
  const c = await Client.open(port);
  await c.send({ type: 'create', name: 'Solo' });
  for (let i = 0; i < 5; i++) await c.send({ type: 'addBot' });
  for (let round = 1; round <= 2; round++) {
    await c.send({ type: 'start' });
    while (c.state.game.phase !== 'over') {
      const move = engine.botMove(c.state.game);
      if (move) await c.send({ type: 'act', action: move });
      else await c.until((s) => s.game.phase === 'over' || engine.botMove(s.game));
    }
    assert.ok(c.state.game.winner);
    assert.equal(c.state.round, round);
  }
});
