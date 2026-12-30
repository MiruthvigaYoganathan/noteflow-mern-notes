const store = require('../src/store');
const createApp = require('../src/app');

const app = createApp();
let ready = false;

module.exports = async (req, res) => {
  if (!ready) {
    await store.connectDatabase();
    ready = true;
  }
  return app(req, res);
};
