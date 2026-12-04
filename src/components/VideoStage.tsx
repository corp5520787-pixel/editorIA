import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import { Play, Pause, RefreshCw, Eye, Film, MoveVertical, AlertCircle } from 'lucide-react';
import { formatTimecode, getSignedMediaToken } from '../lib/api';
import {
  MotionGraphicsComposition,
  type MotionGraphicsCompositionProps,
} from '../../remotion/MotionGraphicsComposition';
import type {
  ClipRecord,
  EditPlan,
  EditSettings,
  ExportRecord,
  SubtitleCue,
  TitleOverlay,
} from '../../shared/types';

interface VideoStageProps {
  projectId: string;
  clips: ClipRecord[];
  selectedClipId: string | null;
  settings: EditSettings;
  plan: EditPlan;
  previewExport: ExportRecord | null;
  viewMode: 'preview' | 'original';
  currentTime: number;
  isRenderingPreview: boolean;
  canRender: boolean;
  onViewModeChange: (mode: 'preview' | 'original') => void;
  onTimeUpdate: (time: number) => void;
  onSubtitleYChange: (offsetYPercent: number) => void;
  onRequestRenderPreview: () => void;
}

const REMOTION_FPS = 30;

export function VideoStage({
  projectId,
  clips,
  selectedClipId,
  settings,
  plan,
  previewExport,
  viewMode,
  currentTime,
  isRenderingPreview,
  canRender,
  onViewModeChange,
  onTimeUpdate,
  onSubtitleYChange,
  onRequestRenderPreview,
}: VideoStageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerRef = useRef<PlayerRef | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [draggingSub, setDraggingSub] = useState(false);

  const selectedClip = clips.find((c) => c.id === selectedClipId) || clips[0] || null;
  const showingRenderedPreview = viewMode === 'preview' && Boolean(previewExport);

  useEffect(() => {
    let cancelled = false;
    async function loadUrl() {
      if (showingRenderedPreview && previewExport) {
        const tok = await getSignedMediaToken(previewExport.id);
        if (!cancelled) {
          setMediaUrl(`/api/projects/${projectId}/exports/${previewExport.id}/stream?token=${encodeURIComponent(tok)}`);
        }
      } else if (selectedClip) {
        const tok = await getSignedMediaToken(selectedClip.id);
        if (!cancelled) {
          setMediaUrl(`/api/projects/${projectId}/clips/${selectedClip.id}/stream?token=${encodeURIComponent(tok)}`);
        }
      } else {
        setMediaUrl(null);
      }
    }
    void loadUrl();
    return () => {
      cancelled = true;
    };
  }, [projectId, previewExport, selectedClip, showingRenderedPreview]);

  // Sync external timeline seek into <video>
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(currentTime)) return;
    if (Math.abs(v.currentTime - currentTime) > 0.35) {
      v.currentTime = Math.max(0, Math.min(v.duration || currentTime, currentTime));
    }
  }, [currentTime]);

  // Determine exact composition dimensions matching backend export
  const { compWidth, compHeight } = useMemo(() => {
    if (settings.aspectFormat === '16:9') return { compWidth: 1920, compHeight: 1080 };
    if (settings.aspectFormat === '9:16') return { compWidth: 1080, compHeight: 1920 };
    if (settings.aspectFormat === '1:1') return { compWidth: 1080, compHeight: 1080 };
    const w = Math.max(320, selectedClip?.metadata.displayWidth || 1920);
    const h = Math.max(320, selectedClip?.metadata.displayHeight || 1080);
    return {
      compWidth: w % 2 === 0 ? w : w - 1,
      compHeight: h % 2 === 0 ? h : h - 1,
    };
  }, [settings.aspectFormat, selectedClip]);

  const totalCompositionSeconds = Math.max(
    duration,
    selectedClip?.metadata.duration || 0,
    plan.totalEditedDuration || 0,
    plan.totalOriginalDuration || 0,
    10
  );
  const durationInFrames = Math.max(30, Math.ceil((totalCompositionSeconds + 1) * REMOTION_FPS));

  const showRemotionOverlay =
    !showingRenderedPreview &&
    clips.length > 0 &&
    ((settings.motionGraphics.enabled && plan.motionGraphics.some((m) => m.enabled)) ||
      (settings.motionGraphics.useRemotionSubtitles &&
        settings.subtitles.enabled &&
        (plan.subtitles.length > 0 || draggingSub)));

  // Keep Remotion <Player> frame-locked to video playback at 30fps
  useEffect(() => {
    if (!showRemotionOverlay) return;
    const seekPlayerToSeconds = (sec: number) => {
      const p = playerRef.current;
      if (!p) return;
      const frame = Math.max(0, Math.min(durationInFrames - 1, Math.round(sec * REMOTION_FPS)));
      p.seekTo(frame);
    };

    seekPlayerToSeconds(currentTime);

    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) {
        seekPlayerToSeconds(v.currentTime);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [showRemotionOverlay, currentTime, isPlaying, durationInFrames]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
    } else {
      v.pause();
    }
  };

  // Drag subtitle position directly over the video frame
  useEffect(() => {
    if (!draggingSub) return;
    const handleMove = (e: MouseEvent) => {
      const box = stageRef.current?.getBoundingClientRect();
      if (!box || box.height <= 0) return;
      const pct = ((e.clientY - box.top) / box.height) * 100;
      const minPct = settings.subtitles.safeMarginPercent + 5;
      const maxPct = 100 - settings.subtitles.safeMarginPercent - 5;
      onSubtitleYChange(Math.round(Math.max(minPct, Math.min(maxPct, pct))));
    };
    const handleUp = () => setDraggingSub(false);
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [draggingSub, onSubtitleYChange, settings.subtitles.safeMarginPercent]);

  const sampleCue: SubtitleCue = useMemo(
    () => ({
      id: 'sample_drag_cue',
      clipId: selectedClip?.id || '',
      sourceStart: Math.max(0, currentTime - 0.5),
      sourceEnd: currentTime + 2.5,
      timelineStart: Math.max(0, currentTime - 0.5),
      timelineEnd: currentTime + 2.5,
      text: 'Ejemplo de subtítulo sincronizado con acentos y ñ',
      highlightedWords: ['subtítulo', 'sincronizado'],
      alignmentMode: 'phrase',
    }),
    [selectedClip?.id, currentTime]
  );

  // Build Remotion composition props (identical structure used by server @remotion/renderer)
  const remotionInputProps: MotionGraphicsCompositionProps = useMemo(() => {
    const cues =
      draggingSub && plan.subtitles.length === 0 ? [sampleCue] : plan.subtitles;
    return {
      motionGraphics: plan.motionGraphics,
      motionGraphicsEnabled: settings.motionGraphics.enabled,
      subtitles: cues,
      subtitleStyle: settings.subtitles,
      useRemotionSubtitles: settings.motionGraphics.useRemotionSubtitles,
      fontBaseUrl: '/api/fonts',
      timeDomain: 'source',
      filterClipId: selectedClip?.id || null,
    };
  }, [
    plan.motionGraphics,
    plan.subtitles,
    settings.motionGraphics.enabled,
    settings.motionGraphics.useRemotionSubtitles,
    settings.subtitles,
    selectedClip?.id,
    draggingSub,
    sampleCue,
  ]);

  // Fallback CSS subtitle preview when Remotion subtitles are toggled off
  const activeCue: SubtitleCue | null =
    !showingRenderedPreview &&
    settings.subtitles.enabled &&
    !settings.motionGraphics.useRemotionSubtitles
      ? plan.subtitles.find((c) => {
          if (selectedClip && c.clipId !== selectedClip.id) return false;
          return currentTime >= c.sourceStart && currentTime <= c.sourceEnd;
        }) || (draggingSub ? plan.subtitles[0] || sampleCue : null)
      : null;

  const activeTitle: TitleOverlay | null =
    !showingRenderedPreview && settings.titlesEnabled
      ? plan.titles.find((t) => {
          if (!t.enabled) return false;
          if (selectedClip && t.clipId !== selectedClip.id) return false;
          return currentTime >= t.sourceStart && currentTime <= t.sourceEnd;
        }) || null
      : null;

  const aspectClass =
    settings.aspectFormat === '9:16'
      ? 'aspect-[9/16] max-h-[52vh]'
      : settings.aspectFormat === '1:1'
        ? 'aspect-square max-h-[52vh]'
        : 'aspect-video max-h-[52vh]';

  const highlightWordsSet = new Set(
    (activeCue?.highlightedWords || []).map((w) => w.toLowerCase().replace(/[.,!?¿¡;:]/g, ''))
  );

  return (
    <div className="flex flex-col bg-[#0E1320] border border-slate-800/90 rounded-xl overflow-hidden">
      {/* Stage top bar */}
      <div className="flex items-center justify-between gap-4 px-4 py-2.5 border-b border-slate-800/80 bg-[#111827]">
        <div className="flex items-center gap-1 p-0.5 bg-[#0B0F19] border border-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => onViewModeChange('preview')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              viewMode === 'preview' ? 'bg-[#1E293B] text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Previsualización editada</span>
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('original')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              viewMode === 'original' ? 'bg-[#1E293B] text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            <span>Clip original</span>
          </button>
        </div>

        <div className="flex items-center gap-3">
          {showingRenderedPreview && previewExport && (
            <span className="hidden xl:inline text-xs text-slate-400 font-mono-tabular whitespace-nowrap">
              {previewExport.verification.width}×{previewExport.verification.height} ·{' '}
              {formatTimecode(previewExport.verification.actualDurationSec)}
            </span>
          )}
          <button
            type="button"
            disabled={!canRender || isRenderingPreview || clips.length === 0}
            onClick={onRequestRenderPreview}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRenderingPreview ? 'animate-spin' : ''}`} />
            <span>{isRenderingPreview ? 'Renderizando vista previa...' : 'Generar vista previa real'}</span>
          </button>
        </div>
      </div>

      {/* Main video canvas */}
      <div className="relative flex-1 min-h-[300px] flex items-center justify-center bg-[#070A12] p-4 select-none">
        {clips.length === 0 ? (
          <div className="text-center space-y-2 max-w-sm">
            <Film className="w-9 h-9 text-slate-600 mx-auto" />
            <div className="text-sm font-medium text-slate-200">Sube tu primer video para comenzar</div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Puedes subir uno o varios clips desde el panel izquierdo. Detectaremos sus metadatos reales con ffprobe automáticamente.
            </p>
          </div>
        ) : (
          <div
            ref={stageRef}
            className={`relative w-full ${aspectClass} flex items-center justify-center bg-black rounded-lg overflow-hidden`}
          >
            {mediaUrl ? (
              <video
                ref={videoRef}
                key={mediaUrl}
                src={mediaUrl}
                className="w-full h-full object-contain"
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
                onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
                playsInline
              />
            ) : (
              <div className="text-xs text-slate-400">Cargando reproductor...</div>
            )}

            {/* Remotion Player Overlay: exact same deterministic compositions, fonts, and timings as MP4 export */}
            {showRemotionOverlay && (
              <div className="absolute inset-0 pointer-events-none z-10">
                <Player
                  ref={playerRef}
                  component={MotionGraphicsComposition}
                  inputProps={remotionInputProps}
                  durationInFrames={durationInFrames}
                  compositionWidth={compWidth}
                  compositionHeight={compHeight}
                  fps={REMOTION_FPS}
                  controls={false}
                  clickToPlay={false}
                  allowFullscreen={false}
                  doubleClickToFullscreen={false}
                  spaceKeyToPlayOrPause={false}
                  style={{
                    width: '100%',
                    height: '100%',
                    backgroundColor: 'transparent',
                  }}
                />
              </div>
            )}

            {/* Notice when preview tab is chosen but preview hasn't been rendered yet */}
            {viewMode === 'preview' && !previewExport && clips.length > 0 && (
              <div className="absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2 px-3 py-2 bg-[#0B0F19]/90 border border-slate-700/80 rounded-lg text-xs text-slate-200">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 text-[#60A5FA] shrink-0" />
                  <span className="truncate">
                    Previsualizando capa Remotion en vivo sobre el clip original. Pulsa «Generar vista previa real» para ver cortes, zooms y B-roll combinados.
                  </span>
                </div>
              </div>
            )}

            {/* Legacy FFmpeg Title preview (when not viewing already burned-in preview MP4) */}
            {activeTitle && (
              <div
                className="absolute left-6 right-6 z-15 pointer-events-none text-center"
                style={{
                  top:
                    activeTitle.position === 'superior'
                      ? '12%'
                      : activeTitle.position === 'central'
                        ? '44%'
                        : '76%',
                  fontFamily: `'${activeTitle.fontFamily}', sans-serif`,
                }}
              >
                <div className="inline-block px-4 py-2 rounded-lg bg-[#0B0F19]/80 border border-slate-700/60">
                  <div className="text-xl font-bold tracking-tight" style={{ color: activeTitle.color }}>
                    {activeTitle.text}
                  </div>
                  {activeTitle.subtitleText && (
                    <div className="text-xs text-slate-200 mt-0.5">{activeTitle.subtitleText}</div>
                  )}
                </div>
              </div>
            )}

            {/* Draggable Subtitle vertical position handle (controls both Remotion & ASS subtitles) */}
            {!showingRenderedPreview && settings.subtitles.enabled && (
              <div
                onMouseDown={() => setDraggingSub(true)}
                title="Arrastra verticalmente para mover el bloque de subtítulos sobre el video"
                className={`absolute left-6 right-6 -translate-y-1/2 flex flex-col items-center cursor-ns-resize group ${
                  draggingSub ? 'z-30' : 'z-20'
                }`}
                style={{ top: `${settings.subtitles.offsetYPercent}%` }}
              >
                <div className="opacity-0 group-hover:opacity-100 transition-opacity mb-1 px-2 py-0.5 rounded bg-[#3B82F6] text-[10px] font-medium text-white flex items-center gap-1">
                  <MoveVertical className="w-3 h-3" />
                  <span>Arrastra para mover subtítulos ({settings.subtitles.offsetYPercent}%)</span>
                </div>
                {settings.motionGraphics.useRemotionSubtitles ? (
                  <div className="w-48 h-8 rounded border border-transparent group-hover:border-[#3B82F6]/60 group-hover:bg-[#3B82F6]/10 transition-colors" />
                ) : (
                  activeCue && (
                    <div
                      className="px-3 py-1 rounded text-center max-w-[90%] font-bold leading-snug"
                      style={{
                        fontFamily: `'${settings.subtitles.fontFamily}', sans-serif`,
                        fontSize: `${Math.max(13, Math.round(settings.subtitles.fontSize * 0.42))}px`,
                        color: settings.subtitles.textColor,
                        backgroundColor: settings.subtitles.backgroundEnabled
                          ? `rgba(11, 15, 25, ${settings.subtitles.backgroundOpacity})`
                          : 'transparent',
                        textShadow: `0 2px ${settings.subtitles.shadowDepth * 2}px rgba(0,0,0,0.85)`,
                      }}
                    >
                      {activeCue.text.split(' ').map((word, idx) => {
                        const clean = word.toLowerCase().replace(/[.,!?¿¡;:]/g, '');
                        const isHi =
                          settings.subtitles.preset === 'palabras_destacadas' &&
                          highlightWordsSet.has(clean);
                        return (
                          <span
                            key={idx}
                            style={{
                              color: isHi
                                ? settings.subtitles.highlightColor
                                : settings.subtitles.textColor,
                            }}
                          >
                            {word}{' '}
                          </span>
                        );
                      })}
                    </div>
                  )
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Transport bar */}
      <div className="flex items-center gap-4 px-4 py-2.5 border-t border-slate-800/80 bg-[#111827]">
        <button
          type="button"
          disabled={!mediaUrl}
          onClick={togglePlay}
          className="p-2 rounded-lg bg-[#1E293B] hover:bg-[#334155] disabled:opacity-40 text-white transition-colors"
          aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        </button>

        <span className="text-xs font-mono-tabular text-slate-300 whitespace-nowrap">
          {formatTimecode(currentTime)} <span className="text-slate-500">/</span> {formatTimecode(duration)}
        </span>

        <input
          type="range"
          min={0}
          max={Math.max(0.1, duration)}
          step={0.05}
          value={Math.min(duration, currentTime)}
          onChange={(e) => {
            const val = parseFloat(e.target.value);
            if (videoRef.current) videoRef.current.currentTime = val;
            onTimeUpdate(val);
          }}
          disabled={!mediaUrl}
          className="flex-1 accent-[#3B82F6] h-1.5 bg-slate-800 rounded-lg cursor-pointer"
        />

        <span className="hidden sm:inline text-xs text-slate-400 font-mono-tabular whitespace-nowrap">
          {showingRenderedPreview
            ? 'MP4 renderizado'
            : showRemotionOverlay
              ? `Remotion 30fps · ${selectedClip?.originalName || ''}`
              : selectedClip
                ? selectedClip.originalName
                : ''}
        </span>
      </div>
    </div>
  );
}
