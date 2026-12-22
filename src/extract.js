// Raise when a rule below changes: saved matches are then worked out again from their compact copy.
export const EXTRACT_VERSION = 4;

const HALF_LENGTH = { competitive: 12, unrated: 12, premier: 12, newmap: 12, swiftplay: 4, spikerush: 3 };
// A death counts as traded when a teammate kills the killer within this time.
export const TRADE_MS = 5000;
const FREE_FOR_ALL = new Set(['deathmatch']);
// What a player's weapons, armour and abilities are worth in a round. A rifle with armour is about 3,900.
const FULL_BUY = 3900;
const HALF_BUY = 2000;

const pair = (loc) => (loc && Number.isFinite(loc.x) && Number.isFinite(loc.y) ? [loc.x, loc.y] : null);
const otherTeam = (team) => (team === 'Red' ? 'Blue' : 'Red');

export function queueKey(match) {
  const queue = match.metadata?.queue ?? {};
  return String(queue.id || queue.name || 'unknown').toLowerCase().replace(/[\s_-]/g, '');
}

// After a surrender the rounds nobody played are listed as won.
const isPlayed = (round) => round.result !== 'Surrendered';

function attackerFromRound(round) {
  if (!isPlayed(round)) return null;
  const planter = round.plant?.player?.team;
  if (planter === 'Red' || planter === 'Blue') return planter;
  const defuser = round.defuse?.player?.team;
  if (defuser === 'Red' || defuser === 'Blue') return otherTeam(defuser);
  const winner = round.winning_team;
  if (winner !== 'Red' && winner !== 'Blue') return null;
  if (/attack/i.test(round.winning_team_role ?? '')) return winner;
  if (/defen/i.test(round.winning_team_role ?? '')) return otherTeam(winner);
  return null;
}

// Attacking team for each round, by array position. Null means the mode has no sides.
export function attackersByRound(match) {
  const rounds = match.rounds ?? [];
  const half = HALF_LENGTH[queueKey(match)];
  if (!half) return rounds.map(() => null);

  const slots = rounds.map((_, i) =>
    i < half * 2
      ? { group: 'normal', flipped: i >= half }
      : { group: 'overtime', flipped: (i - half * 2) % 2 === 1 });

  const votes = { normal: 0, overtime: 0 };
  rounds.forEach((round, i) => {
    const attacker = attackerFromRound(round);
    if (!attacker) return;
    const firstAttacker = slots[i].flipped ? otherTeam(attacker) : attacker;
    votes[slots[i].group] += firstAttacker === 'Red' ? 1 : -1;
  });

  return slots.map(({ group, flipped }) => {
    const first = votes[group] >= 0 ? 'Red' : 'Blue';
    return flipped ? otherTeam(first) : first;
  });
}

function buyFor(match, round, puuid) {
  const queue = queueKey(match);
  const half = HALF_LENGTH[queue];
  // Everyone gets the same weapon in Spike Rush.
  if (!half || queue === 'spikerush') return null;
  if (round === 0 || round === half) return 'pistol';
  const value = match.rounds[round].stats?.find((s) => s.player?.puuid === puuid)?.economy?.loadout_value;
  if (!Number.isFinite(value)) return null;
  return value >= FULL_BUY ? 'full' : value >= HALF_BUY ? 'half' : 'low';
}

// When the player was the last one alive on the team: how many opponents were left at that moment, else 0.
function lastAlive(match, list, puuid, team) {
  const alive = new Map(match.players.map((p) => [p.puuid, p.team_id]));
  if (alive.size < 3) return 0;
  for (const kill of list) {
    alive.delete(kill.victim?.puuid);
    if (!alive.has(puuid)) return 0;
    const teams = [...alive.values()];
    if (teams.filter((t) => t === team).length === 1) return teams.filter((t) => t !== team).length;
  }
  return 0;
}

function resultFor(match, team) {
  const mine = match.teams?.find((t) => t.team_id === team);
  if (!mine || match.teams.length !== 2) return null;
  if (mine.won) return 'win';
  return match.teams.some((t) => t.won) ? 'loss' : 'draw';
}

// Whether the match says where shots landed. Compact copies made before version 3 do not.
export const hasHits = (match) => (match.rounds ?? []).some((r) => r.stats?.some((s) => Array.isArray(s.damage_events)));

// What one player landed on another in a round: head, body and leg hits, and damage.
function hitsOn(round, from, to) {
  const total = [0, 0, 0, 0];
  for (const hit of round?.stats?.find((s) => s.player?.puuid === from)?.damage_events ?? []) {
    if (hit.player?.puuid !== to) continue;
    [hit.headshots, hit.bodyshots, hit.legshots, hit.damage].forEach((n, i) => { total[i] += n ?? 0; });
  }
  return total;
}

// Returns null when the player is not in the match.
export function extractMatch(match, puuid) {
  const me = match.players?.find((p) => p.puuid === puuid);
  if (!me) return null;

  const queue = queueKey(match);
  const freeForAll = FREE_FOR_ALL.has(queue);
  const attackers = attackersByRound(match);
  const all = match.kills ?? [];
  const lastRound = Math.max(0, ...all.map((k) => k.round));
  const roundBase = attackers.length > 0 && lastRound === attackers.length ? 1 : 0;
  const sideOf = (round) => (attackers[round] ? (attackers[round] === me.team_id ? 'attack' : 'defense') : 'none');

  const time = (k) => k.time_in_round_in_ms ?? 0;
  const isDuel = (k) => Boolean(k.killer && k.victim) && k.killer.puuid !== k.victim.puuid && (freeForAll || k.killer?.team !== k.victim?.team);
  const byRound = new Map();
  for (const kill of all) {
    const round = kill.round - roundBase;
    if (!byRound.has(round)) byRound.set(round, []);
    byRound.get(round).push(kill);
  }
  for (const list of byRound.values()) list.sort((a, b) => time(a) - time(b));

  const agentOf = new Map(match.players.map((p) => [p.puuid, p.agent?.name]));
  const plantOf = (round) => match.rounds?.[round]?.plant?.round_time_in_ms ?? null;

  const withHits = hasHits(match);
  const events = [];
  const unplayed = (match.rounds ?? []).findIndex((round) => !isPlayed(round));
  const roundInfo = attackers.slice(0, unplayed < 0 ? undefined : unplayed).map((_, i) => ({
    side: sideOf(i), won: match.rounds[i].winning_team === me.team_id, kast: true,
    buy: buyFor(match, i, puuid), last: 0, lost: 0, avenged: 0,
  }));

  for (const [round, list] of byRound) {
    const opener = freeForAll ? null : list.find(isDuel);
    let died = null;
    let useful = false;
    if (roundInfo[round] && !freeForAll) {
      const own = roundInfo[round];
      own.last = lastAlive(match, list, puuid, me.team_id);
      // Teammates lost while the player was still alive, and how many of them the player avenged.
      for (const kill of list) {
        if (kill.victim?.puuid === puuid) break;
        if (kill.victim?.team !== me.team_id || !isDuel(kill)) continue;
        own.lost += 1;
        if (list.some((k) => k.killer?.puuid === puuid && k.victim?.puuid === kill.killer.puuid
          && time(k) >= time(kill) && time(k) - time(kill) <= TRADE_MS)) own.avenged += 1;
      }
    }
    for (const kill of list) {
      const isDeath = kill.victim?.puuid === puuid;
      const isKill = kill.killer?.puuid === puuid && !isDeath && isDuel(kill);
      if (kill.assistants?.some((p) => p?.puuid === puuid) && isDuel(kill)) useful = true;
      if (!isDeath && !isKill) continue;

      const traded = isDeath && !freeForAll && isDuel(kill) && list.some((k) =>
        k.victim?.puuid === kill.killer.puuid && k.killer?.team === me.team_id && k.killer.puuid !== puuid
        && time(k) >= time(kill) && time(k) - time(kill) <= TRADE_MS);
      if (isKill) useful = true;
      else died = { traded };
      // The scoreboard does not count dying to the spike, and it is not a fight.
      if (isDeath && kill.weapon?.type === 'Bomb') continue;

      const victimAt = pair(kill.location);
      const killerAt = kill.killer?.puuid === kill.victim?.puuid
        ? null
        : pair(kill.player_locations?.find((p) => p.player?.puuid === kill.killer?.puuid)?.location);
      const foe = isDuel(kill) ? (isDeath ? kill.killer : kill.victim)?.puuid : null;
      events.push({
        type: isDeath ? 'death' : 'kill',
        round,
        time: time(kill),
        me: isDeath ? victimAt : killerAt,
        foe: isDeath ? killerAt : victimAt,
        weapon: kill.weapon?.name || (kill.weapon?.type && kill.weapon.type !== 'Weapon' ? kill.weapon.type : '') || 'Ability or other',
        side: sideOf(round),
        opening: kill === opener,
        traded,
        // Whether the spike was already down. Null in modes without one.
        planted: attackers[round] ? plantOf(round) !== null && time(kill) >= plantOf(round) : null,
        versus: agentOf.get(foe) ?? null,
        // Landed on the opponent, then taken from them, that round.
        ...(withHits && foe ? { hits: [hitsOn(match.rounds[round], puuid, foe), hitsOn(match.rounds[round], foe, puuid)] } : {}),
      });
    }
    if (roundInfo[round]) roundInfo[round].kast = useful || !died || died.traded;
  }

  const stats = me.stats ?? {};
  return {
    info: {
      id: match.metadata.match_id,
      mapId: match.metadata.map?.id ?? '',
      mapName: match.metadata.map?.name ?? 'Unknown',
      queue,
      queueName: match.metadata.queue?.name || match.metadata.queue?.id || 'Unknown',
      actId: match.metadata.season?.id ?? '',
      actShort: match.metadata.season?.short ?? '',
      startedAt: match.metadata.started_at,
      agent: me.agent?.name ?? 'Unknown',
      result: resultFor(match, me.team_id),
      rounds: roundInfo,
      damage: stats.damage?.dealt ?? null,
      score: stats.score ?? null,
      // Rank 0 means unranked.
      rank: me.tier?.id > 2 ? { id: me.tier.id, name: me.tier.name } : null,
      heads: stats.headshots ?? 0,
      hits: (stats.headshots ?? 0) + (stats.bodyshots ?? 0) + (stats.legshots ?? 0),
    },
    events,
  };
}
