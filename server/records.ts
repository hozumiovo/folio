import type { DatabaseSync } from 'node:sqlite';

export function records(db: DatabaseSync) {
  const entry = db.prepare('SELECT value FROM records WHERE kind = ? AND id = ?');
  const entries = db.prepare('SELECT value FROM records WHERE kind = ? ORDER BY rowid DESC');
  const upsert = db.prepare('INSERT INTO records VALUES (?, ?, ?) ON CONFLICT(kind, id) DO UPDATE SET value = excluded.value');
  const remove = db.prepare('DELETE FROM records WHERE kind = ? AND id = ?');
  return {
    get<T>(kind: string, id: string): T | undefined {
      const row = entry.get(kind, id);
      return row ? JSON.parse(String(row.value)) as T : undefined;
    },
    list<T>(kind: string): T[] {
      return entries.all(kind).map(row => JSON.parse(String(row.value)) as T);
    },
    put(kind: string, id: string, value: unknown) {
      upsert.run(kind, id, JSON.stringify(value));
    },
    delete(kind: string, id: string) { remove.run(kind, id); },
    transaction<T>(work: () => T): T {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = work();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

export type Store = ReturnType<typeof records>;
