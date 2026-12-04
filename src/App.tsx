import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Undo2,
  Redo2,
  Download,
  Loader2,
  Ban,
  AlertCircle,
  Check,
  Sparkles,
} from 'lucide-react';
import { api, setAuthToken } from './lib/api';
import { AuthView } from './components/AuthView';
import { ProjectList } from './components/ProjectList';
import { ClipsAndBrollSidebar } from './components/ClipsAndBrollSidebar';
import { VideoStage } from './components/VideoStage';
import { Timeline } from './components/Timeline';
import { InspectorPanel } from './components/InspectorPanel';
import { ExportModal } from './components/ExportModal';
import { HeaderModelMenu } from './components/HeaderModelMenu';
import type {
  AspectFormat,
  BrollAsset,
  ContentType,
  EditPlan,
  EditSettings,
  FitMode,
  ProjectDetailResponse,
  ProjectPreset,
  ProjectRecord,
  SystemCapabilities,
  UserInfo,
} from '../shared/types';

interface EditorSnapshot {
  settings: EditSettings;
  plan: EditPlan;
}

export default function App() {
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [user, setUser] = useState<UserInfo | null>(null);
  const [projects, setProjects] = useState<Array<ProjectRecord & { clipCount: number }>>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);

  // Active editor state
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [brollAssets, setBrollAssets] = useState<BrollAsset[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'preview' | 'original'>('preview');
  const [currentTime, setCurrentTime] = useState(0);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<EditorSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditorSnapshot[]>([]);
  const autosaveTimerRef = useRef<number | null>(null);

  const refreshCapabilities = useCallback(async () => {
    const caps = await api.getCapabilities();
    setCapabilities(caps);
  }, []);

  useEffect(() => {
    void refreshCapabilities().catch(() => {});
  }, [refreshCapabilities]);

  const refreshProjects = useCallback(async () => {
    setLoadingProjects(true);
    try {
      const res = await api.listProjects();
      setProjects(res.projects);
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  const refreshBroll = useCallback(async () => {
    const res = await api.listBroll();
    setBrollAssets(res.assets);
  }, []);

  const refreshActiveProject = useCallback(async (projId: string) => {
    const res = await api.getProject(projId);
    setDetail(res);
    setSelectedClipId((prev) => {
      if (prev && res.clips.some((c) => c.id === prev)) return prev;
      return res.clips[0]?.id || null;
    });
  }, []);

  useEffect(() => {
    if (user) {
      void refreshProjects();
      void refreshBroll();
    }
  }, [user, refreshProjects, refreshBroll]);

  useEffect(() => {
    if (user && activeProjectId) {
      setUndoStack([]);
      setRedoStack([]);
      setBannerError(null);
      void refreshActiveProject(activeProjectId);
    }
  }, [user, activeProjectId, refreshActiveProject]);

  // Poll active background jobs while any job is queued/running
  const activeJob =
    detail?.jobs.find((j) => j.status === 'queued' || j.status === 'running') || null;
  const latestFailedJob =
    !activeJob && detail?.jobs[0]?.status === 'failed' ? detail.jobs[0] : null;

  const prevActiveJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    const prevId = prevActiveJobIdRef.current;
    const currId = activeJob?.id || null;
    if (prevId && !currId && user) {
      void refreshBroll();
    }
    prevActiveJobIdRef.current = currId;
  }, [activeJob, user, refreshBroll]);

  useEffect(() => {
    if (!activeProjectId || !activeJob) return;
    const interval = window.setInterval(() => {
      void refreshActiveProject(activeProjectId);
    }, 1500);
    return () => window.clearInterval(interval);
  }, [activeProjectId, activeJob, refreshActiveProject]);

  // Debounced autosave
  const scheduleAutosave = useCallback(
    (projectId: string, nextSettings: EditSettings, nextPlan: EditPlan) => {
      setSaveState('saving');
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
      }
      autosaveTimerRef.current = window.setTimeout(async () => {
        try {
          const updated = await api.updateProject(projectId, {
            settings: nextSettings,
            plan: nextPlan,
          });
          setDetail(updated);
          setSaveState('saved');
          window.setTimeout(() => setSaveState('idle'), 1800);
        } catch (err) {
          setBannerError(err instanceof Error ? err.message : 'Error guardando cambios.');
          setSaveState('idle');
        }
      }, 450);
    },
    []
  );

  const applyLocalMutation = useCallback(
    (nextSettings: EditSettings, nextPlan: EditPlan) => {
      if (!detail || !activeProjectId) return;
      setUndoStack((prev) => [
        ...prev.slice(-24),
        { settings: detail.project.settings, plan: detail.project.plan },
      ]);
      setRedoStack([]);
      setDetail({
        ...detail,
        project: {
          ...detail.project,
          settings: nextSettings,
          plan: nextPlan,
        },
      });
      scheduleAutosave(activeProjectId, nextSettings, nextPlan);
    },
    [detail, activeProjectId, scheduleAutosave]
  );

  const handleUndo = () => {
    if (!detail || !activeProjectId || undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, { settings: detail.project.settings, plan: detail.project.plan }]);
    setDetail({
      ...detail,
      project: { ...detail.project, settings: previous.settings, plan: previous.plan },
    });
    scheduleAutosave(activeProjectId, previous.settings, previous.plan);
  };

  const handleRedo = () => {
    if (!detail || !activeProjectId || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s, { settings: detail.project.settings, plan: detail.project.plan }]);
    setDetail({
      ...detail,
      project: { ...detail.project, settings: next.settings, plan: next.plan },
    });
    scheduleAutosave(activeProjectId, next.settings, next.plan);
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setActiveProjectId(null);
    setDetail(null);
    setProjects([]);
  };

  if (!user) {
    return <AuthView capabilities={capabilities} onAuthenticated={setUser} />;
  }

  if (!activeProjectId || !detail) {
    return (
      <ProjectList
        user={user}
        projects={projects}
        capabilities={capabilities}
        loading={loadingProjects}
        onCreateProject={async (name, preset) => {
          const created = await api.createProject(name, preset);
          await refreshProjects();
          setDetail(created);
          setActiveProjectId(created.project.id);
        }}
        onOpenProject={(id) => setActiveProjectId(id)}
        onDeleteProject={async (id) => {
          await api.deleteProject(id);
          await refreshProjects();
        }}
        onLogout={handleLogout}
      />
    );
  }

  const { project, clips, exports: projectExports, usage, hasMixedFormats } = detail;
  const previewExport =
    projectExports.find((e) => e.id === project.previewExportId) ||
    projectExports.find((e) => e.kind === 'preview') ||
    null;

  const activeRenderJob =
    activeJob && (activeJob.type === 'render_preview' || activeJob.type === 'render_export')
      ? activeJob
      : null;

  // Determine current workflow step for visual guidance
  const hasAnalysis = project.plan.subtitles.length > 0 || project.plan.decisions.length > 0;
  const hasFinalExport = projectExports.some((e) => e.kind === 'export');
  const currentStep =
    clips.length === 0
      ? 1
      : !hasAnalysis
        ? 3
        : !previewExport
          ? 4
          : !hasFinalExport
            ? 5
            : 6;

  const WORKFLOW_STEPS = [
    { n: 1, label: 'Subir videos' },
    { n: 2, label: 'Estilo' },
    { n: 3, label: 'Analizar' },
    { n: 4, label: 'Editar' },
    { n: 5, label: 'Revisar' },
    { n: 6, label: 'Exportar' },
  ];

  const handleRunJob = async (
    action: () => Promise<{ job: { id: string } }>
  ) => {
    setBannerError(null);
    try {
      await action();
      await refreshActiveProject(project.id);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'No se pudo iniciar el trabajo.');
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0F19] text-[#F1F5F9] flex flex-col">
      {/* Top 3-zone header */}
      <header className="flex items-center justify-between gap-6 px-5 py-3 border-b border-slate-800/80 bg-[#0E1320]">
        {/* Zone 1: Brand & back */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setActiveProjectId(null);
              setDetail(null);
              void refreshProjects();
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
            title="Volver a mis proyectos"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <span className="text-sm font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            ANDRES AI EDITOR
          </span>
          <span className="text-slate-600" aria-hidden="true">/</span>
          <span className="text-sm font-medium text-slate-200 truncate max-w-[200px] sm:max-w-[300px]">
            {project.name}
          </span>
        </div>

        {/* Zone 2: Workflow steps (clean single-line) */}
        <nav className="hidden 2xl:flex items-center gap-4 text-xs">
          {WORKFLOW_STEPS.map((st) => (
            <span
              key={st.n}
              className={`whitespace-nowrap ${
                st.n === currentStep
                  ? 'text-[#60A5FA] font-semibold'
                  : st.n < currentStep
                    ? 'text-slate-300'
                    : 'text-slate-500'
              }`}
            >
              {st.n}. {st.label}
            </span>
          ))}
        </nav>

        {/* Zone 3: Undo/Redo + Model Switcher + Analyze + Primary Export CTA */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden xl:inline text-[11px] text-slate-400 mr-1 whitespace-nowrap">
            {saveState === 'saving' ? 'Guardando...' : saveState === 'saved' ? (
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <Check className="w-3 h-3" /> Guardado
              </span>
            ) : ''}
          </span>
          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title="Deshacer"
            className="p-2 rounded-lg bg-[#111827] border border-slate-800 text-slate-300 hover:text-white disabled:opacity-35 transition-colors"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            title="Rehacer"
            className="p-2 rounded-lg bg-[#111827] border border-slate-800 text-slate-300 hover:text-white disabled:opacity-35 transition-colors"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <HeaderModelMenu
            value={project.settings.aiAnalysis}
            capabilities={capabilities}
            onChange={(nextAi) =>
              applyLocalMutation(
                { ...project.settings, aiAnalysis: nextAi },
                project.plan
              )
            }
            onRefreshCapabilities={refreshCapabilities}
          />
          <button
            type="button"
            disabled={
              clips.length === 0 ||
              Boolean(activeJob) ||
              !(capabilities?.aiProviders || []).some(
                (p) => p.id === project.settings.aiAnalysis.provider && p.configured
              )
            }
            onClick={() =>
              void handleRunJob(() =>
                api.analyzeProject(project.id, project.settings.aiAnalysis)
              )
            }
            title={`Analizar con ${project.settings.aiAnalysis.provider} (${project.settings.aiAnalysis.model})`}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1E293B] hover:bg-[#334155] border border-slate-700 disabled:opacity-45 text-xs font-semibold text-white whitespace-nowrap transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#8B5CF6]" />
            <span>Analizar con IA</span>
          </button>
          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-semibold text-white whitespace-nowrap transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar MP4</span>
          </button>
        </div>
      </header>

      {/* Real async job banner or real error banner */}
      {activeJob && (
        <div className="px-5 py-2.5 bg-[#131C31] border-b border-[#3B82F6]/40 flex items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <Loader2 className="w-4 h-4 text-[#60A5FA] animate-spin shrink-0" />
            <span className="font-semibold text-white whitespace-nowrap">{activeJob.phase}</span>
            {activeJob.progress !== null && (
              <span className="font-mono-tabular text-[#60A5FA]">{activeJob.progress}%</span>
            )}
            <div className="hidden sm:block w-40 h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#3B82F6] transition-all duration-200"
                style={{ width: `${Math.max(5, activeJob.progress || 0)}%` }}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              await api.cancelJob(activeJob.id);
              await refreshActiveProject(project.id);
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-rose-950/60 border border-rose-800 text-rose-200 hover:bg-rose-900 whitespace-nowrap shrink-0"
          >
            <Ban className="w-3.5 h-3.5" />
            <span>Cancelar</span>
          </button>
        </div>
      )}

      {(bannerError || latestFailedJob?.error) && (
        <div className="px-5 py-2.5 bg-rose-950/50 border-b border-rose-800/70 flex items-center justify-between gap-4 text-xs text-rose-200">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="truncate">{bannerError || latestFailedJob?.error}</span>
          </div>
          {bannerError && (
            <button
              type="button"
              onClick={() => setBannerError(null)}
              className="text-rose-300 hover:text-white whitespace-nowrap"
            >
              Cerrar
            </button>
          )}
        </div>
      )}

      {/* Main 3-column Studio Grid prioritizing center video space */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 p-3 min-h-0">
        {/* Left: Clips & B-roll */}
        <div className="lg:col-span-3 xl:col-span-2 min-h-[320px] lg:h-[calc(100vh-116px)]">
          <ClipsAndBrollSidebar
            projectId={project.id}
            clips={clips}
            selectedClipId={selectedClipId}
            hasMixedFormats={hasMixedFormats}
            aspectFormat={project.settings.aspectFormat}
            fitMode={project.settings.fitMode}
            brollAssets={brollAssets}
            capabilities={capabilities}
            onSelectClip={(id) => {
              setSelectedClipId(id);
              setViewMode('original');
            }}
            onClipsChanged={() => refreshActiveProject(project.id)}
            onBrollChanged={refreshBroll}
            onUploadClip={async (file, onProgress) => {
              const updated = await api.uploadClipWithProgress(project.id, file, onProgress);
              setDetail(updated);
              if (!selectedClipId && updated.clips[0]) {
                setSelectedClipId(updated.clips[0].id);
              }
            }}
            onReorderClips={async (clipIds) => {
              const updated = await api.reorderClips(project.id, clipIds);
              setDetail(updated);
            }}
            onUpdateClipContentType={async (clipId, contentType: ContentType) => {
              const updated = await api.updateClipContentType(project.id, clipId, contentType);
              setDetail(updated);
            }}
            onDeleteClip={async (clipId) => {
              const updated = await api.deleteClip(project.id, clipId);
              setDetail(updated);
              if (selectedClipId === clipId) {
                setSelectedClipId(updated.clips[0]?.id || null);
              }
            }}
            onUpdateFormatAndFit={(aspectFormat: AspectFormat, fitMode: FitMode) => {
              applyLocalMutation(
                { ...project.settings, aspectFormat, fitMode },
                project.plan
              );
            }}
          />
        </div>

        {/* Center: Dominant Video Player + Timeline */}
        <div className="lg:col-span-6 xl:col-span-7 flex flex-col gap-3 min-h-0">
          <VideoStage
            projectId={project.id}
            clips={clips}
            selectedClipId={selectedClipId}
            settings={project.settings}
            plan={project.plan}
            previewExport={previewExport}
            viewMode={viewMode}
            currentTime={currentTime}
            isRenderingPreview={activeRenderJob?.type === 'render_preview'}
            canRender={Boolean(capabilities?.ffmpegAvailable)}
            onViewModeChange={setViewMode}
            onTimeUpdate={setCurrentTime}
            onSubtitleYChange={(offsetYPercent) => {
              const pos =
                offsetYPercent < 33 ? 'superior' : offsetYPercent < 66 ? 'central' : 'inferior';
              applyLocalMutation(
                {
                  ...project.settings,
                  subtitles: { ...project.settings.subtitles, offsetYPercent, position: pos },
                },
                project.plan
              );
            }}
            onRequestRenderPreview={() => {
              setViewMode('preview');
              void handleRunJob(() => api.renderPreview(project.id));
            }}
          />

          <Timeline
            clips={clips}
            plan={project.plan}
            settings={project.settings}
            currentTime={currentTime}
            viewMode={viewMode}
            selectedClipId={selectedClipId}
            onSeek={setCurrentTime}
            onSelectClip={(clipId) => setSelectedClipId(clipId)}
            onToggleSilenceCut={(silenceId) => {
              const nextSilences = project.plan.silences.map((s) =>
                s.id === silenceId ? { ...s, action: (s.action === 'cut' ? 'keep' : 'cut') as 'cut' | 'keep' } : s
              );
              applyLocalMutation(project.settings, { ...project.plan, silences: nextSilences });
            }}
          />
        </div>

        {/* Right: Inspector Panel */}
        <div className="lg:col-span-3 xl:col-span-3 min-h-[360px] lg:h-[calc(100vh-116px)]">
          <InspectorPanel
            projectId={project.id}
            clips={clips}
            selectedClipId={selectedClipId}
            currentTime={currentTime}
            settings={project.settings}
            plan={project.plan}
            brollAssets={brollAssets}
            usage={usage}
            capabilities={capabilities}
            isBusy={Boolean(activeJob)}
            onChangeSettings={(nextSettings) => applyLocalMutation(nextSettings, project.plan)}
            onChangePlan={(nextPlan) => applyLocalMutation(project.settings, nextPlan)}
            onSeek={setCurrentTime}
            onRefreshCapabilities={refreshCapabilities}
            onRunDetectSilences={() => void handleRunJob(() => api.detectSilences(project.id))}
            onRunFullAnalysis={() =>
              void handleRunJob(() =>
                api.analyzeProject(project.id, project.settings.aiAnalysis)
              )
            }
          />
        </div>
      </main>

      <ExportModal
        open={exportModalOpen}
        projectId={project.id}
        projectName={project.name}
        exports={projectExports}
        activeRenderJob={activeRenderJob}
        capabilities={capabilities}
        hasClips={clips.length > 0}
        hasSubtitles={project.plan.subtitles.length > 0}
        usesRemotionLayer={Boolean(
          (project.settings.motionGraphics.enabled &&
            project.plan.motionGraphics.some((m) => m.enabled)) ||
            (project.settings.motionGraphics.useRemotionSubtitles &&
              project.settings.subtitles.enabled &&
              project.plan.subtitles.length > 0)
        )}
        onClose={() => setExportModalOpen(false)}
        onStartExport={() => void handleRunJob(() => api.exportVideo(project.id))}
        onStartPreview={() => void handleRunJob(() => api.renderPreview(project.id))}
        onCancelJob={async (jobId) => {
          await api.cancelJob(jobId);
          await refreshActiveProject(project.id);
        }}
      />
    </div>
  );
}
