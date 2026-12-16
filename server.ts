import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiApp } from './serverApp.ts';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);
  if (msg.includes('XRefEntryException') || msg.includes('Bad (uncompressed) XRef entry')) {
    return;
  }
  console.error('[server] Unhandled promise rejection:', msg);
});

async function startServer() {
  const app = createApiApp();

  const distDir = path.resolve(rootDir, 'dist');
  const distIndex = path.resolve(distDir, 'index.html');
  const isTsxDev =
    process.env.npm_lifecycle_event === 'dev' ||
    process.execArgv.some((arg) => arg.includes('tsx'));
  const shouldServeDist =
    fs.existsSync(distIndex) &&
    (process.env.NODE_ENV === 'production' || !isTsxDev);

  if (shouldServeDist) {
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(distIndex);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: rootDir,
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true' && process.env.NODE_ENV !== 'production',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Thien Linh Video Studio listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
