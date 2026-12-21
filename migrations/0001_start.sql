CREATE TABLE players (
  puuid TEXT PRIMARY KEY,
  riot_key TEXT NOT NULL,
  name TEXT NOT NULL,
  tag TEXT NOT NULL,
  region TEXT NOT NULL,
  platform TEXT NOT NULL,
  checked_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL,
  pulled_at INTEGER
);
CREATE INDEX players_by_riot_key ON players (riot_key);
CREATE INDEX players_by_seen ON players (seen_at);

CREATE TABLE matches (
  puuid TEXT NOT NULL,
  id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (puuid, id)
) WITHOUT ROWID;
CREATE INDEX matches_by_time ON matches (puuid, started_at DESC);

-- The latest map and act lists, refreshed daily.
CREATE TABLE lists (name TEXT PRIMARY KEY, value TEXT NOT NULL);
