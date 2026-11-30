-- The season index (plan M5.28): the Season and Challenge events of every generation of the
-- network's deployment record, the input of each transaction that committed a run, and the cursor,
-- the last block indexed. A cache of the chain, never its referee (docs/INDEXER.md).

-- One row: the last block whose logs are all stored, with its hash, to detect a reorg below it.
CREATE TABLE cursor (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  block_number INTEGER NOT NULL,
  block_hash TEXT NOT NULL,
  block_timestamp INTEGER NOT NULL,
  -- When the cron step that stored it ran, in Unix seconds.
  indexed_at INTEGER NOT NULL
);

-- One row per log, keyed as the chain keys it, so that storing a log twice changes nothing.
CREATE TABLE events (
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  block_number INTEGER NOT NULL,
  block_hash TEXT NOT NULL,
  address TEXT NOT NULL,
  name TEXT NOT NULL,
  run_id INTEGER,
  season INTEGER,
  player TEXT,
  -- The decoded arguments, as JSON: uints as decimal strings.
  args TEXT NOT NULL,
  PRIMARY KEY (tx_hash, log_index)
);

CREATE INDEX events_by_run ON events (address, run_id);
CREATE INDEX events_by_season ON events (address, season, name);
CREATE INDEX events_by_player ON events (address, player, name);
CREATE INDEX events_by_block ON events (block_number);

-- The transaction of each RunCommitted log: its input carries the run's six journals (README
-- §7.2, P5), which web/src/chain/calldata.ts decodes and checks against the onchain commitment.
CREATE TABLE commit_transactions (
  tx_hash TEXT PRIMARY KEY,
  block_number INTEGER NOT NULL,
  to_address TEXT,
  input TEXT NOT NULL
);

CREATE INDEX commit_transactions_by_block ON commit_transactions (block_number);
