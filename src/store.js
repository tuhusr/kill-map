import { gunzipSync, gzipSync } from 'node:zlib';
import { EXTRACT_VERSION, extractMatch, hasHits } from './extract.js';
import { packMatch, unpackMatch } from './pack.js';
import { riotKey } from './riot-id.js';

const DAY = 24 * 3600 * 1000;
const KEEP = 30 * DAY;
const MOST = 400;

const player = (row) => row && {
  puuid: row.puuid, name: row.name, tag: row.tag, region: row.region, platform: row.platform,
  checkedAt: row.checked_at, seenAt: row.seen_at, pulledAt: row.pulled_at,
};

export function createStore(db, now = Date.now) {
  return {
    async findPlayer(id) {
      return player(await db.prepare('SELECT * FROM players WHERE riot_key = ? ORDER BY checked_at DESC LIMIT 1').bind(riotKey(id)).first());
    },
    async savePlayer(p) {
      await db.prepare(`INSERT INTO players (puuid, riot_key, name, tag, region, platform, checked_at, seen_at, searched_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, ?7)
        ON CONFLICT (puuid) DO UPDATE SET riot_key = ?2, name = ?3, tag = ?4, region = ?5, platform = ?6, checked_at = ?7, seen_at = ?7, searched_at = ?7`)
        .bind(p.puuid, riotKey(p), p.name, p.tag, p.region, p.platform, now()).run();
    },
    async markSeen(p) {
      if (now() - p.seenAt > DAY) await db.prepare('UPDATE players SET seen_at = ? WHERE puuid = ?').bind(now(), p.puuid).run();
    },
    async markSearched(id) {
      await db.prepare('UPDATE players SET searched_at = ? WHERE riot_key = ?').bind(now(), riotKey(id)).run();
    },
    // The players anyone searched for last, newest first.
    async listSearched(most) {
      const { results } = await db.prepare('SELECT name, tag FROM players GROUP BY riot_key ORDER BY MAX(searched_at) DESC LIMIT ?').bind(most).all();
      return results.map((r) => `${r.name}#${r.tag}`);
    },
    async markPulled(puuid) {
      await db.prepare('UPDATE players SET pulled_at = ? WHERE puuid = ?').bind(now(), puuid).run();
    },
    // Matches worked out by older rules do not count, so they are fetched again.
    async knownIds(puuid) {
      const { results } = await db.prepare('SELECT id FROM matches WHERE puuid = ? AND version = ?').bind(puuid, EXTRACT_VERSION).all();
      return new Set(results.map((r) => r.id));
    },
    // Returns how many of the matches could be used.
    async saveMatches(list, puuid) {
      const insert = db.prepare('INSERT OR REPLACE INTO matches (puuid, id, started_at, data, version) VALUES (?, ?, ?, ?, ?)');
      const keep = db.prepare('INSERT OR REPLACE INTO copies (puuid, id, data) VALUES (?, ?, ?)');
      const rows = [];
      for (const match of list) {
        const found = extractMatch(match, puuid);
        if (!found) continue;
        rows.push(
          insert.bind(puuid, found.info.id, found.info.startedAt, JSON.stringify(found), EXTRACT_VERSION),
          keep.bind(puuid, found.info.id, gzipSync(JSON.stringify(packMatch(match, puuid)))));
      }
      if (rows.length) await db.batch(rows);
      return rows.length / 2;
    },
    // After a change of rules, works saved matches out again from their copies. A copy without shot data gets the
    // version with a minus: it shows the new numbers, but the match is still fetched again when it comes by.
    async refresh(puuid) {
      const { results } = await db.prepare(`SELECT c.id, c.data FROM copies c JOIN matches m ON m.puuid = c.puuid AND m.id = c.id
        WHERE m.puuid = ? AND ABS(m.version) <> ? ORDER BY m.started_at DESC LIMIT 100`).bind(puuid, EXTRACT_VERSION).all();
      const update = db.prepare('UPDATE matches SET data = ?, version = ? WHERE puuid = ? AND id = ?');
      const rows = results.map(({ id, data }) => {
        const packed = JSON.parse(gunzipSync(new Uint8Array(data)).toString());
        const match = unpackMatch(packed);
        return update.bind(JSON.stringify(extractMatch(match, String(packed.me))), hasHits(match) ? EXTRACT_VERSION : -EXTRACT_VERSION, puuid, id);
      });
      if (rows.length) await db.batch(rows);
    },
    async listMatches(puuid) {
      const { results } = await db.prepare('SELECT data FROM matches WHERE puuid = ? ORDER BY started_at DESC LIMIT ?').bind(puuid, MOST).all();
      return results.map((r) => r.data);
    },
    // Changes whenever a match is added or worked out again.
    async stamp(puuid) {
      const { n, v } = await db.prepare('SELECT COUNT(*) AS n, TOTAL(version) AS v FROM matches WHERE puuid = ?').bind(puuid).first();
      return `${n}.${v}`;
    },
    async getReach(puuid, mode) {
      const row = await db.prepare('SELECT * FROM reach WHERE puuid = ? AND mode = ? AND version = ?').bind(puuid, mode, EXTRACT_VERSION).first();
      return row && { newest: row.newest, oldest: row.oldest, depth: row.depth, complete: Boolean(row.complete) };
    },
    async setReach(puuid, mode, { newest, oldest, depth, complete }) {
      await db.prepare('INSERT OR REPLACE INTO reach (puuid, mode, newest, oldest, depth, complete, version) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(puuid, mode, newest, oldest, depth, complete ? 1 : 0, EXTRACT_VERSION).run();
    },
    async getList(name) {
      return (await db.prepare('SELECT value FROM lists WHERE name = ?').bind(name).first())?.value ?? null;
    },
    async setList(name, value) {
      await db.prepare('INSERT OR REPLACE INTO lists VALUES (?, ?)').bind(name, value).run();
    },
    async forgetUnseen() {
      const old = now() - KEEP;
      await db.batch([
        db.prepare('DELETE FROM copies WHERE puuid IN (SELECT puuid FROM players WHERE seen_at < ?)').bind(old),
        db.prepare('DELETE FROM matches WHERE puuid IN (SELECT puuid FROM players WHERE seen_at < ?)').bind(old),
        db.prepare('DELETE FROM reach WHERE puuid IN (SELECT puuid FROM players WHERE seen_at < ?)').bind(old),
        db.prepare('DELETE FROM players WHERE seen_at < ?').bind(old),
      ]);
    },
  };
}
