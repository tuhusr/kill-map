// Stands in for HenrikDev with made-up matches, so that nobody needs a key to work on the site.
// Any Riot ID gives the same invented player; a name containing "nobody" is not found.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { toMap } from '../public/geometry.js';
import { readPng } from './png.mjs';

const folder = new URL('../public/maps/', import.meta.url);
const { maps, acts } = JSON.parse(readFileSync(new URL('lists.json', folder)));
const AGENTS = ['Jett', 'Omen', 'Sova', 'Sage', 'Killjoy', 'Raze', 'Cypher', 'Reyna', 'Viper', 'Skye'];
const WEAPONS = ['Vandal', 'Vandal', 'Vandal', 'Phantom', 'Phantom', 'Sheriff', 'Operator', 'Spectre', 'Ghost'];
const ME = 'sample-0';

// The same "random" numbers every time, so everyone sees the same matches.
let seed = 7;
function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (list) => list[Math.floor(random() * list.length)];

function makeMatch(n, map, floor) {
  const near = ([x, y], spread) => {
    for (let i = 0; i < 40; i += 1) {
      const at = [x + (random() - 0.5) * spread * 2, y + (random() - 0.5) * spread * 2].map(Math.round);
      const [u, v] = toMap(at, map.transform);
      if (floor.data[(Math.floor(v * floor.height) * floor.width + Math.floor(u * floor.width)) * 4 + 3] > 200) return at;
    }
    return [x, y].map(Math.round);
  };
  const agents = [...AGENTS].sort(() => random() - 0.5);
  const mine = random() < 0.5 ? 'Red' : 'Blue';
  const theirs = mine === 'Red' ? 'Blue' : 'Red';
  const players = agents.map((agent, i) => ({
    puuid: `sample-${i}`, name: `Player ${i}`, tag: '0000', team_id: i < 5 ? mine : theirs, party_id: `party-${i}`,
    agent: { id: '', name: i === 0 ? pick(['Jett', 'Omen', 'Sova']) : agent }, tier: { id: 14 + (n < 20 ? 1 : 0), name: n < 20 ? 'Gold 3' : 'Gold 2' },
    stats: { score: 3000 + Math.floor(random() * 2600), headshots: 8 + Math.floor(random() * 14), bodyshots: 38, legshots: 4, damage: { dealt: 2300 + Math.floor(random() * 1300), received: 2600 } },
  }));
  const who = (p) => ({ puuid: p.puuid, name: p.name, tag: p.tag, team: p.team_id });
  const spots = map.callouts.filter((c) => c.name !== 'Spawn');
  const rounds = [];
  const kills = [];
  const wins = { Red: 0, Blue: 0 };
  for (let r = 0; r < 24 && Math.max(wins.Red, wins.Blue) < 13; r += 1) {
    const attacking = r < 12 ? 'Red' : 'Blue';
    const alive = [...players];
    const start = kills.length;
    let time = 6000 + random() * 12000;
    while (new Set(alive.map((p) => p.team_id)).size === 2 && random() < 0.95) {
      const killer = pick(alive);
      const victim = pick(alive.filter((p) => p.team_id !== killer.team_id));
      alive.splice(alive.indexOf(victim), 1);
      const index = Math.floor(random() ** 1.7 * spots.length);
      const place = near(spots[killer.puuid === ME ? index : spots.length - 1 - index].at, 700);
      const other = near(place, 1600);
      kills.push({
        round: r, time_in_round_in_ms: Math.round(time), killer: who(killer), victim: who(victim),
        assistants: random() < 0.3 ? [who(pick(players.filter((p) => p.team_id === killer.team_id && p !== killer)))] : [],
        location: { x: other[0], y: other[1] }, weapon: { id: null, name: pick(WEAPONS), type: 'Weapon' },
        player_locations: [{ player: who(killer), view_radians: 0, location: { x: place[0], y: place[1] } }],
      });
      time += 1500 + random() * 9000;
    }
    // Shots that add up to each kill, and sometimes a few that the loser landed first.
    const hits = [];
    const hit = (from, to, headshots, bodyshots, legshots) => hits.push({ from, player: to, headshots, bodyshots, legshots, damage: headshots * 156 + bodyshots * 39 + legshots * 33 });
    for (const kill of kills.slice(start)) {
      hit(kill.killer.puuid, kill.victim, ...pick([[1, 0, 0], [1, 0, 0], [1, 2, 0], [0, 4, 0], [0, 3, 1], [1, 1, 0]]));
      if (random() < 0.5) hit(kill.victim.puuid, kill.killer, ...pick([[0, 1, 0], [0, 2, 0], [0, 2, 1], [0, 3, 0]]));
    }
    const winner = alive.some((p) => p.team_id === mine) && random() < 0.55 ? mine : alive.some((p) => p.team_id === theirs) ? theirs : mine;
    wins[winner] += 1;
    const planted = random() < 0.6 && kills.length > start;
    const planter = players.find((p) => p.team_id === attacking);
    rounds.push({
      id: r, result: 'Elimination', winning_team: winner, winning_team_role: winner === attacking ? 'Attacker' : 'Defender',
      plant: planted ? { player: who(planter), round_time_in_ms: 20000 + Math.floor(random() * 30000), site: 'A', location: { x: 0, y: 0 } } : null,
      defuse: null,
      stats: players.map((p) => ({ player: who(p), stats: { score: 200 }, damage_events: hits.filter((h) => h.from === p.puuid).map(({ from, ...rest }) => rest), economy: { loadout_value: r % 12 === 0 ? 800 : pick([1200, 2600, 3900, 4450, 4450]), remaining: 500, weapon: { name: 'Vandal' }, armor: { name: 'Heavy' } } })),
    });
  }
  const queue = n % 5 === 4 ? { id: 'unrated', name: 'Unrated' } : { id: 'competitive', name: 'Competitive' };
  const act = Object.keys(acts).filter((id) => /^V26/.test(acts[id])).at(n < 30 ? -1 : -2);
  return {
    metadata: { match_id: `sample-match-${n}`, map: { id: map.id, name: map.name }, queue, season: { id: act, short: '' }, started_at: new Date(Date.now() - (n + 1) * 14 * 3600e3).toISOString(), game_length_in_ms: 2.1e6 },
    players, rounds, kills,
    teams: ['Red', 'Blue'].map((team) => ({ team_id: team, won: wins[team] === Math.max(wins.Red, wins.Blue) && wins.Red !== wins.Blue, rounds: { won: wins[team], lost: rounds.length - wins[team] } })),
  };
}

export function startSampleServer(port = 8899) {
  const floors = new Map(maps.map((map) => [map, readPng(readFileSync(new URL(`${map.id}.png`, folder)))]));
  const matches = Array.from({ length: 60 }, (_, n) => { const map = pick(maps); return makeMatch(n, map, floors.get(map)); });
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://sample');
    const send = (status, data) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify({ data })); };
    const mode = url.searchParams.get('mode');
    const list = matches.filter((m) => !mode || m.metadata.queue.id === mode);
    if (url.pathname.includes('/account/')) {
      const [name, tag] = url.pathname.split('/').slice(-2).map(decodeURIComponent);
      if (/nobody/i.test(name)) send(404, null);
      else send(200, { puuid: ME, name, tag, region: 'na', platforms: ['PC'] });
    } else if (url.pathname.includes('/stored-matches/')) send(200, list.map((m) => ({ meta: { id: m.metadata.match_id } })));
    else if (url.pathname.includes('/by-puuid/matches/')) {
      const start = Number(url.searchParams.get('start'));
      send(200, list.slice(start, start + Number(url.searchParams.get('size'))));
    } else send(200, matches.find((m) => url.pathname.endsWith(`/${m.metadata.match_id}`)) ?? null);
  });
  return new Promise((resolve, reject) => { server.on('error', reject); server.listen(port, '127.0.0.1', () => resolve(server)); });
}
