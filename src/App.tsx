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
  Play,
} from 'lucide-react';
import { api, setAuthToken } from './lib/api';
import { AuthView } from './components/AuthView';
import { SimpleHomeView } from './components/SimpleHomeView';
import { SimpleJobView } from './components/SimpleJobView';
import { ClipsAndBrollSidebar } from './components/ClipsAndBrollSidebar';
import { VideoStage } from './components/VideoStage';
import { Timeline } from './components/Timeline';
import { InspectorPanel } from './components/InspectorPanel';
import { ExportModal } from './components/ExportModal';
import { HeaderModelMenu } from './components/HeaderModelMenu';
import {
  AI_PROVIDER_CATALOG,
  type AiAnalysisConfig,
  type AspectFormat,
  type BrollAsset,
  type ContentType,
  type EditPlan,
  type EditSettings,
  type FitMode,
  type ProjectDetailResponse,
  type ProjectListItem,
  type SystemCapabilities,
  type UserInfo,
} from '../shared/types';

interface EditorSnapshot {
  settings: EditSettings;
  plan: EditPlan;
}

type WorkspaceMode = 'simple' | 'advanced';

const PREFERRED_AI_STORAGE_KEY = 'andres_preferred_ai_v1';

function readSavedPreferredAi(): AiAnalysisConfig | null {
  try {
    const raw = window.localStorage.getItem(PREFERRED_AI_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AiAnalysisConfig>;
    if (
      parsed.provider &&
      parsed.provider in AI_PROVIDER_CATALOG &&
      typeof parsed.model === 'string' &&
      parsed.model.trim().length >= 2
    ) {
      return { provider: parsed.provider, model: parsed.model.trim() };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function readInitialUrlRoute(): { projectId: string | null; mode: WorkspaceMode } {
  try {
    const params = new URLSearchParams(window.location.search);
    const projectId = params.get('project')?.trim() || null;
    const mode: WorkspaceMode = params.get('mode') === 'advanced' ? 'advanced' : 'simple';
    return { projectId, mode };
  } catch {
    return { projectId: null, mode: 'simple' };
  }
}

function syncUrlRoute(projectId: string | null, mode: WorkspaceMode): void {
  try {
    const url = new URL(window.location.href);
    if (projectId) {
      url.searchParams.set('project', projectId);
      url.searchParams.set('mode', mode);
    } else {
      url.searchParams.delete('project');
      url.searchParams.delete('mode');
    }
    window.history.replaceState({}, '', url.pathname + url.search);
  } catch {
    // ignore history errors inside sandboxed iframes
  }
}

function deriveProjectNameFromFile(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, '').trim();
  const cleaned = withoutExt.replace(/\s+/g, ' ').slice(0, 90);
  return cleaned || `Video ${new Date().toLocaleDateString('es-ES')}`;
}

export default function App() {
  const initialRoute = useRef(readInitialUrlRoute());

  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [user, setUser] = useState<UserInfo | null>(null);
  const [projects, setProjects] = useState<ProjectListItem[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);

  // Preferred AI model (respects DeepSeek by default when configured)
  const [preferredAi, setPreferredAi] = useState<AiAnalysisConfig>(
    () => readSavedPreferredAi() || { provider: 'deepseek', model: AI_PROVIDER_CATALOG.deepseek.defaultModel }
  );

  // Active workspace state
  const [activeProjectId, setActiveProjectId] = useState<string | null>(initialRoute.current.projectId);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(initialRoute.current.mode);
  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [brollAssets, setBrollAssets] = useState<BrollAsset[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'preview' | 'original'>('preview');
  const [currentTime, setCurrentTime] = useState(0);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  // Simple upload & auto-edit state
  const [uploadingFile, setUploadingFile] = useState<{
    name: string;
    size: number;
    progress: number;
    stage: string;
  } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [simpleImmediateError, setSimpleImmediateError] = useState<string | null>(null);
  const [retryingAutoEdit, setRetryingAutoEdit] = useState(false);
  const uploadInFlightRef = useRef(false);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<EditorSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditorSnapshot[]>([]);
  const autosaveTimerRef = useRef<number | null>(null);

  const refreshCapabilities = useCallback(async () => {
    const caps = await api.getCapabilities();
    setCapabilities(caps);
    // If user has no saved preference yet, automatically prefer DeepSeek when configured
    if (!readSavedPreferredAi()) {
      const order: Array<'deepseek' | 'openai' | 'anthropic' | 'gemini'> = [
        'deepseek',
        'openai',
        'anthropic',
        'gemini',
      ];
      for (const pid of order) {
        const found = caps.aiProviders.find((p) => p.id === pid && p.configured);
        if (found) {
          setPreferredAi({ provider: found.id, model: found.defaultModel });
          break;
        }
      }
    }
  }, []);

  const handleChangePreferredAi = useCallback((next: AiAnalysisConfig) => {
    setPreferredAi(next);
    try {
      window.localStorage.setItem(PREFERRED_AI_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    void refreshCapabilities().catch(() => {});
  }, [refreshCapabilities]);

  // Restore active session from HttpOnly cookie on tab reload / revisit
  useEffect(() => {
    let cancelled = false;
    void api
      .me()
      .then((res) => {
        if (!cancelled) setUser(res.user);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setCheckingSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep URL synced with active project & view mode so reloading returns to the same job
  useEffect(() => {
    if (checkingSession) return;
    syncUrlRoute(activeProjectId, workspaceMode);
  }, [activeProjectId, workspaceMode, checkingSession]);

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
    try {
      const res = await api.getProject(projId);
      setDetail(res);
      setSelectedClipId((prev) => {
        if (prev && res.clips.some((c) => c.id === prev)) return prev;
        return res.clips[0]?.id || null;
      });
    } catch {
      // Project may have been deleted or belongs to another user; return home cleanly
      setActiveProjectId(null);
      setDetail(null);
    }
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
      setLoadingDetail(true);
      void refreshActiveProject(activeProjectId).finally(() => setLoadingDetail(false));
    }
  }, [user, activeProjectId, refreshActiveProject]);

  // Poll Mis videos list while on home screen if any project has an active job
  const hasAnyActiveProjectJob = projects.some(
    (p) => p.latestJob && (p.latestJob.status === 'queued' || p.latestJob.status === 'running')
  );
  useEffect(() => {
    if (!user || activeProjectId || !hasAnyActiveProjectJob) return;
    const timer = window.setInterval(() => {
      void refreshProjects();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [user, activeProjectId, hasAnyActiveProjectJob, refreshProjects]);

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
      void refreshProjects();
    }
    prevActiveJobIdRef.current = currId;
  }, [activeJob, user, refreshBroll, refreshProjects]);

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

  const handleLogout = async () => {
    await api.logout().catch(() => {});
    setAuthToken(null);
    setUser(null);
    setActiveProjectId(null);
    setWorkspaceMode('simple');
    setDetail(null);
    setProjects([]);
    setSimpleImmediateError(null);
    syncUrlRoute(null, 'simple');
  };

  const handleUploadAndAutoEdit = async (file: File) => {
    if (uploadInFlightRef.current) return;
    uploadInFlightRef.current = true;
    setUploadError(null);
    setSimpleImmediateError(null);

    const projectName = deriveProjectNameFromFile(file.name);
    setUploadingFile({ name: file.name, size: file.size, progress: 0, stage: 'Subiendo video' });

    let createdProjectId: string | null = null;
    try {
      const created = await api.createProject(projectName, 'reel_vertical', preferredAi);
      createdProjectId = created.project.id;

      const uploadedDetail = await api.uploadClipWithProgress(createdProjectId, file, (pct) => {
        setUploadingFile((prev) =>
          prev
            ? {
                ...prev,
                progress: pct,
                stage: pct >= 100 ? 'Iniciando edición con IA' : 'Subiendo video',
              }
            : null
        );
      });

      setDetail(uploadedDetail);
      setSelectedClipId(uploadedDetail.clips[0]?.id || null);
      setWorkspaceMode('simple');
      setActiveProjectId(createdProjectId);

      // Automatically trigger chained auto-edit with zero extra clicks
      try {
        await api.startAutoEdit(createdProjectId, {
          provider: preferredAi.provider,
          model: preferredAi.model,
        });
        await refreshActiveProject(createdProjectId);
      } catch (autoErr) {
        // Keep the uploaded clip & project open in SimpleJobView so user can retry without re-uploading
        setSimpleImmediateError(
          autoErr instanceof Error
            ? autoErr.message
            : 'No se pudo iniciar la edición automática. Puedes reintentar sin volver a subir el video.'
        );
      }

      void refreshProjects();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'No se pudo subir el video.');
      if (createdProjectId) {
        void refreshProjects();
      }
    } finally {
      setUploadingFile(null);
      uploadInFlightRef.current = false;
    }
  };

  const handleRetrySimpleAutoEdit = async (forceReanalyze = false) => {
    if (!detail || retryingAutoEdit) return;
    setRetryingAutoEdit(true);
    setSimpleImmediateError(null);
    try {
      const ai = detail.project.settings.aiAnalysis;
      await api.startAutoEdit(detail.project.id, {
        provider: ai.provider,
        model: ai.model,
        forceReanalyze,
      });
      await refreshActiveProject(detail.project.id);
      void refreshProjects();
    } catch (err) {
      setSimpleImmediateError(
        err instanceof Error ? err.message : 'No se pudo iniciar el reintento.'
      );
    } finally {
      setRetryingAutoEdit(false);
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-[#0B0F19] text-[#F1F5F9] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-[#60A5FA]" />
          <span>Cargando tu espacio de trabajo...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthView capabilities={capabilities} onAuthenticated={setUser} />;
  }

  if (!activeProjectId) {
    return (
      <SimpleHomeView
        user={user}
        projects={projects}
        capabilities={capabilities}
        preferredAi={preferredAi}
        loading={loadingProjects}
        uploadingFile={uploadingFile}
        uploadError={uploadError}
        onChangePreferredAi={handleChangePreferredAi}
        onRefreshCapabilities={refreshCapabilities}
        onUploadAndAutoEdit={handleUploadAndAutoEdit}
        onOpenProjectSimple={(id) => {
          setSimpleImmediateError(null);
          setWorkspaceMode('simple');
          setActiveProjectId(id);
        }}
        onOpenProjectAdvanced={(id) => {
          setSimpleImmediateError(null);
          setWorkspaceMode('advanced');
          setActiveProjectId(id);
        }}
        onCreateBlankAdvanced={async () => {
          const created = await api.createProject(
            `Proyecto ${new Date().toLocaleDateString('es-ES')}`,
            'tutorial_educativo',
            preferredAi
          );
          await refreshProjects();
          setDetail(created);
          setWorkspaceMode('advanced');
          setActiveProjectId(created.project.id);
        }}
        onDeleteProject={async (id) => {
          await api.deleteProject(id);
          await refreshProjects();
        }}
        onLogout={handleLogout}
      />
    );
  }

  if (!detail || loadingDetail && detail.project.id !== activeProjectId) {
    return (
      <div className="min-h-screen bg-[#0B0F19] text-[#F1F5F9] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-[#60A5FA]" />
          <span>Cargando proyecto...</span>
        </div>
      </div>
    );
  }

  if (workspaceMode === 'simple') {
    return (
      <SimpleJobView
        detail={detail}
        capabilities={capabilities}
        immediateError={simpleImmediateError}
        retrying={retryingAutoEdit}
        onBackHome={() => {
          setSimpleImmediateError(null);
          setActiveProjectId(null);
          setDetail(null);
          void refreshProjects();
        }}
        onOpenAdvancedEditor={() => {
          setSimpleImmediateError(null);
          setWorkspaceMode('advanced');
        }}
        onChangeAiConfig={async (nextAi) => {
          handleChangePreferredAi(nextAi);
          const updated = await api.updateProject(detail.project.id, {
            settings: { ...detail.project.settings, aiAnalysis: nextAi },
          });
          setDetail(updated);
          setSimpleImmediateError(null);
        }}
        onRefreshCapabilities={refreshCapabilities}
        onRetryAutoEdit={handleRetrySimpleAutoEdit}
        onCancelJob={async (jobId) => {
          await api.cancelJob(jobId);
          await refreshActiveProject(detail.project.id);
          void refreshProjects();
        }}
      />
    );
  }

  const { project, clips, exports: projectExports, usage, hasMixedFormats } = detail;
  const previewExport =
    projectExports.find((e) => e.id === project.previewExportId) ||
    projectExports.find((e) => e.kind === 'preview') ||
    null;

  const activeRenderJob =
    activeJob &&
    (activeJob.type === 'render_preview' ||
      activeJob.type === 'render_export' ||
      activeJob.type === 'auto_edit')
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
              setWorkspaceMode('simple');
              void refreshProjects();
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
            title="Volver a Mis videos"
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
          {hasFinalExport && (
            <button
              type="button"
              onClick={() => setWorkspaceMode('simple')}
              className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#182032] hover:bg-[#232E47] border border-slate-700/80 text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors"
            >
              <Play className="w-3 h-3 text-emerald-400" />
              <span>Ver resultado</span>
            </button>
          )}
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
