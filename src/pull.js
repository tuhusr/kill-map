// One lookup, done one request at a time so that everyone's lookups can take turns.
const PAGE = 10;
const RECHECK = 24 * 3600 * 1000;

export function newJob({ name, tag, mode, limit }) {
  return { name, tag, mode, limit, stage: 'account', player: null, inRange: [], start: 0, queue: [], added: 0, steps: 0, tries: 0, error: null };
}

export const isOver = (job) => job.stage === 'done' || job.stage === 'failed';

// The most a step can use of the rate limit: the request itself and the Riot requests behind it.
export function costOf(job) {
  if (job.stage === 'account') return 3;
  if (job.stage === 'recent') return Math.min(PAGE, job.limit - job.inRange.length) + 2;
  if (job.stage === 'older') return 12;
  return 2;
}

async function account(job, { client, store, now }) {
  const saved = await store.findPlayer(job);
  if (saved && now() - saved.checkedAt < RECHECK) {
    job.player = saved;
  } else {
    const found = (await client.account(job.name, job.tag)).data;
    if (!found?.puuid || !found.region) throw new Error('This player was found, but without any details. Try again later.');
    const platforms = (found.platforms ?? []).map((p) => p.toLowerCase());
    job.player = {
      puuid: found.puuid, name: found.name || job.name, tag: found.tag || job.tag, region: found.region.toLowerCase(),
      platform: platforms.length && !platforms.includes('pc') ? 'console' : 'pc',
    };
    await store.savePlayer(job.player);
  }
  await store.refresh(job.player.puuid);
  job.stage = 'recent';
}

async function recent(job, { client, store }) {
  const size = Math.min(PAGE, job.limit - job.inRange.length);
  const list = ((await client.matches(job.player, job.mode, job.start, size)).data ?? []).filter((m) => m?.metadata?.match_id);
  const fresh = list.filter((m) => !job.inRange.includes(m.metadata.match_id));
  const known = await store.knownIds(job.player.puuid);
  job.added += await store.saveMatches(fresh.filter((m) => !known.has(m.metadata.match_id)), job.player.puuid);
  job.inRange.push(...fresh.map((m) => m.metadata.match_id));
  job.start += list.length;
  if (job.inRange.length >= job.limit) job.stage = 'done';
  else if (!fresh.length) job.stage = 'older';
}

async function older(job, { client, store }) {
  const stored = (await client.storedMatches(job.player, job.mode)).data ?? [];
  const known = await store.knownIds(job.player.puuid);
  const ids = stored.map((m) => m.meta?.id).filter((id) => id && !job.inRange.includes(id)).slice(0, job.limit - job.inRange.length);
  job.queue = ids.filter((id) => !known.has(id));
  job.stage = job.queue.length ? 'single' : 'done';
}

async function single(job, { client, store }) {
  const match = (await client.match(job.player, job.queue[0])).data;
  if (match) job.added += await store.saveMatches([match], job.player.puuid);
  job.queue.shift();
  if (!job.queue.length) job.stage = 'done';
}

const STAGES = { account, recent, older, single };

// Returns { wait } in seconds when the whole queue must pause, otherwise nothing.
export async function step(job, tools) {
  const { stage } = job;
  try {
    await STAGES[stage](job, tools);
    job.tries = 0;
    job.steps += 1;
    if (job.stage === 'done') await tools.store.markPulled(job.player.puuid);
    return null;
  } catch (error) {
    if (error.status === 429) return { wait: error.wait };
    const gone = error.status === 404 || error.status === 400;
    if (error.status >= 500 && job.tries < 3) {
      job.tries += 1;
      return { wait: 2 ** job.tries };
    }
    // One missing match, or no list of older ones, must not lose the rest.
    if (stage === 'single' && (gone || error.status >= 500)) {
      job.queue.shift();
      job.tries = 0;
      if (!job.queue.length) { job.stage = 'done'; await tools.store.markPulled(job.player.puuid); }
      return null;
    }
    if (stage === 'older' && gone) { job.stage = 'done'; await tools.store.markPulled(job.player.puuid); return null; }
    job.stage = 'failed';
    job.error = stage === 'account' && gone
      ? `No Valorant player called ${job.name}#${job.tag} was found. Check the spelling and the tag.`
      : error.status ? error.message : 'Something went wrong with this lookup. Try again.';
    if (!error.status) console.error(error);
    return null;
  }
}

// Whoever has had the fewest turns goes next, so new visitors see their first matches quickly.
export function nextJob(jobs) {
  return [...jobs].filter(([, job]) => !isOver(job)).sort(([, a], [, b]) => a.steps - b.steps || a.asked - b.asked)[0] ?? null;
}
