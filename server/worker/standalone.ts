import 'dotenv/config';
import { detectSystemCapabilities } from '../config.ts';
import { recoverInterruptedJobs } from '../db.ts';
import { startJobWorkerLoop } from '../queue/jobQueue.ts';

const caps = detectSystemCapabilities(true);
console.log('[ANDRES AI WORKER] Iniciando worker independiente de procesamiento...');
console.log('[ANDRES AI WORKER] FFmpeg:', caps.ffmpegAvailable ? caps.ffmpegVersion : 'NO DISPONIBLE');
console.log('[ANDRES AI WORKER] ffprobe:', caps.ffprobeAvailable ? 'OK' : 'NO DISPONIBLE');

if (!caps.ffmpegAvailable || !caps.ffprobeAvailable) {
  console.error('[ANDRES AI WORKER] Error: FFmpeg y ffprobe son obligatorios para ejecutar el worker.');
  process.exit(1);
}

const recovery = recoverInterruptedJobs();
console.log(
  `[ANDRES AI WORKER] Cola: pendientes=${recovery.preservedQueued} activosOtrosProcesos=${recovery.preservedRunningActiveLease} reencolados=${recovery.requeuedExpired} fallidosExpirados=${recovery.failedExpired}`
);
startJobWorkerLoop();
