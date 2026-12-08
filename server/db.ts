import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function workspaceDirectory() {
  if (process.env.PAPER_DATA_DIR) return process.env.PAPER_DATA_DIR;
  if (process.platform === 'win32') {
    return join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'PaperWorkbench');
  }
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'PaperWorkbench');
  return join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'), 'paper-workbench');
}

export function openWorkspace(directory = workspaceDirectory()) {
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(join(directory, 'workspace.sqlite'));
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
  const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
  if (version === 0) {
    db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE records (
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        value TEXT NOT NULL CHECK (json_valid(value)),
        PRIMARY KEY (kind, id)
      ) STRICT;
      CREATE TABLE paper_files (
        paper_id TEXT PRIMARY KEY,
        content BLOB NOT NULL,
        pages INTEGER NOT NULL CHECK (pages > 0)
      ) STRICT;
      PRAGMA user_version = 1;
      COMMIT;
    `);
  } else if (version !== 1) {
    db.close();
    throw new Error(`工作区版本 ${version} 高于当前应用支持的版本`);
  }
  return db;
}
