import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Download,
  SlidersHorizontal,
  Loader2,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Ban,
  Sparkles,
  Info,
} from 'lucide-react';
import { HeaderModelMenu } from './HeaderModelMenu';
import { formatBytes, formatTimecode, getSignedMediaToken } from '../lib/api';
import type {
  AiAnalysisConfig,
  JobRecord,
  ProjectDetailResponse,
  SystemCapabilities,
} from '../../shared/types';

interface SimpleJobViewProps {
  detail: ProjectDetailResponse;
  capabilities: SystemCapabilities | null;
  immediateError: string | null;
  retrying: boolean;
  onBackHome: () => void;
  onOpenAdvancedEditor: () => void;
  onChangeAiConfig: (next: AiAnalysisConfig) => Promise<void>;
  onRefreshCapabilities: () => Promise<void>;
  onRetryAutoEdit: (forceReanalyze?: boolean) => Promise<void>;
  onCancelJob: (jobId: string) => Promise<void>;
}

const PIPELINE_STEPS = [
  { key: 'upload', label: 'Subiendo video' },
  { key: 'transcribe', label: 'Transcribiendo' },
  { key: 'plan', label: 'Preparando la edición' },
  { key: 'render', label: 'Generando MP4' },
  { key: 'done', label: 'Listo' },
] as const;

function resolveCurrentStepIndex(job: JobRecord | null, hasExport: boolean): number {
  if (!job) return hasExport ? 4 : 1;
  if (job.status === 'completed') return 4;
  switch (job.phase) {
    case 'Subiendo':
    case 'Subiendo video':
      return 0;
    case 'Analizando':
    case 'Transcribiendo':
      return 1;
    case 'Preparando edición':
    case 'Preparando la edición':
      return 2;
    case 'Renderizando':
    case 'Generando MP4':
      return 3;
    case 'Completado':
    case 'Listo':
      return 4;
    default:
      return 1;
  }
}

function normalizePhaseLabel(job: JobRecord): string {
  if (job.phase === 'Preparando edición') return 'Preparando la edición';
  if (job.phase === 'Renderizando') return 'Generando MP4';
  if (job.phase === 'Analizando') return 'Transcribiendo';
  if (job.phase === 'Completado') return 'Listo';
  return job.phase;
}

export function SimpleJobView({
  detail,
  capabilities,
  immediateError,
  retrying,
  onBackHome,
  onOpenAdvancedEditor,
  onChangeAiConfig,
  onRefreshCapabilities,
  onRetryAutoEdit,
  onCancelJob,
}: SimpleJobViewProps) {
  const { project, clips, jobs, exports: projectExports } = detail;

  const activeJob = jobs.find((j) => j.status === 'queued' || j.status === 'running') || null;
  const latestJob = jobs[0] || null;
  const latestExport =
    projectExports.find((e) => e.id === project.latestExportId && e.kind === 'export') ||
    projectExports.find((e) => e.kind === 'export') ||
    null;

  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!latestExport) {
      setVideoSrc(null);
      return;
    }
    void getSignedMediaToken(latestExport.id)
      .then((token) => {
        if (!cancelled) {
          setVideoSrc(
            `/api/projects/${project.id}/exports/${latestExport.id}/stream?token=${encodeURIComponent(token)}`
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVideoSrc(`/api/projects/${project.id}/exports/${latestExport.id}/stream`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [project.id, latestExport?.id]);

  const handleDownloadMp4 = async () => {
    if (!latestExport) return;
    setDownloading(true);
    try {
      const token = await getSignedMediaToken(latestExport.id);
      const url = `/api/projects/${project.id}/exports/${latestExport.id}/stream?download=1&token=${encodeURIComponent(token)}`;
      const a = document.createElement('a');
      a.href = url;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      setDownloading(false);
    }
  };

  const hasError = !activeJob && (Boolean(immediateError) || latestJob?.status === 'failed');
  const errorMessage = immediateError || (latestJob?.status === 'failed' ? latestJob.error : null);
  const isFinished = !activeJob && !hasError && Boolean(latestExport);
  const activeStepIdx = resolveCurrentStepIndex(activeJob, Boolean(latestExport));

  return (
    <div className="min-h-screen bg-[#0B0F19] text-[#F1F5F9] flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-800/80 bg-[#0E1320]">
        <div className="max-w-5xl mx-auto px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Mis videos</span>
            </button>
            <span className="text-slate-600" aria-hidden="true">/</span>
            <span className="text-sm font-semibold text-white truncate">{project.name}</span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <HeaderModelMenu
              value={project.settings.aiAnalysis}
              capabilities={capabilities}
              onChange={(next) => void onChangeAiConfig(next)}
              onRefreshCapabilities={onRefreshCapabilities}
            />
            <button
              type="button"
              onClick={onOpenAdvancedEditor}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#182032] hover:bg-[#232E47] border border-slate-700/80 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Ajustar edición</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-10 flex flex-col justify-center">
        {/* STATE 1: Processing */}
        {activeJob && (
          <motion.section
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            className="bg-[#111827] border border-slate-800 rounded-xl p-6 sm:p-8 space-y-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <Loader2 className="w-5 h-5 text-[#60A5FA] animate-spin shrink-0" />
                  <h1 className="text-lg font-semibold text-white">
                    {normalizePhaseLabel(activeJob)}
                  </h1>
                  {activeJob.progress !== null && (
                    <span className="text-sm font-mono-tabular font-semibold text-[#60A5FA]">
                      {Math.round(activeJob.progress)}%
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400">
                  El servidor encadena transcripción, edición editorial y exportación MP4 automáticamente.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onCancelJob(activeJob.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950/50 border border-rose-800/80 text-xs text-rose-200 hover:bg-rose-900/70 whitespace-nowrap shrink-0"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>Cancelar</span>
              </button>
            </div>

            <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#3B82F6] transition-all duration-300"
                style={{ width: `${Math.max(4, activeJob.progress || 0)}%` }}
              />
            </div>

            {/* Clean Step List */}
            <ol className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2">
              {PIPELINE_STEPS.map((st, idx) => {
                const done = idx < activeStepIdx;
                const current = idx === activeStepIdx;
                return (
                  <li
                    key={st.key}
                    className={`px-3 py-2.5 rounded-lg border text-xs flex items-center gap-2 ${
                      current
                        ? 'bg-[#131C31] border-[#3B82F6]/80 text-white font-semibold'
                        : done
                          ? 'bg-[#0E1320] border-slate-800 text-emerald-400'
                          : 'bg-[#0E1320] border-slate-800/60 text-slate-500'
                    }`}
                  >
                    {done ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : current ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[#60A5FA]" />
                    ) : (
                      <span className="w-3.5 text-center font-mono-tabular text-[11px]">{idx + 1}</span>
                    )}
                    <span className="truncate">{st.label}</span>
                  </li>
                );
              })}
            </ol>

            <p className="text-xs text-slate-400 border-t border-slate-800/80 pt-4">
              Tu video ya está guardado en el servidor. Puedes cerrar o recargar esta pestaña y volver a este mismo trabajo desde <strong className="text-slate-200 font-medium">Mis videos</strong>.
            </p>
          </motion.section>
        )}

        {/* STATE 2: Provider / Render Error with Retry without Re-upload */}
        {hasError && (
          <motion.section
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            className="bg-[#111827] border border-rose-900/70 rounded-xl p-6 sm:p-8 space-y-5"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1.5 min-w-0">
                <h1 className="text-base font-semibold text-white">
                  No se pudo completar la edición automática
                </h1>
                <p className="text-sm text-rose-200/90 leading-relaxed">
                  {errorMessage || 'Ocurrió un error con el proveedor de IA o durante la generación del MP4.'}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-lg bg-[#0E1320] border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-slate-300 space-y-0.5">
                <div className="font-medium text-white">Tu video ya está subido ({clips[0]?.originalName || project.name})</div>
                <div className="text-slate-400">
                  Verifica o cambia el proveedor/modelo de IA arriba y reintenta sin volver a subir el archivo.
                </div>
              </div>
              <HeaderModelMenu
                value={project.settings.aiAnalysis}
                capabilities={capabilities}
                onChange={(next) => void onChangeAiConfig(next)}
                onRefreshCapabilities={onRefreshCapabilities}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={retrying || clips.length === 0}
                onClick={() => void onRetryAutoEdit(false)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-45 text-sm font-semibold text-white transition-colors"
              >
                {retrying ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                <span>Reintentar sin volver a subir</span>
              </button>
              <button
                type="button"
                onClick={onOpenAdvancedEditor}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#182032] hover:bg-[#232E47] border border-slate-700 text-sm font-medium text-slate-200 transition-colors"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>Ajustar edición</span>
              </button>
            </div>
          </motion.section>
        )}

        {/* STATE 3: Ready MP4 Result */}
        {isFinished && latestExport && (
          <motion.section
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            className="space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <h1 className="text-lg font-semibold text-white">Listo</h1>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="text-xs text-slate-400 font-mono-tabular">
                  {latestExport.verification.width}×{latestExport.verification.height} ·{' '}
                  {formatTimecode(latestExport.verification.actualDurationSec)} ·{' '}
                  {formatBytes(latestExport.verification.sizeBytes)}
                </span>
              </div>
              <button
                type="button"
                disabled={retrying}
                onClick={() => void onRetryAutoEdit(true)}
                className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Volver a generar con IA</span>
              </button>
            </div>

            {/* Clean Theater Video Player */}
            <div className="bg-[#050810] border border-slate-800 rounded-xl overflow-hidden flex items-center justify-center">
              {videoSrc ? (
                <video
                  key={latestExport.id}
                  src={videoSrc}
                  controls
                  playsInline
                  className="w-full max-h-[64vh] object-contain bg-black"
                />
              ) : (
                <div className="py-24 flex items-center gap-2 text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Cargando reproductor...</span>
                </div>
              )}
            </div>

            {/* Two Primary Actions */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={downloading}
                onClick={() => void handleDownloadMp4()}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-sm font-semibold text-white transition-colors"
              >
                {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                <span>Descargar MP4</span>
              </button>

              <button
                type="button"
                onClick={onOpenAdvancedEditor}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#182032] hover:bg-[#232E47] border border-slate-700 text-sm font-semibold text-white transition-colors"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>Ajustar edición</span>
              </button>
            </div>

            {/* Concise Editorial Summary */}
            <div className="border-t border-slate-800/80 pt-4 space-y-2 text-xs text-slate-400">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  Cortes de silencio:{' '}
                  <strong className="text-slate-200 font-mono-tabular">
                    {project.plan.silences.filter((s) => s.action === 'cut').length}
                  </strong>
                </span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span>
                  Subtítulos:{' '}
                  <strong className="text-slate-200 font-mono-tabular">{project.plan.subtitles.length}</strong>
                </span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span>
                  Animaciones:{' '}
                  <strong className="text-slate-200 font-mono-tabular">
                    {project.plan.motionGraphics.filter((m) => m.enabled).length}
                  </strong>
                </span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span>
                  B-roll:{' '}
                  <strong className="text-slate-200 font-mono-tabular">
                    {project.plan.brollPlacements.filter((b) => b.enabled && b.status === 'matched').length}
                  </strong>
                </span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span>
                  Zooms:{' '}
                  <strong className="text-slate-200 font-mono-tabular">
                    {project.plan.zooms.filter((z) => z.enabled).length}
                  </strong>
                </span>
              </div>

              {latestExport.verification.includesZooms && (
                <p className="flex items-start gap-1.5 text-[11px] text-slate-500">
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-500" />
                  <span>
                    Los zooms utilizan encuadre conservador (zona superior-central) porque aún no se integra detección de rostros fotograma a fotograma.
                  </span>
                </p>
              )}

              {project.plan.motionGraphics.some((m) => m.enabled) &&
                !latestExport.verification.renderedWithRemotion && (
                  <p className="flex items-start gap-1.5 text-[11px] text-amber-400/90">
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 shrink-0" />
                    <span>
                      Este servidor no tiene Chromium/Chrome Headless instalado para Remotion: el MP4 incluye cortes, subtítulos, títulos, B-roll y zooms con FFmpeg, mientras que la capa de animaciones Remotion requiere el worker con Chromium (worker/Dockerfile).
                    </span>
                  </p>
                )}
            </div>
          </motion.section>
        )}

        {/* STATE 4: Existing project with clip(s) but no export yet and no active/failed job */}
        {!activeJob && !hasError && !isFinished && (
          <section className="bg-[#111827] border border-slate-800 rounded-xl p-6 sm:p-8 space-y-5">
            <div className="space-y-1">
              <h1 className="text-lg font-semibold text-white">{project.name}</h1>
              <p className="text-sm text-slate-400">
                {clips.length > 0
                  ? `Tienes ${clips.length} ${clips.length === 1 ? 'clip listo' : 'clips listos'} en este proyecto. Inicia la edición automática con IA o ajusta el proyecto en el editor avanzado.`
                  : 'Este proyecto aún no tiene videos cargados. Ábrelo en el editor avanzado para añadir clips.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {clips.length > 0 && (
                <button
                  type="button"
                  disabled={retrying}
                  onClick={() => void onRetryAutoEdit(false)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-45 text-sm font-semibold text-white transition-colors"
                >
                  {retrying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  <span>Editar con IA y generar MP4</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenAdvancedEditor}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#182032] hover:bg-[#232E47] border border-slate-700 text-sm font-medium text-white transition-colors"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>Ajustar edición</span>
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
