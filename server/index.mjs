import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// Supplier API keys live in a local .env file that is never committed. Without one, only the keyless sources run.
try { process.loadEnvFile(join(here, '..', '.env')); } catch { /* no .env file */ }

export function startApi({ port = Number(process.env.API_PORT) || 8787 } = {}) {
  const dataDir = process.env.LUMINA_DATA_DIR || join(here, 'data');
  mkdirSync(dataDir, { recursive: true });
  const server = createApp({ dbPath: join(dataDir, 'lumina.db'), secureCookies: process.env.NODE_ENV === 'production' });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => { console.log(`  Lumina API   http://localhost:${port}`); resolve(server); });
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) startApi();
