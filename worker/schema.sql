CREATE TABLE IF NOT EXISTS scores (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  TEXT    NOT NULL,
  username    TEXT    NOT NULL,
  word        TEXT    NOT NULL,
  tries       INTEGER NOT NULL DEFAULT 0,
  date        TEXT    NOT NULL,
  solved_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE(session_id, date)
);
CREATE INDEX IF NOT EXISTS idx_scores_date ON scores(date);
-- Compteurs anonymes par jour (aucune donnée de joueur)
CREATE TABLE IF NOT EXISTS stats (
  date  TEXT    NOT NULL,
  event TEXT    NOT NULL,
  n     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, event)
);
CREATE INDEX IF NOT EXISTS idx_scores_date_try ON scores(date, tries);
