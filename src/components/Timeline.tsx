import React from 'react';
import { Scissors, RotateCcw, ZoomIn, Type, Layers, Subtitles, Wand2 } from 'lucide-react';
import { formatTimecode } from '../lib/api';
import type { ClipRecord, EditPlan, EditSettings } from '../../shared/types';

interface TimelineProps {
  clips: ClipRecord[];
  plan: EditPlan;
  settings: EditSettings;
  currentTime: number;
  viewMode: 'preview' | 'original';
  selectedClipId: string | null;
  onSeek: (timeSec: number) => void;
  onSelectClip: (clipId: string) => void;
  onToggleSilenceCut: (silenceId: string) => void;
}

export function Timeline({
  clips,
  plan,
  settings,
  currentTime,
  viewMode,
  selectedClipId,
  onSeek,
  onSelectClip,
  onToggleSilenceCut,
}: TimelineProps) {
  const totalDur = Math.max(
    1,
    viewMode === 'preview' ? plan.totalEditedDuration || plan.totalOriginalDuration : plan.totalOriginalDuration
  );

  const clipMap = new Map(clips.map((c) => [c.id, c]));
  const playheadPercent = Math.max(0, Math.min(100, (currentTime / totalDur) * 100));

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(Math.round(ratio * totalDur * 100) / 100);
  };

  const savedSeconds = Math.max(0, plan.totalOriginalDuration - plan.totalEditedDuration);
  const activeCutsCount = plan.silences.filter((s) => s.action === 'cut').length;

  return (
    <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-hidden flex flex-col">
      {/* Header summary */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-2.5 border-b border-slate-800/80 text-xs">
        <div className="flex items-center gap-3 text-slate-300 font-medium">
          <span>Línea de tiempo sincronizada</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="font-mono-tabular text-slate-400">
            Original {formatTimecode(plan.totalOriginalDuration)} → Editado {formatTimecode(plan.totalEditedDuration)}
          </span>
          {savedSeconds > 0.1 && (
            <>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="font-mono-tabular text-emerald-400">
                -{savedSeconds.toFixed(1)}s ahorrados ({activeCutsCount} {activeCutsCount === 1 ? 'corte' : 'cortes'})
              </span>
            </>
          )}
        </div>
        <div className="text-slate-400 font-mono-tabular">
          {plan.timelineSegments.length} segmentos · {plan.subtitles.length} subtítulos ·{' '}
          {plan.motionGraphics.filter((m) => m.enabled).length} motion · {plan.zooms.length} zooms
        </div>
      </div>

      {/* Tracks area */}
      <div className="p-3 space-y-2 relative select-none">
        {clips.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            La línea de tiempo mostrará los clips, cortes de silencio, subtítulos, títulos, zooms y B-roll en cuanto subas un video.
          </div>
        ) : (
          <div className="relative space-y-2" onClick={handleTrackClick}>
            {/* Playhead indicator */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-[#60A5FA] z-20 pointer-events-none"
              style={{ left: `${playheadPercent}%` }}
            />

            {/* Video Segments Track */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Video unido (orden final)</span>
                <span className="font-mono-tabular">{formatTimecode(plan.totalEditedDuration)}</span>
              </div>
              <div className="relative h-9 bg-[#0B0F19] border border-slate-800 rounded-md overflow-hidden">
                {plan.timelineSegments.map((seg) => {
                  const left = (seg.timelineStart / Math.max(0.1, plan.totalEditedDuration || 1)) * 100;
                  const width = (seg.duration / Math.max(0.1, plan.totalEditedDuration || 1)) * 100;
                  const clip = clipMap.get(seg.clipId);
                  const isSelected = seg.clipId === selectedClipId;
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectClip(seg.clipId);
                        onSeek(seg.timelineStart);
                      }}
                      title={`${clip?.originalName || seg.clipId} (${formatTimecode(seg.sourceStart)} - ${formatTimecode(seg.sourceEnd)})`}
                      style={{ left: `${left}%`, width: `${Math.max(0.8, width)}%` }}
                      className={`absolute top-1 bottom-1 rounded px-1.5 text-left text-[10px] font-medium truncate border transition-colors ${
                        isSelected
                          ? 'bg-[#3B82F6]/35 border-[#3B82F6] text-white'
                          : 'bg-[#1E293B] border-slate-700 text-slate-200 hover:bg-[#27354D]'
                      }`}
                    >
                      {clip ? `${seg.clipOrder + 1}. ${clip.originalName}` : seg.clipId}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Interactive Silence Cuts Track (click to restore or re-cut) */}
            {plan.silences.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="flex items-center gap-1">
                    <Scissors className="w-3 h-3 text-amber-400" />
                    <span>Silencios detectados (clic para restaurar o recortar)</span>
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {plan.silences.slice(0, 18).map((s) => {
                    const isCut = s.action === 'cut';
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleSilenceCut(s.id);
                        }}
                        title={s.reason}
                        className={`flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-mono-tabular border transition-colors ${
                          isCut
                            ? 'bg-rose-950/50 border-rose-800/80 text-rose-200 hover:bg-rose-900/60'
                            : s.needsReview
                              ? 'bg-amber-950/50 border-amber-700/80 text-amber-200 hover:bg-amber-900/60'
                              : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {isCut ? <RotateCcw className="w-3 h-3" /> : <Scissors className="w-3 h-3" />}
                        <span>
                          {formatTimecode(s.start)} ({s.duration.toFixed(1)}s) · {isCut ? 'Recortado' : s.needsReview ? 'Revisar pantalla' : 'Conservado'}
                        </span>
                      </button>
                    );
                  })}
                  {plan.silences.length > 18 && (
                    <span className="text-[11px] text-slate-400 self-center">
                      +{plan.silences.length - 18} más en el panel Silencios
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Editorial Layers Track (Zooms, Titles, B-Roll, Subtitles) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Subtitles className="w-3 h-3 text-[#60A5FA]" />
                  <span>Subtítulos ({settings.subtitles.enabled ? plan.subtitles.length : 'desactivados'})</span>
                </div>
                <div className="relative h-6 bg-[#0B0F19] border border-slate-800 rounded overflow-hidden">
                  {settings.subtitles.enabled &&
                    plan.subtitles.map((cue) => {
                      const left = (cue.timelineStart / Math.max(0.1, plan.totalEditedDuration || 1)) * 100;
                      const width = ((cue.timelineEnd - cue.timelineStart) / Math.max(0.1, plan.totalEditedDuration || 1)) * 100;
                      return (
                        <div
                          key={cue.id}
                          title={cue.text}
                          style={{ left: `${left}%`, width: `${Math.max(0.6, width)}%` }}
                          className="absolute top-1 bottom-1 bg-[#3B82F6]/65 rounded-sm"
                        />
                      );
                    })}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-2 text-[11px] text-slate-400">
                  <span className="flex items-center gap-1">
                    <ZoomIn className="w-3 h-3 text-[#8B5CF6]" /> Zooms ({plan.zooms.filter((z) => z.enabled).length})
                  </span>
                  <span className="flex items-center gap-1">
                    <Type className="w-3 h-3 text-emerald-400" /> Títulos ({plan.titles.filter((t) => t.enabled).length})
                  </span>
                  <span className="flex items-center gap-1">
                    <Layers className="w-3 h-3 text-amber-400" /> B-Roll ({plan.brollPlacements.filter((b) => b.enabled).length})
                  </span>
                </div>
                <div className="relative h-6 bg-[#0B0F19] border border-slate-800 rounded overflow-hidden">
                  {settings.zooms.enabled &&
                    plan.zooms
                      .filter((z) => z.enabled)
                      .map((z) => {
                        const left = (z.timelineStart / Math.max(0.1, plan.totalEditedDuration || 1)) * 100;
                        const width = ((z.timelineEnd - z.timelineStart) / Math.max(0.1, plan.totalEditedDuration || 1)) * 100;
                        return (
                          <div
                            key={z.id}
                            title={`Zoom ${z.scale}x: ${z.reason}`}
                            style={{ left: `${left}%`, width: `${Math.max(1, width)}%` }}
                            className="absolute top-0.5 h-2 bg-[#8B5CF6] rounded-sm"
                          />
                        );
                      })}
                  {settings.titlesEnabled &&
                    plan.titles
                      .filter((t) => t.enabled)
                      .map((t) => {
                        const left = (t.timelineStart / Math.max(0.1, plan.totalEditedDuration || 1)) * 100;
                        const width = ((t.timelineEnd - t.timelineStart) / Math.max(0.1, plan.totalEditedDuration || 1)) * 100;
                        return (
                          <div
                            key={t.id}
                            title={`Título: ${t.text}`}
                            style={{ left: `${left}%`, width: `${Math.max(1, width)}%` }}
                            className="absolute bottom-0.5 h-2 bg-emerald-500 rounded-sm"
                          />
                        );
                      })}
                  {settings.broll.enabled &&
                    plan.brollPlacements
                      .filter((b) => b.enabled && b.status === 'matched')
                      .map((b) => {
                        const left = (b.timelineStart / Math.max(0.1, plan.totalEditedDuration || 1)) * 100;
                        const width = ((b.timelineEnd - b.timelineStart) / Math.max(0.1, plan.totalEditedDuration || 1)) * 100;
                        return (
                          <div
                            key={b.id}
                            title={`B-Roll: ${b.assetTitle || b.suggestedQuery}`}
                            style={{ left: `${left}%`, width: `${Math.max(1, width)}%` }}
                            className="absolute top-2 bottom-2 bg-amber-400/90 rounded-sm"
                          />
                        );
                      })}
                </div>
              </div>
            </div>

            {/* Motion Graphics (Remotion) Dedicated Track */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="flex items-center gap-1.5">
                  <Wand2 className="w-3 h-3 text-[#A78BFA]" />
                  <span>
                    Motion Graphics Remotion (
                    {settings.motionGraphics.enabled
                      ? plan.motionGraphics.filter((m) => m.enabled).length
                      : 'desactivados'}
                    )
                  </span>
                </span>
              </div>
              <div className="relative h-6 bg-[#0B0F19] border border-slate-800 rounded overflow-hidden">
                {settings.motionGraphics.enabled &&
                  plan.motionGraphics
                    .filter((m) => m.enabled)
                    .map((mg) => {
                      const left = (mg.timelineStart / Math.max(0.1, plan.totalEditedDuration || 1)) * 100;
                      const width =
                        ((mg.timelineEnd - mg.timelineStart) / Math.max(0.1, plan.totalEditedDuration || 1)) *
                        100;
                      const label =
                        mg.props.title ||
                        mg.props.text ||
                        mg.props.name ||
                        mg.props.value ||
                        mg.props.heading ||
                        mg.props.label ||
                        mg.templateType;
                      return (
                        <button
                          key={mg.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSeek(mg.timelineStart);
                          }}
                          title={`${mg.templateType}: ${label} (${formatTimecode(mg.timelineStart)}–${formatTimecode(mg.timelineEnd)})`}
                          style={{
                            left: `${left}%`,
                            width: `${Math.max(1.2, width)}%`,
                          }}
                          className="absolute top-1 bottom-1 bg-[#8B5CF6]/75 hover:bg-[#8B5CF6] border border-[#A78BFA]/60 rounded-sm px-1 text-[9px] font-medium text-white truncate text-left"
                        >
                          {label}
                        </button>
                      );
                    })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
