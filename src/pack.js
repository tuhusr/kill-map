// A compact copy of a whole match, so that new stats can be worked out later without downloading it again.
// Players become numbers: nobody's name or ID is kept.
const at = (loc) => (loc && Number.isFinite(loc.x) && Number.isFinite(loc.y) ? [loc.x, loc.y] : null);
const spot = (pair) => (pair ? { x: pair[0], y: pair[1] } : null);

export function packMatch(match, puuid) {
  const ids = (match.players ?? []).map((p) => p.puuid);
  const who = (p) => (p ? ids.indexOf(p.puuid) : -1);
  const { metadata: m } = match;
  return {
    me: ids.indexOf(puuid),
    info: [m.match_id, m.map?.id, m.map?.name, m.queue?.id, m.queue?.name, m.season?.id, m.season?.short, m.started_at, m.game_length_in_ms],
    players: match.players.map((p) => ({ team: p.team_id, agent: p.agent?.name, tier: p.tier, stats: p.stats, party: match.players.findIndex((q) => q.party_id === p.party_id) })),
    teams: (match.teams ?? []).map((t) => [t.team_id, t.won, t.rounds?.won, t.rounds?.lost]),
    rounds: (match.rounds ?? []).map((r) => ({
      won: r.winning_team, role: r.winning_team_role, result: r.result,
      plant: r.plant && [who(r.plant.player), r.plant.round_time_in_ms, r.plant.site, at(r.plant.location)],
      defuse: r.defuse && [who(r.defuse.player), r.defuse.round_time_in_ms, at(r.defuse.location)],
      stats: (r.stats ?? []).map((s) => [who(s.player), s.stats?.score, s.economy?.loadout_value, s.economy?.remaining, s.economy?.weapon?.name, s.economy?.armor?.name,
        s.damage_events?.map((d) => [who(d.player), d.headshots, d.bodyshots, d.legshots, d.damage]) ?? null]),
    })),
    kills: (match.kills ?? []).map((k) => [k.round, k.time_in_round_in_ms, who(k.killer), who(k.victim), (k.assistants ?? []).map(who), k.weapon?.name, k.weapon?.type, at(k.location),
      (k.player_locations ?? []).map((p) => [who(p.player), ...(at(p.location) ?? [null, null]), Math.round((p.view_radians ?? 0) * 100) / 100])]),
  };
}

// Back to the shape the stats are worked out from. Players are called "0", "1" and so on.
export function unpackMatch(packed) {
  const who = (n) => (n < 0 || !packed.players[n] ? null : { puuid: String(n), team: packed.players[n].team });
  const [id, mapId, mapName, queueId, queueName, seasonId, seasonShort, startedAt, length] = packed.info;
  return {
    metadata: { match_id: id, map: { id: mapId, name: mapName }, queue: { id: queueId, name: queueName }, season: { id: seasonId, short: seasonShort }, started_at: startedAt, game_length_in_ms: length },
    players: packed.players.map((p, n) => ({ puuid: String(n), team_id: p.team, agent: { name: p.agent }, tier: p.tier, stats: p.stats, party_id: p.party })),
    teams: packed.teams.map(([team, won, roundsWon, lost]) => ({ team_id: team, won, rounds: { won: roundsWon, lost } })),
    rounds: packed.rounds.map((r, i) => ({
      id: i, winning_team: r.won, winning_team_role: r.role, result: r.result,
      plant: r.plant && { player: who(r.plant[0]), round_time_in_ms: r.plant[1], site: r.plant[2], location: spot(r.plant[3]) },
      defuse: r.defuse && { player: who(r.defuse[0]), round_time_in_ms: r.defuse[1], location: spot(r.defuse[2]) },
      stats: r.stats.map(([n, score, loadout, remaining, weapon, armor, hits]) => ({ player: who(n), stats: { score }, economy: { loadout_value: loadout, remaining, weapon: { name: weapon }, armor: { name: armor } },
        ...(hits ? { damage_events: hits.map(([to, headshots, bodyshots, legshots, damage]) => ({ player: who(to), headshots, bodyshots, legshots, damage })) } : {}) })),
    })),
    kills: packed.kills.map(([round, time, killer, victim, helpers, name, type, location, places]) => ({
      round, time_in_round_in_ms: time, killer: who(killer), victim: who(victim), assistants: helpers.map(who),
      weapon: { name, type }, location: spot(location),
      player_locations: places.map(([n, x, y, view]) => ({ player: who(n), location: x === null ? null : { x, y }, view_radians: view })),
    })),
  };
}
