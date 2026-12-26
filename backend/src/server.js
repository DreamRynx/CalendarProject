import { createApp } from './app.js';

const PORT = Number(process.env.PORT || 3001);

const { app, close } = await createApp({
  dbPath: process.env.DB_PATH || undefined,
  enableBackgroundTicker: true,
});

const server = app.listen(PORT, () => {
  console.log(`Calendar backend running on http://localhost:${PORT}`);
});

function shutdown() {
  server.close(() => {
    close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
