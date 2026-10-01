/**
 * Starts a local Postgres without Docker (uses the embedded-postgres package).
 * Data lives in ./.pgdata. Connection: postgresql://otakuplay:otakuplay@localhost:5432/otakuplay
 */
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';

const dataDir = new URL('../.pgdata', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: 'otakuplay',
  password: 'otakuplay',
  port: 5432,
  persistent: true,
});

if (!existsSync(`${dataDir}/PG_VERSION`)) await pg.initialise();
await pg.start();
try {
  await pg.createDatabase('otakuplay');
} catch {
  /* already exists */
}
console.log('Postgres ready: postgresql://otakuplay:otakuplay@localhost:5432/otakuplay');

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
