import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { detectSystemCapabilities } from './server/config.ts';
import { recoverInterruptedJobs } from './server/db.ts';
import { startJobWorkerLoop } from './server/queue/jobQueue.ts';
import { apiRouter } from './server/routes/api.ts';

async function startServer(): Promise<void> {
  const app = express();
  const PORT = 3000;

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true, limit: '15mb' }));

  // Mount API routes
  app.use('/api', apiRouter);

  // Recover only expired/stale jobs; preserve queued jobs and active renders in other worker processes
  const recovery = recoverInterruptedJobs();
  console.log(
    `[ANDRES AI EDITOR] Cola: pendientes=${recovery.preservedQueued} activosOtrosProcesos=${recovery.preservedRunningActiveLease} reencolados=${recovery.requeuedExpired} fallidosExpirados=${recovery.failedExpired}`
  );
  const caps = detectSystemCapabilities(true);
  console.log(
    `[ANDRES AI EDITOR] FFmpeg=${caps.ffmpegAvailable} ffprobe=${caps.ffprobeAvailable} Gemini=${caps.geminiConfigured ? caps.geminiModel : 'NO_KEY'} Pexels=${caps.pexelsConfigured}`
  );
  if (caps.ffmpegAvailable && caps.ffprobeAvailable) {
    startJobWorkerLoop();
  }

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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[ANDRES AI EDITOR] Servidor activo en http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[ANDRES AI EDITOR] Error al iniciar el servidor:', err);
  process.exit(1);
});
