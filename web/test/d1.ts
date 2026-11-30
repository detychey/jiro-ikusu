// A stand-in for D1's binding on node:sqlite, for the season index's tests (plan M5.28): the
// subset web/indexer/store.ts types, with the migrations of web/indexer/migrations/ applied. As on
// D1, bind returns a new statement and a batch runs as one transaction.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Database, SqlValue, Statement } from "../indexer/store";

const MIGRATIONS = join(import.meta.dirname, "..", "indexer", "migrations");

function statement(sqlite: DatabaseSync, sql: string, values: SqlValue[] = []): Statement & { execute(): unknown[] } {
  const execute = (): unknown[] => sqlite.prepare(sql).all(...values).map((row) => ({ ...row }));
  return {
    execute,
    bind: (...more: SqlValue[]) => statement(sqlite, sql, [...values, ...more]),
    first: async <T>() => (execute()[0] ?? null) as T | null,
    all: async <T>() => ({ results: execute() as T[] }),
    run: async () => execute(),
  };
}

export function memoryDatabase(): Database & { sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync(MIGRATIONS).sort()) sqlite.exec(readFileSync(join(MIGRATIONS, name), "utf8"));
  return {
    sqlite,
    prepare: (sql: string) => statement(sqlite, sql),
    batch: async (statements: Statement[]) => {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((each) => (each as ReturnType<typeof statement>).execute());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
