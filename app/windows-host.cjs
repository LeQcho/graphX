'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('./server.cjs');

async function main() {
  let live = false;
  const server = createServer({
    dataDir: process.env.GRAPHX_DATA_DIR,
    initialProject: () => JSON.parse(fs.readFileSync(path.join(__dirname, '../Tournoi/Tournoi-baby-foot.graphx'), 'utf8')),
    onChange(state) {
      if (live !== Boolean(state.live.length)) {
        live = Boolean(state.live.length);
        process.stdout.write(live ? 'LIVE\n' : 'IDLE\n');
      }
    }
  });
  const url = await server.listen(Number(process.env.GRAPHX_PORT) || 4317);
  // Closing the launcher's input pipe also stops the host if its parent exits unexpectedly.
  process.stdin.once('end', async () => {
    try { await server.close(); } catch (error) { console.error(error.message); process.exitCode = 1; }
  });
  process.stdin.resume();
  process.stdout.write('READY ' + url + '\n');
}

main().catch(error => {
  console.error(error.code === 'EADDRINUSE'
    ? 'Le port de graphX est déjà utilisé. Ferme l’ancien aperçu graphX ou l’application qui occupe ce port, puis relance graphX.'
    : error.message);
  process.exit(1);
});
