# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The owner and a small group of friends who play Valorant. They look up themselves, each other, or any
other player by Riot ID, usually to understand recent matches. Once online, anyone with the link can use it,
so a first-time visitor must understand it without help (owner, 2026-12-21).

## Product Purpose

Shows where a player gets kills and where they die on each map, and what that says about how they play.
Success: a player opens a map and can name the positions that cost them and the ones that work.

## Positioning

Every number leads back to a place on the map. Recaps, tables and filters all describe the same recorded
positions, and picking a position in any of them shows it on the minimap.

## Operating Context

- Its own site on Cloudflare at https://kill-map.koomgaming.workers.dev, open to anyone with the link, sharing
  nothing with the owner's other projects. Used between or after matches, on PCs and phones.

## Capabilities and Constraints

- Match data comes from HenrikDev's unofficial API with a free key (30 requests a minute). Map images and
  area names come from valorant-api.com.
- Default pull: a player's last 30 competitive matches. Filters: mode, act, number of matches, agent,
  side, weapon.
- The map can be flat or 3D, zoomed, moved and turned. The 3D level is built from the minimap: positions and
  outlines of walls and objects are real, heights are estimates (owner, 2026-12-21: objects must not be flat).
- Views for each map: dots, heatmap, recap. All maps can be compared by map or by act.
- Position names are the area nearest on foot, so they are approximate near borders.
- Cloudflare Worker, D1 and one Durable Object; plain HTML, CSS and JavaScript with no packages.
- The search bar lists pinned names, always, and every visitor's recent searches (owner, 2026-12-22).
- One HenrikDev key serves every visitor.
- Undecided: a domain of its own.

## Brand Commitments

- Working name: Kill map.
- Keep the identity already built, moved a little closer to Valorant's energy (owner, 2026-12-21: "a little
  bit of" both).
- Original design. No Riot logos, characters or artwork apart from the minimaps.
- Motion must feel smooth and native. It is never reduced to save performance; only the Reduce Motion
  setting changes it.

## Evidence on Hand

- Real matches: the owner's last 30 competitive matches, pulled 2026-12-21. Kills matched the official
  totals (424 of 424); no conflict in 1,130 pieces of evidence about sides; 99.3% of positions on the
  walkable map.
- 146 real matches checked against all 1,460 player scoreboards on 2026-12-22: kills, deaths, rounds and results
  agree on every one. Dying to the spike is left out, as on the scoreboard, and so are rounds nobody played.
- Work on a computer uses made-up matches unless a real key is set.

## Product Principles

1. Answer first: the map and one plain sentence, then the detail for those who want it.
2. Never show a pattern the number of matches cannot support.
3. Say plainly what is approximate, missing or sample data.
4. Wording fits any player being viewed, not only the owner.

## Accessibility & Inclusion

Kills and deaths differ by shape as well as color. The map has a table version. Reduce Motion is respected.
