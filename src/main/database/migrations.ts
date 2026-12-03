import type { DatabaseSync } from 'node:sqlite'

export function migrate(database: DatabaseSync) {
  database.exec('BEGIN IMMEDIATE')
  try {
    database.exec('CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
    if (!database.prepare('SELECT version FROM schema_migrations WHERE version = 1').get()) {
      database.exec('CREATE TABLE app_settings(key TEXT PRIMARY KEY, value_json TEXT NOT NULL)')
      database.exec("INSERT INTO schema_migrations VALUES (1, datetime('now'))")
    }
    if (!database.prepare('SELECT version FROM schema_migrations WHERE version = 2').get()) {
      database.exec(`CREATE TABLE projects (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, root_path TEXT NOT NULL COLLATE NOCASE UNIQUE,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, archived_at TEXT
      )`)
      database.exec("INSERT INTO schema_migrations VALUES (2, datetime('now'))")
    }
    if (!database.prepare('SELECT version FROM schema_migrations WHERE version = 3').get()) {
      database.exec(`CREATE TABLE sessions (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), bob_task_id TEXT,
        title TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE runs (
        id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), mode TEXT NOT NULL,
        status TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT, prompt TEXT NOT NULL,
        message TEXT NOT NULL DEFAULT '', step TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX runs_started ON runs(started_at);
      INSERT INTO schema_migrations VALUES (3, datetime('now'))`)
    }
    if (!database.prepare('SELECT version FROM schema_migrations WHERE version = 4').get()) {
      database.exec(`CREATE TABLE run_events (
        id INTEGER PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), seq INTEGER NOT NULL,
        type TEXT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(run_id, seq)
      );
      INSERT INTO schema_migrations VALUES (4, datetime('now'))`)
    }
    if (!database.prepare('SELECT version FROM schema_migrations WHERE version = 5').get()) {
      database.exec(`CREATE TABLE user_templates (
        id TEXT PRIMARY KEY, schema_version INTEGER NOT NULL, json TEXT NOT NULL, enabled INTEGER NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE builtin_template_settings (id TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
      INSERT INTO schema_migrations VALUES (5, datetime('now'))`)
    }
    if (!database.prepare('SELECT version FROM schema_migrations WHERE version = 6').get()) {
      database.exec(`CREATE TABLE artifacts (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), run_id TEXT NOT NULL REFERENCES runs(id),
        absolute_path TEXT NOT NULL, mime TEXT NOT NULL, size_bytes INTEGER NOT NULL, created_at TEXT NOT NULL,
        modified_at TEXT NOT NULL, stamp TEXT NOT NULL
      );
      CREATE INDEX artifacts_run ON artifacts(run_id);
      ALTER TABLE runs ADD COLUMN template_id TEXT;
      INSERT INTO schema_migrations VALUES (6, datetime('now'))`)
    }
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}
