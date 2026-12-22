-- When anyone last searched for a player, for the list under the search bar.
ALTER TABLE players ADD COLUMN searched_at INTEGER NOT NULL DEFAULT 0;
UPDATE players SET searched_at = COALESCE(pulled_at, checked_at);
CREATE INDEX players_by_searched ON players (searched_at DESC);
