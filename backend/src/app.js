const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const store = require('./store');
const authRoutes = require('./routes/auth.routes');
const notesRoutes = require('./routes/notes.routes');
const checklistsRoutes = require('./routes/checklists.routes');
const eventsRoutes = require('./routes/events.routes');

function createApp() {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
        },
      },
    })
  );
  app.use(cors());
  app.use(express.json({ limit: '3mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'NOTEFLOW MERN Notes & Task API',
      dbMode: store.getDbMode(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/notes', notesRoutes);
  app.use('/api/checklists', checklistsRoutes);
  app.use('/api/events', eventsRoutes);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND', message: 'API route not found.' });
  });

  const frontendDir = path.join(__dirname, '..', '..', 'frontend');
  app.use(express.static(frontendDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(frontendDir, 'index.html'));
  });

  app.use((err, _req, res, _next) => {
    console.error('[Noteflow Error]', err.message);
    res.status(err.status || 500).json({
      error: 'SERVER_ERROR',
      message: err.message || 'Internal server error.',
    });
  });

  return app;
}

module.exports = createApp;
