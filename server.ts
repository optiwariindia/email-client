import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createApiRouter } from './server/routes.ts';
import { storage } from './server/storage.ts';

async function startServer(): Promise<void> {
  await storage.init();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  app.use('/api', createApiRouter());

  const isProduction = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(
      `[Patralaya] Server listening on http://0.0.0.0:${port} (storage: ${storage.getBackendType()})`
    );
  });
}

startServer().catch((err) => {
  console.error('[Patralaya] Fatal startup error:', err);
  process.exit(1);
});
