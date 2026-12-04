import React, { useState } from 'react';
import { FolderPlus, Trash2, ArrowRight, Film, LogOut, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { formatTimecode } from '../lib/api';
import type { ProjectPreset, ProjectRecord, SystemCapabilities, UserInfo } from '../../shared/types';

interface ProjectListProps {
  user: UserInfo;
  projects: Array<ProjectRecord & { clipCount: number }>;
  capabilities: SystemCapabilities | null;
  loading: boolean;
  onCreateProject: (name: string, preset: ProjectPreset) => Promise<void>;
  onOpenProject: (id: string) => void;
  onDeleteProject: (id: string) => Promise<void>;
  onLogout: () => void;
}

const PRESET_OPTIONS: Array<{ id: ProjectPreset; title: string; summary: string }> = [
  {
    id: 'tutorial_educativo',
    title: 'Tutorial educativo',
    summary: 'Silencios naturales, zooms sutiles, subtítulos limpios y protección de demos de pantalla.',
  },
  {
    id: 'youtube_dinamico',
    title: 'YouTube dinámico',
    summary: 'Ritmo ágil, zooms dinámicos, títulos animados y subtítulos con palabras destacadas.',
  },
  {
    id: 'reel_vertical',
    title: 'Reel vertical',
    summary: 'Formato 9:16, ritmo intenso, subtítulos centrados en Montserrat y alto impacto visual.',
  },
];

export function ProjectList({
  user,
  projects,
  capabilities,
  loading,
  onCreateProject,
  onOpenProject,
  onDeleteProject,
  onLogout,
}: ProjectListProps) {
  const [name, setName] = useState('');
  const [preset, setPreset] = useState<ProjectPreset>('tutorial_educativo');
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    setCreating(true);
    try {
      await onCreateProject(name.trim(), preset);
      setName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el proyecto.');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: string, projectName: string) => {
    setError(null);
    setDeletingId(id);
    try {
      await onDeleteProject(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : `No se pudo borrar "${projectName}".`);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0F19] text-[#F1F5F9] flex flex-col">
      <header className="flex items-center justify-between gap-8 px-6 lg:px-8 py-4 border-b border-slate-800/80">
        <span className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0">
          ANDRES AI EDITOR
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm text-slate-400">
          <span className="text-white font-medium whitespace-nowrap">Mis proyectos</span>
          <span className="whitespace-nowrap">{user.name}</span>
          <span className="font-mono-tabular text-xs whitespace-nowrap">{user.email}</span>
        </nav>
        <button
          type="button"
          onClick={onLogout}
          className="flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white bg-[#111827] border border-slate-800 hover:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Cerrar sesión</span>
        </button>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 space-y-8">
        {/* Honest capability & limits summary */}
        {capabilities && (
          <section className="bg-[#111827] border border-slate-800 rounded-xl p-4 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <div className="flex items-center gap-1.5">
                  {capabilities.ffmpegAvailable ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  )}
                  <span className="text-slate-300">
                    Worker FFmpeg/ffprobe:{' '}
                    <strong className={capabilities.ffmpegAvailable ? 'text-emerald-400' : 'text-rose-400'}>
                      {capabilities.ffmpegAvailable ? 'Conectado' : 'No disponible'}
                    </strong>
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {capabilities.remotionAvailable ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  )}
                  <span className="text-slate-300">
                    Motion Graphics Remotion:{' '}
                    <strong className={capabilities.remotionAvailable ? 'text-emerald-400' : 'text-amber-400'}>
                      {capabilities.remotionAvailable ? 'Renderizador activo' : 'Falta Chromium Headless'}
                    </strong>
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {capabilities.geminiConfigured ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  )}
                  <span className="text-slate-300">
                    IA activa:{' '}
                    <strong className={capabilities.geminiConfigured ? 'text-emerald-400' : 'text-amber-400'}>
                      {(capabilities.aiProviders || []).filter((p) => p.configured).length > 0
                        ? (capabilities.aiProviders || [])
                            .filter((p) => p.configured)
                            .map((p) => p.label)
                            .join(', ')
                        : 'Falta clave API en Secrets'}
                    </strong>
                  </span>
                </div>
                <span className="text-slate-400">
                  Pexels stock:{' '}
                  <strong className={capabilities.pexelsConfigured ? 'text-emerald-400' : 'text-slate-400'}>
                    {capabilities.pexelsConfigured ? 'Conectado' : 'Opcional'}
                  </strong>
                </span>
              </div>
              <div className="text-slate-400 font-mono-tabular">
                Límites: {capabilities.limits.maxVideoSizeMb} MB/video · máx. {capabilities.limits.maxClipsPerProject} clips · {capabilities.limits.maxProjectDurationMin} min · hasta {capabilities.limits.maxExportHeight}p
              </div>
            </div>
            {capabilities.remotionLicenseSummary && (
              <div className="pt-2 border-t border-slate-800/80 text-[11px] text-slate-400">
                {capabilities.remotionLicenseSummary}
              </div>
            )}
          </section>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Create project form */}
          <section className="lg:col-span-5 bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-5">
            <div className="space-y-1">
              <h1 className="text-lg font-semibold text-white">Nuevo proyecto de edición</h1>
              <p className="text-xs text-slate-400">
                Elige un estilo inicial. Podrás cambiar cualquier parámetro después de subir tus videos.
              </p>
            </div>

            <form onSubmit={handleCreate} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300" htmlFor="project-name">
                  Nombre del proyecto
                </label>
                <input
                  id="project-name"
                  type="text"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej. Tutorial Amazon FBA — Módulo 1"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F19] border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#3B82F6]"
                />
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-medium text-slate-300">Preset inicial</span>
                <div className="space-y-2">
                  {PRESET_OPTIONS.map((opt) => {
                    const active = preset === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPreset(opt.id)}
                        className={`w-full text-left p-3 rounded-lg border transition-colors ${
                          active
                            ? 'bg-[#182032] border-[#3B82F6] text-white'
                            : 'bg-[#0B0F19] border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="text-sm font-semibold">{opt.title}</div>
                        <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">{opt.summary}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-rose-950/60 border border-rose-800 text-xs text-rose-200">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={creating || !name.trim()}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-sm font-semibold text-white transition-colors"
              >
                <FolderPlus className="w-4 h-4" />
                <span>{creating ? 'Creando proyecto...' : 'Crear proyecto'}</span>
              </button>
            </form>
          </section>

          {/* Existing projects list */}
          <section className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">Tus proyectos guardados</h2>
              <span className="text-xs text-slate-400 font-mono-tabular">
                {projects.length} {projects.length === 1 ? 'proyecto' : 'proyectos'}
              </span>
            </div>

            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-20 rounded-xl bg-[#111827] border border-slate-800 animate-pulse" />
                ))}
              </div>
            ) : projects.length === 0 ? (
              <div className="bg-[#111827] border border-slate-800 rounded-xl p-10 text-center space-y-2">
                <Film className="w-8 h-8 text-slate-600 mx-auto" />
                <div className="text-sm font-medium text-slate-200">Todavía no tienes proyectos</div>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  Crea tu primer proyecto en el panel izquierdo para subir uno o varios videos y empezar a editar.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80 bg-[#111827] border border-slate-800 rounded-xl overflow-hidden">
                {projects.map((p) => (
                  <div
                    key={p.id}
                    className="p-4 flex items-center justify-between gap-4 hover:bg-[#182032]/60 transition-colors"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <button
                        type="button"
                        onClick={() => onOpenProject(p.id)}
                        className="text-left text-sm font-semibold text-white hover:text-[#60A5FA] transition-colors truncate block max-w-full"
                      >
                        {p.name}
                      </button>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 font-mono-tabular">
                        <span>{p.clipCount} {p.clipCount === 1 ? 'clip' : 'clips'}</span>
                        <span aria-hidden="true">·</span>
                        <span>Formato {p.settings.aspectFormat}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Editado {formatTimecode(p.plan.totalEditedDuration)} / Original {formatTimecode(p.plan.totalOriginalDuration)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{new Date(p.updatedAt).toLocaleDateString('es-ES')}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenProject(p.id)}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#3B82F6] hover:bg-[#2563EB] rounded-lg transition-colors whitespace-nowrap"
                      >
                        <span>Abrir</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === p.id}
                        onClick={() => void handleDelete(p.id, p.name)}
                        title="Borrar proyecto y sus archivos"
                        className="p-2 text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 rounded-lg transition-colors disabled:opacity-40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
