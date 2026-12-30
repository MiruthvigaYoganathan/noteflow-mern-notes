const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
require('dotenv').config();
const store = require('./store');
const createApp = require('./app');

const PORT = Number(process.env.PORT) || 5000;

async function start() {
  const mode = await store.connectDatabase();
  const app = createApp();

  app.listen(PORT, () => {
    console.log('');
    console.log('╔════════════════════════════════════════════════════════╗');
    console.log('║        NOTEFLOW · Full-Stack Notes & Task App          ║');
    console.log('╠════════════════════════════════════════════════════════╣');
    console.log(`║  URL:   http://localhost:${PORT}                          ║`);
    console.log(`║  Store: ${mode.padEnd(47)}║`);
    console.log('╚════════════════════════════════════════════════════════╝');
    console.log('');
  });
}

start().catch((err) => {
  console.error('[Fatal]', err);
  process.exit(1);
});
