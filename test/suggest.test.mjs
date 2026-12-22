import test from 'node:test';
import assert from 'node:assert/strict';
import { matching, PINNED } from '../public/suggest.js';
import { parseRiotId } from '../src/riot-id.js';

test('recent searches follow what is typed, newest first, without the pinned names', () => {
  const recent = ['Beta#NA1', PINNED[0].toUpperCase(), 'Alpha#EU1', 'alphabet#NA1'];
  assert.deepEqual(matching('', recent), ['Beta#NA1', 'Alpha#EU1', 'alphabet#NA1']);
  assert.deepEqual(matching(' ALPHA', recent), ['Alpha#EU1', 'alphabet#NA1']);
  assert.deepEqual(matching('beta # na', recent), ['Beta#NA1']);
  assert.deepEqual(matching('zzz', recent), []);
  assert.equal(matching('', Array.from({ length: 30 }, (_, i) => `P${i}#1`)).length, 8);
});

test('every pinned name is a full Riot ID', () => {
  for (const id of PINNED) assert.ok(parseRiotId(id), id);
});
