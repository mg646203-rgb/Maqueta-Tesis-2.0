import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from './config.js';

// DATE y TIME de PostgreSQL se devuelven como texto ('2026-12-10', '20:00:00')
// para evitar conversiones de zona horaria.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(1083, (v) => v);

// Fechas de la base en la misma zona horaria del recinto.
export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
  options: `-c timezone=${process.env.TZ}`,
});

export function query(text, params) {
  return pool.query(text, params);
}

export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function applySchema() {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8');
  await pool.query(sql);
}

export async function waitForDatabase(retries = 20) {
  for (let i = 1; i <= retries; i += 1) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (i === retries) throw err;
      console.log(`[DB] Esperando PostgreSQL (${i}/${retries})...`);
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}
