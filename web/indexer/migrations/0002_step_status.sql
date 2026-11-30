-- The outcome of the last cron step (plan M5.28), so that a failing step shows in the database and
-- in the API's head answer, not only in the Worker's logs.
CREATE TABLE step_status (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  -- When the step ran, in Unix seconds.
  ran_at INTEGER NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('ok', 'error')),
  -- The step's summary as JSON when it succeeded, its error message when it failed.
  detail TEXT NOT NULL
);
