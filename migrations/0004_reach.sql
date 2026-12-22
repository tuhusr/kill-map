-- How far back a player's newest matches are saved without a gap, for each mode.
CREATE TABLE reach (
  puuid TEXT NOT NULL,
  mode TEXT NOT NULL,
  newest TEXT NOT NULL,
  oldest TEXT NOT NULL,
  depth INTEGER NOT NULL,
  -- 1 when the match service has nothing older.
  complete INTEGER NOT NULL,
  version INTEGER NOT NULL,
  PRIMARY KEY (puuid, mode)
) WITHOUT ROWID;
