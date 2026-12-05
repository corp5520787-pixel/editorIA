import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  clearSessionCookie,
  createSignedMediaToken,
  hashPassword,
  requireAuth,
  resolveUserForMediaRequest,
  setSessionCookie,
  signAuthToken,
  verifyPassword,
  type AuthenticatedRequest,
} from '../auth.ts';
import {
  detectSystemCapabilities,
  FONT_FILE_MAP,
  FONTS_DIR,
  isPexelsConfigured,
  LIMITS,
} from '../config.ts';
import { db } from '../db.ts';
import { cancelJob, enqueueJob, getJobById, listProjectJobs } from '../queue/jobQueue.ts';
import {
  getBrollFilePath,
  getClipFilePath,
  getExportFilePath,
  getProjectSubdir,
  getThumbFilePath,
  getUserBrollDir,
  removeFileSafe,
  removeProjectDirectory,
  streamPrivateMediaFile,
} from '../storage.ts';
import { generateThumbnail, probeImageDimensions, probeMedia } from '../worker/ffmpeg.ts';
import { generateSrtContent, resyncEditPlan } from '../worker/timelineMapper.ts';
import {
  AI_PROVIDER_CATALOG,
  AiAnalysisConfigSchema,
  createDefaultSettings,
  createEmptyPlan,
  type AiAnalysisConfig,
  type BrollAsset,
  type ClipRecord,
  type ContentType,
  type EditPlan,
  type EditSettings,
  type ExportRecord,
  type JobPhase,
  type JobStatus,
  type JobType,
  type ProjectDetailResponse,
  type ProjectListItem,
  type ProjectPreset,
  type ProjectRecord,
  type UsageSummary,
} from '../../shared/types.ts';

export const apiRouter = express.Router();

// ---------- Helpers ----------

function mapProjectRow(row: Record<string, unknown>): ProjectRecord {
  const parsedSettings = JSON.parse(String(row.settings_json)) as EditSettings;
  const parsedPlan = JSON.parse(String(row.plan_json)) as EditPlan;
  const defaults = createDefaultSettings(parsedSettings.preset || 'tutorial_educativo');
  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    settings: {
      ...defaults,
      ...parsedSettings,
      motionGraphics: {
        ...defaults.motionGraphics,
        ...(parsedSettings.motionGraphics || {}),
      },
      aiAnalysis: {
        ...defaults.aiAnalysis,
        ...(parsedSettings.aiAnalysis || {}),
      },
    },
    plan: {
      ...createEmptyPlan(),
      ...parsedPlan,
      motionGraphics: Array.isArray(parsedPlan.motionGraphics) ? parsedPlan.motionGraphics : [],
    },
    previewExportId: row.preview_export_id ? String(row.preview_export_id) : null,
    latestExportId: row.latest_export_id ? String(row.latest_export_id) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapClipRow(r: Record<string, unknown>): ClipRecord {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    userId: String(r.user_id),
    orderIndex: Number(r.order_index),
    originalName: String(r.original_name),
    storedFilename: String(r.stored_filename),
    thumbFilename: r.thumb_filename ? String(r.thumb_filename) : null,
    mimeType: String(r.mime_type),
    contentType: r.content_type as ContentType,
    contentTypeManual: Boolean(r.content_type_manual),
    metadata: JSON.parse(String(r.metadata_json)),
    createdAt: String(r.created_at),
  };
}

function mapBrollRow(r: Record<string, unknown>): BrollAsset {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    originalName: String(r.original_name),
    storedFilename: String(r.stored_filename),
    thumbFilename: r.thumb_filename ? String(r.thumb_filename) : null,
    mediaType: r.media_type as 'image' | 'video',
    mimeType: String(r.mime_type),
    title: String(r.title),
    tags: JSON.parse(String(r.tags_json)),
    description: String(r.description),
    duration: typeof r.duration === 'number' ? r.duration : null,
    width: Number(r.width),
    height: Number(r.height),
    source: r.source as BrollAsset['source'],
    licenseInfo: r.license_info ? String(r.license_info) : null,
    attribution: r.attribution ? String(r.attribution) : null,
    sourceUrl: r.source_url ? String(r.source_url) : null,
    createdAt: String(r.created_at),
  };
}

function mapExportRow(r: Record<string, unknown>): ExportRecord {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    userId: String(r.user_id),
    jobId: String(r.job_id),
    kind: r.kind as 'preview' | 'export',
    storedFilename: String(r.stored_filename),
    srtFilename: r.srt_filename ? String(r.srt_filename) : null,
    verification: JSON.parse(String(r.verification_json)),
    createdAt: String(r.created_at),
  };
}

function getUsageSummary(projectId: string, userId: string): UsageSummary {
  const row = db
    .prepare(
      `SELECT
        COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
        COALESCE(SUM(output_tokens), 0) AS output_tokens,
        COALESCE(SUM(total_tokens), 0) AS total_tokens,
        COALESCE(SUM(ffmpeg_seconds), 0) AS ffmpeg_seconds,
        SUM(CASE WHEN kind = 'ai' THEN 1 ELSE 0 END) AS ai_calls,
        SUM(CASE WHEN kind = 'ffmpeg' THEN 1 ELSE 0 END) AS render_calls
       FROM usage_logs WHERE project_id = ? AND user_id = ?`
    )
    .get(projectId, userId) as Record<string, number>;

  return {
    totalPromptTokens: Number(row?.prompt_tokens || 0),
    totalOutputTokens: Number(row?.output_tokens || 0),
    totalTokens: Number(row?.total_tokens || 0),
    totalFfmpegSeconds: Math.round(Number(row?.ffmpeg_seconds || 0) * 100) / 100,
    aiCallsCount: Number(row?.ai_calls || 0),
    renderCallsCount: Number(row?.render_calls || 0),
    pricingNote:
      'Tokens y segundos de procesamiento medidos en tiempo real. El costo monetario depende de tu tarifa vigente en Google AI Studio / Cloud.',
  };
}

function detectMixedFormats(clips: ClipRecord[]): boolean {
  if (clips.length < 2) return false;
  const firstRatio = clips[0].metadata.displayAspectRatio;
  return clips.some((c) => Math.abs(c.metadata.displayAspectRatio - firstRatio) > 0.08);
}

function buildProjectDetail(projectId: string, userId: string): ProjectDetailResponse | null {
  const row = db
    .prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?')
    .get(projectId, userId) as Record<string, unknown> | undefined;
  if (!row) return null;

  const project = mapProjectRow(row);
  const clipRows = db
    .prepare('SELECT * FROM clips WHERE project_id = ? AND user_id = ? ORDER BY order_index ASC')
    .all(projectId, userId) as Record<string, unknown>[];
  const clips = clipRows.map(mapClipRow);
  const jobs = listProjectJobs(projectId, userId);
  const exportRows = db
    .prepare('SELECT * FROM exports WHERE project_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 12')
    .all(projectId, userId) as Record<string, unknown>[];
  const exports = exportRows.map(mapExportRow);

  return {
    project,
    clips,
    jobs,
    exports,
    usage: getUsageSummary(projectId, userId),
    hasMixedFormats: detectMixedFormats(clips),
  };
}

function suggestInitialContentType(originalName: string, width: number, height: number): ContentType {
  const lower = originalName.toLowerCase();
  if (
    lower.includes('screen') ||
    lower.includes('pantalla') ||
    lower.includes('demo') ||
    lower.includes('obs') ||
    lower.includes('loom') ||
    lower.includes('tutorial')
  ) {
    return 'grabacion_pantalla';
  }
  if (width >= 1280 && height >= 720 && width > height) {
    return 'persona_camara';
  }
  return 'persona_camara';
}

// ---------- System & Fonts ----------

apiRouter.get('/system/capabilities', (_req: Request, res: Response) => {
  res.json(detectSystemCapabilities());
});

apiRouter.get('/fonts/:filename', (req: Request, res: Response) => {
  const filename = String(req.params.filename || '');
  const allowedFiles = new Set(
    Object.values(FONT_FILE_MAP).flatMap((f) => [f.regular, f.bold])
  );
  if (!allowedFiles.has(filename)) {
    res.status(404).json({ error: 'Fuente no disponible.' });
    return;
  }
  const fontPath = path.resolve(FONTS_DIR, filename);
  if (!fontPath.startsWith(FONTS_DIR + path.sep) || !fs.existsSync(fontPath)) {
    res.status(404).json({ error: 'Archivo de fuente no encontrado.' });
    return;
  }
  res.setHeader('Content-Type', 'font/ttf');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  fs.createReadStream(fontPath).pipe(res);
});

// ---------- Auth ----------

const RegisterSchema = z.object({
  name: z.string().trim().min(2, 'Ingresa tu nombre (mínimo 2 caracteres).').max(80),
  email: z.string().trim().email('Ingresa un correo electrónico válido.').toLowerCase(),
  password: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres.').max(128),
});

const LoginSchema = z.object({
  email: z.string().trim().email('Correo inválido.').toLowerCase(),
  password: z.string().min(1, 'Ingresa tu contraseña.'),
});

apiRouter.post('/auth/register', (req: Request, res: Response) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos inválidos.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(parsed.data.email);
  if (existing) {
    res.status(409).json({ error: 'Ya existe una cuenta registrada con ese correo.' });
    return;
  }

  const user = {
    id: `usr_${crypto.randomUUID().slice(0, 12)}`,
    email: parsed.data.email,
    name: parsed.data.name,
    createdAt: new Date().toISOString(),
  };

  db.prepare('INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(
    user.id,
    user.email,
    user.name,
    hashPassword(parsed.data.password),
    user.createdAt
  );

  const token = signAuthToken(user);
  setSessionCookie(req, res, token);
  res.status(201).json({ user, token });
});

apiRouter.post('/auth/login', (req: Request, res: Response) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos inválidos.' });
    return;
  }

  const row = db
    .prepare('SELECT id, email, name, password_hash, created_at FROM users WHERE email = ?')
    .get(parsed.data.email) as
    | { id: string; email: string; name: string; password_hash: string; created_at: string }
    | undefined;

  if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
    res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
    return;
  }

  const user = { id: row.id, email: row.email, name: row.name, createdAt: row.created_at };
  const token = signAuthToken(user);
  setSessionCookie(req, res, token);
  res.json({ user, token });
});

apiRouter.post('/auth/logout', (req: Request, res: Response) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

apiRouter.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.user });
});

// Signed short-lived URL token for HTML5 <video>/<img>/download tags
apiRouter.post('/media/sign', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const resourceId = String(req.body?.resourceId || '');
  if (!resourceId || resourceId.length > 80) {
    res.status(400).json({ error: 'Recurso inválido.' });
    return;
  }
  const token = createSignedMediaToken(req.user!.id, resourceId, 3600);
  res.json({ token });
});

// ---------- Projects ----------

function resolveDefaultAiConfig(): AiAnalysisConfig {
  const caps = detectSystemCapabilities();
  const preferredOrder: Array<'deepseek' | 'openai' | 'anthropic' | 'gemini'> = [
    'deepseek',
    'openai',
    'anthropic',
    'gemini',
  ];
  for (const pid of preferredOrder) {
    const found = caps.aiProviders.find((p) => p.id === pid && p.configured);
    if (found) {
      return { provider: found.id, model: found.defaultModel };
    }
  }
  return { provider: 'deepseek', model: AI_PROVIDER_CATALOG.deepseek.defaultModel };
}

const CreateProjectSchema = z.object({
  name: z.string().trim().min(1, 'El nombre del proyecto es obligatorio.').max(100),
  preset: z.enum(['tutorial_educativo', 'youtube_dinamico', 'reel_vertical']).default('reel_vertical'),
  aiAnalysis: AiAnalysisConfigSchema.optional(),
});

apiRouter.get('/projects', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT p.*,
        (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id) AS clip_count
       FROM projects p WHERE p.user_id = ? ORDER BY p.updated_at DESC`
    )
    .all(req.user!.id) as Record<string, unknown>[];

  const projects: ProjectListItem[] = rows.map((r) => {
    const mapped = mapProjectRow(r);
    const clipRows = db
      .prepare('SELECT metadata_json FROM clips WHERE project_id = ? AND user_id = ?')
      .all(mapped.id, req.user!.id) as Array<{ metadata_json: string }>;
    const totalDurationSec = clipRows.reduce((acc, cr) => {
      try {
        const meta = JSON.parse(cr.metadata_json) as { duration?: number };
        return acc + Number(meta.duration || 0);
      } catch {
        return acc;
      }
    }, 0);

    const jobRow = db
      .prepare(
        `SELECT id, type, status, phase, progress, error, updated_at
         FROM jobs WHERE project_id = ? AND user_id = ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(mapped.id, req.user!.id) as Record<string, unknown> | undefined;

    const exportRow = db
      .prepare(
        `SELECT id, created_at, verification_json
         FROM exports WHERE project_id = ? AND user_id = ? AND kind = 'export'
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(mapped.id, req.user!.id) as
      | { id: string; created_at: string; verification_json: string }
      | undefined;

    let latestExport: ProjectListItem['latestExport'] = null;
    if (exportRow) {
      try {
        const ver = JSON.parse(exportRow.verification_json) as {
          actualDurationSec?: number;
          width?: number;
          height?: number;
          sizeBytes?: number;
        };
        latestExport = {
          id: exportRow.id,
          createdAt: exportRow.created_at,
          actualDurationSec: Number(ver.actualDurationSec || 0),
          width: Number(ver.width || 0),
          height: Number(ver.height || 0),
          sizeBytes: Number(ver.sizeBytes || 0),
        };
      } catch {
        latestExport = null;
      }
    }

    return {
      ...mapped,
      clipCount: Number(r.clip_count || 0),
      totalDurationSec: Math.round(totalDurationSec * 100) / 100,
      latestJob: jobRow
        ? {
            id: String(jobRow.id),
            type: jobRow.type as JobType,
            status: jobRow.status as JobStatus,
            phase: jobRow.phase as JobPhase,
            progress: typeof jobRow.progress === 'number' ? jobRow.progress : null,
            error: jobRow.error ? String(jobRow.error) : null,
            updatedAt: String(jobRow.updated_at),
          }
        : null,
      latestExport,
    };
  });

  res.json({ projects });
});

apiRouter.post('/projects', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const parsed = CreateProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos inválidos.' });
    return;
  }

  const now = new Date().toISOString();
  const id = `prj_${crypto.randomUUID().slice(0, 12)}`;
  const defaults = createDefaultSettings(parsed.data.preset as ProjectPreset);
  const settings: EditSettings = {
    ...defaults,
    aspectFormat: 'original',
    aiAnalysis: parsed.data.aiAnalysis || resolveDefaultAiConfig(),
  };
  const plan = createEmptyPlan();

  db.prepare(
    `INSERT INTO projects (id, user_id, name, settings_json, plan_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.user!.id, parsed.data.name, JSON.stringify(settings), JSON.stringify(plan), now, now);

  const detail = buildProjectDetail(id, req.user!.id);
  res.status(201).json(detail);
});

apiRouter.get('/projects/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const detail = buildProjectDetail(String(req.params.id), req.user!.id);
  if (!detail) {
    res.status(404).json({ error: 'Proyecto no encontrado.' });
    return;
  }
  res.json(detail);
});

apiRouter.patch('/projects/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const existing = buildProjectDetail(projectId, req.user!.id);
  if (!existing) {
    res.status(404).json({ error: 'Proyecto no encontrado.' });
    return;
  }

  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim().slice(0, 100) : existing.project.name;
  const settings: EditSettings = req.body?.settings ? (req.body.settings as EditSettings) : existing.project.settings;
  const incomingPlan: EditPlan = req.body?.plan ? (req.body.plan as EditPlan) : existing.project.plan;

  // Always maintain synchronized timeline mapping when settings or plan change
  const syncedPlan = resyncEditPlan(existing.clips, settings, incomingPlan);

  db.prepare('UPDATE projects SET name = ?, settings_json = ?, plan_json = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
    name,
    JSON.stringify(settings),
    JSON.stringify(syncedPlan),
    new Date().toISOString(),
    projectId,
    req.user!.id
  );

  res.json(buildProjectDetail(projectId, req.user!.id));
});

apiRouter.delete('/projects/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const existing = db
    .prepare('SELECT id FROM projects WHERE id = ? AND user_id = ?')
    .get(projectId, req.user!.id);
  if (!existing) {
    res.status(404).json({ error: 'Proyecto no encontrado.' });
    return;
  }

  // Cancel any active jobs before wiping files
  const activeJobs = db
    .prepare(`SELECT id FROM jobs WHERE project_id = ? AND status IN ('queued', 'running')`)
    .all(projectId) as Array<{ id: string }>;
  for (const j of activeJobs) {
    cancelJob(j.id, req.user!.id);
  }

  db.prepare('DELETE FROM projects WHERE id = ? AND user_id = ?').run(projectId, req.user!.id);
  removeProjectDirectory(req.user!.id, projectId);
  res.json({ deleted: true });
});

// ---------- Video Clip Upload & Management ----------

const videoUpload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      try {
        const authReq = req as AuthenticatedRequest;
        const projectId = String(req.params.id);
        const dir = getProjectSubdir(authReq.user!.id, projectId, 'clips');
        cb(null, dir);
      } catch (err) {
        cb(err as Error, '');
      }
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.mp4';
      cb(null, `clip_${crypto.randomUUID().slice(0, 12)}${ext}`);
    },
  }),
  limits: {
    fileSize: LIMITS.maxVideoSizeMb * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const allowedMime = file.mimetype.startsWith('video/') || file.mimetype === 'application/octet-stream';
    const allowedExt = /\.(mp4|mov|webm|mkv|m4v|avi)$/i.test(file.originalname);
    if (allowedMime || allowedExt) {
      cb(null, true);
    } else {
      cb(new Error('Formato no compatible. Sube archivos de video MP4, MOV, WebM o MKV.'));
    }
  },
});

apiRouter.post('/projects/:id/clips', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const detail = buildProjectDetail(projectId, req.user!.id);
  if (!detail) {
    res.status(404).json({ error: 'Proyecto no encontrado.' });
    return;
  }

  const caps = detectSystemCapabilities();
  if (!caps.ffprobeAvailable || !caps.ffmpegAvailable) {
    res.status(503).json({
      error: 'FFmpeg/ffprobe no está disponible en el servidor. Conecta el worker de video antes de subir clips.',
    });
    return;
  }

  if (detail.clips.length >= LIMITS.maxClipsPerProject) {
    res.status(400).json({
      error: `Límite alcanzado: máximo ${LIMITS.maxClipsPerProject} clips por proyecto.`,
    });
    return;
  }

  videoUpload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) {
      res.status(400).json({ error: uploadErr.message || 'Error subiendo el archivo de video.' });
      return;
    }

    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No se recibió ningún archivo de video.' });
      return;
    }

    try {
      const metadata = await probeMedia(file.path);

      const currentDuration = detail.clips.reduce((acc, c) => acc + c.metadata.duration, 0);
      if (currentDuration + metadata.duration > LIMITS.maxProjectDurationMin * 60) {
        removeFileSafe(file.path);
        res.status(400).json({
          error: `Este video excede el límite inicial de ${LIMITS.maxProjectDurationMin} minutos por proyecto.`,
        });
        return;
      }

      const clipId = `clp_${crypto.randomUUID().slice(0, 12)}`;
      const thumbFilename = `${clipId}.jpg`;
      const thumbDir = getProjectSubdir(req.user!.id, projectId, 'thumbs');
      const thumbPath = path.join(thumbDir, thumbFilename);

      let savedThumb: string | null = null;
      try {
        await generateThumbnail(file.path, thumbPath, Math.min(1, metadata.duration * 0.25));
        if (fs.existsSync(thumbPath)) savedThumb = thumbFilename;
      } catch {
        savedThumb = null;
      }

      const orderIndex = detail.clips.length;
      const contentType = suggestInitialContentType(file.originalname, metadata.displayWidth, metadata.displayHeight);
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO clips (id, project_id, user_id, order_index, original_name, stored_filename, thumb_filename, mime_type, content_type, content_type_manual, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      ).run(
        clipId,
        projectId,
        req.user!.id,
        orderIndex,
        file.originalname,
        file.filename,
        savedThumb,
        file.mimetype || 'video/mp4',
        contentType,
        JSON.stringify(metadata),
        now
      );

      // Resync timeline segments immediately so the clip is ready for preview/export right away
      const refreshed = buildProjectDetail(projectId, req.user!.id)!;
      const syncedPlan = resyncEditPlan(refreshed.clips, refreshed.project.settings, refreshed.project.plan);
      db.prepare('UPDATE projects SET plan_json = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(syncedPlan),
        now,
        projectId
      );

      res.status(201).json(buildProjectDetail(projectId, req.user!.id));
    } catch (err) {
      removeFileSafe(file.path);
      const msg = err instanceof Error ? err.message : 'No se pudo analizar el video subido.';
      res.status(400).json({ error: msg });
    }
  });
});

apiRouter.patch('/projects/:id/clips/reorder', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const clipIds = Array.isArray(req.body?.clipIds) ? (req.body.clipIds as string[]) : [];
  const detail = buildProjectDetail(projectId, req.user!.id);
  if (!detail) {
    res.status(404).json({ error: 'Proyecto no encontrado.' });
    return;
  }

  const ownedIds = new Set(detail.clips.map((c) => c.id));
  if (clipIds.length !== detail.clips.length || !clipIds.every((id) => ownedIds.has(id))) {
    res.status(400).json({ error: 'Lista de clips inválida para reordenar.' });
    return;
  }

  const stmt = db.prepare('UPDATE clips SET order_index = ? WHERE id = ? AND project_id = ? AND user_id = ?');
  clipIds.forEach((cid, idx) => stmt.run(idx, cid, projectId, req.user!.id));

  const refreshed = buildProjectDetail(projectId, req.user!.id)!;
  const syncedPlan = resyncEditPlan(refreshed.clips, refreshed.project.settings, refreshed.project.plan);
  db.prepare('UPDATE projects SET plan_json = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(syncedPlan),
    new Date().toISOString(),
    projectId
  );

  res.json(buildProjectDetail(projectId, req.user!.id));
});

apiRouter.patch('/projects/:id/clips/:clipId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const clipId = String(req.params.clipId);
  const contentType = req.body?.contentType as ContentType;
  if (!['persona_camara', 'grabacion_pantalla', 'video_mixto'].includes(contentType)) {
    res.status(400).json({ error: 'Tipo de contenido no válido.' });
    return;
  }

  const upd = db
    .prepare('UPDATE clips SET content_type = ?, content_type_manual = 1 WHERE id = ? AND project_id = ? AND user_id = ?')
    .run(contentType, clipId, projectId, req.user!.id);

  if (upd.changes === 0) {
    res.status(404).json({ error: 'Clip no encontrado.' });
    return;
  }

  // If changed to grabacion_pantalla, mark that clip's silences as keep + needsReview by default
  const detail = buildProjectDetail(projectId, req.user!.id)!;
  const updatedSilences = detail.project.plan.silences.map((s) => {
    if (s.clipId !== clipId) return s;
    if (contentType === 'grabacion_pantalla') {
      return {
        ...s,
        action: 'keep' as const,
        needsReview: true,
        reason: `Pausa de ${s.duration.toFixed(2)}s en grabación de pantalla conservada para revisión.`,
      };
    }
    return { ...s, needsReview: false };
  });

  const syncedPlan = resyncEditPlan(detail.clips, detail.project.settings, {
    ...detail.project.plan,
    silences: updatedSilences,
  });

  db.prepare('UPDATE projects SET plan_json = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(syncedPlan),
    new Date().toISOString(),
    projectId
  );

  res.json(buildProjectDetail(projectId, req.user!.id));
});

apiRouter.delete('/projects/:id/clips/:clipId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const clipId = String(req.params.clipId);
  const row = db
    .prepare('SELECT * FROM clips WHERE id = ? AND project_id = ? AND user_id = ?')
    .get(clipId, projectId, req.user!.id) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Clip no encontrado.' });
    return;
  }

  const clip = mapClipRow(row);
  db.prepare('DELETE FROM clips WHERE id = ? AND project_id = ? AND user_id = ?').run(clipId, projectId, req.user!.id);

  removeFileSafe(getClipFilePath(req.user!.id, projectId, clip.storedFilename));
  if (clip.thumbFilename) {
    removeFileSafe(getThumbFilePath(req.user!.id, projectId, clip.thumbFilename));
  }

  // Re-index remaining clips and resync timeline
  const remaining = db
    .prepare('SELECT id FROM clips WHERE project_id = ? AND user_id = ? ORDER BY order_index ASC')
    .all(projectId, req.user!.id) as Array<{ id: string }>;
  const stmt = db.prepare('UPDATE clips SET order_index = ? WHERE id = ?');
  remaining.forEach((r, idx) => stmt.run(idx, r.id));

  const detail = buildProjectDetail(projectId, req.user!.id)!;
  const syncedPlan = resyncEditPlan(detail.clips, detail.project.settings, detail.project.plan);
  db.prepare('UPDATE projects SET plan_json = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(syncedPlan),
    new Date().toISOString(),
    projectId
  );

  res.json(buildProjectDetail(projectId, req.user!.id));
});

// Private authenticated media streaming for clips & thumbnails
apiRouter.get('/projects/:id/clips/:clipId/stream', (req: AuthenticatedRequest, res: Response) => {
  const clipId = String(req.params.clipId);
  const projectId = String(req.params.id);
  const userId = resolveUserForMediaRequest(req, clipId);
  if (!userId) {
    res.status(401).json({ error: 'Acceso no autorizado.' });
    return;
  }

  const row = db
    .prepare('SELECT * FROM clips WHERE id = ? AND project_id = ? AND user_id = ?')
    .get(clipId, projectId, userId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Clip no encontrado.' });
    return;
  }
  const clip = mapClipRow(row);
  const filePath = getClipFilePath(userId, projectId, clip.storedFilename);
  streamPrivateMediaFile(req, res, filePath, clip.mimeType || 'video/mp4');
});

apiRouter.get('/projects/:id/clips/:clipId/thumb', (req: AuthenticatedRequest, res: Response) => {
  const clipId = String(req.params.clipId);
  const projectId = String(req.params.id);
  const userId = resolveUserForMediaRequest(req, clipId);
  if (!userId) {
    res.status(401).json({ error: 'Acceso no autorizado.' });
    return;
  }
  const row = db
    .prepare('SELECT thumb_filename FROM clips WHERE id = ? AND project_id = ? AND user_id = ?')
    .get(clipId, projectId, userId) as { thumb_filename?: string } | undefined;
  if (!row?.thumb_filename) {
    res.status(404).end();
    return;
  }
  const thumbPath = getThumbFilePath(userId, projectId, row.thumb_filename);
  streamPrivateMediaFile(req, res, thumbPath, 'image/jpeg');
});

// ---------- Async Jobs (Silences, AI Analysis, Preview, Export) ----------

apiRouter.post('/projects/:id/detect-silences', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const detail = buildProjectDetail(projectId, req.user!.id);
  if (!detail) {
    res.status(404).json({ error: 'Proyecto no encontrado.' });
    return;
  }
  if (!detectSystemCapabilities().ffmpegAvailable) {
    res.status(503).json({ error: 'FFmpeg no disponible en el servidor.' });
    return;
  }
  const { job, deduplicated } = enqueueJob({
    projectId,
    userId: req.user!.id,
    type: 'detect_silences',
    idempotencyKey: `silences:${projectId}`,
  });
  res.status(202).json({ job, deduplicated });
});

apiRouter.post('/projects/:id/analyze', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const detail = buildProjectDetail(projectId, req.user!.id);
  if (!detail) {
    res.status(404).json({ error: 'Proyecto no encontrado.' });
    return;
  }
  const caps = detectSystemCapabilities();
  if (!caps.ffmpegAvailable) {
    res.status(503).json({ error: 'FFmpeg no disponible en el servidor.' });
    return;
  }

  let selectedAi = detail.project.settings.aiAnalysis;
  if (req.body && (req.body.provider || req.body.model)) {
    const parsedAi = AiAnalysisConfigSchema.safeParse({
      provider: req.body.provider || selectedAi.provider,
      model: req.body.model || selectedAi.model,
    });
    if (!parsedAi.success) {
      res.status(400).json({
        error: parsedAi.error.issues[0]?.message || 'Proveedor o modelo de IA no válido.',
      });
      return;
    }
    selectedAi = parsedAi.data;
    const nextSettings: EditSettings = {
      ...detail.project.settings,
      aiAnalysis: selectedAi,
    };
    db.prepare('UPDATE projects SET settings_json = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
      JSON.stringify(nextSettings),
      new Date().toISOString(),
      projectId,
      req.user!.id
    );
  }

  const providerCap = caps.aiProviders.find((p) => p.id === selectedAi.provider);
  const providerMeta = AI_PROVIDER_CATALOG[selectedAi.provider];
  if (!providerCap?.configured) {
    res.status(503).json({
      error: `Falta configurar ${providerMeta.envVarName} en el servidor. Añade tu clave en Settings > Secrets para analizar con ${providerMeta.label}.`,
    });
    return;
  }

  const { job, deduplicated } = enqueueJob({
    projectId,
    userId: req.user!.id,
    type: 'transcribe_and_plan',
    idempotencyKey: `analyze:${projectId}:${selectedAi.provider}:${selectedAi.model}`,
  });
  res.status(202).json({ job, deduplicated });
});

apiRouter.post('/projects/:id/auto-edit', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const detail = buildProjectDetail(projectId, req.user!.id);
  if (!detail) {
    res.status(404).json({ error: 'Proyecto no encontrado.' });
    return;
  }
  if (detail.clips.length === 0) {
    res.status(400).json({ error: 'Sube al menos un video antes de iniciar la edición automática.' });
    return;
  }

  const caps = detectSystemCapabilities();
  if (!caps.ffmpegAvailable || !caps.ffprobeAvailable) {
    res.status(503).json({
      error: 'FFmpeg o ffprobe no están disponibles en el servidor para procesar y exportar el video.',
    });
    return;
  }

  let selectedAi = detail.project.settings.aiAnalysis;
  if (req.body && (req.body.provider || req.body.model)) {
    const parsedAi = AiAnalysisConfigSchema.safeParse({
      provider: req.body.provider || selectedAi.provider,
      model: req.body.model || selectedAi.model,
    });
    if (!parsedAi.success) {
      res.status(400).json({
        error: parsedAi.error.issues[0]?.message || 'Proveedor o modelo de IA no válido.',
      });
      return;
    }
    selectedAi = parsedAi.data;
    const nextSettings: EditSettings = {
      ...detail.project.settings,
      aiAnalysis: selectedAi,
    };
    db.prepare('UPDATE projects SET settings_json = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
      JSON.stringify(nextSettings),
      new Date().toISOString(),
      projectId,
      req.user!.id
    );
  }

  const providerCap = caps.aiProviders.find((p) => p.id === selectedAi.provider);
  const providerMeta = AI_PROVIDER_CATALOG[selectedAi.provider];
  if (!providerCap?.configured) {
    res.status(503).json({
      error: `Falta configurar ${providerMeta.envVarName} en el servidor para usar ${providerMeta.label}. Configura la clave en Settings > Secrets o cambia de proveedor y reintenta sin volver a subir el video.`,
    });
    return;
  }

  const forceReanalyze = Boolean(req.body?.forceReanalyze);
  const { job, deduplicated } = enqueueJob({
    projectId,
    userId: req.user!.id,
    type: 'auto_edit',
    idempotencyKey: `auto_edit:${projectId}`,
    payload: {
      provider: selectedAi.provider,
      model: selectedAi.model,
      forceReanalyze,
    },
    maxAttempts: 1,
  });

  res.status(202).json({ job, deduplicated });
});

apiRouter.post('/projects/:id/render-preview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const detail = buildProjectDetail(projectId, req.user!.id);
  if (!detail) {
    res.status(404).json({ error: 'Proyecto no encontrado.' });
    return;
  }
  if (!detectSystemCapabilities().ffmpegAvailable) {
    res.status(503).json({ error: 'FFmpeg no disponible en el servidor.' });
    return;
  }
  const { job, deduplicated } = enqueueJob({
    projectId,
    userId: req.user!.id,
    type: 'render_preview',
    idempotencyKey: `preview:${projectId}:${detail.project.plan.version}`,
  });
  res.status(202).json({ job, deduplicated });
});

apiRouter.post('/projects/:id/export', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const detail = buildProjectDetail(projectId, req.user!.id);
  if (!detail) {
    res.status(404).json({ error: 'Proyecto no encontrado.' });
    return;
  }
  if (!detectSystemCapabilities().ffmpegAvailable) {
    res.status(503).json({ error: 'FFmpeg no disponible en el servidor.' });
    return;
  }
  const { job, deduplicated } = enqueueJob({
    projectId,
    userId: req.user!.id,
    type: 'render_export',
    idempotencyKey: `export:${projectId}:${detail.project.plan.version}`,
  });
  res.status(202).json({ job, deduplicated });
});

apiRouter.get('/projects/:id/jobs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ jobs: listProjectJobs(String(req.params.id), req.user!.id) });
});

apiRouter.get('/jobs/:jobId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const job = getJobById(String(req.params.jobId));
  if (!job || job.userId !== req.user!.id) {
    res.status(404).json({ error: 'Trabajo no encontrado.' });
    return;
  }
  res.json({ job });
});

apiRouter.post('/jobs/:jobId/cancel', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const job = cancelJob(String(req.params.jobId), req.user!.id);
  if (!job) {
    res.status(404).json({ error: 'Trabajo no encontrado.' });
    return;
  }
  res.json({ job });
});

// Private stream / download for rendered Preview, Final MP4 Export, and SRT
apiRouter.get('/projects/:id/exports/:exportId/stream', (req: AuthenticatedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const exportId = String(req.params.exportId);
  const userId = resolveUserForMediaRequest(req, exportId);
  if (!userId) {
    res.status(401).json({ error: 'Acceso no autorizado.' });
    return;
  }

  const row = db
    .prepare('SELECT * FROM exports WHERE id = ? AND project_id = ? AND user_id = ?')
    .get(exportId, projectId, userId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Archivo exportado no encontrado.' });
    return;
  }
  const exp = mapExportRow(row);
  const filePath = getExportFilePath(userId, projectId, exp.storedFilename);
  const download = req.query.download === '1' ? `andres-ai-editor-${exp.kind}-${exp.id}.mp4` : undefined;
  streamPrivateMediaFile(req, res, filePath, 'video/mp4', download);
});

apiRouter.get('/projects/:id/subtitles.srt', (req: AuthenticatedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const userId = resolveUserForMediaRequest(req, `srt:${projectId}`);
  if (!userId) {
    res.status(401).json({ error: 'Acceso no autorizado.' });
    return;
  }
  const detail = buildProjectDetail(projectId, userId);
  if (!detail) {
    res.status(404).json({ error: 'Proyecto no encontrado.' });
    return;
  }
  const srt = generateSrtContent(detail.project.plan.subtitles, detail.project.settings.subtitles.maxLines);
  res.setHeader('Content-Type', 'application/x-subrip; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="subtitulos-${projectId}.srt"`);
  res.send(srt);
});

// ---------- B-Roll Library & Optional External Stock (Pexels) ----------

const brollUpload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      try {
        const authReq = req as AuthenticatedRequest;
        cb(null, getUserBrollDir(authReq.user!.id));
      } catch (err) {
        cb(err as Error, '');
      }
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.bin';
      cb(null, `broll_${crypto.randomUUID().slice(0, 12)}${ext}`);
    },
  }),
  limits: { fileSize: LIMITS.maxBrollSizeMb * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok =
      file.mimetype.startsWith('image/') ||
      file.mimetype.startsWith('video/') ||
      /\.(mp4|mov|webm|jpg|jpeg|png|webp)$/i.test(file.originalname);
    if (ok) cb(null, true);
    else cb(new Error('Sube imágenes (JPG, PNG, WebP) o videos (MP4, MOV, WebM) para la biblioteca B-roll.'));
  },
});

apiRouter.get('/broll', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM broll_assets WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user!.id) as Record<string, unknown>[];
  res.json({ assets: rows.map(mapBrollRow) });
});

apiRouter.post('/broll', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  brollUpload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) {
      res.status(400).json({ error: uploadErr.message || 'Error subiendo recurso B-roll.' });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Selecciona una imagen o video para subir.' });
      return;
    }

    try {
      const isVideo = file.mimetype.startsWith('video/') || /\.(mp4|mov|webm|mkv)$/i.test(file.originalname);
      let width = 1280;
      let height = 720;
      let duration: number | null = null;
      let thumbFilename: string | null = null;

      if (isVideo) {
        const meta = await probeMedia(file.path);
        width = meta.displayWidth;
        height = meta.displayHeight;
        duration = meta.duration;
        thumbFilename = `thumb_${path.parse(file.filename).name}.jpg`;
        const thumbPath = getBrollFilePath(req.user!.id, thumbFilename);
        try {
          await generateThumbnail(file.path, thumbPath, Math.min(0.5, meta.duration * 0.25));
        } catch {
          thumbFilename = null;
        }
      } else {
        const dims = await probeImageDimensions(file.path);
        width = dims.width;
        height = dims.height;
        thumbFilename = file.filename;
      }

      const id = `brl_${crypto.randomUUID().slice(0, 12)}`;
      const title = String(req.body?.title || path.parse(file.originalname).name).trim().slice(0, 100);
      const description = String(req.body?.description || '').trim().slice(0, 300);
      const rawTags = String(req.body?.tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 15);
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO broll_assets (id, user_id, original_name, stored_filename, thumb_filename, media_type, mime_type, title, tags_json, description, duration, width, height, source, license_info, attribution, source_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'local', 'Propiedad del creador (biblioteca local)', NULL, NULL, ?)`
      ).run(
        id,
        req.user!.id,
        file.originalname,
        file.filename,
        thumbFilename,
        isVideo ? 'video' : 'image',
        file.mimetype || (isVideo ? 'video/mp4' : 'image/jpeg'),
        title,
        JSON.stringify(rawTags),
        description,
        duration,
        width,
        height,
        now
      );

      const created = db.prepare('SELECT * FROM broll_assets WHERE id = ?').get(id) as Record<string, unknown>;
      res.status(201).json({ asset: mapBrollRow(created) });
    } catch (err) {
      removeFileSafe(file.path);
      res.status(400).json({ error: err instanceof Error ? err.message : 'Archivo B-roll inválido.' });
    }
  });
});

apiRouter.patch('/broll/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id);
  const row = db
    .prepare('SELECT * FROM broll_assets WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Recurso B-roll no encontrado.' });
    return;
  }

  const title = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim().slice(0, 100) : String(row.title);
  const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 300) : String(row.description);
  const tags = Array.isArray(req.body?.tags)
    ? (req.body.tags as unknown[]).map((t) => String(t).trim()).filter(Boolean).slice(0, 15)
    : JSON.parse(String(row.tags_json));

  db.prepare('UPDATE broll_assets SET title = ?, description = ?, tags_json = ? WHERE id = ? AND user_id = ?').run(
    title,
    description,
    JSON.stringify(tags),
    id,
    req.user!.id
  );

  const updated = db.prepare('SELECT * FROM broll_assets WHERE id = ?').get(id) as Record<string, unknown>;
  res.json({ asset: mapBrollRow(updated) });
});

apiRouter.delete('/broll/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id);
  const row = db
    .prepare('SELECT * FROM broll_assets WHERE id = ? AND user_id = ?')
    .get(id, req.user!.id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Recurso B-roll no encontrado.' });
    return;
  }
  const asset = mapBrollRow(row);
  db.prepare('DELETE FROM broll_assets WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  removeFileSafe(getBrollFilePath(req.user!.id, asset.storedFilename));
  if (asset.thumbFilename && asset.thumbFilename !== asset.storedFilename) {
    removeFileSafe(getBrollFilePath(req.user!.id, asset.thumbFilename));
  }
  res.json({ deleted: true });
});

apiRouter.get('/broll/:id/file', (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id);
  const userId = resolveUserForMediaRequest(req, id);
  if (!userId) {
    res.status(401).json({ error: 'Acceso no autorizado.' });
    return;
  }
  const row = db
    .prepare('SELECT * FROM broll_assets WHERE id = ? AND user_id = ?')
    .get(id, userId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Recurso no encontrado.' });
    return;
  }
  const asset = mapBrollRow(row);
  const useThumb = req.query.thumb === '1' && asset.thumbFilename;
  const targetFile = useThumb ? asset.thumbFilename! : asset.storedFilename;
  const targetMime = useThumb && asset.mediaType === 'video' ? 'image/jpeg' : asset.mimeType;
  streamPrivateMediaFile(req, res, getBrollFilePath(userId, targetFile), targetMime);
});

// Optional external stock media integration (Pexels API) — strictly honest when unconfigured
apiRouter.get('/broll/external/search', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!isPexelsConfigured()) {
    res.status(503).json({
      error: 'Banco externo Pexels no conectado. Configura PEXELS_API_KEY en las variables del servidor para habilitar búsquedas de stock oficial.',
    });
    return;
  }

  const query = String(req.query.q || '').trim();
  const type = req.query.type === 'video' ? 'video' : 'photo';
  if (!query) {
    res.status(400).json({ error: 'Ingresa un término de búsqueda.' });
    return;
  }

  try {
    const endpoint =
      type === 'video'
        ? `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=8`
        : `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=8`;

    const resp = await fetch(endpoint, {
      headers: { Authorization: process.env.PEXELS_API_KEY! },
    });

    if (!resp.ok) {
      res.status(502).json({ error: `Error consultando API de Pexels (${resp.status}).` });
      return;
    }

    const data = (await resp.json()) as Record<string, unknown>;
    if (type === 'video') {
      const videos = Array.isArray(data.videos) ? (data.videos as Array<Record<string, unknown>>) : [];
      res.json({
        provider: 'Pexels',
        license: 'Pexels License (uso comercial gratuito, atribución recomendada)',
        results: videos.map((v) => {
          const files = Array.isArray(v.video_files) ? (v.video_files as Array<Record<string, unknown>>) : [];
          const hd = files.find((f) => Number(f.height) >= 720 && Number(f.height) <= 1080) || files[0];
          const user = (v.user || {}) as Record<string, unknown>;
          return {
            externalId: String(v.id),
            mediaType: 'video',
            title: `${query} — ${String(user.name || 'Pexels')}`,
            previewImage: String(v.image || ''),
            downloadUrl: String(hd?.link || ''),
            width: Number(hd?.width || v.width || 1280),
            height: Number(hd?.height || v.height || 720),
            duration: Number(v.duration || 5),
            attribution: `Video por ${String(user.name || 'Autor en Pexels')} en Pexels`,
            sourceUrl: String(v.url || ''),
            licenseInfo: 'Pexels License',
          };
        }),
      });
    } else {
      const photos = Array.isArray(data.photos) ? (data.photos as Array<Record<string, unknown>>) : [];
      res.json({
        provider: 'Pexels',
        license: 'Pexels License (uso comercial gratuito, atribución recomendada)',
        results: photos.map((p) => {
          const src = (p.src || {}) as Record<string, unknown>;
          return {
            externalId: String(p.id),
            mediaType: 'image',
            title: String(p.alt || `${query} — Pexels`).slice(0, 90),
            previewImage: String(src.medium || ''),
            downloadUrl: String(src.large2x || src.large || ''),
            width: Number(p.width || 1280),
            height: Number(p.height || 720),
            duration: null,
            attribution: `Foto por ${String(p.photographer || 'Autor en Pexels')} en Pexels`,
            sourceUrl: String(p.url || ''),
            licenseInfo: 'Pexels License',
          };
        }),
      });
    }
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Error de red consultando Pexels.' });
  }
});

const ImportPexelsSchema = z.object({
  downloadUrl: z.string().url(),
  mediaType: z.enum(['image', 'video']),
  title: z.string().min(1).max(100),
  tags: z.array(z.string()).default([]),
  attribution: z.string().max(200),
  licenseInfo: z.string().max(200),
  sourceUrl: z.string().url().optional(),
});

apiRouter.post('/broll/external/import', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!isPexelsConfigured()) {
    res.status(503).json({ error: 'PEXELS_API_KEY no configurada en el servidor.' });
    return;
  }

  const parsed = ImportPexelsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos de importación inválidos.' });
    return;
  }

  // SSRF protection: strictly allow only official Pexels CDN hosts
  let urlObj: URL;
  try {
    urlObj = new URL(parsed.data.downloadUrl);
  } catch {
    res.status(400).json({ error: 'URL inválida.' });
    return;
  }
  const allowedHosts = ['images.pexels.com', 'videos.pexels.com', 'player.vimeo.com'];
  if (urlObj.protocol !== 'https:' || !allowedHosts.some((h) => urlObj.hostname === h || urlObj.hostname.endsWith('.' + h))) {
    res.status(400).json({ error: 'Solo se permiten descargas desde dominios oficiales de Pexels.' });
    return;
  }

  try {
    const resp = await fetch(urlObj.toString());
    if (!resp.ok) {
      res.status(502).json({ error: 'No se pudo descargar el recurso desde Pexels.' });
      return;
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length > LIMITS.maxBrollSizeMb * 1024 * 1024) {
      res.status(400).json({ error: 'El recurso excede el límite de tamaño permitido.' });
      return;
    }

    const ext = parsed.data.mediaType === 'video' ? '.mp4' : '.jpg';
    const storedFilename = `pexels_${crypto.randomUUID().slice(0, 12)}${ext}`;
    const brollDir = getUserBrollDir(req.user!.id);
    const outPath = path.join(brollDir, storedFilename);
    fs.writeFileSync(outPath, buf);

    let width = 1280;
    let height = 720;
    let duration: number | null = null;
    let thumbFilename: string | null = null;

    if (parsed.data.mediaType === 'video') {
      const meta = await probeMedia(outPath);
      width = meta.displayWidth;
      height = meta.displayHeight;
      duration = meta.duration;
      thumbFilename = `thumb_${path.parse(storedFilename).name}.jpg`;
      await generateThumbnail(outPath, path.join(brollDir, thumbFilename), 0.3).catch(() => {
        thumbFilename = null;
      });
    } else {
      const dims = await probeImageDimensions(outPath);
      width = dims.width;
      height = dims.height;
      thumbFilename = storedFilename;
    }

    const id = `brl_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO broll_assets (id, user_id, original_name, stored_filename, thumb_filename, media_type, mime_type, title, tags_json, description, duration, width, height, source, license_info, attribution, source_url, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pexels', ?, ?, ?, ?)`
    ).run(
      id,
      req.user!.id,
      storedFilename,
      storedFilename,
      thumbFilename,
      parsed.data.mediaType,
      parsed.data.mediaType === 'video' ? 'video/mp4' : 'image/jpeg',
      parsed.data.title,
      JSON.stringify(parsed.data.tags),
      parsed.data.attribution,
      duration,
      width,
      height,
      parsed.data.licenseInfo,
      parsed.data.attribution,
      parsed.data.sourceUrl || null,
      now
    );

    const created = db.prepare('SELECT * FROM broll_assets WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ asset: mapBrollRow(created) });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Error importando recurso.' });
  }
});
