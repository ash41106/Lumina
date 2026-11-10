// One command starts everything: the API (accounts + saved workspaces) and the web app.
import { createServer } from 'vite';
import { startApi } from './server/index.mjs';

try {
  await startApi();
  const vite = await createServer({ server: { port: 5173, strictPort: true } });
  await vite.listen();
  console.log('  Lumina app   http://localhost:5173\n');
} catch (err) {
  console.error(err.code === 'EADDRINUSE' ? `\nPort ${err.port} is already in use. Close the other Lumina window and try again.` : err);
  process.exit(1);
}
