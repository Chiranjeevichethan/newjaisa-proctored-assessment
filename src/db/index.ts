
import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { initializeDatabase } from './schema';

const globalForDb = globalThis as unknown as {
  sqlite: Database.Database | undefined;
};

function createDatabase(): Database.Database {
  const dbDirectory = path.join(process.cwd(), 'data');

  if (!fs.existsSync(dbDirectory)) {
    fs.mkdirSync(dbDirectory, { recursive: true });
  }

  const dbPath = path.join(dbDirectory, 'assessment.db');
  const database = new Database(dbPath);

  database.pragma('journal_mode = WAL');
  database.pragma('foreign_keys = ON');

  initializeDatabase(database);

  return database;
}

export const db = globalForDb.sqlite ?? createDatabase();

if (process.env.NODE_ENV !== 'production') {
  globalForDb.sqlite = db;
}
