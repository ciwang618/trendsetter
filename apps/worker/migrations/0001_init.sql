-- Curves, 64 per row by slot: little-endian Uint32 views, 0xFFFFFFFF = missing. meta: JSON array of 64 SlotMeta.
CREATE TABLE curve_buckets (
  bucket INTEGER PRIMARY KEY,
  views  BLOB NOT NULL,
  meta   TEXT NOT NULL
);

-- Aliases by fnv1a32(normalized key) % 4096: JSON { key: slot }.
CREATE TABLE alias_buckets (
  bucket INTEGER PRIMARY KEY,
  map    TEXT NOT NULL
);

-- One row per day, plus date 'demo'. lookalikes: JSON [{ slot, score }] x 5.
CREATE TABLE puzzles (
  date        TEXT PRIMARY KEY,
  answer_slot INTEGER NOT NULL UNIQUE,
  category    TEXT NOT NULL,
  difficulty  INTEGER,
  pattern_day TEXT,
  letter_hint TEXT NOT NULL,
  lookalikes  TEXT NOT NULL
) WITHOUT ROWID;

-- One finished same-day game per device. misses: JSON titles.
CREATE TABLE results (
  date       TEXT NOT NULL,
  session_id TEXT NOT NULL,
  solved_in  INTEGER CHECK (solved_in BETWEEN 1 AND 6),
  best_score INTEGER NOT NULL CHECK (best_score BETWEEN 0 AND 100),
  misses     TEXT NOT NULL,
  PRIMARY KEY (date, session_id)
) WITHOUT ROWID;
