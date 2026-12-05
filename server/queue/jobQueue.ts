import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, JOB_LEASE_MS, recoverInterruptedJobs } from '../db.ts';
import { LIMITS } from '../config.ts';
import {
  getBrollFilePath,
  getClipFilePath,
  getExportFilePath,
  getProjectSubdir,
} from '../storage.ts';
import {
  cancelActiveFfmpegProcess,
  detectSilencesFfmpeg,
  extractAudioForTranscription,
  extractSampledFrames,
  renderEditPlan,
} from '../worker/ffmpeg.ts';
import { cancelActiveRemotionRender } from '../worker/remotionRenderer.ts';
import {
  buildSilenceIntervalsForClip,
  resyncEditPlan,
  type RawSilenceDetection,
} from '../worker/timelineMapper.ts';
import { autoFulfillBrollPlacements } from '../ai/brollAutoFetch.ts';
import type { TokenUsage } from '../ai/gemini.ts';
import { transcribeClipForProvider } from '../ai/transcribe.ts';
import { generateEditorialPlanWithSelectedProvider } from '../ai/providers.ts';
import {
  createDefaultSettings,
  type BrollAsset,
  ClipRecord,
  EditPlan,
  EditSettings,
  JobPhase,
  JobRecord,
  JobStatus,
  JobType,
  SilenceInterval,
  SubtitleCue,
} from '../../shared/types.ts';

function rowToJob(row: Record<string, unknown>): JobRecord {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    userId: String(row.user_id),
    type: row.type as JobType,
    status: row.status as JobStatus,
    phase: row.phase as JobPhase,
    progress: typeof row.progress === 'number' ? row.progress : null,
    attempts: Number(row.attempts || 0),
    maxAttempts: Number(row.max_attempts || 2),
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
    error: row.error ? String(row.error) : null,
    resultJson: row.result_json ? JSON.parse(String(row.result_json)) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function getJobById(jobId: string): JobRecord | null {
  const row = db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId) as Record<string, unknown> | undefined;
  return row ? rowToJob(row) : null;
}

export function listProjectJobs(projectId: string, userId: string): JobRecord[] {
  const rows = db
    .prepare('SELECT * FROM jobs WHERE project_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 25')
    .all(projectId, userId) as Record<string, unknown>[];
  return rows.map(rowToJob);
}

export const WORKER_ID = `wrk_${process.pid}_${crypto.randomUUID().slice(0, 8)}`;

export function enqueueJob(params: {
  projectId: string;
  userId: string;
  type: JobType;
  idempotencyKey?: string;
  payload?: Record<string, unknown>;
  maxAttempts?: number;
}): { job: JobRecord; deduplicated: boolean } {
  // Prevent duplicate active jobs for same project + idempotency key, OR overlapping auto_edit/analysis/export
  const existingByKey = params.idempotencyKey
    ? (db
        .prepare(
          `SELECT * FROM jobs WHERE project_id = ? AND user_id = ? AND idempotency_key = ? AND status IN ('queued', 'running') LIMIT 1`
        )
        .get(params.projectId, params.userId, params.idempotencyKey) as Record<string, unknown> | undefined)
    : undefined;

  if (existingByKey) {
    return { job: rowToJob(existingByKey), deduplicated: true };
  }

  // Also prevent starting a second auto_edit or colliding transcribe/export while an auto_edit is active on the project
  const existingCollision =
    params.type === 'auto_edit'
      ? (db
          .prepare(
            `SELECT * FROM jobs WHERE project_id = ? AND user_id = ? AND type IN ('auto_edit', 'transcribe_and_plan', 'render_export') AND status IN ('queued', 'running') LIMIT 1`
          )
          .get(params.projectId, params.userId) as Record<string, unknown> | undefined)
      : (db
          .prepare(
            `SELECT * FROM jobs WHERE project_id = ? AND user_id = ? AND type IN (?, 'auto_edit') AND status IN ('queued', 'running') LIMIT 1`
          )
          .get(params.projectId, params.userId, params.type) as Record<string, unknown> | undefined);

  if (existingCollision) {
    return { job: rowToJob(existingCollision), deduplicated: true };
  }

  const now = new Date().toISOString();
  const id = `job_${crypto.randomUUID().slice(0, 12)}`;
  const initialPhase: JobPhase =
    params.type === 'auto_edit'
      ? 'Transcribiendo'
      : params.type === 'render_preview' || params.type === 'render_export'
        ? 'Generando MP4'
        : 'Analizando';

  db.prepare(
    `INSERT INTO jobs (id, project_id, user_id, type, status, phase, progress, attempts, max_attempts, idempotency_key, payload_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'queued', ?, 0, 0, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.projectId,
    params.userId,
    params.type,
    initialPhase,
    params.maxAttempts ?? (params.type === 'auto_edit' ? 1 : 2),
    params.idempotencyKey || null,
    JSON.stringify(params.payload || {}),
    now,
    now
  );

  // Wake up worker loop promptly
  setImmediate(() => {
    void pollAndRunNextJob();
  });

  return { job: getJobById(id)!, deduplicated: false };
}

export function cancelJob(jobId: string, userId: string): JobRecord | null {
  const row = db
    .prepare('SELECT * FROM jobs WHERE id = ? AND user_id = ?')
    .get(jobId, userId) as Record<string, unknown> | undefined;
  if (!row) return null;

  const status = String(row.status);
  if (status === 'completed' || status === 'failed' || status === 'cancelled') {
    return rowToJob(row);
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE jobs SET status = 'cancelled', phase = 'Error', error = 'Cancelado por el usuario.', updated_at = ? WHERE id = ?`
  ).run(now, jobId);

  cancelActiveFfmpegProcess(jobId);
  cancelActiveRemotionRender(jobId);
  return getJobById(jobId);
}

function isJobCancelled(jobId: string): boolean {
  const row = db.prepare('SELECT status FROM jobs WHERE id = ?').get(jobId) as { status?: string } | undefined;
  return !row || row.status === 'cancelled';
}

function updateJobProgress(jobId: string, phase: JobPhase, progress: number | null): void {
  if (isJobCancelled(jobId)) return;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const leaseIso = new Date(now + JOB_LEASE_MS).toISOString();
  db.prepare(
    `UPDATE jobs SET phase = ?, progress = ?, heartbeat_at = ?, lease_expires_at = ?, updated_at = ? WHERE id = ? AND status = 'running'`
  ).run(phase, progress, nowIso, leaseIso, nowIso, jobId);
}

function startLeaseHeartbeat(jobId: string): () => void {
  const timer = setInterval(() => {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const leaseIso = new Date(now + JOB_LEASE_MS).toISOString();
    try {
      db.prepare(
        `UPDATE jobs SET heartbeat_at = ?, lease_expires_at = ? WHERE id = ? AND status = 'running' AND worker_id = ?`
      ).run(nowIso, leaseIso, jobId, WORKER_ID);
    } catch {
      // ignore transient sqlite busy
    }
  }, 10_000);
  timer.unref?.();
  return () => clearInterval(timer);
}

function recordUsage(params: {
  projectId: string;
  userId: string;
  kind: 'ai' | 'ffmpeg';
  usage?: TokenUsage;
  ffmpegSeconds?: number;
}): void {
  db.prepare(
    `INSERT INTO usage_logs (id, project_id, user_id, kind, model, prompt_tokens, output_tokens, total_tokens, ffmpeg_seconds, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `usg_${crypto.randomUUID().slice(0, 10)}`,
    params.projectId,
    params.userId,
    params.kind,
    params.usage?.model || null,
    params.usage?.promptTokens || 0,
    params.usage?.outputTokens || 0,
    params.usage?.totalTokens || 0,
    params.ffmpegSeconds || 0,
    new Date().toISOString()
  );
}

function loadProjectBundle(projectId: string, userId: string): {
  settings: EditSettings;
  plan: EditPlan;
  clips: ClipRecord[];
  brollAssets: BrollAsset[];
} {
  const projRow = db
    .prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?')
    .get(projectId, userId) as Record<string, unknown> | undefined;
  if (!projRow) throw new Error('Proyecto no encontrado.');

  const clipRows = db
    .prepare('SELECT * FROM clips WHERE project_id = ? AND user_id = ? ORDER BY order_index ASC')
    .all(projectId, userId) as Record<string, unknown>[];

  const clips: ClipRecord[] = clipRows.map((r) => ({
    id: String(r.id),
    projectId: String(r.project_id),
    userId: String(r.user_id),
    orderIndex: Number(r.order_index),
    originalName: String(r.original_name),
    storedFilename: String(r.stored_filename),
    thumbFilename: r.thumb_filename ? String(r.thumb_filename) : null,
    mimeType: String(r.mime_type),
    contentType: r.content_type as ClipRecord['contentType'],
    contentTypeManual: Boolean(r.content_type_manual),
    metadata: JSON.parse(String(r.metadata_json)),
    createdAt: String(r.created_at),
  }));

  const brollRows = db
    .prepare('SELECT * FROM broll_assets WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId) as Record<string, unknown>[];

  const brollAssets: BrollAsset[] = brollRows.map((r) => ({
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
  }));

  const rawSettings = JSON.parse(String(projRow.settings_json)) as EditSettings;
  const defaults = createDefaultSettings(rawSettings.preset || 'tutorial_educativo');
  const hydratedSettings: EditSettings = {
    ...defaults,
    ...rawSettings,
    motionGraphics: {
      ...defaults.motionGraphics,
      ...(rawSettings.motionGraphics || {}),
    },
    aiAnalysis: {
      ...defaults.aiAnalysis,
      ...(rawSettings.aiAnalysis || {}),
    },
  };

  return {
    settings: hydratedSettings,
    plan: JSON.parse(String(projRow.plan_json)) as EditPlan,
    clips,
    brollAssets,
  };
}

function saveProjectState(projectId: string, settings: EditSettings, plan: EditPlan): void {
  db.prepare('UPDATE projects SET settings_json = ?, plan_json = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(settings),
    JSON.stringify(plan),
    new Date().toISOString(),
    projectId
  );
}

async function runDetectSilencesJob(job: JobRecord): Promise<Record<string, unknown>> {
  const { settings, plan, clips } = loadProjectBundle(job.projectId, job.userId);
  if (clips.length === 0) {
    throw new Error('Sube al menos un video antes de analizar silencios.');
  }

  const startedAt = Date.now();
  const existingMap = new Map<string, SilenceInterval>();
  for (const s of plan.silences) {
    existingMap.set(`${s.clipId}:${s.start.toFixed(1)}:${s.end.toFixed(1)}`, s);
  }

  const allSilences: SilenceInterval[] = [];
  for (let i = 0; i < clips.length; i++) {
    if (isJobCancelled(job.id)) throw new Error('Trabajo cancelado por el usuario.');
    const clip = clips[i];
    updateJobProgress(job.id, 'Analizando', Math.round((i / clips.length) * 90));

    if (!clip.metadata.hasAudio) continue;

    const clipPath = getClipFilePath(job.userId, job.projectId, clip.storedFilename);
    const raw = await detectSilencesFfmpeg(
      clipPath,
      settings.silences.noiseDb,
      Math.max(0.2, settings.silences.minSilenceSec * 0.75)
    );

    const intervals = buildSilenceIntervalsForClip(clip, raw, settings.silences, existingMap);
    allSilences.push(...intervals);
  }

  const updatedPlan = resyncEditPlan(clips, settings, {
    ...plan,
    silences: allSilences,
  });

  saveProjectState(job.projectId, settings, updatedPlan);
  recordUsage({
    projectId: job.projectId,
    userId: job.userId,
    kind: 'ffmpeg',
    ffmpegSeconds: Math.round(((Date.now() - startedAt) / 1000) * 100) / 100,
  });

  return {
    silencesDetected: allSilences.length,
    totalOriginalDuration: updatedPlan.totalOriginalDuration,
    totalEditedDuration: updatedPlan.totalEditedDuration,
  };
}

function applyIntentionalPauseProtection(
  silences: SilenceInterval[],
  intentionalPauses: Array<{ clipId: string; start: number; end: number; reason: string }>
): SilenceInterval[] {
  if (intentionalPauses.length === 0) return silences;
  return silences.map((s) => {
    const match = intentionalPauses.find(
      (p) => p.clipId === s.clipId && !(s.end < p.start - 0.35 || s.start > p.end + 0.35)
    );
    if (!match) return s;
    return {
      ...s,
      action: 'keep',
      needsReview: false,
      reason: `Pausa intencional preservada: ${match.reason}`,
    };
  });
}

async function runTranscribeAndPlanPipeline(
  job: JobRecord,
  options?: {
    progressScale?: { start: number; end: number };
    reuseExistingTranscript?: boolean;
    skipIfPlanReady?: boolean;
  }
): Promise<Record<string, unknown>> {
  const { settings, plan, clips, brollAssets } = loadProjectBundle(job.projectId, job.userId);
  if (clips.length === 0) {
    throw new Error('Sube al menos un video antes de ejecutar el análisis con IA.');
  }

  const pStart = options?.progressScale?.start ?? 0;
  const pEnd = options?.progressScale?.end ?? 100;
  const mapPct = (localPct: number) =>
    Math.max(pStart, Math.min(pEnd, Math.round(pStart + ((pEnd - pStart) * localPct) / 100)));

  // If retrying an auto_edit whose AI plan already succeeded for these exact clips, avoid re-charging AI
  const allClipsTranscribed = clips.every(
    (c) => !c.metadata.hasAudio || typeof plan.rawTranscriptByClip?.[c.id] === 'string'
  );
  const planHasContent =
    Boolean(plan.analysisModel) &&
    allClipsTranscribed &&
    (plan.subtitles.length > 0 || plan.decisions.length > 0 || plan.motionGraphics.length > 0);

  if (options?.skipIfPlanReady && planHasContent) {
    updateJobProgress(job.id, 'Preparando la edición', mapPct(95));
    return {
      reusedExistingPlan: true,
      subtitlesCount: plan.subtitles.length,
      titlesCount: plan.titles.length,
      zoomsCount: plan.zooms.length,
      brollCount: plan.brollPlacements.length,
      motionGraphicsCount: plan.motionGraphics.length,
      silencesCount: plan.silences.length,
    };
  }

  const workDir = path.join(getProjectSubdir(job.userId, job.projectId, 'work'), job.id);
  fs.mkdirSync(workDir, { recursive: true });

  const ffmpegStart = Date.now();
  const rawSilencesByClip = new Map<string, RawSilenceDetection[]>();
  const existingMap = new Map<string, SilenceInterval>();
  for (const s of plan.silences) {
    existingMap.set(`${s.clipId}:${s.start.toFixed(1)}:${s.end.toFixed(1)}`, s);
  }

  // Phase 1: Real audio silence analysis + keyframe extraction
  updateJobProgress(job.id, 'Transcribiendo', mapPct(8));
  const allSilences: SilenceInterval[] = [];
  const framesByClip = new Map<string, Array<{ timeSec: number; filePath: string }>>();

  for (let i = 0; i < clips.length; i++) {
    if (isJobCancelled(job.id)) throw new Error('Trabajo cancelado por el usuario.');
    const clip = clips[i];
    const clipPath = getClipFilePath(job.userId, job.projectId, clip.storedFilename);

    if (clip.metadata.hasAudio) {
      const raw = await detectSilencesFfmpeg(
        clipPath,
        settings.silences.noiseDb,
        Math.max(0.2, settings.silences.minSilenceSec * 0.75)
      );
      rawSilencesByClip.set(clip.id, raw);
      allSilences.push(...buildSilenceIntervalsForClip(clip, raw, settings.silences, existingMap));
    } else {
      rawSilencesByClip.set(clip.id, []);
    }

    const frameCount = Math.min(10, Math.max(4, Math.ceil(clip.metadata.duration / 12)));
    const frames = await extractSampledFrames(
      clipPath,
      clip.metadata.duration,
      path.join(workDir, `frames_${clip.id}`),
      frameCount
    );
    framesByClip.set(clip.id, frames);
    updateJobProgress(job.id, 'Transcribiendo', mapPct(8 + Math.round(((i + 1) / clips.length) * 18)));
  }

  // Phase 2: Real audio transcription (reuse cached transcript if retrying after an AI editorial error)
  updateJobProgress(job.id, 'Transcribiendo', mapPct(28));
  let allCues: SubtitleCue[] = [];
  let rawTranscriptByClip: Record<string, string> = {};
  let transcribeModelUsed: string | null = plan.transcribeModel || null;

  if (options?.reuseExistingTranscript && allClipsTranscribed && plan.subtitles.length > 0) {
    allCues = plan.subtitles;
    rawTranscriptByClip = { ...plan.rawTranscriptByClip };
    updateJobProgress(job.id, 'Transcribiendo', mapPct(58));
  } else {
    for (let i = 0; i < clips.length; i++) {
      if (isJobCancelled(job.id)) throw new Error('Trabajo cancelado por el usuario.');
      const clip = clips[i];
      if (!clip.metadata.hasAudio) {
        rawTranscriptByClip[clip.id] = '';
        continue;
      }

      const clipPath = getClipFilePath(job.userId, job.projectId, clip.storedFilename);
      const audioOut = path.join(workDir, `audio_${clip.id}.mp3`);
      await extractAudioForTranscription(clipPath, audioOut);

      const tResult = await transcribeClipForProvider({
        provider: settings.aiAnalysis.provider,
        clip,
        audioMp3Path: audioOut,
        rawSilences: rawSilencesByClip.get(clip.id) || [],
      });

      transcribeModelUsed = tResult.transcribeModel;
      rawTranscriptByClip[clip.id] = tResult.transcriptText;
      allCues.push(...tResult.cues);

      for (const u of tResult.usages) {
        recordUsage({ projectId: job.projectId, userId: job.userId, kind: 'ai', usage: u });
      }
      updateJobProgress(job.id, 'Transcribiendo', mapPct(28 + Math.round(((i + 1) / clips.length) * 32)));
    }

    // Checkpoint transcript & silences immediately so a provider failure in Phase 3 doesn't waste transcription
    const checkpointPlan = resyncEditPlan(clips, settings, {
      ...plan,
      silences: allSilences,
      subtitles: allCues,
      rawTranscriptByClip,
      transcribeModel: transcribeModelUsed,
    });
    saveProjectState(job.projectId, settings, checkpointPlan);
  }

  // Phase 3: Structured Editorial Plan with selected AI provider (DeepSeek / Gemini / OpenAI / Claude)
  updateJobProgress(job.id, 'Preparando la edición', mapPct(66));
  if (isJobCancelled(job.id)) throw new Error('Trabajo cancelado por el usuario.');

  const editorial = await generateEditorialPlanWithSelectedProvider({
    clips,
    settings,
    cues: allCues,
    framesByClip,
    brollLibrary: brollAssets,
  });

  recordUsage({ projectId: job.projectId, userId: job.userId, kind: 'ai', usage: editorial.usage });

  // Update non-manual clip content types and re-evaluate screen-recording silence protection
  const updatedClips = [...clips];
  for (const upd of editorial.clipContentTypeUpdates) {
    db.prepare('UPDATE clips SET content_type = ? WHERE id = ? AND content_type_manual = 0').run(
      upd.contentType,
      upd.clipId
    );
    const idx = updatedClips.findIndex((c) => c.id === upd.clipId);
    if (idx >= 0 && !updatedClips[idx].contentTypeManual) {
      updatedClips[idx] = { ...updatedClips[idx], contentType: upd.contentType };
    }
  }

  // Re-apply silence rules + protect intentional pauses before punchlines
  let finalSilences: SilenceInterval[] = [];
  for (const clip of updatedClips) {
    const raw = rawSilencesByClip.get(clip.id) || [];
    finalSilences.push(...buildSilenceIntervalsForClip(clip, raw, settings.silences, existingMap));
  }
  finalSilences = applyIntentionalPauseProtection(finalSilences, editorial.intentionalPauseWindows || []);

  // Phase 3b: Auto-fetch & attach real licensed stock B-roll assets for every AI B-roll moment
  updateJobProgress(job.id, 'Preparando la edición', mapPct(84));
  if (isJobCancelled(job.id)) throw new Error('Trabajo cancelado por el usuario.');

  const brollResult = await autoFulfillBrollPlacements({
    userId: job.userId,
    placements: editorial.brollPlacements,
    existingLibrary: brollAssets,
    brollEnabled: settings.broll.enabled,
  });

  // Apply AI importantWords onto synchronized subtitle cues so highlighted subtitles come alive
  const importantSet = new Set(
    (editorial.importantWords || [])
      .map((w) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, ''))
      .filter((w) => w.length >= 3)
  );
  const enrichedCues = allCues.map((cue) => {
    if (cue.highlightedWords.length > 0 || importantSet.size === 0) return cue;
    const matchedWords: string[] = [];
    for (const rawWord of cue.text.split(/\s+/)) {
      const clean = rawWord.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
      if (clean && importantSet.has(clean)) {
        matchedWords.push(rawWord.replace(/[.,!?¿¡;:()"]/g, ''));
        if (matchedWords.length >= 2) break;
      }
    }
    return matchedWords.length > 0 ? { ...cue, highlightedWords: matchedWords } : cue;
  });

  const nextSettings: EditSettings = {
    ...settings,
    subtitles: {
      ...settings.subtitles,
      suggestedPosition: editorial.suggestedSubtitlePosition,
      suggestedReason: editorial.suggestedSubtitleReason,
    },
  };

  const nextPlan = resyncEditPlan(updatedClips, nextSettings, {
    ...plan,
    hasWordLevelAlignment: false,
    silences: finalSilences,
    subtitles: enrichedCues,
    titles: editorial.titles,
    zooms: editorial.zooms,
    brollPlacements: brollResult.placements,
    motionGraphics: editorial.motionGraphics,
    rawTranscriptByClip,
    analysisModel: editorial.model,
    transcribeModel: transcribeModelUsed,
  });

  saveProjectState(job.projectId, nextSettings, nextPlan);

  recordUsage({
    projectId: job.projectId,
    userId: job.userId,
    kind: 'ffmpeg',
    ffmpegSeconds: Math.round(((Date.now() - ffmpegStart) / 1000) * 100) / 100,
  });

  try {
    fs.rmSync(workDir, { recursive: true, force: true });
  } catch {
    // ignore
  }

  return {
    subtitlesCount: nextPlan.subtitles.length,
    titlesCount: nextPlan.titles.length,
    zoomsCount: nextPlan.zooms.length,
    brollCount: nextPlan.brollPlacements.length,
    brollMatchedCount: nextPlan.brollPlacements.filter((b) => b.status === 'matched').length,
    brollAutoImportedCount: brollResult.importedAssets.length,
    motionGraphicsCount: nextPlan.motionGraphics.length,
    silencesCount: nextPlan.silences.length,
    intentionalPausesPreserved: (editorial.intentionalPauseWindows || []).length,
    protectedVisualRangesCount: (editorial.protectedVisualRanges || []).length,
  };
}

async function runTranscribeAndPlanJob(job: JobRecord): Promise<Record<string, unknown>> {
  return runTranscribeAndPlanPipeline(job, {
    progressScale: { start: 0, end: 100 },
    reuseExistingTranscript: false,
    skipIfPlanReady: false,
  });
}

async function runRenderJob(
  job: JobRecord,
  kind: 'preview' | 'export',
  options?: { progressScale?: { start: number; end: number }; phaseLabel?: JobPhase }
): Promise<Record<string, unknown>> {
  const { settings, plan, clips, brollAssets } = loadProjectBundle(job.projectId, job.userId);
  if (clips.length === 0) {
    throw new Error('No hay videos en este proyecto para renderizar.');
  }

  const pStart = options?.progressScale?.start ?? 0;
  const pEnd = options?.progressScale?.end ?? 100;
  const phaseLabel: JobPhase = options?.phaseLabel || (kind === 'export' ? 'Generando MP4' : 'Renderizando');
  const mapPct = (localPct: number) =>
    Math.max(pStart, Math.min(pEnd, Math.round(pStart + ((pEnd - pStart) * localPct) / 100)));

  // Always ensure plan is freshly synchronized before rendering
  const syncedPlan = resyncEditPlan(clips, settings, plan);
  saveProjectState(job.projectId, settings, syncedPlan);

  const clipPaths = new Map<string, string>();
  for (const c of clips) {
    clipPaths.set(c.id, getClipFilePath(job.userId, job.projectId, c.storedFilename));
  }

  const brollMap = new Map<string, { asset: BrollAsset; filePath: string }>();
  for (const asset of brollAssets) {
    brollMap.set(asset.id, { asset, filePath: getBrollFilePath(job.userId, asset.storedFilename) });
  }

  const exportId = `exp_${crypto.randomUUID().slice(0, 12)}`;
  const mp4Filename = `${kind}_${exportId}.mp4`;
  const srtFilename = `${kind}_${exportId}.srt`;
  const exportsDir = getProjectSubdir(job.userId, job.projectId, 'exports');
  const workDir = path.join(getProjectSubdir(job.userId, job.projectId, 'work'), job.id);
  const outputMp4Path = getExportFilePath(job.userId, job.projectId, mp4Filename);
  const outputSrtPath = path.join(exportsDir, srtFilename);

  updateJobProgress(job.id, phaseLabel, mapPct(2));

  const { verification, ffmpegSeconds } = await renderEditPlan({
    jobId: job.id,
    kind,
    clips,
    clipPaths,
    brollAssets: brollMap,
    settings,
    plan: syncedPlan,
    workDir,
    outputMp4Path,
    outputSrtPath,
    onProgress: (pct) => updateJobProgress(job.id, phaseLabel, mapPct(pct)),
  });

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO exports (id, project_id, user_id, job_id, kind, stored_filename, srt_filename, verification_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    exportId,
    job.projectId,
    job.userId,
    job.id,
    kind,
    mp4Filename,
    srtFilename,
    JSON.stringify(verification),
    now
  );

  if (kind === 'preview') {
    db.prepare('UPDATE projects SET preview_export_id = ?, updated_at = ? WHERE id = ?').run(exportId, now, job.projectId);
  } else {
    db.prepare('UPDATE projects SET latest_export_id = ?, updated_at = ? WHERE id = ?').run(exportId, now, job.projectId);
  }

  recordUsage({
    projectId: job.projectId,
    userId: job.userId,
    kind: 'ffmpeg',
    ffmpegSeconds,
  });

  try {
    fs.rmSync(workDir, { recursive: true, force: true });
  } catch {
    // ignore
  }

  return {
    exportId,
    kind,
    verification,
    ffmpegSeconds,
  };
}

async function runAutoEditJob(job: JobRecord): Promise<Record<string, unknown>> {
  const rawPayloadRow = db.prepare('SELECT payload_json FROM jobs WHERE id = ?').get(job.id) as
    | { payload_json?: string }
    | undefined;
  let payload: Record<string, unknown> = {};
  try {
    payload = rawPayloadRow?.payload_json ? JSON.parse(rawPayloadRow.payload_json) : {};
  } catch {
    payload = {};
  }

  const forceReanalyze = Boolean(payload.forceReanalyze);

  // Chained phases 1-3: Transcribiendo + Preparando la edición (0% -> 58%)
  const analysisResult = await runTranscribeAndPlanPipeline(job, {
    progressScale: { start: 2, end: 58 },
    reuseExistingTranscript: !forceReanalyze,
    skipIfPlanReady: !forceReanalyze,
  });

  if (isJobCancelled(job.id)) {
    throw new Error('Trabajo cancelado por el usuario.');
  }

  // Chained phase 4: Generando MP4 (60% -> 99%)
  const renderResult = await runRenderJob(job, 'export', {
    progressScale: { start: 60, end: 99 },
    phaseLabel: 'Generando MP4',
  });

  return {
    ...analysisResult,
    ...renderResult,
    chainedAutoEdit: true,
  };
}

let activeWorkers = 0;
let loopStarted = false;
let lastLeaseSweepAt = 0;

function isNonRetryableError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('cancelado') ||
    lower.includes('gemini_api_key') ||
    lower.includes('deepseek_api_key') ||
    lower.includes('openai_api_key') ||
    lower.includes('anthropic_api_key') ||
    lower.includes('falta configurar') ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('invalid_api_key') ||
    lower.includes('unauthorized') ||
    lower.includes('401') ||
    lower.includes('402') ||
    lower.includes('403') ||
    lower.includes('insufficient') ||
    lower.includes('créditos') ||
    lower.includes('saldo') ||
    lower.includes('prepayment') ||
    lower.includes('no encontrado') ||
    lower.includes('sube al menos') ||
    lower.includes('remotion')
  );
}

async function pollAndRunNextJob(): Promise<void> {
  if (activeWorkers >= LIMITS.workerConcurrency) return;

  // Periodically sweep truly expired worker leases without touching live workers or queued jobs
  const nowMs = Date.now();
  if (nowMs - lastLeaseSweepAt > 20_000) {
    lastLeaseSweepAt = nowMs;
    try {
      recoverInterruptedJobs();
    } catch {
      // ignore transient sqlite busy
    }
  }

  const row = db
    .prepare(`SELECT * FROM jobs WHERE status = 'queued' ORDER BY created_at ASC LIMIT 1`)
    .get() as Record<string, unknown> | undefined;

  if (!row) return;

  const jobId = String(row.id);
  const nowIso = new Date(nowMs).toISOString();
  const leaseIso = new Date(nowMs + JOB_LEASE_MS).toISOString();
  const claim = db
    .prepare(
      `UPDATE jobs
       SET status = 'running',
           attempts = attempts + 1,
           worker_id = ?,
           heartbeat_at = ?,
           lease_expires_at = ?,
           updated_at = ?
       WHERE id = ? AND status = 'queued'`
    )
    .run(WORKER_ID, nowIso, leaseIso, nowIso, jobId);

  if (claim.changes === 0) return;

  activeWorkers++;
  const job = getJobById(jobId)!;
  const stopHeartbeat = startLeaseHeartbeat(jobId);

  try {
    let result: Record<string, unknown>;
    if (job.type === 'detect_silences') {
      result = await runDetectSilencesJob(job);
    } else if (job.type === 'transcribe_and_plan') {
      result = await runTranscribeAndPlanJob(job);
    } else if (job.type === 'render_preview') {
      result = await runRenderJob(job, 'preview');
    } else if (job.type === 'render_export') {
      result = await runRenderJob(job, 'export');
    } else if (job.type === 'auto_edit') {
      result = await runAutoEditJob(job);
    } else {
      throw new Error(`Tipo de trabajo desconocido: ${job.type}`);
    }

    if (!isJobCancelled(job.id)) {
      const donePhase: JobPhase = job.type === 'auto_edit' || job.type === 'render_export' ? 'Listo' : 'Completado';
      db.prepare(
        `UPDATE jobs
         SET status = 'completed',
             phase = ?,
             progress = 100,
             result_json = ?,
             error = NULL,
             worker_id = NULL,
             lease_expires_at = NULL,
             updated_at = ?
         WHERE id = ?`
      ).run(donePhase, JSON.stringify(result), new Date().toISOString(), job.id);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error inesperado en el worker.';
    if (!isJobCancelled(job.id)) {
      const latest = getJobById(job.id);
      const canRetry =
        latest && latest.attempts < latest.maxAttempts && !isNonRetryableError(message);

      if (canRetry) {
        db.prepare(
          `UPDATE jobs
           SET status = 'queued',
               phase = 'Preparando la edición',
               error = ?,
               worker_id = NULL,
               lease_expires_at = NULL,
               updated_at = ?
           WHERE id = ?`
        ).run(`Reintento automático tras error: ${message}`, new Date().toISOString(), job.id);
      } else {
        db.prepare(
          `UPDATE jobs
           SET status = 'failed',
               phase = 'Error',
               error = ?,
               worker_id = NULL,
               lease_expires_at = NULL,
               updated_at = ?
           WHERE id = ?`
        ).run(message, new Date().toISOString(), job.id);
      }
    }
  } finally {
    stopHeartbeat();
    activeWorkers--;
    setImmediate(() => {
      void pollAndRunNextJob();
    });
  }
}

export function startJobWorkerLoop(): void {
  if (loopStarted) return;
  loopStarted = true;
  setInterval(() => {
    void pollAndRunNextJob();
  }, 1000);
  void pollAndRunNextJob();
}
