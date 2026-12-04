import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Scissors,
  Subtitles,
  Type,
  Layers,
  Sliders,
  ListChecks,
  Download,
  Plus,
  Trash2,
  RotateCcw,
  Sparkles,
  AlertTriangle,
  Wand2,
} from 'lucide-react';
import { MotionGraphicsPanel } from './MotionGraphicsPanel';
import { AiProviderSelector } from './AiProviderSelector';
import { formatTimecode, getSignedMediaToken } from '../lib/api';
import {
  createDefaultSettings,
  SilenceProfilePresets,
  type AspectFormat,
  type BrollAsset,
  type ClipRecord,
  type EditPlan,
  type EditSettings,
  type FitMode,
  type FontChoice,
  type ProjectPreset,
  type SilenceProfile,
  type SubtitlePreset,
  type SystemCapabilities,
  type UsageSummary,
  type VerticalPosition,
  type ZoomMode,
} from '../../shared/types';

interface InspectorPanelProps {
  projectId: string;
  clips: ClipRecord[];
  selectedClipId: string | null;
  currentTime: number;
  settings: EditSettings;
  plan: EditPlan;
  brollAssets: BrollAsset[];
  usage: UsageSummary;
  capabilities: SystemCapabilities | null;
  isBusy: boolean;
  onChangeSettings: (next: EditSettings) => void;
  onChangePlan: (next: EditPlan) => void;
  onSeek: (timeSec: number) => void;
  onRefreshCapabilities: () => Promise<void>;
  onRunDetectSilences: () => void;
  onRunFullAnalysis: () => void;
}

type InspectorTab = 'estilo' | 'motion' | 'silencios' | 'subtitulos' | 'titulos_zooms' | 'broll' | 'decisiones';

export function InspectorPanel({
  projectId,
  clips,
  selectedClipId,
  currentTime,
  settings,
  plan,
  brollAssets,
  usage,
  capabilities,
  isBusy,
  onChangeSettings,
  onChangePlan,
  onSeek,
  onRefreshCapabilities,
  onRunDetectSilences,
  onRunFullAnalysis,
}: InspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>('estilo');
  const [showAiBrollWarning, setShowAiBrollWarning] = useState(false);

  const availableFonts: FontChoice[] = capabilities?.fontsAvailable || ['Poppins', 'Montserrat', 'Inter', 'Noto Sans'];

  const handleApplyPreset = (preset: ProjectPreset) => {
    const fresh = createDefaultSettings(preset);
    onChangeSettings({
      ...fresh,
      subtitles: {
        ...fresh.subtitles,
        suggestedPosition: settings.subtitles.suggestedPosition,
        suggestedReason: settings.subtitles.suggestedReason,
      },
    });
  };

  const handleSilenceProfile = (profile: SilenceProfile) => {
    onChangeSettings({
      ...settings,
      silences: {
        ...settings.silences,
        profile,
        ...SilenceProfilePresets[profile],
      },
    });
  };

  const handleSubtitlePreset = (preset: SubtitlePreset) => {
    if (preset === 'karaoke' && !plan.hasWordLevelAlignment) return;
    const base = { ...settings.subtitles, preset };
    if (preset === 'tutorial_limpio') {
      base.backgroundEnabled = true;
      base.backgroundOpacity = 0.72;
      base.outlineWidth = 2;
    } else if (preset === 'palabras_destacadas') {
      base.backgroundEnabled = false;
      base.outlineWidth = 4;
      base.highlightColor = '#60A5FA';
    } else if (preset === 'minimalista') {
      base.backgroundEnabled = false;
      base.outlineWidth = 2;
      base.shadowDepth = 1;
    }
    onChangeSettings({ ...settings, subtitles: base });
  };

  const handleDownloadSrt = async () => {
    const token = await getSignedMediaToken(`srt:${projectId}`);
    const url = `/api/projects/${projectId}/subtitles.srt?token=${encodeURIComponent(token)}`;
    const link = document.createElement('a');
    link.href = url;
    link.download = `subtitulos-${projectId}.srt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleAddManualTitle = () => {
    const firstClip = clips[0];
    if (!firstClip) return;
    const start = 0.5;
    const end = Math.min(firstClip.metadata.duration, 3.5);
    const newTitle = {
      id: `title_manual_${Date.now().toString(36)}`,
      clipId: firstClip.id,
      sourceStart: start,
      sourceEnd: end,
      timelineStart: start,
      timelineEnd: end,
      text: 'MÓDULO 1',
      subtitleText: '',
      position: (settings.subtitles.position === 'superior' ? 'inferior' : 'superior') as VerticalPosition,
      fontFamily: settings.subtitles.fontFamily,
      color: '#FFFFFF',
      accentColor: '#3B82F6',
      animation: 'fade' as const,
      reason: 'Título añadido manualmente por el creador.',
      confidence: 1,
      enabled: true,
    };
    onChangePlan({ ...plan, titles: [...plan.titles, newTitle] });
  };

  const handleAddManualZoom = () => {
    const firstClip = clips[0];
    if (!firstClip) return;
    const start = Math.min(1, Math.max(0, firstClip.metadata.duration - 2));
    const end = Math.min(firstClip.metadata.duration, start + 3);
    const newZoom = {
      id: `zoom_manual_${Date.now().toString(36)}`,
      clipId: firstClip.id,
      sourceStart: start,
      sourceEnd: end,
      timelineStart: start,
      timelineEnd: end,
      scale: settings.zooms.intensity,
      anchorX: 0.5,
      anchorY: 0.42,
      reason: 'Zoom añadido manualmente por el creador.',
      confidence: 1,
      enabled: true,
    };
    onChangePlan({ ...plan, zooms: [...plan.zooms, newZoom] });
  };

  const TABS: Array<{ id: InspectorTab; label: string; icon: React.ReactNode }> = [
    { id: 'estilo', label: 'Estilo', icon: <Sliders className="w-3.5 h-3.5" /> },
    { id: 'motion', label: 'Motion', icon: <Wand2 className="w-3.5 h-3.5" /> },
    { id: 'silencios', label: 'Silencios', icon: <Scissors className="w-3.5 h-3.5" /> },
    { id: 'subtitulos', label: 'Subtítulos', icon: <Subtitles className="w-3.5 h-3.5" /> },
    { id: 'titulos_zooms', label: 'Títulos/Zoom', icon: <Type className="w-3.5 h-3.5" /> },
    { id: 'broll', label: 'B-Roll', icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 'decisiones', label: 'IA', icon: <ListChecks className="w-3.5 h-3.5" /> },
  ];

  return (
    <aside className="bg-[#111827] border border-slate-800/90 rounded-xl flex flex-col overflow-hidden h-full">
      {/* Tabs */}
      <div className="p-2 border-b border-slate-800/80 grid grid-cols-4 gap-1 bg-[#0E1320]">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex items-center justify-center gap-1 py-1.5 px-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === t.id
                ? 'bg-[#1E293B] text-white border border-slate-700'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* Tab content */}
      <motion.div
        key={tab}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.14, ease: 'easeOut' }}
        className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs"
      >
        {tab === 'estilo' && (
          <>
            <div className="space-y-2">
              <div className="font-semibold text-white">Preset de edición</div>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  [
                    ['tutorial_educativo', 'Tutorial educativo'],
                    ['youtube_dinamico', 'YouTube dinámico'],
                    ['reel_vertical', 'Reel vertical'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleApplyPreset(id)}
                    className={`px-3 py-2 text-left rounded-lg border transition-colors ${
                      settings.preset === id
                        ? 'bg-[#182032] border-[#3B82F6] text-white font-semibold'
                        : 'bg-[#0B0F19] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-slate-800">
              <div className="font-semibold text-white">Formato de salida</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['original', 'Original'],
                    ['16:9', 'Horizontal 16:9'],
                    ['9:16', 'Vertical 9:16'],
                    ['1:1', 'Cuadrado 1:1'],
                  ] as Array<[AspectFormat, string]>
                ).map(([fmt, label]) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => onChangeSettings({ ...settings, aspectFormat: fmt })}
                    className={`px-2.5 py-2 rounded-lg border text-center transition-colors ${
                      settings.aspectFormat === fmt
                        ? 'bg-[#182032] border-[#3B82F6] text-white font-semibold'
                        : 'bg-[#0B0F19] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="space-y-1 pt-1">
                <label className="text-[11px] text-slate-400">Encuadre (sin deformar ni estirar)</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['ajustar_fondo', 'Ajustar con fondo'],
                      ['recortar', 'Recortar'],
                    ] as Array<[FitMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onChangeSettings({ ...settings, fitMode: mode })}
                      className={`px-2.5 py-1.5 rounded-lg border transition-colors ${
                        settings.fitMode === mode
                          ? 'bg-[#182032] border-[#8B5CF6] text-white font-semibold'
                          : 'bg-[#0B0F19] border-slate-800 text-slate-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Individual module toggles */}
            <div className="space-y-2 pt-3 border-t border-slate-800">
              <div className="font-semibold text-white">Módulos activos</div>
              {(
                [
                  ['Recorte de silencios', settings.silences.enabled, (v: boolean) => onChangeSettings({ ...settings, silences: { ...settings.silences, enabled: v } })],
                  ['Motion Graphics (Remotion)', settings.motionGraphics.enabled, (v: boolean) => onChangeSettings({ ...settings, motionGraphics: { ...settings.motionGraphics, enabled: v } })],
                  ['Zooms editoriales', settings.zooms.enabled, (v: boolean) => onChangeSettings({ ...settings, zooms: { ...settings.zooms, enabled: v } })],
                  ['Títulos y textos destacados', settings.titlesEnabled, (v: boolean) => onChangeSettings({ ...settings, titlesEnabled: v })],
                  ['Subtítulos sincronizados', settings.subtitles.enabled, (v: boolean) => onChangeSettings({ ...settings, subtitles: { ...settings.subtitles, enabled: v } })],
                  ['B-Roll contextual', settings.broll.enabled, (v: boolean) => onChangeSettings({ ...settings, broll: { ...settings.broll, enabled: v } })],
                ] as Array<[string, boolean, (v: boolean) => void]>
              ).map(([label, checked, onToggle]) => (
                <label
                  key={label}
                  className="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-[#0B0F19] border border-slate-800 cursor-pointer"
                >
                  <span className="text-slate-200">{label}</span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => onToggle(e.target.checked)}
                    className="accent-[#3B82F6] w-4 h-4"
                  />
                </label>
              ))}
            </div>

            <div className="pt-3 border-t border-slate-800">
              <AiProviderSelector
                value={settings.aiAnalysis}
                capabilities={capabilities}
                clipsCount={clips.length}
                isBusy={isBusy}
                onChange={(nextAi) => onChangeSettings({ ...settings, aiAnalysis: nextAi })}
                onRunAnalysis={onRunFullAnalysis}
                onRefreshCapabilities={onRefreshCapabilities}
              />
            </div>
          </>
        )}

        {tab === 'motion' && (
          <MotionGraphicsPanel
            clips={clips}
            selectedClipId={selectedClipId}
            currentTime={currentTime}
            settings={settings}
            plan={plan}
            capabilities={capabilities}
            availableFonts={availableFonts}
            onChangeSettings={onChangeSettings}
            onChangePlan={onChangePlan}
            onSeek={onSeek}
          />
        )}

        {tab === 'silencios' && (
          <>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">Detección real de voz (FFmpeg)</span>
              <input
                type="checkbox"
                checked={settings.silences.enabled}
                onChange={(e) =>
                  onChangeSettings({
                    ...settings,
                    silences: { ...settings.silences, enabled: e.target.checked },
                  })
                }
                className="accent-[#3B82F6] w-4 h-4"
              />
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['natural', 'Natural'],
                  ['agil', 'Ágil'],
                  ['intenso', 'Intenso'],
                ] as Array<[SilenceProfile, string]>
              ).map(([prof, label]) => (
                <button
                  key={prof}
                  type="button"
                  onClick={() => handleSilenceProfile(prof)}
                  className={`py-1.5 px-2 rounded-lg border font-medium transition-colors ${
                    settings.silences.profile === prof
                      ? 'bg-[#182032] border-[#3B82F6] text-white'
                      : 'bg-[#0B0F19] border-slate-800 text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-800">
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-slate-300">
                  <span>Duración mínima de pausa</span>
                  <span className="font-mono-tabular text-[#60A5FA]">{settings.silences.minSilenceSec.toFixed(2)}s</span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={2.0}
                  step={0.05}
                  value={settings.silences.minSilenceSec}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      silences: { ...settings.silences, minSilenceSec: parseFloat(e.target.value) },
                    })
                  }
                  className="w-full accent-[#3B82F6]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-slate-300">
                  <span>Margen después de voz (evita cortar sílabas)</span>
                  <span className="font-mono-tabular text-[#60A5FA]">{settings.silences.padBeforeSec.toFixed(2)}s</span>
                </div>
                <input
                  type="range"
                  min={0.04}
                  max={0.35}
                  step={0.01}
                  value={settings.silences.padBeforeSec}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      silences: { ...settings.silences, padBeforeSec: parseFloat(e.target.value) },
                    })
                  }
                  className="w-full accent-[#3B82F6]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-slate-300">
                  <span>Margen antes de la siguiente voz</span>
                  <span className="font-mono-tabular text-[#60A5FA]">{settings.silences.padAfterSec.toFixed(2)}s</span>
                </div>
                <input
                  type="range"
                  min={0.04}
                  max={0.35}
                  step={0.01}
                  value={settings.silences.padAfterSec}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      silences: { ...settings.silences, padAfterSec: parseFloat(e.target.value) },
                    })
                  }
                  className="w-full accent-[#3B82F6]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-slate-300">
                  <span>Pausa natural que se conserva</span>
                  <span className="font-mono-tabular text-[#60A5FA]">{settings.silences.keepPauseSec.toFixed(2)}s</span>
                </div>
                <input
                  type="range"
                  min={0.02}
                  max={0.5}
                  step={0.02}
                  value={settings.silences.keepPauseSec}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      silences: { ...settings.silences, keepPauseSec: parseFloat(e.target.value) },
                    })
                  }
                  className="w-full accent-[#3B82F6]"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={isBusy || clips.length === 0 || !capabilities?.ffmpegAvailable}
              onClick={onRunDetectSilences}
              className="w-full py-2 px-3 rounded-lg bg-[#1E293B] hover:bg-[#334155] border border-slate-700 text-white font-semibold disabled:opacity-45 transition-colors"
            >
              Detectar silencios en audio (FFmpeg)
            </button>

            <div className="space-y-2 pt-2 border-t border-slate-800">
              <div className="flex items-center justify-between text-slate-300 font-medium">
                <span>Cortes detectados ({plan.silences.length})</span>
                {plan.silences.some((s) => s.action === 'cut') && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangePlan({
                        ...plan,
                        silences: plan.silences.map((s) => ({ ...s, action: 'keep' })),
                      })
                    }
                    className="text-[11px] text-[#60A5FA] hover:underline"
                  >
                    Restaurar todos
                  </button>
                )}
              </div>

              {plan.silences.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Pulsa «Detectar silencios en audio» para analizar la pista de voz real sin alterar los archivos originales.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {plan.silences.map((s) => (
                    <div
                      key={s.id}
                      className="p-2 bg-[#0B0F19] border border-slate-800 rounded-lg flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-mono-tabular text-slate-200">
                          {formatTimecode(s.start)} – {formatTimecode(s.end)} ({s.duration.toFixed(2)}s)
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">{s.reason}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onChangePlan({
                            ...plan,
                            silences: plan.silences.map((item) =>
                              item.id === s.id
                                ? { ...item, action: item.action === 'cut' ? 'keep' : 'cut' }
                                : item
                            ),
                          })
                        }
                        className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium shrink-0 ${
                          s.action === 'cut'
                            ? 'bg-rose-950/60 border border-rose-800 text-rose-200 hover:bg-rose-900/70'
                            : 'bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700'
                        }`}
                      >
                        {s.action === 'cut' ? <RotateCcw className="w-3 h-3" /> : <Scissors className="w-3 h-3" />}
                        <span>{s.action === 'cut' ? 'Restaurar' : 'Recortar'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'subtitulos' && (
          <>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">Subtítulos en español</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={plan.subtitles.length === 0}
                  onClick={() => void handleDownloadSrt()}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-[#1E293B] hover:bg-[#334155] disabled:opacity-40 text-[11px] text-slate-200"
                >
                  <Download className="w-3 h-3" />
                  <span>SRT</span>
                </button>
                <input
                  type="checkbox"
                  checked={settings.subtitles.enabled}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      subtitles: { ...settings.subtitles, enabled: e.target.checked },
                    })
                  }
                  className="accent-[#3B82F6] w-4 h-4"
                />
              </div>
            </div>

            {/* Presets */}
            <div className="space-y-1.5">
              <span className="text-[11px] text-slate-400">Estilo predefinido</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['tutorial_limpio', 'Tutorial limpio'],
                    ['palabras_destacadas', 'Palabras destacadas'],
                    ['minimalista', 'Minimalista'],
                    ['karaoke', 'Karaoke (por palabra)'],
                  ] as Array<[SubtitlePreset, string]>
                ).map(([pId, label]) => {
                  const disabled = pId === 'karaoke' && !plan.hasWordLevelAlignment;
                  return (
                    <button
                      key={pId}
                      type="button"
                      disabled={disabled}
                      title={disabled ? 'Solo disponible cuando hay alineación real por palabra.' : undefined}
                      onClick={() => handleSubtitlePreset(pId)}
                      className={`px-2 py-1.5 rounded-lg border text-[11px] transition-colors ${
                        settings.subtitles.preset === pId
                          ? 'bg-[#182032] border-[#3B82F6] text-white font-semibold'
                          : 'bg-[#0B0F19] border-slate-800 text-slate-300 disabled:opacity-40 disabled:cursor-not-allowed'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              {!plan.hasWordLevelAlignment && (
                <p className="text-[10px] text-slate-500">
                  Subtítulos sincronizados por frase (sin simular karaoke falso cuando no existen tiempos por palabra).
                </p>
              )}
            </div>

            {/* Typography & Colors */}
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Fuente (TTF compartida)</span>
                <select
                  value={settings.subtitles.fontFamily}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      subtitles: { ...settings.subtitles, fontFamily: e.target.value as FontChoice },
                    })
                  }
                  className="w-full px-2 py-1.5 bg-[#0B0F19] border border-slate-700 rounded text-xs text-white"
                >
                  {availableFonts.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Líneas máximas</span>
                <select
                  value={settings.subtitles.maxLines}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      subtitles: { ...settings.subtitles, maxLines: Number(e.target.value) as 1 | 2 },
                    })
                  }
                  className="w-full px-2 py-1.5 bg-[#0B0F19] border border-slate-700 rounded text-xs text-white"
                >
                  <option value={1}>1 línea</option>
                  <option value={2}>2 líneas</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Tamaño ({settings.subtitles.fontSize}px)</span>
                <input
                  type="range"
                  min={28}
                  max={68}
                  value={settings.subtitles.fontSize}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      subtitles: { ...settings.subtitles, fontSize: Number(e.target.value) },
                    })
                  }
                  className="w-full accent-[#3B82F6]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Margen seguridad ({settings.subtitles.safeMarginPercent}%)</span>
                <input
                  type="range"
                  min={4}
                  max={18}
                  value={settings.subtitles.safeMarginPercent}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      subtitles: { ...settings.subtitles, safeMarginPercent: Number(e.target.value) },
                    })
                  }
                  className="w-full accent-[#3B82F6]"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400">Texto</span>
                <input
                  type="color"
                  value={settings.subtitles.textColor}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      subtitles: { ...settings.subtitles, textColor: e.target.value },
                    })
                  }
                  className="w-full h-8 bg-[#0B0F19] border border-slate-700 rounded cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400">Destacado</span>
                <input
                  type="color"
                  value={settings.subtitles.highlightColor}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      subtitles: { ...settings.subtitles, highlightColor: e.target.value },
                    })
                  }
                  className="w-full h-8 bg-[#0B0F19] border border-slate-700 rounded cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400">Contorno</span>
                <input
                  type="color"
                  value={settings.subtitles.outlineColor}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      subtitles: { ...settings.subtitles, outlineColor: e.target.value },
                    })
                  }
                  className="w-full h-8 bg-[#0B0F19] border border-slate-700 rounded cursor-pointer"
                />
              </label>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.subtitles.backgroundEnabled}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      subtitles: { ...settings.subtitles, backgroundEnabled: e.target.checked },
                    })
                  }
                  className="accent-[#3B82F6]"
                />
                <span>Fondo detrás del subtítulo</span>
              </label>
            </div>

            {/* Position & AI safe suggestion */}
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-400">Posición vertical ({settings.subtitles.offsetYPercent}%)</span>
                <button
                  type="button"
                  onClick={() => {
                    const pos = settings.subtitles.suggestedPosition;
                    const y = pos === 'superior' ? 16 : pos === 'central' ? 50 : 84;
                    onChangeSettings({
                      ...settings,
                      subtitles: { ...settings.subtitles, position: pos, offsetYPercent: y },
                    });
                  }}
                  className="text-[11px] text-[#60A5FA] hover:underline"
                >
                  Usar sugerida ({settings.subtitles.suggestedPosition})
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['superior', 'Superior', 16],
                    ['central', 'Central', 50],
                    ['inferior', 'Inferior', 84],
                  ] as Array<[VerticalPosition, string, number]>
                ).map(([pos, label, y]) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        subtitles: { ...settings.subtitles, position: pos, offsetYPercent: y },
                      })
                    }
                    className={`py-1.5 rounded border text-[11px] ${
                      settings.subtitles.position === pos
                        ? 'bg-[#182032] border-[#3B82F6] text-white font-semibold'
                        : 'bg-[#0B0F19] border-slate-800 text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-slate-500">
                Sugerencia: {settings.subtitles.suggestedReason} También puedes arrastrar el subtítulo sobre el reproductor.
              </p>
            </div>

            {/* Inline editable subtitle cues */}
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <div className="font-medium text-slate-300">Bloques de texto ({plan.subtitles.length})</div>
              {plan.subtitles.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Ejecuta «Analizar video con IA y transcribir» para generar subtítulos sincronizados reales en español.
                </p>
              ) : (
                <div className="space-y-2">
                  {plan.subtitles.map((cue) => (
                    <div key={cue.id} className="p-2 bg-[#0B0F19] border border-slate-800 rounded-lg space-y-1.5">
                      <div className="flex items-center justify-between text-[10px] font-mono-tabular text-slate-400">
                        <span>
                          {formatTimecode(cue.timelineStart)} → {formatTimecode(cue.timelineEnd)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onChangePlan({
                              ...plan,
                              subtitles: plan.subtitles.filter((c) => c.id !== cue.id),
                            })
                          }
                          className="text-slate-500 hover:text-rose-400"
                          title="Eliminar subtítulo"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={cue.text}
                        onChange={(e) =>
                          onChangePlan({
                            ...plan,
                            subtitles: plan.subtitles.map((c) =>
                              c.id === cue.id ? { ...c, text: e.target.value } : c
                            ),
                          })
                        }
                        className="w-full px-2 py-1 text-xs bg-[#111827] border border-slate-700 rounded text-white resize-none"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'titulos_zooms' && (
          <>
            {/* Zoom Controls */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">Zooms y reencuadres</span>
                <button
                  type="button"
                  disabled={clips.length === 0}
                  onClick={handleAddManualZoom}
                  className="flex items-center gap-1 text-[11px] text-[#60A5FA] hover:underline disabled:opacity-40"
                >
                  <Plus className="w-3 h-3" /> Añadir zoom
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['desactivados', 'Desactivados'],
                    ['sutiles', 'Sutiles'],
                    ['dinamicos', 'Dinámicos'],
                  ] as Array<[ZoomMode, string]>
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        ...settings,
                        zooms: {
                          ...settings.zooms,
                          enabled: m !== 'desactivados',
                          mode: m,
                          intensity: m === 'dinamicos' ? 1.16 : 1.08,
                        },
                      })
                    }
                    className={`py-1.5 rounded border text-[11px] ${
                      settings.zooms.mode === m
                        ? 'bg-[#182032] border-[#8B5CF6] text-white font-semibold'
                        : 'bg-[#0B0F19] border-slate-800 text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Intensidad</span>
                    <span className="font-mono-tabular text-white">{settings.zooms.intensity.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={1.04}
                    max={1.25}
                    step={0.01}
                    value={settings.zooms.intensity}
                    onChange={(e) =>
                      onChangeSettings({
                        ...settings,
                        zooms: { ...settings.zooms, intensity: parseFloat(e.target.value) },
                      })
                    }
                    className="w-full accent-[#8B5CF6]"
                  />
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Frecuencia máx.</span>
                    <span className="font-mono-tabular text-white">{settings.zooms.maxPerMinute}/min</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={6}
                    step={1}
                    value={settings.zooms.maxPerMinute}
                    onChange={(e) =>
                      onChangeSettings({
                        ...settings,
                        zooms: { ...settings.zooms, maxPerMinute: Number(e.target.value) },
                      })
                    }
                    className="w-full accent-[#8B5CF6]"
                  />
                </label>
              </div>

              {plan.zooms.map((z) => (
                <div key={z.id} className="p-2 bg-[#0B0F19] border border-slate-800 rounded-lg space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono-tabular text-[11px] text-slate-200">
                      {formatTimecode(z.timelineStart)} – {formatTimecode(z.timelineEnd)} · {z.scale.toFixed(2)}x
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={z.enabled}
                        onChange={(e) =>
                          onChangePlan({
                            ...plan,
                            zooms: plan.zooms.map((item) =>
                              item.id === z.id ? { ...item, enabled: e.target.checked } : item
                            ),
                          })
                        }
                        className="accent-[#8B5CF6]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onChangePlan({ ...plan, zooms: plan.zooms.filter((item) => item.id !== z.id) })
                        }
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={1.04}
                    max={1.28}
                    step={0.01}
                    value={z.scale}
                    onChange={(e) =>
                      onChangePlan({
                        ...plan,
                        zooms: plan.zooms.map((item) =>
                          item.id === z.id ? { ...item, scale: parseFloat(e.target.value) } : item
                        ),
                      })
                    }
                    className="w-full accent-[#8B5CF6]"
                  />
                  <div className="text-[10px] text-slate-400">{z.reason}</div>
                </div>
              ))}
            </div>

            {/* Titles Section */}
            <div className="space-y-2.5 pt-3 border-t border-slate-800">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">Títulos y textos destacados</span>
                <button
                  type="button"
                  disabled={clips.length === 0}
                  onClick={handleAddManualTitle}
                  className="flex items-center gap-1 text-[11px] text-[#60A5FA] hover:underline disabled:opacity-40"
                >
                  <Plus className="w-3 h-3" /> Añadir título
                </button>
              </div>

              {plan.titles.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Al analizar el video, la IA propone títulos breves basados en módulos o pasos mencionados. También puedes añadir uno manualmente.
                </p>
              ) : (
                plan.titles.map((t) => (
                  <div key={t.id} className="p-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg space-y-2">
                    <div className="flex items-center justify-between text-[10px] font-mono-tabular text-slate-400">
                      <span>
                        {formatTimecode(t.timelineStart)} – {formatTimecode(t.timelineEnd)}
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={t.enabled}
                          onChange={(e) =>
                            onChangePlan({
                              ...plan,
                              titles: plan.titles.map((item) =>
                                item.id === t.id ? { ...item, enabled: e.target.checked } : item
                              ),
                            })
                          }
                          className="accent-[#3B82F6]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onChangePlan({ ...plan, titles: plan.titles.filter((item) => item.id !== t.id) })
                          }
                          className="text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={t.text}
                      onChange={(e) =>
                        onChangePlan({
                          ...plan,
                          titles: plan.titles.map((item) =>
                            item.id === t.id ? { ...item, text: e.target.value } : item
                          ),
                        })
                      }
                      className="w-full px-2 py-1 bg-[#111827] border border-slate-700 rounded text-xs font-semibold text-white"
                    />
                    <div className="grid grid-cols-3 gap-1.5">
                      <select
                        value={t.position}
                        onChange={(e) =>
                          onChangePlan({
                            ...plan,
                            titles: plan.titles.map((item) =>
                              item.id === t.id ? { ...item, position: e.target.value as VerticalPosition } : item
                            ),
                          })
                        }
                        className="px-1.5 py-1 bg-[#111827] border border-slate-700 rounded text-[11px] text-slate-200"
                      >
                        <option value="superior">Superior</option>
                        <option value="central">Central</option>
                        <option value="inferior">Inferior</option>
                      </select>
                      <select
                        value={t.animation}
                        onChange={(e) =>
                          onChangePlan({
                            ...plan,
                            titles: plan.titles.map((item) =>
                              item.id === t.id ? { ...item, animation: e.target.value as 'fade' | 'slide' } : item
                            ),
                          })
                        }
                        className="px-1.5 py-1 bg-[#111827] border border-slate-700 rounded text-[11px] text-slate-200"
                      >
                        <option value="fade">Fundido</option>
                        <option value="slide">Deslizar</option>
                      </select>
                      <input
                        type="color"
                        value={t.color}
                        onChange={(e) =>
                          onChangePlan({
                            ...plan,
                            titles: plan.titles.map((item) =>
                              item.id === t.id ? { ...item, color: e.target.value } : item
                            ),
                          })
                        }
                        className="w-full h-7 bg-[#111827] border border-slate-700 rounded cursor-pointer"
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {tab === 'broll' && (
          <>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">B-Roll contextual</span>
              <input
                type="checkbox"
                checked={settings.broll.enabled}
                onChange={(e) =>
                  onChangeSettings({
                    ...settings,
                    broll: { ...settings.broll, enabled: e.target.checked },
                  })
                }
                className="accent-[#3B82F6] w-4 h-4"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Frecuencia</span>
                <select
                  value={settings.broll.frequency}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      broll: { ...settings.broll, frequency: e.target.value as 'baja' | 'media' | 'alta' },
                    })
                  }
                  className="w-full px-2 py-1.5 bg-[#0B0F19] border border-slate-700 rounded text-xs text-white"
                >
                  <option value="baja">Baja</option>
                  <option value="media">Media</option>
                  <option value="alta">Alta</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Duración ({settings.broll.defaultDurationSec}s)</span>
                <input
                  type="range"
                  min={2}
                  max={6}
                  step={0.5}
                  value={settings.broll.defaultDurationSec}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      broll: { ...settings.broll, defaultDurationSec: parseFloat(e.target.value) },
                    })
                  }
                  className="w-full accent-[#3B82F6]"
                />
              </label>
            </div>

            {/* B-roll placements & missing markers */}
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <div className="font-medium text-slate-300">
                Inserciones propuestas ({plan.brollPlacements.length})
              </div>
              {plan.brollPlacements.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Sube imágenes o videos a la pestaña «B-Roll» (izquierda) y ejecuta el análisis con IA para asignarlos por contexto. La voz original siempre se conserva y el audio del B-roll se silencia por defecto.
                </p>
              ) : (
                plan.brollPlacements.map((b) => (
                  <div key={b.id} className="p-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg space-y-2">
                    <div className="flex items-center justify-between text-[10px] font-mono-tabular text-slate-400">
                      <span>
                        {formatTimecode(b.timelineStart)} – {formatTimecode(b.timelineEnd)}
                      </span>
                      <span className={b.status === 'matched' ? 'text-emerald-400' : 'text-amber-400'}>
                        {b.status === 'matched' ? 'Recurso asignado' : 'Marcador sin recurso'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-300">{b.reason}</div>
                    <select
                      value={b.assetId || ''}
                      onChange={(e) => {
                        const chosenId = e.target.value || null;
                        const asset = brollAssets.find((a) => a.id === chosenId) || null;
                        onChangePlan({
                          ...plan,
                          brollPlacements: plan.brollPlacements.map((item) =>
                            item.id === b.id
                              ? {
                                  ...item,
                                  assetId: asset ? asset.id : null,
                                  assetTitle: asset ? asset.title : null,
                                  status: asset ? 'matched' : 'marker_missing',
                                  enabled: Boolean(asset),
                                }
                              : item
                          ),
                        });
                      }}
                      className="w-full px-2 py-1.5 bg-[#111827] border border-slate-700 rounded text-[11px] text-white"
                    >
                      <option value="">Conservar plano original (sin recurso)</option>
                      {brollAssets.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title} ({a.mediaType})
                        </option>
                      ))}
                    </select>
                    {b.assetId && (
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <select
                          value={b.fitMode}
                          onChange={(e) =>
                            onChangePlan({
                              ...plan,
                              brollPlacements: plan.brollPlacements.map((item) =>
                                item.id === b.id ? { ...item, fitMode: e.target.value as 'cover' | 'contain' } : item
                              ),
                            })
                          }
                          className="px-2 py-1 bg-[#111827] border border-slate-700 rounded text-slate-200"
                        >
                          <option value="cover">Llenar encuadre</option>
                          <option value="contain">Ajustar completo</option>
                        </select>
                        <label className="flex items-center gap-1.5 text-slate-300">
                          <input
                            type="checkbox"
                            checked={b.enabled}
                            onChange={(e) =>
                              onChangePlan({
                                ...plan,
                                brollPlacements: plan.brollPlacements.map((item) =>
                                  item.id === b.id ? { ...item, enabled: e.target.checked } : item
                                ),
                              })
                            }
                            className="accent-[#3B82F6]"
                          />
                          <span>Activo</span>
                        </label>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Optional AI B-roll generation (disabled by default with explicit cost notice & confirmation) */}
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">Generación de B-roll con IA (opcional)</span>
                <input
                  type="checkbox"
                  checked={settings.broll.allowAiGeneration}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setShowAiBrollWarning(true);
                    } else {
                      onChangeSettings({
                        ...settings,
                        broll: { ...settings.broll, allowAiGeneration: false },
                      });
                    }
                  }}
                  className="accent-[#8B5CF6]"
                />
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Desactivada por defecto. Generar imágenes o clips sintéticos requiere un modelo de pago configurado y genera costos adicionales por recurso.
              </p>
              {showAiBrollWarning && (
                <div className="p-2.5 bg-amber-950/50 border border-amber-700/80 rounded-lg space-y-2 text-[11px] text-amber-100">
                  <div className="flex items-start gap-1.5 font-semibold">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>Confirmación de costo adicional</span>
                  </div>
                  <p>
                    Esta función no tiene costo fijo calculable aquí porque depende del plan de facturación de tu clave API de imagen/video. Por seguridad se mantiene en modo de confirmación manual.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onChangeSettings({
                          ...settings,
                          broll: { ...settings.broll, allowAiGeneration: true },
                        });
                        setShowAiBrollWarning(false);
                      }}
                      className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold"
                    >
                      Entendido, activar opción
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAiBrollWarning(false)}
                      className="px-2.5 py-1 rounded bg-slate-800 text-slate-200"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'decisiones' && (
          <>
            {/* Multi-provider AI config right inside the IA tab */}
            <div className="p-3 bg-[#0B0F19] border border-slate-800 rounded-lg">
              <AiProviderSelector
                value={settings.aiAnalysis}
                capabilities={capabilities}
                clipsCount={clips.length}
                isBusy={isBusy}
                onChange={(nextAi) => onChangeSettings({ ...settings, aiAnalysis: nextAi })}
                onRunAnalysis={onRunFullAnalysis}
                onRefreshCapabilities={onRefreshCapabilities}
              />
            </div>

            {/* Real Usage Metrics */}
            <div className="p-3 bg-[#0B0F19] border border-slate-800 rounded-lg space-y-2">
              <div className="font-semibold text-white">Consumo real medido</div>
              <div className="grid grid-cols-2 gap-2 font-mono-tabular text-[11px]">
                <div>
                  <div className="text-slate-400">Tokens IA</div>
                  <div className="text-white font-semibold">{usage.totalTokens.toLocaleString('es-ES')}</div>
                </div>
                <div>
                  <div className="text-slate-400">Proceso FFmpeg</div>
                  <div className="text-white font-semibold">{usage.totalFfmpegSeconds.toFixed(1)}s</div>
                </div>
              </div>
              {plan.analysisModel && (
                <div className="text-[10px] font-mono-tabular text-slate-300">
                  Último análisis: {plan.analysisModel}
                </div>
              )}
              <p className="text-[10px] text-slate-500 leading-relaxed">{usage.pricingNote}</p>
            </div>

            <div className="space-y-2">
              <div className="font-semibold text-white">
                Decisiones editoriales ({plan.decisions.length})
              </div>
              {plan.decisions.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Aún no hay decisiones registradas. Ejecuta detección de silencios o análisis con IA.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {plan.decisions.map((d) => (
                    <div key={d.id} className="p-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[#60A5FA]">{d.type}</span>
                        <span className="font-mono-tabular text-slate-400">
                          {formatTimecode(d.sourceStart)}–{formatTimecode(d.sourceEnd)} · conf. {Math.round(d.confidence * 100)}%
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">{d.reason}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </motion.div>
    </aside>
  );
}
