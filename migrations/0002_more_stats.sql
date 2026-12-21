-- Which rules a match was worked out by.
ALTER TABLE matches ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

-- A compact copy of each match, for stats added later.
CREATE TABLE copies (
  puuid TEXT NOT NULL,
  id TEXT NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (puuid, id)
) WITHOUT ROWID;
