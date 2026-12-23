// A throwaway local copy of the database: Supabase stubs + every migration, on a Postgres you run yourself.
// TEST_DATABASE_URL points at that server (superuser); only a local one is accepted, and only `tameio_test_*`
// databases are created or dropped.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = fileURLToPath(new URL('..', import.meta.url));
const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/postgres');
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
  throw new Error(`TEST_DATABASE_URL must be a local throwaway server, not ${url.hostname}`);
}
const TEMPLATE = 'tameio_test_template';

export const testsDir = join(root, 'tests');
export const sqlFiles = (dir) => readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

export async function connect(database) {
  const target = new URL(url);
  if (database !== undefined) target.pathname = `/${database}`;
  const client = new pg.Client({ connectionString: target.href });
  await client.connect();
  return client;
}

/** Builds the migrated template once; `create(name)` then makes a fresh copy of it. */
export async function setup() {
  const admin = await connect();
  await admin.query(`drop database if exists ${TEMPLATE} with (force)`);
  await admin.query(`create database ${TEMPLATE}`);
  const db = await connect(TEMPLATE);
  await db.query(readFileSync(join(root, 'local', 'stubs.sql'), 'utf8'));
  const dir = join(root, 'migrations');
  for (const file of sqlFiles(dir)) {
    // pg_cron is a Supabase extension; stubs.sql has the two functions the migrations call.
    const sql = readFileSync(join(dir, file), 'utf8').replace(/create extension if not exists pg_cron[^;]*;/i, '');
    try {
      await db.query(`begin;${sql}\n;commit;`);
    } catch (e) {
      throw new Error(`migration ${file}: ${e.message}`);
    }
  }
  await db.end();
  // One admin connection, one statement at a time (Postgres copies a template only while nobody else does).
  let queue = Promise.resolve();
  const run = (sql) => (queue = queue.catch(() => {}).then(() => admin.query(sql)));
  return {
    async create(name) {
      const database = `tameio_test_${name}`;
      await run(`drop database if exists ${database} with (force)`);
      await run(`create database ${database} template ${TEMPLATE}`);
      return database;
    },
    drop: (database) => run(`drop database if exists ${database} with (force)`),
    async close() {
      await admin.query(`drop database if exists ${TEMPLATE} with (force)`);
      await admin.end();
    },
  };
}
