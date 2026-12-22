import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, cleanKey, createClient } from '../src/henrik.js';
import { actNames, usableMaps } from '../src/lists.js';
import { isOver, newJob, nextJob, progressOf, step } from '../src/pull.js';
import { parseRiotId, riotKey } from '../src/riot-id.js';

const game = (id) => ({ metadata: { match_id: id } });
const many = (n) => Array.from({ length: n }, (_, i) => `m${i}`);

function tools({ history = [], stored = [], saved = null, fail = {} } = {}) {
  const calls = [];
  const matches = new Set();
  let player = saved;
  const reach = new Map();
  const maybeFail = (name) => { const error = fail[name]?.shift(); if (error) throw error; };
  return {
    calls, matches, reach, history, now: () => 1e12,
    client: {
      account: async () => { calls.push('account'); maybeFail('account'); return { data: { puuid: 'p', name: 'A', tag: 'B', region: 'NA', platforms: ['PC'] } }; },
      matches: async (_, mode, start, size) => { calls.push([start, size]); maybeFail('matches'); return { data: history.slice(start, start + size).map(game) }; },
      storedMatches: async () => { calls.push('stored'); maybeFail('stored'); return { data: stored.map((id) => ({ meta: { id } })) }; },
      match: async (_, id) => { calls.push(id); if (id === 'gone') throw new ApiError('x', 404); return { data: game(id) }; },
    },
    store: {
      findPlayer: async () => player,
      savePlayer: async (p) => { player = p; },
      refresh: async () => {},
      getReach: async (_, mode) => reach.get(mode) ?? null,
      setReach: async (_, mode, value) => { reach.set(mode, value); },
      knownIds: async () => new Set(matches),
      saveMatches: async (list) => { list.forEach((m) => matches.add(m.metadata.match_id)); return list.length; },
      markPulled: async () => { calls.push('pulled'); },
    },
  };
}
async function run(job, t) {
  const pauses = [];
  for (let i = 0; i < 100 && !isOver(job); i += 1) { const pause = await step(job, t); if (pause) pauses.push(pause.wait); }
  return pauses;
}
const ask = (limit) => newJob({ name: 'a', tag: 'b', mode: 'competitive', limit });

test('gets the newest matches ten at a time and stops at the number asked for', async () => {
  const t = tools({ history: many(40) });
  const job = ask(30);
  await run(job, t);
  assert.deepEqual(t.calls, ['account', [0, 10], [10, 10], [20, 10], 'pulled']);
  assert.deepEqual([job.stage, job.added, job.player.region, job.player.platform], ['done', 30, 'na', 'pc']);
});

test('fills a shortfall from older matches and skips missing ones', async () => {
  const t = tools({ history: many(12), stored: [...many(12), 'gone', 'old1', 'old2', 'old3'] });
  const job = ask(30);
  await run(job, t);
  assert.equal(job.added, 15);
  assert.equal(job.stage, 'done');
});

test('a player checked today is not looked up again, known matches are not saved again', async () => {
  const t = tools({ history: many(10), saved: { puuid: 'p', name: 'A', tag: 'B', region: 'na', platform: 'pc', checkedAt: 1e12 - 1000 } });
  many(9).forEach((id) => t.matches.add(id));
  const job = ask(10);
  await run(job, t);
  assert.ok(!t.calls.includes('account'));
  assert.equal(job.added, 1);
});

const pages = (t) => t.calls.filter(Array.isArray);
const again = async (t, limit) => { t.calls.length = 0; const job = ask(limit); await run(job, t); return job; };

test('a second search only looks at the three newest when nothing is new', async () => {
  const t = tools({ history: many(40) });
  await run(ask(30), t);
  assert.deepEqual(t.reach.get('competitive'), { newest: 'm0', oldest: 'm29', depth: 30, complete: false });
  const job = await again(t, 30);
  assert.deepEqual(pages(t), [[0, 3]]);
  assert.deepEqual([job.added, progressOf(job)], [0, { loaded: 30, total: 30 }]);
});

test('new matches are added until they meet the saved ones, with no gap', async () => {
  for (const extra of [1, 2, 3, 5, 14]) {
    const t = tools({ history: many(40) });
    await run(ask(30), t);
    t.history.unshift(...Array.from({ length: extra }, (_, i) => `new${i}`));
    const job = await again(t, 30);
    assert.equal(job.added, extra);
    assert.ok(t.history.slice(0, 30).every((id) => t.matches.has(id)), `${extra} new`);
    assert.equal(t.reach.get('competitive').depth, 30 + extra);
    assert.equal(t.history[29 + extra], t.reach.get('competitive').oldest);
  }
});

test('asking for more carries on where the saved ones end', async () => {
  const t = tools({ history: many(60) });
  await run(ask(30), t);
  const job = await again(t, 50);
  assert.deepEqual(pages(t), [[0, 3], [29, 10], [39, 10], [49, 1]]);
  assert.deepEqual([job.added, t.matches.size], [20, 50]);
});

test('when the saved ones do not line up, every match is checked', async () => {
  const t = tools({ history: many(60) });
  await run(ask(30), t);
  t.reach.get('competitive').oldest = 'elsewhere';
  t.matches.delete('m12');
  await again(t, 50);
  assert.ok(t.history.slice(0, 50).every((id) => t.matches.has(id)));
});

test('a player with fewer matches than asked for is complete at 100%, and stays cheap', async () => {
  const t = tools({ history: many(12), stored: many(14) });
  const first = ask(30);
  await run(first, t);
  assert.deepEqual(progressOf(first), { loaded: 14, total: 14 });
  const job = await again(t, 30);
  assert.deepEqual([t.calls.filter((c) => c !== 'pulled' && c !== 'account'), progressOf(job)], [[[0, 3]], { loaded: 14, total: 14 }]);
});

test('a match that could not be loaded is not called loaded, and is tried again', async () => {
  const t = tools({ history: many(5), stored: [...many(5), 'gone', 'x'] });
  const job = ask(10);
  await run(job, t);
  assert.deepEqual([progressOf(job), t.reach.size], [{ loaded: 6, total: 7 }, 0]);
});

test('progress while loading', () => {
  assert.deepEqual(progressOf({ ...ask(30), stage: 'recent', have: 20 }), { loaded: 20, total: 30 });
  assert.deepEqual(progressOf({ ...ask(30), stage: 'single', have: 25, queue: ['a', 'b'] }), { loaded: 23, total: 25 });
});

test('waits when limited, then carries on from the same place', async () => {
  const t = tools({ history: many(10), fail: { matches: [new ApiError('x', 429, 17), new ApiError('x', 503)] } });
  const job = ask(10);
  assert.deepEqual(await run(job, t), [17, 2]);
  assert.equal(job.added, 10);
});

test('clear failures: unknown player, service down, rejected key', async () => {
  const failing = async (...errors) => { const job = ask(10); await run(job, tools({ fail: { account: errors } })); return job; };
  assert.match((await failing(new ApiError('x', 404))).error, /No Valorant player called a#b/);
  const down = () => new ApiError('Down', 503);
  assert.equal((await failing(down(), down(), down(), down())).error, 'Down');
  assert.equal((await failing(new ApiError('Off', 403))).stage, 'failed');
});

test('visitors take turns, new ones first', () => {
  const job = (steps, asked, stage = 'recent') => ({ steps, asked, stage });
  assert.equal(nextJob(new Map([['a', job(3, 1)], ['b', job(1, 5)], ['c', job(1, 4)], ['d', job(0, 0, 'done')]]))[0], 'c');
  assert.equal(nextJob(new Map([['d', job(0, 0, 'failed')]])), null);
});

test('one request reports the budget and turns errors into plain words', async () => {
  let budget;
  const client = createClient({ key: 'k', onBudget: (b) => { budget = b; }, fetchImpl: async () => new Response('{}', { status: 429, headers: { 'retry-after': '9', 'x-ratelimit-limit': '30', 'x-ratelimit-remaining': '0' } }) });
  await assert.rejects(client.match({ region: 'na' }, 'x'), (e) => e.status === 429 && e.wait === 9);
  assert.deepEqual(budget, { remaining: 0, limit: 30, wait: 9 });
});

test('key as a bare value, a named line or a whole file', () => {
  for (const text of ['HDEV-1-2', 'HDEV-1-2\r\n', '\uFEFFHDEV-1-2', '# note\nHENRIK_API_KEY=HDEV-1-2\n', 'HENRIK_API_KEY="HDEV-1-2"']) assert.equal(cleanKey(text), 'HDEV-1-2');
});

test('Riot IDs', () => {
  assert.deepEqual(parseRiotId('  Some Long Name # app '), { name: 'Some Long Name', tag: 'app' });
  for (const text of ['NoTag', 'NoTag#', '#tag', '', null, 'a#b#c']) assert.equal(parseRiotId(text), null);
  assert.equal(riotKey({ name: 'ÀB', tag: 'Na1' }), 'àb#na1');
});

test('lists', () => {
  const act = (uuid, title) => ({ uuid, title, type: 'EAresSeasonType::Act' });
  assert.deepEqual(actNames([act('a', 'V26 // ACT VI'), act('b', 'EPISODE 9 // ACT III'), { uuid: 'c', title: null }]), { a: 'V26 Act 6', b: 'Episode 9 Act 3' });
  const map = { uuid: 'a', displayName: 'A', displayIcon: 'x', xMultiplier: 1, yMultiplier: 1 };
  assert.equal(usableMaps([map, { ...map, xMultiplier: 0 }, { ...map, displayIcon: null }]).length, 1);
});
