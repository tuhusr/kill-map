import test from 'node:test';
import assert from 'node:assert/strict';
import { nearestCallout, toMap } from '../public/geometry.js';
import { density, GRID, peak } from '../public/heat.js';
import { inWords } from '../public/hits.js';
import { change, MEASURES, pooled, progressAnswer, smooth } from '../public/progress.js';
import { select } from '../public/select.js';
import { answer, compareNotes, recap } from '../public/recap.js';

test('axes are swapped: world y drives across, world x drives down', () => {
  const [u, v] = toMap([1000, 2000], [0.0001, 0.5, -0.0001, 0.6]);
  assert.ok(Math.abs(u - 0.7) < 1e-9 && Math.abs(v - 0.5) < 1e-9);
  assert.equal(nearestCallout([10, 0], [{ area: 'A', name: 'Main', at: [0, 0] }, { area: 'B', name: 'Main', at: [90, 0] }]), 'A Main');
});

test('density keeps the total and peaks at the point', () => {
  const grid = density([[0.5, 0.25], [2, 2]]);
  assert.ok(Math.abs(grid.reduce((a, b) => a + b, 0) - 1) < 1e-3);
  assert.equal(grid.indexOf(peak(grid, new Float32Array(GRID * GRID))), (GRID / 4) * GRID + GRID / 2);
});

test('shots in plain words', () => {
  assert.equal(inWords([1, 0, 0, 156]), '1 shot to the head');
  assert.equal(inWords([1, 2, 0, 200]), '2 body, 1 head');
  assert.equal(inWords([0, 3, 1, 150]), '3 body, 1 leg');
  assert.equal(inWords([0, 4, 0, 150]), '4 shots to the body');
  assert.equal(inWords([0, 0, 0, 0]), 'No shots landed');
});

const rounds = (attackWins, defenseWins) => ['attack', 'defense'].flatMap((side) =>
  Array.from({ length: 24 }, (_, i) => ({ side, won: i < (side === 'attack' ? attackWins : defenseWins), kast: side === 'attack' })));
const game = (over = {}) => ({ result: 'win', rounds: rounds(14, 8), damage: 7200, heads: 10, hits: 40, ...over });
const e = (type, side, area, n = 1) => Array.from({ length: n }, () => ({ type, side, area, opening: false, traded: false }));

test('recap adds up and answers in one sentence', () => {
  const r = recap([game()], [...e('death', 'defense', 'A Main', 6), ...e('kill', 'defense', 'A Main'), ...e('kill', 'attack', 'B Site', 4)]);
  assert.deepEqual([r.wins, r.damagePerRound, r.headshots, r.kast], [1, 150, 0.25, 0.5]);
  assert.deepEqual(r.work, [{ name: 'A Main', kills: 1, deaths: 6, side: 'defense' }]);
  assert.deepEqual(r.well, [{ name: 'B Site', kills: 4, deaths: 0, side: 'attack' }]);
  assert.equal(answer(r, 'Haven'), 'Defense is the weaker side on Haven, and A Main costs the most.');
  assert.match(r.notes[1], /A Main on defense costs the most: 1 kill and 6 deaths/);
});

test('the answer names the side when the costly position is on the other one', () => {
  const r = recap([game()], e('death', 'attack', 'B Main', 5));
  assert.equal(answer(r, 'Haven'), 'Defense is the weaker side on Haven, and B Main on attack costs the most.');
});

test('the answer never overclaims', () => {
  const even = game({ rounds: rounds(12, 12) });
  assert.match(answer(recap([even], e('death', 'attack', 'B Main', 5)), 'Bind'), /^B Main on attack costs the most on Bind/);
  assert.match(answer(recap([even], e('kill', 'attack', 'B Main', 5)), 'Bind'), /works best/);
  assert.match(answer(recap([even], e('death', 'attack', 'B Main', 2)), 'Bind'), /not enough matches/);
  assert.match(answer(recap([], []), 'Bind'), /not enough matches/);
});

test('modes without sides still get their positions', () => {
  const r = recap([{ result: null, rounds: [], damage: null, heads: 0, hits: 0 }], e('death', 'none', 'Mid', 4));
  assert.deepEqual(r.work, [{ name: 'Mid', kills: 0, deaths: 4, side: null }]);
  assert.match(answer(r, 'Bind'), /^Mid costs the most/);
});

test('comparison notes need enough matches and a clear gap', () => {
  const row = (name, wins, decided) => ({ name, recap: { wins, decided } });
  assert.equal(compareNotes([row('A', 0, 6), row('B', 4, 5), row('C', 2, 2)]).length, 2);
  assert.deepEqual(compareNotes([row('A', 3, 6), row('B', 3, 5)]), []);
});

test('breakdown sorts fights by time, distance, weapon and agent', () => {
  const at = (type, seconds, metresAway, weapon, round = 0) => ({ type, side: 'attack', area: 'A', match: 'm', round, time: seconds * 1000, me: [0, 0], foe: [metresAway * 100, 0], weapon, agent: 'Jett' });
  const list = [at('kill', 5, 5, 'Vandal'), at('kill', 19.9, 9.9, 'Vandal'), at('kill', 20, 10, 'Ghost'), at('death', 45, 20, 'Operator'), { ...at('death', 80, 1, 'Vandal', 1), foe: null }];
  const r = recap([{ ...game(), agent: 'Jett' }], list);
  assert.deepEqual(r.breakdown.times.map((x) => [x.kills, x.deaths]), [[2, 0], [1, 0], [0, 2]]);
  assert.deepEqual(r.breakdown.ranges.map((x) => [x.kills, x.deaths]), [[2, 0], [1, 0], [0, 1]]);
  assert.deepEqual(r.breakdown.weapons[0], { name: 'Vandal', kills: 2, deaths: 1 });
  assert.deepEqual(r.breakdown.agents, [{ name: 'Jett', kills: 3, deaths: 2, matches: 1, wins: 1 }]);
  assert.equal(r.bigRounds, 1);
});

test('plant, money, last alive, opponents, score and rank in the recap', () => {
  const round = (over) => ({ side: 'attack', won: true, kast: true, buy: 'full', last: 0, lost: 0, avenged: 0, ...over });
  const one = { ...game(), id: 'm', score: 900, rank: { id: 16, name: 'Platinum 2' }, rounds: [round({ buy: 'pistol', last: 2, lost: 3, avenged: 1 }), round({ side: 'defense', won: false, last: 1 }), round()] };
  const event = (type, side, n, planted, versus) => ({ type, side, round: n, planted, versus, match: 'm', area: 'A' });
  const r = recap([one], [event('kill', 'attack', 0, false, 'Jett'), event('death', 'defense', 1, true, 'Jett'), event('kill', 'attack', 2, true, 'Sage')]);
  assert.deepEqual(r.breakdown.plants.map((x) => [x.name, x.kills, x.deaths]), [['Attacking, before the plant', 1, 0], ['Holding the planted spike', 1, 0], ['Retaking after the plant', 0, 1]]);
  assert.deepEqual(r.breakdown.money.map((x) => [x.name, x.won, x.rounds, x.kills, x.deaths]), [['Pistol rounds', 1, 1, 1, 0], ['Full buy, 3,900 or more', 1, 2, 1, 1]]);
  assert.deepEqual([r.lastAlive.won, r.lastAlive.played], [1, 2]);
  assert.deepEqual(r.breakdown.versus[0], { name: 'Jett', kills: 1, deaths: 1 });
  assert.deepEqual([r.score, r.rank, r.attack.lost, r.attack.avenged], [300, 'Platinum 2', 3, 1]);
});

test('progress compares the latest matches with the ones before, and says when it cannot', () => {
  const list = (...kills) => kills.map((k) => ({ kills: k, deaths: 10 }));
  const [kd] = MEASURES;
  assert.equal(change(list(5, 5, 5, 5), kd.of), null);
  assert.equal(change(list(5, 5, 5, 5, 5, 10, 10, 10, 10, 10), kd.of).way, 'up');
  assert.match(progressAnswer(list(...Array(20).fill(8))), /steady: 0\.80 over the last 10/);
  assert.deepEqual(smooth(list(5, 5, 5, 5, 10), kd.of), [null, null, null, null, 0.6]);
  // A long match counts for more than a short one.
  assert.equal(pooled([{ kills: 20, deaths: 10 }, { kills: 1, deaths: 5 }], kd.of), 1.4);
});

test('every number follows the filters', () => {
  const round = (side, won) => ({ side, won, kast: true });
  const own = [{ ...game(), id: 'm', rounds: [round('attack', true), round('attack', false), round('defense', true), round('defense', false)] }];
  const f = (type, n, area, weapon, planted) => ({ type, match: 'm', round: n, side: n < 2 ? 'attack' : 'defense', area, weapon, planted });
  const all = [f('kill', 0, 'A', 'Vandal', false), f('death', 0, 'A', 'Ghost', true), f('death', 1, 'B', 'Vandal', false), f('kill', 2, 'A', 'Ghost', true), f('death', 3, 'A', 'Vandal', true)];
  const numbers = (filters) => { const s = select(own, all, filters); return [s.kills, s.deaths, s.roundsWon, s.rounds]; };
  assert.deepEqual(numbers({}), [2, 3, 2, 4]);
  assert.deepEqual(numbers({ side: 'attack' }), [1, 2, 1, 2]);
  assert.deepEqual(numbers({ plant: 'after' }), [1, 2, 2, 3]);
  assert.deepEqual(numbers({ weapon: 'Vandal' }), [1, 2, 1, 3]);
  assert.deepEqual(numbers({ spot: { area: 'A', side: 'defense' } }), [1, 1, 1, 2]);
  assert.deepEqual(numbers({ side: 'defense', plant: 'after', weapon: 'Ghost' }), [1, 0, 1, 1]);
  // The lists are made from the same fights as the totals.
  const cut = select(own, [...all, ...Array.from({ length: 4 }, () => f('death', 1, 'B', 'Odin', false))], { side: 'attack', plant: 'before' });
  assert.deepEqual(recap(cut.matches, cut.fights).work, [{ name: 'B', kills: 0, deaths: 5, side: 'attack' }]);
});
