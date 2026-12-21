// The one place that decides which fights and rounds the map filters leave. Every number on the map page
// comes from what this returns.
export const isNarrowed = ({ side, plant, weapon, spot }) => Boolean(side || plant || weapon || spot);

const atSpot = (e, spot) => e.area === spot.area && (!spot.side || e.side === spot.side);

// matches and events: one map's, already cut down to the chosen mode, act, number and agent.
export function select(matches, events, { side, plant, weapon, spot }) {
  const passes = (e) => (!side || e.side === side)
    && (!plant || e.planted === (plant === 'after'))
    && (!weapon || e.weapon === weapon);
  // The lists offer other positions to pick, so they leave out the picked one.
  const fights = events.filter(passes);
  const shown = spot ? fights.filter((e) => atSpot(e, spot)) : fights;

  // A side has its own rounds. Any other filter leaves the rounds in which its fights happened.
  const byFight = plant || weapon || spot;
  const used = new Set(shown.map((e) => `${e.match}/${e.round}`));
  const rounds = matches.flatMap((m) => m.rounds.filter((r, i) => (!side || r.side === side) && (!byFight || used.has(`${m.id}/${i}`))));
  const kills = shown.filter((e) => e.type === 'kill').length;
  return {
    fights, shown, kills, deaths: shown.length - kills,
    roundsWon: rounds.filter((r) => r.won).length, rounds: rounds.length,
    // For the sentence and the lists: the same matches with only these rounds.
    matches: side ? matches.map((m) => ({ ...m, rounds: m.rounds.filter((r) => r.side === side) })) : matches,
  };
}
