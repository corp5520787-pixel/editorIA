import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Upload,
  Film,
  LogOut,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Clock,
  Trash2,
  SlidersHorizontal,
  ArrowRight,
} from 'lucide-react';
import { HeaderModelMenu } from './HeaderModelMenu';
import { formatBytes, formatTimecode } from '../lib/api';
import type {
  AiAnalysisConfig,
  ProjectListItem,
  SystemCapabilities,
  UserInfo,
} from '../../shared/types';

interface SimpleHomeViewProps {
  user: UserInfo;
  projects: ProjectListItem[];
  capabilities: SystemCapabilities | null;
  preferredAi: AiAnalysisConfig;
  loading: boolean;
  uploadingFile: { name: string; size: number; progress: number; stage: string } | null;
  uploadError: string | null;
  onChangePreferredAi: (next: AiAnalysisConfig) => void;
  onRefreshCapabilities: () => Promise<void>;
  onUploadAndAutoEdit: (file: File) => Promise<void>;
  onOpenProjectSimple: (projectId: string) => void;
  onOpenProjectAdvanced: (projectId: string) => void;
  onCreateBlankAdvanced: () => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onLogout: () => Promise<void>;
}

function getProjectStatusPresentation(item: ProjectListItem): {
  label: string;
  tone: 'ready' | 'running' | 'error' | 'idle';
} {
  const job = item.latestJob;
  if (job && (job.status === 'queued' || job.status === 'running')) {
    const phaseLabel =
      job.phase === 'Preparando edición'
        ? 'Preparando la edición'
        : job.phase === 'Renderizando'
          ? 'Generando MP4'
          : job.phase === 'Analizando'
            ? 'Transcribiendo'
            : job.phase;
    const pct = job.progress !== null ? ` · ${Math.round(job.progress)}%` : '';
    return { label: `${phaseLabel}${pct}`, tone: 'running' };
  }
  if (job && job.status === 'failed') {
    return { label: 'Error al procesar', tone: 'error' };
  }
  if (item.latestExport) {
    return { label: 'Listo', tone: 'ready' };
  }
  if (item.clipCount > 0) {
    return { label: 'Sin procesar', tone: 'idle' };
  }
  return { label: 'Borrador vacío', tone: 'idle' };
}

export function SimpleHomeView({
  user,
  projects,
  capabilities,
  preferredAi,
  loading,
  uploadingFile,
  uploadError,
  onChangePreferredAi,
  onRefreshCapabilities,
  onUploadAndAutoEdit,
  onOpenProjectSimple,
  onOpenProjectAdvanced,
  onCreateBlankAdvanced,
  onDeleteProject,
  onLogout,
}: SimpleHomeViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [creatingBlank, setCreatingBlank] = useState(false);

  const isBusyUploading = Boolean(uploadingFile);

  const handleSelectedFile = (file: File | null | undefined) => {
    if (!file || isBusyUploading) return;
    void onUploadAndAutoEdit(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (isBusyUploading) return;
    const file = e.dataTransfer.files?.[0];
    handleSelectedFile(file);
  };

  return (
    <div className="min-h-screen bg-[#0B0F19] text-[#F1F5F9] flex flex-col">
      {/* Clean Top Bar */}
      <header className="border-b border-slate-800/80 bg-[#0E1320]">
        <div className="max-w-5xl mx-auto px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-base font-bold tracking-tight text-white whitespace-nowrap">
              ANDRES AI EDITOR
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <HeaderModelMenu
              value={preferredAi}
              capabilities={capabilities}
              onChange={onChangePreferredAi}
              onRefreshCapabilities={onRefreshCapabilities}
            />
            <span className="hidden sm:inline text-xs text-slate-400 whitespace-nowrap">
              {user.name}
            </span>
            <button
              type="button"
              onClick={() => void onLogout()}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Cerrar sesión</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-10 space-y-12">
        {/* Dominant Hero Upload Zone */}
        <section className="space-y-4">
          <div className="max-w-2xl space-y-1.5">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              Sube tu video y obtén el MP4 editado
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              Transcrición, cortes de silencios, subtítulos, títulos, B-roll, animaciones y zooms automáticos conservando tu formato original.
            </p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,.mp4,.mov,.webm,.mkv,.m4v,.avi"
            className="hidden"
            onChange={(e) => {
              handleSelectedFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!isBusyUploading) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => {
              if (!isBusyUploading) fileInputRef.current?.click();
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !isBusyUploading) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`relative rounded-xl border border-dashed p-8 sm:p-12 transition-colors cursor-pointer ${
              isDragging
                ? 'border-[#3B82F6] bg-[#131C31]'
                : isBusyUploading
                  ? 'border-slate-700 bg-[#111827] cursor-default'
                  : 'border-slate-700/90 bg-[#111827] hover:border-[#3B82F6]/80 hover:bg-[#141D30]'
            }`}
          >
            {uploadingFile ? (
              <div className="max-w-lg mx-auto space-y-4 text-center">
                <div className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-[#182032] border border-slate-700 text-[#60A5FA]">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </div>
                <div className="space-y-1">
                  <div className="text-base font-semibold text-white">
                    {uploadingFile.stage} ·{' '}
                    <span className="font-mono-tabular text-[#60A5FA]">{uploadingFile.progress}%</span>
                  </div>
                  <div className="text-xs text-slate-400 truncate">
                    {uploadingFile.name} · {formatBytes(uploadingFile.size)}
                  </div>
                </div>
                <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#3B82F6] transition-all duration-150"
                    style={{ width: `${Math.max(3, uploadingFile.progress)}%` }}
                  />
                </div>
                <p className="text-xs text-slate-400">
                  No cierres esta pestaña mientras termina la carga. Después el servidor continuará automáticamente.
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center text-center space-y-4">
                <div className="w-12 h-12 rounded-xl bg-[#182032] border border-slate-700/80 flex items-center justify-center text-[#60A5FA]">
                  <Upload className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium text-slate-200">
                    Arrastra tu video aquí o selecciónalo desde tu equipo
                  </p>
                  <p className="text-xs text-slate-400">
                    MP4, MOV, WebM o MKV · Máximo {capabilities?.limits.maxVideoSizeMb || 350} MB · Sin pasos intermedios
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-sm font-semibold text-white transition-colors"
                >
                  <Upload className="w-4 h-4" />
                  <span>Subir video y editar con IA</span>
                </button>
              </div>
            )}
          </motion.div>

          {uploadError && (
            <div className="p-3.5 rounded-lg bg-rose-950/50 border border-rose-800/80 text-xs text-rose-200 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{uploadError}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-4 text-xs text-slate-400 pt-1">
            <span>
              Al subir el video se crea el proyecto con su nombre y empieza la edición automáticamente.
            </span>
            <button
              type="button"
              disabled={creatingBlank || isBusyUploading}
              onClick={async () => {
                setCreatingBlank(true);
                try {
                  await onCreateBlankAdvanced();
                } finally {
                  setCreatingBlank(false);
                }
              }}
              className="text-slate-300 hover:text-white underline-offset-4 hover:underline whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              {creatingBlank ? 'Creando proyecto...' : 'Crear proyecto vacío en editor avanzado'}
            </button>
          </div>
        </section>

        {/* Mis videos */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-white">Mis videos</h2>
            <span className="text-xs text-slate-400 font-mono-tabular">
              {projects.length} {projects.length === 1 ? 'proyecto' : 'proyectos'}
            </span>
          </div>

          {loading && projects.length === 0 ? (
            <div className="border border-slate-800 rounded-xl divide-y divide-slate-800/80 bg-[#111827]">
              {[1, 2, 3].map((n) => (
                <div key={n} className="px-5 py-4 flex items-center justify-between animate-pulse">
                  <div className="space-y-2">
                    <div className="h-4 w-48 bg-slate-800 rounded" />
                    <div className="h-3 w-64 bg-slate-800/70 rounded" />
                  </div>
                  <div className="h-8 w-24 bg-slate-800 rounded-lg" />
                </div>
              ))}
            </div>
          ) : projects.length === 0 ? (
            <div className="border border-slate-800 rounded-xl bg-[#111827] px-6 py-12 text-center space-y-2">
              <Film className="w-7 h-7 text-slate-600 mx-auto" />
              <p className="text-sm font-medium text-slate-300">Todavía no has subido ningún video</p>
              <p className="text-xs text-slate-400">
                Sube tu primer reel o video arriba para recibir una versión editada en MP4 lista para descargar.
              </p>
            </div>
          ) : (
            <div className="border border-slate-800 rounded-xl divide-y divide-slate-800/80 bg-[#111827] overflow-hidden">
              {projects.map((item) => {
                const status = getProjectStatusPresentation(item);
                const durationLabel =
                  item.latestExport?.actualDurationSec
                    ? formatTimecode(item.latestExport.actualDurationSec)
                    : item.totalDurationSec > 0
                      ? formatTimecode(item.totalDurationSec)
                      : '00:00';

                return (
                  <div
                    key={item.id}
                    onClick={() => onOpenProjectSimple(item.id)}
                    className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[#161F33] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-sm font-semibold text-white truncate">
                          {item.name}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            status.tone === 'ready'
                              ? 'text-emerald-400'
                              : status.tone === 'running'
                                ? 'text-[#60A5FA]'
                                : status.tone === 'error'
                                  ? 'text-rose-400'
                                  : 'text-slate-400'
                          }`}
                        >
                          {status.tone === 'ready' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                          {status.tone === 'running' && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                          {status.tone === 'error' && <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
                          {status.tone === 'idle' && <Clock className="w-3.5 h-3.5 shrink-0" />}
                          <span className="font-mono-tabular">{status.label}</span>
                        </span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span className="font-mono-tabular">{durationLabel}</span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span>
                          {item.clipCount} {item.clipCount === 1 ? 'clip' : 'clips'}
                        </span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span>
                          {new Date(item.updatedAt).toLocaleDateString('es-ES', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-1.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenProjectSimple(item.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#182032] hover:bg-[#232E47] border border-slate-700/80 text-xs font-medium text-white whitespace-nowrap transition-colors"
                      >
                        <span>{status.tone === 'ready' ? 'Ver video' : 'Abrir'}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                      </button>
                      <button
                        type="button"
                        title="Abrir en el editor avanzado"
                        onClick={() => onOpenProjectAdvanced(item.id)}
                        className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                      >
                        <SlidersHorizontal className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Eliminar proyecto"
                        onClick={() => void onDeleteProject(item.id)}
                        className="p-2 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-950/40 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
