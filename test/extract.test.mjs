import test from 'node:test';
import assert from 'node:assert/strict';
import { attackersByRound, extractMatch, hasHits } from '../src/extract.js';
import { packMatch, unpackMatch } from '../src/pack.js';

const me = { puuid: 'me', team: 'Blue' };
const mate = { puuid: 'mate', team: 'Blue' };
const foe = { puuid: 'foe', team: 'Red' };
const at = (player, x, y) => ({ player, location: { x, y } });
const kill = (over) => ({
  round: 0, time_in_round_in_ms: 5, killer: me, victim: foe, location: { x: 1, y: 2 },
  weapon: { name: 'Vandal', type: 'Weapon' }, player_locations: [at(me, 10, 20)], ...over,
});
const match = (over = {}) => ({
  metadata: { match_id: 'm', map: { id: 'x', name: 'Ascent' }, started_at: '2026-01-01', queue: { id: over.queue ?? 'competitive' } },
  players: [{ puuid: 'me', team_id: 'Blue', agent: { name: 'Omen' } }],
  teams: over.teams,
  rounds: over.rounds ?? Array.from({ length: 20 }, (_, id) => ({ id })),
  kills: over.kills ?? [],
});

test('a kill uses my position and a death uses the victim position', () => {
  const { events } = extractMatch(match({ kills: [
    kill(), kill({ killer: foe, victim: me, player_locations: [at(foe, 30, 40)] }),
  ] }), 'me');
  assert.deepEqual(events.map((e) => [e.type, e.me, e.foe]), [['kill', [10, 20], [1, 2]], ['death', [1, 2], [30, 40]]]);
});

test('a kill after my own death counts but has no position', () => {
  const [event] = extractMatch(match({ kills: [kill({ player_locations: [] })] }), 'me').events;
  assert.equal(event.type, 'kill');
  assert.equal(event.me, null);
});

test('team kills are ignored, dying to a teammate or yourself is a death', () => {
  const { events } = extractMatch(match({ kills: [
    kill({ victim: mate }), kill({ killer: mate, victim: me }), kill({ victim: me }),
  ] }), 'me');
  assert.deepEqual(events.map((e) => e.type), ['death', 'death']);
  assert.equal(events[1].foe, null);
});

test('deathmatch kills count even when teams match', () => {
  const { events } = extractMatch(match({ queue: 'deathmatch', kills: [kill({ victim: mate })] }), 'me');
  assert.equal(events.length, 1);
  assert.equal(events[0].side, 'none');
});

test('sides: one plant settles both halves', () => {
  const rounds = Array.from({ length: 20 }, (_, id) => ({ id }));
  rounds[15].plant = { player: { team: 'Red' } };
  const sides = attackersByRound(match({ rounds }));
  assert.equal(sides[0], 'Blue');
  assert.equal(sides[11], 'Blue');
  assert.equal(sides[12], 'Red');
});

test('sides: defuse and winning role are evidence, Red attacks first without any', () => {
  assert.equal(attackersByRound(match())[0], 'Red');
  assert.equal(attackersByRound(match({ rounds: [{ defuse: { player: { team: 'Red' } } }] }))[0], 'Blue');
  assert.equal(attackersByRound(match({ rounds: [{ winning_team: 'Red', winning_team_role: 'Defender' }] }))[0], 'Blue');
});

test('sides: overtime alternates on its own evidence; swiftplay swaps after 4', () => {
  const rounds = Array.from({ length: 28 }, (_, id) => ({ id }));
  rounds[0].plant = { player: { team: 'Red' } };
  rounds[24].plant = { player: { team: 'Blue' } };
  assert.deepEqual(attackersByRound(match({ rounds })).slice(23), ['Blue', 'Blue', 'Red', 'Blue', 'Red']);
  assert.deepEqual(attackersByRound(match({ queue: 'swiftplay', rounds: rounds.slice(0, 5) })), ['Red', 'Red', 'Red', 'Red', 'Blue']);
});

test('dying to the spike is not counted, as on the scoreboard; falling is', () => {
  const died = (type) => kill({ killer: me, victim: me, weapon: { name: null, type } });
  assert.deepEqual(extractMatch(match({ kills: [died('Bomb'), died('Fall')] }), 'me').events.map((e) => e.weapon), ['Fall']);
});

test('a death without a known killer still counts, and has no opponent', () => {
  const [event] = extractMatch(match({ kills: [kill({ killer: null, victim: me })] }), 'me').events;
  assert.deepEqual([event.type, event.foe, event.versus, event.traded], ['death', null, null, false]);
});

test('rounds nobody played after a surrender are left out', () => {
  const rounds = [...Array.from({ length: 5 }, () => ({ winning_team: 'Blue', result: 'Elimination' })),
    ...Array.from({ length: 8 }, () => ({ winning_team: 'Blue', winning_team_role: 'Attacker', result: 'Surrendered' }))];
  const { info } = extractMatch(match({ rounds }), 'me');
  assert.deepEqual([info.rounds.length, info.rounds[0].side], [5, 'defense']);
});

test('rounds numbered from 1 are shifted', () => {
  const [event] = extractMatch(match({ kills: [kill({ round: 13 }), kill({ round: 20, killer: foe, victim: mate })] }), 'me').events;
  assert.equal(event.round, 12);
  assert.equal(event.side, 'attack');
});

const seen = (kills, over) => extractMatch(match({ kills, ...over }), 'me');

test('opening duel is the first kill of the round, whatever order they arrive in', () => {
  const { events } = seen([
    kill({ time_in_round_in_ms: 900 }),
    kill({ killer: foe, victim: mate, time_in_round_in_ms: 800 }),
    kill({ round: 1, killer: foe, victim: me }),
    kill({ round: 1, time_in_round_in_ms: 1, victim: mate }),
  ]);
  assert.deepEqual(events.map((e) => e.opening), [false, true]);
});

test('a death is traded when a teammate kills the killer within 5 seconds', () => {
  const died = kill({ killer: foe, victim: me, time_in_round_in_ms: 1000 });
  const avenge = (ms, killer = mate) => kill({ killer, victim: foe, time_in_round_in_ms: ms });
  const traded = (...kills) => seen(kills).events.find((e) => e.type === 'death').traded;
  assert.equal(traded(died, avenge(6000)), true);
  assert.equal(traded(died, avenge(6001)), false);
  assert.equal(traded(died, avenge(900)), false);
  assert.equal(traded(died, avenge(2000, me)), false);
});

test('helpful rounds: kill, assist, survived or traded', () => {
  const died = (round) => kill({ round, killer: foe, victim: me, time_in_round_in_ms: 1000 });
  const { info } = seen([
    died(0),
    died(1), kill({ round: 1 }),
    died(2), kill({ round: 2, killer: mate, assistants: [me], time_in_round_in_ms: 9000 }),
    died(3), kill({ round: 3, killer: mate, time_in_round_in_ms: 2000 }),
  ]);
  assert.deepEqual(info.rounds.slice(0, 5).map((r) => r.kast), [false, true, true, true, true]);
});

test('results and round wins', () => {
  const teams = (blue, red) => [{ team_id: 'Blue', won: blue }, { team_id: 'Red', won: red }];
  assert.equal(seen([], { teams: teams(true, false) }).info.result, 'win');
  assert.equal(seen([], { teams: teams(false, true) }).info.result, 'loss');
  assert.equal(seen([], { teams: teams(false, false) }).info.result, 'draw');
  const { rounds } = seen([], { rounds: [{ winning_team: 'Blue' }, { winning_team: 'Red' }] }).info;
  assert.deepEqual(rounds.map((r) => [r.side, r.won]), [['defense', true], ['defense', false]]);
});

// Five against five, with me on Blue.
const squad = ['me', 'b1', 'b2', 'b3', 'b4'].map((puuid) => ({ puuid, team: 'Blue' }));
const others = ['r0', 'r1', 'r2', 'r3', 'r4'].map((puuid) => ({ puuid, team: 'Red' }));
const [, b1, b2, b3, b4] = squad;
const full = (kills, rounds) => ({
  ...match({ kills, rounds }),
  teams: [{ team_id: 'Blue', won: true, rounds: { won: 13, lost: 7 } }, { team_id: 'Red', won: false, rounds: { won: 7, lost: 13 } }],
  players: [...squad, ...others].map((p, i) => ({ ...p, name: `Name${i}`, tag: 'T', team_id: p.team, party_id: p.puuid, agent: { name: `Agent${i}` }, tier: { id: 16, name: 'Platinum 2' }, stats: { score: 4000 } })),
});
const shot = (killer, victim, ms, over) => kill({ killer, victim, time_in_round_in_ms: ms, player_locations: [at(killer, 1, 1)], ...over });

test('last one alive: counts the opponents left at that moment', () => {
  const lost = [shot(others[0], b1, 1), shot(others[0], b2, 2), shot(squad[0], others[4], 3), shot(others[0], b3, 4), shot(others[0], b4, 5)];
  const { rounds } = extractMatch(full([...lost, shot(squad[0], others[0], 6)], [{ winning_team: 'Blue' }, {}]), 'me').info;
  assert.deepEqual([rounds[0].last, rounds[0].won, rounds[1].last], [4, true, 0]);
  // Dying before the last teammate does not count.
  assert.equal(extractMatch(full([shot(others[0], squad[0], 1), ...lost.slice(0, 2)]), 'me').info.rounds[0].last, 0);
});

test('avenging teammates: within 5 seconds, only while alive', () => {
  const { rounds } = extractMatch(full([
    shot(others[0], b1, 1000), shot(squad[0], others[0], 5000),
    shot(others[1], b2, 6000), shot(squad[0], others[1], 12000),
    shot(others[2], squad[0], 13000), shot(others[2], b3, 14000),
  ]), 'me').info;
  assert.deepEqual([rounds[0].lost, rounds[0].avenged], [2, 1]);
});

test('spike, opponent agent, money, rank and score', () => {
  const worth = (loadout_value) => ({ stats: [{ player: squad[0], economy: { loadout_value } }] });
  const rounds = Array.from({ length: 14 }, (_, i) => worth([800, 1999, 2000, 3900][i] ?? 4500));
  rounds[1].plant = { player: others[0], round_time_in_ms: 3000 };
  const { info, events } = extractMatch(full([shot(squad[0], others[2], 2000, { round: 1 }), shot(others[1], squad[0], 3000, { round: 1 })], rounds), 'me');
  assert.deepEqual(info.rounds.map((r) => r.buy).slice(0, 5), ['pistol', 'low', 'half', 'full', 'full']);
  assert.equal(info.rounds[12].buy, 'pistol');
  assert.deepEqual(events.map((e) => [e.planted, e.versus]), [[false, 'Agent7'], [true, 'Agent6']]);
  assert.deepEqual([info.rank.name, info.score], ['Platinum 2', 4000]);
});

const damage = (player, headshots, bodyshots, legshots, total) => ({ player, headshots, bodyshots, legshots, damage: total });
const fought = (damages) => full([shot(others[0], squad[0], 1000), shot(squad[0], others[1], 500)], [{ stats: damages.map(([player, ...list]) => ({ player, damage_events: list })) }]);

test('shots landed and taken belong to the opponent of that fight, and split entries add up', () => {
  const { events } = extractMatch(fought([
    [squad[0], damage(others[0], 0, 1, 1, 60), damage(others[0], 0, 1, 0, 39), damage(others[1], 1, 0, 0, 156)],
    [others[0], damage(squad[0], 1, 2, 0, 160), damage(b1, 5, 5, 5, 999)],
  ]), 'me');
  assert.deepEqual(events.map((e) => [e.type, e.hits]), [['kill', [[1, 0, 0, 156], [0, 0, 0, 0]]], ['death', [[0, 2, 1, 99], [1, 2, 0, 160]]]]);
});

test('without shot data nothing is claimed, and the compact copy keeps the difference', () => {
  const [old, now] = [full([shot(squad[0], others[0], 1)], [{ stats: [{ player: squad[0] }] }]), fought([[squad[0], damage(others[1], 1, 0, 0, 156)]])];
  assert.equal('hits' in extractMatch(old, 'me').events[0], false);
  for (const original of [old, now]) {
    const packed = JSON.parse(JSON.stringify(packMatch(original, 'me')));
    assert.equal(hasHits(unpackMatch(packed)), original === now);
    assert.deepEqual(extractMatch(unpackMatch(packed), String(packed.me)), extractMatch(original, 'me'));
  }
  // Copies made before version 3 end earlier.
  const early = packMatch(now, 'me');
  early.rounds[0].stats.forEach((s) => s.pop());
  assert.equal(hasHits(unpackMatch(early)), false);
});

test('the compact copy gives the same stats and holds no names or IDs', () => {
  const original = full([shot(others[0], b1, 1000), shot(squad[0], others[0], 2000, { assistants: [b2] }), shot(others[1], squad[0], 3000)]);
  const packed = JSON.parse(JSON.stringify(packMatch(original, 'me')));
  assert.deepEqual(extractMatch(unpackMatch(packed), String(packed.me)), extractMatch(original, 'me'));
  assert.ok(!/Name\d|"(b1|b2|r0|r1)"/.test(JSON.stringify(packed)));
});

test('a match without me is refused', () => assert.equal(extractMatch(match(), 'someone'), null));
