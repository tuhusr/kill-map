# Kill map design rules

Agreed with the owner on 2026-12-21: keep the look already built, moved a little closer to Valorant's
energy. Values live at the top of `public/style.css`; use them, never new one-off values.

## Color has a job

| Token | Value | Only for |
|---|---|---|
| `--kill` | `#1fa3b5` teal | kills |
| `--death` | `#e5533d` red | deaths |
| `--area` | `#e9bb4a` gold | the picked area on the map, and nothing else |
| `--paper` | `#f0ece2` off-white | what is selected, the main button, errors, focus |
| `--ground` | `#161e28` | the page |
| `--raised`, `--lift` | `#222e3c`, `#2f3d4d` | controls, and controls under the pointer |
| `--text`, `--muted` | `#e9eef3`, `#a3b2c1` | reading, and supporting text |
| `--line` | `#2b3847` | the only divider |

- Errors are off-white, not red, because red means a death.
- The heatmap uses the same teal and red as the dots, with grey where they are even.
- Kills are circles and deaths are crosses everywhere, so color is never the only signal.
- In 3D each mark is the head of a small figure: a pill for a body in the same color, standing where the player
  stood. Walls and objects hide the figures behind them (owner, 2026-12-22).
- `public/board.js`, `public/model.js` and `public/heat.js` repeat the values they draw with. Change them together.

## Shape

- Anything pressed or chosen as a control has one angled corner, bottom right (`--angled`).
- Everything else is square and plain. No rounded corners, no cards, no borders around controls.
- Map tabs, sortable headings and table rows are text, so they use a bar, an underline or a fill instead.

## Type

- One family: Bahnschrift, with DIN Alternate and Segoe UI as fallbacks.
- Condensed bold (`font-stretch: 75%`) is for map names and figures only.
- Below those there are three sizes: `--head` 19, `--body` 15, `--small` 13.
- Numbers that line up use tabular figures. Sentence case everywhere.

## Layout

- One frame for every view: name, numbers and notes on the left, the subject on the right.
- Answer first: one sentence, the map, then "Work on" and "Going well". Both / Kills / Deaths and Dots / Heatmap always
  stay in view (owner, 2026-12-21). Everything else optional is behind Filters, and
  each filter in use shows as a chip that clears it.
- One control height, `--control`: 36 px, or 44 px on narrow screens.
- One table style, `.table`.
- Pointing at a fight lists one fact a line: killed or killed by, weapon and distance, round, agent played, side
  (owner, 2026-12-22). Below that, two body charts show where shots landed that round: teal for shots landed on the
  opponent, red for shots taken. The one that decided the fight comes first.
- The top right always says how much is loaded, such as "67% loaded, 20 of 30 matches" (owner, 2026-12-22). It never
  says 100% while a match is missing.
- Loading, first-run and empty states use the same frame.
- On narrow screens the map comes first and the left column follows it.

## Motion

- **Changing maps** is the one big moment: an edge leaning like the angled corner sweeps across, and the
  marks land just behind it.
- **The duel line** is the signature: from where the player stood to the opponent. Pointing at a mark
  draws one; picking a position draws all of its fights.
- **Picking an area**, in a list or on the map itself, lights it in gold, draws its duels and hides
  every other fight (owner, 2026-12-21).
- **Tilting to 3D** makes walls, crates and platforms rise out of the flat map. The camera always glides, and
  zoom stays under the pointer.
- Selections slide, numbers count, rows move to their new place, heatmaps blend.
- Every motion can be interrupted and continues from where it is. Nothing is cut back for speed. Only the
  Reduce Motion setting turns motion off.

## Words

- Plain words: "position", "first fight of the round", "avenged by a teammate". No game-analyst terms.
- Neutral about who is being viewed: no "you" in results.
- Never state a pattern that the number of matches cannot support.

## Never

Riot logos, characters or artwork apart from the minimaps; glows; gradients as decoration.
