// One command starts everything: the API (accounts + saved workspaces) and the web app.
// If a port is taken (another app, or another Lumina window), the next free one is used.
// Pass --open to open the app in the browser once it is ready (run.bat does).
import { createServer } from 'vite';
import { startApi } from './server/index.mjs';

const open = process.argv.includes('--open');

async function startApiOnFreePort(first, tries = 10) {
  for (let port = first; port < first + tries; port++) {
    try {
      await startApi({ port });
      return port;
    } catch (err) {
      if (err.code !== 'EADDRINUSE') throw err;
    }
  }
  throw Object.assign(new Error(`Ports ${first}-${first + tries - 1} are all in use.`), { code: 'EADDRINUSE', port: first });
}

try {
  const apiPort = await startApiOnFreePort(Number(process.env.PORT || process.env.API_PORT) || 8787);
  process.env.API_PORT = String(apiPort); // vite.config.js proxies /api to this port
  const vite = await createServer({ server: { port: Number(process.env.APP_PORT) || 5173, strictPort: false, open } });
  await vite.listen();
  const url = vite.resolvedUrls?.local?.[0] || `http://localhost:${vite.config.server.port}/`;
  console.log(`  Lumina app   ${url}\n`);
} catch (err) {
  console.error(err.code === 'EADDRINUSE' ? `\n${err.message} Close some other servers and try again.` : err);
  process.exit(1);
}
