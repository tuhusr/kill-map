import { fetchLists } from './lists.js';
import { parseRiotId } from './riot-id.js';
import { createStore } from './store.js';

export { Puller } from './puller.js';

const LIMITS = new Set([10, 30, 50, 100]);
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

class Refused extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const json = (value, status = 200, cache = 'no-store') =>
  new Response(typeof value === 'string' ? value : JSON.stringify(value), { status, headers: { ...HEADERS, 'Content-Type': 'application/json', 'Cache-Control': cache } });

function readRequest(source) {
  const id = parseRiotId(source.riotId);
  if (!id) throw new Refused('Type a full Riot ID, like Player#NA1.');
  const mode = String(source.mode ?? '');
  if (!/^[a-z0-9]{0,30}$/.test(mode)) throw new Refused('That mode is not available.');
  const limit = Number(source.limit);
  if (!LIMITS.has(limit)) throw new Refused('Pick 10, 30, 50 or 100 matches.');
  return { ...id, mode, limit };
}

async function allow(limiter, request) {
  const { success } = await limiter.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'local' });
  if (!success) throw new Refused('That is a lot of lookups in a short time. Wait a minute, then try again.', 429);
}

const puller = (env) => env.PULLER.get(env.PULLER.idFromName('main'));

const routes = {
  async 'GET /api/maps'(request, env) {
    const saved = await createStore(env.DB).getList('valorant').catch(() => null);
    if (saved) return json(saved, 200, 'public, max-age=3600');
    return env.ASSETS.fetch(new URL('/maps/lists.json', request.url));
  },

  async 'GET /api/recent'(request, env) {
    await allow(env.READ_LIMIT, request);
    return json({ players: await createStore(env.DB).listSearched(100) });
  },

  async 'GET /api/player'(request, env, ctx) {
    await allow(env.READ_LIMIT, request);
    const query = Object.fromEntries(new URL(request.url).searchParams);
    const wanted = readRequest(query);
    const store = createStore(env.DB);
    const [player, job] = await Promise.all([store.findPlayer(wanted), puller(env).status(wanted)]);
    if (!player) return json({ player: null, job });
    ctx.waitUntil(store.markSeen(player));
    const [stamp, reach] = await Promise.all([store.stamp(player.puuid), store.getReach(player.puuid, wanted.mode)]);
    const { name, tag, region, pulledAt } = player;
    const head = JSON.stringify({ player: { name, tag, region, pulledAt }, job, stamp, reach: reach && { depth: reach.depth, complete: reach.complete } });
    // The page says what it already has, so nothing is sent twice.
    if (query.have === stamp) return json(head);
    return json(`${head.slice(0, -1)},"matches":[${(await store.listMatches(player.puuid)).join(',')}]}`);
  },

  async 'POST /api/pull'(request, env, ctx) {
    if (request.headers.get('Origin') !== new URL(request.url).origin) throw new Refused('Not allowed.', 403);
    await allow(env.PULL_LIMIT, request);
    const body = await request.text();
    if (body.length > 2000) throw new Refused('Too much data.', 413);
    let source;
    try { source = JSON.parse(body); } catch { throw new Refused('That request was not readable.'); }
    const wanted = readRequest(source ?? {});
    if (!env.HENRIK_API_KEY) throw new Refused('Lookups are not switched on yet. Check back soon.', 503);
    const job = await puller(env).start(wanted);
    if (job.full) throw new Refused('Many people are looking up players right now. Try again in a few minutes.', 503);
    // A player who is new here is dated when their name is found.
    ctx.waitUntil(createStore(env.DB).markSearched(wanted));
    return json({ job });
  },
};

async function mapImage(request, env, ctx) {
  // Maps added to the game after the last publish are not among the site's own files.
  const id = new URL(request.url).pathname.slice(6, -4);
  const list = JSON.parse(await createStore(env.DB).getList('valorant') ?? '{"maps":[]}');
  if (!list.maps.some((m) => m.id === id)) return null;
  const source = await fetch(`https://media.valorant-api.com/maps/${id}/displayicon.png`, { cf: { cacheTtl: 604800, cacheEverything: true } });
  if (!source.ok) return null;
  return new Response(source.body, { headers: { ...HEADERS, 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' } });
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    try {
      const route = routes[`${request.method} ${pathname}`];
      if (route) return await route(request, env, ctx);
      if (request.method === 'GET' && /^\/maps\/[0-9a-f-]{36}\.png$/.test(pathname)) {
        const image = await mapImage(request, env, ctx);
        if (image) return image;
      }
      if (request.method === 'GET' && pathname.startsWith('/p/')) return await env.ASSETS.fetch(new URL('/', request.url));
      return json({ error: 'Not found.' }, 404);
    } catch (error) {
      if (!(error instanceof Refused)) console.error(error);
      return json({ error: error instanceof Refused ? error.message : 'Something went wrong. Try again in a moment.' }, error.status ?? 500);
    }
  },

  async scheduled(event, env) {
    const store = createStore(env.DB);
    const results = await Promise.allSettled([
      fetchLists().then((lists) => store.setList('valorant', JSON.stringify(lists))),
      store.forgetUnseen(),
    ]);
    for (const result of results) if (result.status === 'rejected') console.error(result.reason);
  },
};
