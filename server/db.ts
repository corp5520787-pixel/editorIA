import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, DB_PATH, STORAGE_ROOT } from './config.ts';

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(STORAGE_ROOT, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    settings_json TEXT NOT NULL,
    plan_json TEXT NOT NULL,
    preview_export_id TEXT,
    latest_export_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id, updated_at DESC);

  CREATE TABLE IF NOT EXISTS clips (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    order_index INTEGER NOT NULL,
    original_name TEXT NOT NULL,
    stored_filename TEXT NOT NULL,
    thumb_filename TEXT,
    mime_type TEXT NOT NULL,
    content_type TEXT NOT NULL,
    content_type_manual INTEGER NOT NULL DEFAULT 0,
    metadata_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_clips_project ON clips(project_id, order_index ASC);

  CREATE TABLE IF NOT EXISTS broll_assets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    original_name TEXT NOT NULL,
    stored_filename TEXT NOT NULL,
    thumb_filename TEXT,
    media_type TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    title TEXT NOT NULL,
    tags_json TEXT NOT NULL,
    description TEXT NOT NULL,
    duration REAL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    source TEXT NOT NULL DEFAULT 'local',
    license_info TEXT,
    attribution TEXT,
    source_url TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_broll_user ON broll_assets(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    status TEXT NOT NULL,
    phase TEXT NOT NULL,
    progress REAL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 2,
    idempotency_key TEXT,
    payload_json TEXT NOT NULL DEFAULT '{}',
    result_json TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_jobs_project ON jobs(project_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, created_at ASC);

  CREATE TABLE IF NOT EXISTS exports (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    stored_filename TEXT NOT NULL,
    srt_filename TEXT,
    verification_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_exports_project ON exports(project_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS usage_logs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    model TEXT,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    ffmpeg_seconds REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_usage_project ON usage_logs(project_id);
`);

export const JOB_LEASE_MS = 45_000;

function ensureJobLeaseColumns(): void {
  const cols = db.prepare(`PRAGMA table_info(jobs)`).all() as Array<{ name: string }>;
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('worker_id')) {
    db.exec(`ALTER TABLE jobs ADD COLUMN worker_id TEXT`);
  }
  if (!names.has('heartbeat_at')) {
    db.exec(`ALTER TABLE jobs ADD COLUMN heartbeat_at TEXT`);
  }
  if (!names.has('lease_expires_at')) {
    db.exec(`ALTER TABLE jobs ADD COLUMN lease_expires_at TEXT`);
  }
}

ensureJobLeaseColumns();

export interface QueueRecoverySummary {
  preservedQueued: number;
  preservedRunningActiveLease: number;
  requeuedExpired: number;
  failedExpired: number;
}

/**
 * Safe multi-process queue recovery:
 * - Preserves ALL 'queued' jobs untouched across web server / worker restarts.
 * - Preserves ALL 'running' jobs whose worker lease (lease_expires_at) is still fresh
 *   (so an active render running in another worker process can finish cleanly).
 * - Only recovers 'running' jobs whose lease has expired (or belonged to currentWorkerId):
 *   re-queues them if attempts < max_attempts, otherwise marks them failed with a clear message.
 */
export function recoverInterruptedJobs(currentWorkerId?: string): QueueRecoverySummary {
  const nowIso = new Date().toISOString();

  const preservedQueuedRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM jobs WHERE status = 'queued'`)
    .get() as { cnt?: number };

  const preservedActiveRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM jobs
       WHERE status = 'running'
         AND lease_expires_at IS NOT NULL
         AND lease_expires_at > ?
         AND (? IS NULL OR worker_id IS NULL OR worker_id != ?)`
    )
    .get(nowIso, currentWorkerId ?? null, currentWorkerId ?? null) as { cnt?: number };

  // Find stale running jobs (expired lease, legacy null lease, or explicitly belonging to this restarted worker)
  const staleRunning = db
    .prepare(
      `SELECT id, attempts, max_attempts FROM jobs
       WHERE status = 'running'
         AND (
           lease_expires_at IS NULL
           OR lease_expires_at <= ?
           OR (? IS NOT NULL AND worker_id = ?)
         )`
    )
    .all(nowIso, currentWorkerId ?? null, currentWorkerId ?? null) as Array<{
    id: string;
    attempts: number;
    max_attempts: number;
  }>;

  let requeuedExpired = 0;
  let failedExpired = 0;

  for (const job of staleRunning) {
    if (Number(job.attempts || 0) < Number(job.max_attempts || 2)) {
      db.prepare(
        `UPDATE jobs
         SET status = 'queued',
             worker_id = NULL,
             heartbeat_at = NULL,
             lease_expires_at = NULL,
             updated_at = ?
         WHERE id = ? AND status = 'running'`
      ).run(nowIso, job.id);
      requeuedExpired++;
    } else {
      db.prepare(
        `UPDATE jobs
         SET status = 'failed',
             phase = 'Error',
             error = 'El proceso se detuvo antes de finalizar. Puedes reintentar sin volver a subir el video.',
             worker_id = NULL,
             heartbeat_at = NULL,
             lease_expires_at = NULL,
             updated_at = ?
         WHERE id = ? AND status = 'running'`
      ).run(nowIso, job.id);
      failedExpired++;
    }
  }

  return {
    preservedQueued: Number(preservedQueuedRow?.cnt || 0),
    preservedRunningActiveLease: Number(preservedActiveRow?.cnt || 0),
    requeuedExpired,
    failedExpired,
  };
}
