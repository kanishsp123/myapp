import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createDatabase } from './server/db.ts';
import { seedDatabaseIfEmpty } from './server/seed.ts';
import { createApp } from './server/app.ts';

async function startServer() {
  const port = Number(process.env.PORT ?? 3000);
  const dbPath = process.env.DATABASE_PATH ?? path.join(process.cwd(), 'data', 'messops.db');
  const db = createDatabase(dbPath);
  seedDatabaseIfEmpty(db);

  const app = createApp(db);

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (isProd && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`MessOps Agent server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((error) => {
  console.error('Failed to start MessOps Agent server:', error);
  process.exit(1);
});
