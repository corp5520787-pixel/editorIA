import React from 'react';
import { motion } from 'motion/react';
import {
  X,
  Download,
  CheckCircle2,
  AlertTriangle,
  Film,
  Loader2,
  Ban,
  FileText,
  Sparkles,
  Scale,
} from 'lucide-react';
import { formatBytes, formatTimecode, getSignedMediaToken } from '../lib/api';
import type { ExportRecord, JobRecord, SystemCapabilities } from '../../shared/types';

interface ExportModalProps {
  open: boolean;
  projectId: string;
  projectName: string;
  exports: ExportRecord[];
  activeRenderJob: JobRecord | null;
  capabilities: SystemCapabilities | null;
  hasClips: boolean;
  hasSubtitles: boolean;
  usesRemotionLayer: boolean;
  onClose: () => void;
  onStartExport: () => void;
  onStartPreview: () => void;
  onCancelJob: (jobId: string) => void;
}

export function ExportModal({
  open,
  projectId,
  projectName,
  exports,
  activeRenderJob,
  capabilities,
  hasClips,
  hasSubtitles,
  usesRemotionLayer,
  onClose,
  onStartExport,
  onStartPreview,
  onCancelJob,
}: ExportModalProps) {
  if (!open) return null;

  const finalExports = exports.filter((e) => e.kind === 'export');
  const remotionBlocked = usesRemotionLayer && !capabilities?.remotionAvailable;
  const exportBlocked =
    !hasClips || Boolean(activeRenderJob) || !capabilities?.ffmpegAvailable || remotionBlocked;

  const triggerPrivateDownload = async (exportId: string) => {
    const token = await getSignedMediaToken(exportId);
    const url = `/api/projects/${projectId}/exports/${exportId}/stream?download=1&token=${encodeURIComponent(token)}`;
    const a = document.createElement('a');
    a.href = url;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const triggerSrtDownload = async () => {
    const token = await getSignedMediaToken(`srt:${projectId}`);
    const url = `/api/projects/${projectId}/subtitles.srt?token=${encodeURIComponent(token)}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = `subtitulos-${projectId}.srt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.98, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.16, ease: 'easeOut' }}
        className="bg-[#111827] border border-slate-800 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-white">Exportar video en MP4</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {projectName} · H.264 + AAC hasta {capabilities?.limits.maxExportHeight || 1080}p · Remotion + FFmpeg
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Honest Remotion & FFmpeg Status */}
          {remotionBlocked && (
            <div className="p-3.5 bg-amber-950/50 border border-amber-700/80 rounded-lg text-xs text-amber-100 space-y-1">
              <div className="flex items-center gap-2 font-semibold text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Falta infraestructura de renderizado Remotion</span>
              </div>
              <p className="leading-relaxed">
                {capabilities?.remotionStatusMessage ||
                  'No se detectó Chromium/Chrome Headless para renderizar las composiciones Remotion. Desactiva la capa Motion Graphics o despliega el worker con worker/Dockerfile.'}
              </p>
            </div>
          )}

          {/* Action buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              disabled={exportBlocked}
              onClick={onStartExport}
              className="flex items-center justify-center gap-2 py-3 px-4 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-45 text-sm font-semibold text-white transition-colors"
            >
              <Film className="w-4 h-4" />
              <span>Exportar MP4 final (hasta 1080p)</span>
            </button>

            <button
              type="button"
              disabled={exportBlocked}
              onClick={onStartPreview}
              className="flex items-center justify-center gap-2 py-3 px-4 rounded-lg bg-[#1E293B] hover:bg-[#334155] border border-slate-700 disabled:opacity-45 text-sm font-semibold text-white transition-colors"
            >
              <Film className="w-4 h-4" />
              <span>Renderizar vista previa (480p)</span>
            </button>
          </div>

          {/* Active render job progress */}
          {activeRenderJob && (
            <div className="p-4 bg-[#0B0F19] border border-slate-800 rounded-lg space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-medium text-white">
                  <Loader2 className="w-4 h-4 text-[#60A5FA] animate-spin" />
                  <span>
                    {activeRenderJob.phase}{' '}
                    {activeRenderJob.progress !== null ? `(${activeRenderJob.progress}%)` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onCancelJob(activeRenderJob.id)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded bg-rose-950/60 border border-rose-800 text-xs text-rose-200 hover:bg-rose-900"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Cancelar</span>
                </button>
              </div>
              <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#3B82F6] transition-all duration-200"
                  style={{ width: `${Math.max(4, activeRenderJob.progress || 0)}%` }}
                />
              </div>
              <p className="text-xs text-slate-400">
                El worker renderiza la capa transparente Remotion fotograma a fotograma (30 fps) y la compone en FFmpeg. Al finalizar se verifica automáticamente con ffprobe.
              </p>
            </div>
          )}

          {/* Export history & real ffprobe verification */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Exportaciones verificadas ({finalExports.length})
              </h3>
              {hasSubtitles && (
                <button
                  type="button"
                  onClick={() => void triggerSrtDownload()}
                  className="flex items-center gap-1.5 text-xs text-[#60A5FA] hover:underline"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Descargar subtítulos .SRT</span>
                </button>
              )}
            </div>

            {finalExports.length === 0 ? (
              <div className="p-6 text-center bg-[#0B0F19] border border-slate-800 rounded-lg text-xs text-slate-400">
                Todavía no has generado una exportación final MP4 en este proyecto.
              </div>
            ) : (
              <div className="space-y-3">
                {finalExports.map((exp) => {
                  const v = exp.verification;
                  return (
                    <div
                      key={exp.id}
                      className="p-4 bg-[#0B0F19] border border-slate-800 rounded-lg space-y-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          {v.passed ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                          )}
                          <div>
                            <div className="text-xs font-semibold text-white">
                              MP4 Verificado · {v.width}×{v.height} · {v.videoCodec.toUpperCase()}
                              {v.hasAudio ? ` / ${(v.audioCodec || 'AAC').toUpperCase()}` : ' / Sin audio'}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono-tabular">
                              Duración {formatTimecode(v.actualDurationSec)} (esperada {formatTimecode(v.expectedDurationSec)}) · {formatBytes(v.sizeBytes)} · {new Date(exp.createdAt).toLocaleString('es-ES')}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void triggerPrivateDownload(exp.id)}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-semibold text-white whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Descargar MP4</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400 pt-2 border-t border-slate-800/80">
                        <span>Subtítulos: {v.includesSubtitles ? 'Sí' : 'No'}</span>
                        <span>
                          Motion Remotion: {v.renderedWithRemotion ? 'Sí (compuesto)' : v.includesMotionGraphics ? 'Pendiente' : 'No'}
                        </span>
                        <span>Títulos: {v.includesTitles ? 'Sí' : 'No'}</span>
                        <span>Zooms: {v.includesZooms ? 'Sí' : 'No'}</span>
                        <span>B-Roll: {v.includesBroll ? 'Sí' : 'No'}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Remotion License Notice */}
          {capabilities?.remotionLicenseSummary && (
            <div className="p-3 bg-[#0B0F19] border border-slate-800/80 rounded-lg text-[11px] text-slate-400 flex items-start gap-2">
              <Scale className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="text-slate-300 font-medium flex items-center gap-1.5">
                  <Sparkles className="w-3 h-3 text-[#8B5CF6]" />
                  <span>Licencia aplicable de Remotion</span>
                </div>
                <p className="leading-relaxed">{capabilities.remotionLicenseSummary}</p>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
