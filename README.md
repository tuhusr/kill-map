# Kill map

See where a Valorant player gets kills and where they die on every map: flat or in 3D, with recaps and progress.

Live: https://kill-map.koomgaming.workers.dev

## Change it with a coding agent

Change anything you like. You work on your own copy, so you can't break the live site or anyone else's copy.

You need a free [GitHub](https://github.com) account, [Git](https://git-scm.com/downloads), [Node](https://nodejs.org) 22 or
newer, and a coding agent such as Claude Code, Codex or Cursor.

1. Press **Fork** at the top of this page. That makes your own copy.
2. Open your agent in an empty folder and paste this, with your GitHub name in it:

   > Clone https://github.com/YOUR-NAME/kill-map into this folder, read AGENTS.md, start the site and give me the link.

3. Tell it what you want changed, in your own words.
4. To get your change onto the live site, say: "Open a pull request to tuhusr/kill-map." The owner looks at it and decides.

The rules an agent needs are in [AGENTS.md](AGENTS.md). Most agents read it by themselves.

## Run it yourself

In the project folder:

```
npm start
```

Open http://localhost:4330 and look up any name, such as `Player#NA1`. The matches are made up, so you need no key.

For real matches, get your own free key from the [HenrikDev dashboard](https://api.henrikdev.xyz/dashboard/) and follow
the note in `.dev.vars`, a file that appears the first time you run it. Git ignores that file. Do not put a key anywhere else.

## Where things are

[DESIGN.md](DESIGN.md) covers how the site looks and moves, and [PRODUCT.md](PRODUCT.md) what it is for.

| Where | What |
|---|---|
| `public/app.js` | the page: filters, lists, links |
| `public/select.js` | which fights the filters leave; every number on the map page comes from here |
| `public/hits.js` | the body chart of where shots landed in a fight |
| `public/suggest.js` | the list under the search bar: pinned names and everyone's recent searches |
| `public/recap.js`, `public/progress.js` | the stats |
| `public/board.js`, `camera.js`, `model.js` | the map, zooming and 3D |
| `public/relief.js` | builds the 3D level out of the minimap |
| `src/extract.js` | turns a match into kills, deaths and rounds |
| `src/puller.js`, `src/pull.js` | the queue that looks players up |
| `src/worker.js`, `src/store.js` | the server and its database |

## How it works

Every lookup goes through one queue, because all visitors share one rate limit. Each turn is one request, newest
visitors first. Matches are saved and not fetched again: a search looks at the three newest, and stops as soon as they
connect to what is saved. A daily job refreshes the map and act lists and deletes players
nobody has looked up for 30 days.

If you change a rule in `src/extract.js`, raise `EXTRACT_VERSION`: saved matches are then worked out again from their
compact copies.

The 3D maps are built from the minimap. Outlines, objects and ramps are the map's own; heights are estimates, because no
source gives them. `npm run maps` fetches new maps and works out their named areas.

## Publishing

Only the owner can publish to the live site, with `npm run deploy`. It runs on its own Cloudflare Worker (`kill-map`) and
its own database (`kill-map-db`). It shares nothing with any other project, and must stay that way.

You can put your own version online with your own Cloudflare account and HenrikDev key. The steps are in
[AGENTS.md](AGENTS.md#putting-your-own-version-online).

---

Kill map is not endorsed by Riot Games. Match data comes from HenrikDev, and map images from valorant-api.com.
