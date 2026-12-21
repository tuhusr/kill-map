import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, cleanKey, createClient } from '../src/henrik.js';
import { actNames, usableMaps } from '../src/lists.js';
import { isOver, newJob, nextJob, step } from '../src/pull.js';
import { parseRiotId, riotKey } from '../src/riot-id.js';

const game = (id) => ({ metadata: { match_id: id } });
const many = (n) => Array.from({ length: n }, (_, i) => `m${i}`);

function tools({ history = [], stored = [], saved = null, fail = {} } = {}) {
  const calls = [];
  const matches = new Set();
  let player = saved;
  const maybeFail = (name) => { const error = fail[name]?.shift(); if (error) throw error; };
  return {
    calls, matches, now: () => 1e12,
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
