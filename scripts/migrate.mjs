import { readFile, readdir } from 'node:fs/promises';
import pg from 'pg';

export async function migrate(connectionString) {
  if (!connectionString) throw new Error('Set MIGRATION_DATABASE_URL or DATABASE_URL');
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(539285560148)');
    await client.query('CREATE SCHEMA IF NOT EXISTS club; REVOKE ALL ON SCHEMA club FROM PUBLIC; CREATE TABLE IF NOT EXISTS club.migrations (name text primary key); ALTER TABLE club.migrations ENABLE ROW LEVEL SECURITY');
    const directory = new URL('../db/', import.meta.url);
    for (const name of (await readdir(directory)).filter((entry) => entry.endsWith('.sql')).sort()) {
      if ((await client.query('SELECT 1 FROM club.migrations WHERE name=$1', [name])).rowCount) continue;
      await client.query(await readFile(new URL(name, directory), 'utf8'));
      await client.query('INSERT INTO club.migrations VALUES ($1)', [name]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { await client.end(); }
}

if (process.argv[1]?.endsWith('migrate.mjs')) {
  await migrate(process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL);
  console.log('Database migrations applied.');
}
