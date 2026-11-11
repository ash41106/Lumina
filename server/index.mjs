import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// Supplier API keys live in a local .env file that is never committed. Without one, only the keyless sources run.
try { process.loadEnvFile(join(here, '..', '.env')); } catch { /* no .env file */ }

export function startApi({ port = Number(process.env.PORT || process.env.API_PORT) || 8787, host = process.env.HOST || '127.0.0.1' } = {}) {
  const dataDir = process.env.LUMINA_DATA_DIR || join(here, 'data');
  mkdirSync(dataDir, { recursive: true });
  // When a built app exists (npm run build), this process serves it too, so production needs one port and one process.
  const server = createApp({ dbPath: join(dataDir, 'lumina.db'), secureCookies: process.env.NODE_ENV === 'production', staticDir: join(here, '..', 'dist') });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { console.log(`  Lumina API   http://localhost:${port}`); resolve(server); });
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) startApi();
