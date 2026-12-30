import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createApiApp } from './server/app.ts';
import { ensureDemoVaultFresh, getDb } from './server/db.ts';

const PORT = Number(process.env.PORT || 3000);
const DEMO_RESET_CHECK_MS = 60 * 60 * 1000; // Hourly check

async function startServer() {
  const db = getDb();
  ensureDemoVaultFresh(db);
  const resetTimer = setInterval(() => {
    try {
      const res = ensureDemoVaultFresh(getDb());
      if (res.resetPerformed) {
        console.info(`[RUPYO] Demo Vault auto-reset completed (interval: ${res.intervalHours}h).`);
      }
    } catch (err) {
      console.warn('[RUPYO] Demo Vault scheduled reset check failed:', err instanceof Error ? err.message : err);
    }
  }, DEMO_RESET_CHECK_MS);
  if (typeof resetTimer.unref === 'function') {
    resetTimer.unref();
  }

  const app = createApiApp();

  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RUPYO full-stack server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start RUPYO server:', err);
  process.exit(1);
});
