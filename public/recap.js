import { metres } from './geometry.js';

// Turns a set of matches and their events into the numbers and notes of a recap.
const ENOUGH_ROUNDS = 20;
const CLEAR_GAP = 2;

const share = (part, whole) => (whole ? part / whole : null);
export const percent = (n) => (n === null ? '–' : `${Math.round(n * 100)}%`);
const total = (list, key) => list.reduce((sum, item) => sum + (item[key] ?? 0), 0);

function spots(events) {
  const areas = new Map();
  for (const e of events) {
    if (!e.area) continue;
    const spot = areas.get(e.area) ?? { name: e.area, kills: 0, deaths: 0 };
    spot[e.type === 'kill' ? 'kills' : 'deaths'] += 1;
    areas.set(e.area, spot);
  }
  const list = [...areas.values()];
  const by = (gap, size) => list
    .filter((s) => gap(s) >= CLEAR_GAP)
    .sort((a, b) => gap(b) - gap(a) || size(b) - size(a))
    .slice(0, 4);
  return {
    costly: by((s) => s.deaths - s.kills, (s) => s.deaths),
    strong: by((s) => s.kills - s.deaths, (s) => s.kills),
  };
}

function forSide(side, rounds, events) {
  const mine = events.filter((e) => e.side === side);
  const played = rounds.filter((r) => r.side === side);
  const kills = mine.filter((e) => e.type === 'kill');
  const deaths = mine.filter((e) => e.type === 'death');
  return {
    rounds: played.length,
    roundsWon: played.filter((r) => r.won).length,
    kills: kills.length,
    deaths: deaths.length,
    openKills: kills.filter((e) => e.opening).length,
    openDeaths: deaths.filter((e) => e.opening).length,
    traded: deaths.filter((e) => e.traded).length,
    lost: total(played, 'lost'),
    avenged: total(played, 'avenged'),
    ...spots(mine),
  };
}

const TIMES = [['First 20 seconds', 20], ['20 to 45 seconds', 45], ['After 45 seconds', Infinity]];
const RANGES = [['Close, under 10 m', 10], ['Medium, 10 to 20 m', 20], ['Long, over 20 m', Infinity]];

const BUYS = [['pistol', 'Pistol rounds'], ['low', 'Low buy, under 2,000'], ['half', 'Half buy, 2,000 to 3,900'], ['full', 'Full buy, 3,900 or more']];
const PLANTS = [
  ['attack', false, 'Attacking, before the plant'], ['attack', true, 'Holding the planted spike'],
  ['defense', false, 'Defending, before the plant'], ['defense', true, 'Retaking after the plant'],
];

// Results by how much the player's equipment was worth that round.
function money(matches, events) {
  const roundsOf = new Map(matches.map((m) => [m.id, m.rounds]));
  const fights = tallyBy(events, (e) => roundsOf.get(e.match)?.[e.round]?.buy ?? null);
  return BUYS.flatMap(([key, name]) => {
    const rounds = matches.flatMap((m) => m.rounds.filter((r) => r.buy === key));
    if (!rounds.length) return [];
    return [{ kills: 0, deaths: 0, ...fights.get(key), name, rounds: rounds.length, won: rounds.filter((r) => r.won).length }];
  });
}

// Rounds with nobody else left alive on the team, by how many opponents were left.
function lastAlive(rounds) {
  const rows = [1, 2, 3, 4, 5].map((n) => {
    const own = rounds.filter((r) => r.last === n);
    return { name: `1 against ${n}`, played: own.length, won: own.filter((r) => r.won).length };
  }).filter((row) => row.played);
  return { rows, played: total(rows, 'played'), won: total(rows, 'won') };
}

function tallyBy(events, nameOf) {
  const rows = new Map();
  for (const e of events) {
    const name = nameOf(e);
    if (name === null) continue;
    const row = rows.get(name) ?? { name, kills: 0, deaths: 0 };
    row[e.type === 'kill' ? 'kills' : 'deaths'] += 1;
    rows.set(name, row);
  }
  return rows;
}
const inOrder = (steps, rows) => steps.map(([name]) => rows.get(name)).filter(Boolean);
const stepOf = (steps, value) => steps.find(([, most]) => value < most)[0];

// When, how far away, with what and as whom the fights happen.
export function breakdown(matches, events) {
  const size = (row) => row.kills + row.deaths;
  const agents = [...tallyBy(events, (e) => e.agent ?? null).values()].map((row) => {
    const own = matches.filter((m) => m.agent === row.name);
    return { ...row, matches: own.length, wins: own.filter((m) => m.result === 'win').length };
  });
  return {
    times: inOrder(TIMES, tallyBy(events, (e) => stepOf(TIMES, (e.time ?? 0) / 1000))),
    ranges: inOrder(RANGES, tallyBy(events, (e) => (e.me && e.foe ? stepOf(RANGES, metres(e.me, e.foe)) : null))),
    weapons: [...tallyBy(events, (e) => e.weapon ?? null).values()].sort((a, b) => size(b) - size(a)).slice(0, 6),
    plants: PLANTS.map(([side, planted, name]) => tallyBy(events, (e) => (e.side === side && e.planted === planted ? name : null)).get(name)).filter(Boolean),
    money: money(matches, events),
    versus: [...tallyBy(events, (e) => e.versus ?? null).values()].sort((a, b) => size(b) - size(a)).slice(0, 6),
    agents: agents.sort((a, b) => b.matches - a.matches || size(b) - size(a)).slice(0, 6),
  };
}

// Rounds with three or more kills.
function bigRounds(events) {
  const kills = new Map();
  for (const e of events) if (e.type === 'kill') kills.set(`${e.match}/${e.round}`, (kills.get(`${e.match}/${e.round}`) ?? 0) + 1);
  return [...kills.values()].filter((n) => n >= 3).length;
}

// The clearest things to say, each only when there is enough behind it.
function findings(r) {
  const [a, d] = [r.attack, r.defense];
  let weak = null;
  if (a.rounds >= ENOUGH_ROUNDS && d.rounds >= ENOUGH_ROUNDS) {
    const [attack, defense] = [share(a.roundsWon, a.rounds), share(d.roundsWon, d.rounds)];
    if (Math.abs(attack - defense) >= 0.08) {
      weak = attack < defense
        ? { side: 'attack', low: attack, other: 'defense', high: defense }
        : { side: 'defense', low: defense, other: 'attack', high: attack };
    }
  }
  return { weak, work: picks(r, 'costly'), well: picks(r, 'strong') };
}

// The clearest positions over both sides, biggest gap first.
function picks(r, kind) {
  const list = r.attack.rounds + r.defense.rounds
    ? ['attack', 'defense'].flatMap((side) => r[side][kind].map((spot) => ({ ...spot, side })))
    : r.anySide[kind].map((spot) => ({ ...spot, side: null }));
  const gap = (s) => Math.abs(s.kills - s.deaths);
  return list.sort((x, y) => gap(y) - gap(x) || y.kills + y.deaths - x.kills - x.deaths).slice(0, 3);
}

const some = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const tally = (spot) => `${some(spot.kills, 'kill')} and ${some(spot.deaths, 'death')}`;
const capital = (text) => text[0].toUpperCase() + text.slice(1);
const clear = (spot) => spot && Math.abs(spot.kills - spot.deaths) >= 3;
const placed = (spot) => (spot.side ? `${spot.name} on ${spot.side}` : spot.name);

// One sentence that answers "how is this map going?".
// narrowed: a filter is on that rounds won do not follow, so the sides are not compared.
export function answer(r, map, narrowed = false) {
  const { work: [worst], well: [best] } = r;
  const weak = narrowed ? null : r.weak;
  if (weak && clear(worst)) {
    const spot = worst.side === weak.side ? worst.name : placed(worst);
    return `${capital(weak.side)} is the weaker side on ${map}, and ${spot} costs the most.`;
  }
  if (weak) return `${capital(weak.side)} is the weaker side on ${map}: ${percent(weak.low)} of rounds won, against ${percent(weak.high)} on ${weak.other}.`;
  if (clear(worst)) return `${placed(worst)} costs the most on ${map}: ${tally(worst)}.`;
  if (clear(best)) return `${placed(best)} works best on ${map}: ${tally(best)}.`;
  return narrowed ? `Nothing stands out on ${map} with these filters.` : `There are not enough matches on ${map} to see a clear pattern yet.`;
}

export function answerFor(name, { kills, deaths }) {
  return `${name}: ${tally({ kills, deaths })}.`;
}

function write(r) {
  const notes = [];
  const sides = [['Attack', r.attack], ['Defense', r.defense]];
  const { weak, work: [worst], well: [best] } = r;
  if (weak) notes.push(`${capital(weak.side)} is the weaker side: ${percent(weak.low)} of rounds won, against ${percent(weak.high)} on ${weak.other}.`);
  if (clear(worst)) notes.push(`${placed(worst)} costs the most: ${tally(worst)}.`);
  if (clear(best)) notes.push(`${placed(best)} works best: ${tally(best)}.`);

  const weakest = (rows) => rows.filter((row) => row.kills + row.deaths >= 15 && row.kills / (row.kills + row.deaths) <= 0.42)
    .sort((x, y) => x.kills / (x.kills + x.deaths) - y.kills / (y.kills + y.deaths))[0];
  const far = weakest(r.breakdown.ranges);
  if (far) notes.push(`${far.name.split(',')[0]}-range fights go badly: ${tally(far)}.`);
  const when = weakest(r.breakdown.times);
  if (when) notes.push(`${{ F: 'The first 20 seconds go', 2: 'Seconds 20 to 45 go', A: 'Rounds longer than 45 seconds go' }[when.name[0]]} badly: ${tally(when)}.`);

  const plant = weakest(r.breakdown.plants);
  if (plant) notes.push(`${plant.name.replace(',', '')} goes badly: ${tally(plant)}.`);

  for (const [side, s] of sides) {
    const duels = s.openKills + s.openDeaths;
    if (duels < 8) continue;
    const won = s.openKills / duels;
    if (won <= 0.4) notes.push(`${side} rounds often start with a death: ${some(s.openDeaths, 'first death')} against ${some(s.openKills, 'first kill')}.`);
    else if (won >= 0.6) notes.push(`${side} rounds often start with a kill: ${some(s.openKills, 'first kill')} against ${some(s.openDeaths, 'first death')}.`);
  }
  for (const [side, s] of sides) {
    if (s.deaths >= 15 && s.traded / s.deaths <= 0.2) {
      notes.push(`Teammates avenged only ${percent(s.traded / s.deaths)} of the deaths on ${side.toLowerCase()}. Staying closer together could help.`);
    }
  }
  // The first ones matter most, and a longer list would hide them.
  return notes.slice(0, 5);
}

// rows: [{ name, recap }], one per map or act.
export function compareNotes(rows) {
  const ranked = rows
    .filter((row) => row.recap.decided >= 5)
    .map((row) => ({ ...row, won: row.recap.wins / row.recap.decided }))
    .sort((a, b) => b.won - a.won);
  const [best, worst] = [ranked[0], ranked.at(-1)];
  if (ranked.length < 2 || best.won - worst.won < 0.2) return [];
  const tell = (word, { name, recap: r }) => `${name} has the ${word} results: ${r.wins} of ${r.decided} matches won.`;
  return [tell('worst', worst), tell('best', best)];
}

export function recap(matches, events) {
  const rounds = matches.flatMap((m) => m.rounds);
  const measured = matches.filter((m) => m.damage !== null && m.rounds.length);
  const decided = matches.filter((m) => m.result === 'win' || m.result === 'loss' || m.result === 'draw');
  const kills = events.filter((e) => e.type === 'kill').length;
  const result = {
    matches: matches.length,
    wins: decided.filter((m) => m.result === 'win').length,
    decided: decided.length,
    kills,
    deaths: events.length - kills,
    kd: events.length ? kills / Math.max(1, events.length - kills) : null,
    damagePerRound: share(total(measured, 'damage'), measured.flatMap((m) => m.rounds).length),
    headshots: share(total(matches, 'heads'), total(matches, 'hits')),
    kast: share(rounds.filter((r) => r.kast).length, rounds.length),
    attack: forSide('attack', rounds, events),
    defense: forSide('defense', rounds, events),
    anySide: spots(events),
    breakdown: breakdown(matches, events),
    bigRounds: bigRounds(events),
    lastAlive: lastAlive(rounds),
    score: share(total(matches.filter((m) => m.rounds.length), 'score'), matches.filter((m) => Number.isFinite(m.score)).flatMap((m) => m.rounds).length),
    // Matches come newest first.
    rank: matches.find((m) => m.rank)?.rank.name ?? null,
    rounds: rounds.length,
  };
  Object.assign(result, findings(result));
  return { ...result, notes: write(result) };
}
