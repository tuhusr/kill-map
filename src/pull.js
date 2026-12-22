// One lookup, done one request at a time so that everyone's lookups can take turns.
const PAGE = 10;
// Enough to see whether anything is new when the rest is already saved.
const PEEK = 3;
const RECHECK = 24 * 3600 * 1000;

export function newJob({ name, tag, mode, limit }) {
  return {
    name, tag, mode, limit, stage: 'account', player: null, inRange: [], start: 0, queue: [], added: 0, steps: 0, tries: 0, error: null,
    // have: how many of the newest matches are accounted for. reach: what an earlier lookup left saved.
    have: 0, missing: 0, complete: false, reach: null, join: null, oldest: null,
  };
}

export const isOver = (job) => job.stage === 'done' || job.stage === 'failed';

// How many of the matches asked for are saved, out of how many there are.
export function progressOf(job) {
  const settled = job.stage === 'single' || job.stage === 'done';
  const total = settled ? Math.min(job.limit, job.have) : job.limit;
  return { loaded: Math.max(0, Math.min(total, job.have) - job.queue.length - job.missing), total };
}

const pageSize = (job) => (job.reach && !job.inRange.length ? Math.min(PEEK, job.limit) : Math.min(PAGE, job.limit - job.have + (job.join ? 1 : 0)));

async function finish(job, { store }) {
  await store.markPulled(job.player.puuid);
  // With a match missing, the next lookup should try again.
  if (job.missing || !job.inRange.length) return;
  await store.setReach(job.player.puuid, job.mode, { newest: job.inRange[0], oldest: job.oldest, depth: job.have, complete: job.complete });
}

// The most a step can use of the rate limit: the request itself and the Riot requests behind it.
export function costOf(job) {
  if (job.stage === 'account') return 3;
  if (job.stage === 'recent') return pageSize(job) + 2;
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
  job.reach = await store.getReach(job.player.puuid, job.mode);
  job.stage = 'recent';
}

// The newest matches, until the number asked for is saved. What is already saved without a gap is stepped over.
async function recent(job, { client, store }) {
  const list = ((await client.matches(job.player, job.mode, job.start, pageSize(job))).data ?? []).filter((m) => m?.metadata?.match_id);
  let next = list;
  if (job.join) {
    // The page has to carry on exactly where the saved stretch ends. If not, everything is checked one by one.
    const at = list.findIndex((m) => m.metadata.match_id === job.join);
    job.join = null;
    if (at < 0) {
      job.have = job.start = job.inRange.length;
      job.oldest = job.inRange.at(-1);
      return;
    }
    next = list.slice(at + 1);
  }
  const fresh = next.filter((m) => !job.inRange.includes(m.metadata.match_id));
  const known = await store.knownIds(job.player.puuid);
  job.added += await store.saveMatches(fresh.filter((m) => !known.has(m.metadata.match_id)), job.player.puuid);
  job.inRange.push(...fresh.map((m) => m.metadata.match_id));
  job.start += list.length;
  job.have += fresh.length;
  job.oldest = fresh.at(-1)?.metadata.match_id ?? job.oldest;

  const { reach } = job;
  const at = reach ? job.inRange.indexOf(reach.newest) : -1;
  let stepped = false;
  if (at >= 0) {
    job.reach = null;
    job.complete = reach.complete;
    if (at + reach.depth > job.have) {
      job.have = at + reach.depth;
      job.start = job.have - 1;
      job.join = job.oldest = reach.oldest;
      stepped = true;
    }
  }
  if (job.have >= job.limit || job.complete) job.stage = 'done';
  else if (!fresh.length && !stepped) job.stage = 'older';
}

async function older(job, { client, store }) {
  const stored = (await client.storedMatches(job.player, job.mode)).data ?? [];
  const known = await store.knownIds(job.player.puuid);
  const ids = stored.map((m) => m.meta?.id).filter((id) => id && !job.inRange.includes(id)).slice(0, job.limit - job.inRange.length);
  job.queue = ids.filter((id) => !known.has(id));
  job.have = Math.max(job.have, job.inRange.length + ids.length);
  job.oldest = ids.at(-1) ?? job.oldest;
  job.complete = job.have < job.limit;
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
    if (job.stage === 'done') await finish(job, tools);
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
      job.missing += 1;
      job.tries = 0;
      if (!job.queue.length) { job.stage = 'done'; await finish(job, tools); }
      return null;
    }
    if (stage === 'older' && gone) { job.stage = 'done'; job.complete = true; await finish(job, tools); return null; }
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
