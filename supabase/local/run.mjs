// npm run test:db [-- 060 170 races] — every supabase/tests/*.sql on its own copy of the migrated database, in parallel,
// then the two-session races. See supabase/tests/README.md.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect, setup, sqlFiles, testsDir } from './db.mjs';
import { races } from './races.mjs';

const only = process.argv.slice(2);
const wanted = (name) => only.length === 0 || only.some((p) => name.startsWith(p));
const local = await setup();
let failed = 0;

async function check(name, run) {
  const database = await local.create(name.replace(/\W/g, '_').toLowerCase());
  try {
    const note = await run(database);
    console.log(`PASS ${name}${note ? ` (${note})` : ''}`);
  } catch (e) {
    failed += 1;
    console.log(`FAIL ${name}: ${e.message}${e.where ? `\n     ${e.where}` : ''}`);
  } finally {
    await local.drop(database);
  }
}

const files = sqlFiles(testsDir).filter(wanted).map((file) =>
  check(file, async (database) => {
    const db = await connect(database);
    const skipped = [];
    db.on('notice', (n) => n.message?.includes('SKIP') && skipped.push(n.message));
    try {
      await db.query(readFileSync(join(testsDir, file), 'utf8'));
    } finally {
      await db.end();
    }
    if (skipped.length > 0) throw new Error(`a block was skipped: ${skipped.join('; ')}`);
  }));
await Promise.all(files);
if (wanted('races')) await Promise.all(races.map(([name, run]) => check(`races: ${name}`, run)));

await local.close();
process.exit(failed > 0 ? 1 : 0);
