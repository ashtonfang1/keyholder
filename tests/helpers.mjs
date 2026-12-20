// Small D1-shaped adapter over Node's built-in SQLite for unit tests and the eval runner.

import { DatabaseSync } from 'node:sqlite';

export function createTestDb() {
  const raw = new DatabaseSync(':memory:');
  return {
    raw,
    prepare(sql) {
      const statement = raw.prepare(sql);
      const wrap = (params) => ({
        async all() {
          return { results: statement.all(...params) };
        },
        async first() {
          return statement.get(...params) ?? null;
        },
        async run() {
          const result = statement.run(...params);
          return {
            success: true,
            meta: { changes: Number(result.changes ?? 0), last_row_id: Number(result.lastInsertRowid ?? 0) }
          };
        }
      });
      return {
        ...wrap([]),
        bind(...params) {
          return wrap(params);
        }
      };
    }
  };
}
