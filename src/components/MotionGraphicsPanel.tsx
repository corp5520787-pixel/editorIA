import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Sparkles,
  Plus,
  Trash2,
  ChevronDown,
  ChevronUp,
  BookOpen,
  Highlighter,
  UserSquare2,
  BarChart3,
  ListOrdered,
  MousePointerClick,
  AlertTriangle,
  CheckCircle2,
  Maximize2,
  Clapperboard,
} from 'lucide-react';
import { formatTimecode } from '../lib/api';
import type {
  CalloutArrowDirection,
  CalloutIconName,
  ClipRecord,
  EditPlan,
  EditSettings,
  FontChoice,
  FullscreenSceneVisualStyle,
  MotionAnimationStyle,
  MotionGraphicItem,
  MotionTemplateType,
  SystemCapabilities,
  VerticalPosition,
} from '../../shared/types';

interface MotionGraphicsPanelProps {
  clips: ClipRecord[];
  selectedClipId: string | null;
  currentTime: number;
  settings: EditSettings;
  plan: EditPlan;
  capabilities: SystemCapabilities | null;
  availableFonts: FontChoice[];
  onChangeSettings: (next: EditSettings) => void;
  onChangePlan: (next: EditPlan) => void;
  onSeek?: (timeSec: number) => void;
}

const TEMPLATE_META: Array<{
  type: MotionTemplateType;
  label: string;
  shortLabel: string;
  icon: React.ReactNode;
}> = [
  {
    type: 'chapter_title',
    label: 'Título de capítulo / módulo',
    shortLabel: 'Capítulo',
    icon: <BookOpen className="w-3.5 h-3.5 text-[#60A5FA]" />,
  },
  {
    type: 'highlighted_subtitle',
    label: 'Subtítulo con palabras destacadas',
    shortLabel: 'Destacado',
    icon: <Highlighter className="w-3.5 h-3.5 text-[#A78BFA]" />,
  },
  {
    type: 'lower_third',
    label: 'Rótulo nombre y descripción',
    shortLabel: 'Rótulo',
    icon: <UserSquare2 className="w-3.5 h-3.5 text-emerald-400" />,
  },
  {
    type: 'metric_callout',
    label: 'Precio, porcentaje o dato',
    shortLabel: 'Dato / %',
    icon: <BarChart3 className="w-3.5 h-3.5 text-amber-400" />,
  },
  {
    type: 'list_comparison',
    label: 'Lista o comparativa',
    shortLabel: 'Lista / vs',
    icon: <ListOrdered className="w-3.5 h-3.5 text-cyan-400" />,
  },
  {
    type: 'visual_callout',
    label: 'Llamada visual (flecha + icono)',
    shortLabel: 'Llamada',
    icon: <MousePointerClick className="w-3.5 h-3.5 text-rose-400" />,
  },
  {
    type: 'fullscreen_title',
    label: 'Título en grande (Pantalla completa)',
    shortLabel: 'Título grande',
    icon: <Maximize2 className="w-3.5 h-3.5 text-sky-400" />,
  },
  {
    type: 'fullscreen_scene',
    label: 'Animación a pantalla completa',
    shortLabel: 'Escena full',
    icon: <Clapperboard className="w-3.5 h-3.5 text-fuchsia-400" />,
  },
];

const TEMPLATE_LABELS: Record<MotionTemplateType, string> = {
  chapter_title: 'Capítulo / Módulo',
  highlighted_subtitle: 'Subtítulo destacado',
  lower_third: 'Rótulo (Lower Third)',
  metric_callout: 'Dato / Precio / %',
  list_comparison: 'Lista / Comparativa',
  visual_callout: 'Llamada visual',
  fullscreen_title: 'Título en grande (Full)',
  fullscreen_scene: 'Animación pantalla completa',
};

function createTemplateItem(
  type: MotionTemplateType,
  clip: ClipRecord,
  startSec: number,
  settings: EditSettings
): MotionGraphicItem {
  const maxDur = Math.max(1.5, clip.metadata.duration || 10);
  const start = Math.max(0, Math.min(maxDur - 1.5, Number(startSec.toFixed(2))));
  const defaultDuration = type === 'list_comparison' ? 4.5 : type === 'chapter_title' ? 3.5 : 3.2;
  const end = Number(Math.min(maxDur, start + defaultDuration).toFixed(2));
  const safePosition: VerticalPosition =
    settings.subtitles.position === 'inferior' ? 'superior' : 'inferior';

  const base: Omit<MotionGraphicItem, 'templateType' | 'props' | 'position' | 'fontSize'> = {
    id: `mg_${type}_${Date.now().toString(36)}`,
    clipId: clip.id,
    sourceStart: start,
    sourceEnd: Math.max(start + 0.8, end),
    timelineStart: start,
    timelineEnd: Math.max(start + 0.8, end),
    enabled: true,
    fontFamily: settings.subtitles.fontFamily,
    textColor: '#F8FAFC',
    accentColor: settings.motionGraphics.defaultAccentColor || '#3B82F6',
    backgroundColor: '#0F172A',
    anchorX: 0.72,
    anchorY: 0.28,
    animationStyle: settings.motionGraphics.defaultAnimationStyle || 'dinamico',
    useLottieAccent: type === 'metric_callout' || type === 'visual_callout',
    reason: 'Plantilla Remotion añadida manualmente por el creador.',
    confidence: 1,
  };

  switch (type) {
    case 'chapter_title':
      return {
        ...base,
        templateType: 'chapter_title',
        position: 'superior',
        fontSize: 48,
        props: {
          eyebrow: 'MÓDULO 01',
          title: 'Estructura clave del proceso',
          subtitle: 'Resumen práctico paso a paso',
        },
      };
    case 'highlighted_subtitle':
      return {
        ...base,
        templateType: 'highlighted_subtitle',
        position: 'central',
        fontSize: 44,
        props: {
          text: 'Esta estrategia ahorra horas cada semana',
          highlightedWords: ['estrategia', 'horas'],
        },
      };
    case 'lower_third':
      return {
        ...base,
        templateType: 'lower_third',
        position: 'inferior',
        fontSize: 36,
        props: {
          name: 'Andrés Morales',
          role: 'Creador de contenido y automatización',
          tag: 'EXPERTO',
        },
      };
    case 'metric_callout':
      return {
        ...base,
        templateType: 'metric_callout',
        position: safePosition,
        fontSize: 56,
        props: {
          value: '+42%',
          numericTarget: 42,
          prefix: '+',
          suffix: '%',
          label: 'Retención media en los primeros 30 segundos',
          context: 'Resultado medido en campañas recientes',
        },
      };
    case 'list_comparison':
      return {
        ...base,
        templateType: 'list_comparison',
        position: 'central',
        fontSize: 30,
        props: {
          comparisonMode: 'comparativa',
          heading: 'Antes vs. Después',
          items: ['Edición manual lenta', 'Cortes precisos automáticos', 'Subtítulos sincronizados'],
          leftTitle: 'Sin automatizar',
          rightTitle: 'Con flujo IA',
          leftItems: ['Cortes manuales', 'Subtítulos lentos', 'Exportación repetitiva'],
          rightItems: ['Silencios limpios', 'Plantillas Remotion', 'MP4 verificado'],
        },
      };
    case 'visual_callout':
      return {
        ...base,
        templateType: 'visual_callout',
        position: 'superior',
        fontSize: 28,
        props: {
          label: 'Revisa este ajuste clave',
          detail: 'Mantén el encuadre limpio',
          arrowDirection: 'izquierda',
          icon: 'objetivo',
        },
      };
    case 'fullscreen_title':
      return {
        ...base,
        templateType: 'fullscreen_title',
        position: 'central',
        fontSize: 48,
        useLottieAccent: true,
        props: {
          eyebrow: 'PUNTO CLAVE',
          title: 'EL ERROR QUE TODOS COMETEN',
          highlightedWords: ['ERROR', 'TODOS'],
          subtitle: 'Y cómo evitarlo desde hoy',
        },
      };
    case 'fullscreen_scene':
      return {
        ...base,
        templateType: 'fullscreen_scene',
        position: 'central',
        fontSize: 46,
        useLottieAccent: true,
        props: {
          eyebrow: 'ESCENA ANIMADA',
          visualStyle: 'proceso',
          heading: '3 pasos para lograrlo',
          subtitle: 'Resumen visual del método',
          items: ['Detecta el cuello de botella', 'Aplica el ajuste exacto', 'Mide los resultados'],
          icon: 'estrella',
        },
      };
  }
}

export function MotionGraphicsPanel({
  clips,
  selectedClipId,
  currentTime,
  settings,
  plan,
  capabilities,
  availableFonts,
  onChangeSettings,
  onChangePlan,
  onSeek,
}: MotionGraphicsPanelProps) {
  const [expandedId, setExpandedId] = useState<string | null>(
    plan.motionGraphics[0]?.id || null
  );

  const targetClip = clips.find((c) => c.id === selectedClipId) || clips[0] || null;
  const mgSettings = settings.motionGraphics;

  const updateItem = (id: string, updater: (item: MotionGraphicItem) => MotionGraphicItem) => {
    onChangePlan({
      ...plan,
      motionGraphics: plan.motionGraphics.map((item) => (item.id === id ? updater(item) : item)),
    });
  };

  const handleAddTemplate = (type: MotionTemplateType) => {
    if (!targetClip) return;
    const item = createTemplateItem(type, targetClip, currentTime, settings);
    onChangePlan({
      ...plan,
      motionGraphics: [...plan.motionGraphics, item],
    });
    setExpandedId(item.id);
    if (!mgSettings.enabled) {
      onChangeSettings({
        ...settings,
        motionGraphics: { ...mgSettings, enabled: true },
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* Remotion Engine Status */}
      <div className="p-2.5 bg-[#0B0F19] border border-slate-800 rounded-lg space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-white">
            <Sparkles className="w-3.5 h-3.5 text-[#8B5CF6]" />
            <span>Capa Motion Graphics (Remotion)</span>
          </div>
          <input
            type="checkbox"
            checked={mgSettings.enabled}
            onChange={(e) =>
              onChangeSettings({
                ...settings,
                motionGraphics: { ...mgSettings, enabled: e.target.checked },
              })
            }
            className="accent-[#8B5CF6] w-4 h-4"
          />
        </div>
        <div className="flex items-center gap-1.5 text-[11px]">
          {capabilities?.remotionAvailable ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-slate-300">
                Render determinista activo (mismas plantillas y fuentes en vista previa y MP4)
              </span>
            </>
          ) : (
            <>
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="text-amber-300">
                {capabilities?.remotionStatusMessage || 'Renderizador Remotion no conectado.'}
              </span>
            </>
          )}
        </div>
        <label className="flex items-center justify-between pt-1.5 border-t border-slate-800/80 cursor-pointer">
          <span className="text-[11px] text-slate-300">
            Subtítulos sincronizados vía Remotion (paridad 1:1)
          </span>
          <input
            type="checkbox"
            checked={mgSettings.useRemotionSubtitles}
            onChange={(e) =>
              onChangeSettings({
                ...settings,
                motionGraphics: { ...mgSettings, useRemotionSubtitles: e.target.checked },
              })
            }
            className="accent-[#3B82F6] w-3.5 h-3.5"
          />
        </label>
      </div>

      {/* Add Template Grid (6 templates) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-white">Añadir plantilla editable</span>
          <span className="text-[10px] font-mono-tabular text-slate-400">
            en {formatTimecode(currentTime)}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {TEMPLATE_META.map((tpl) => (
            <button
              key={tpl.type}
              type="button"
              disabled={!targetClip}
              onClick={() => handleAddTemplate(tpl.type)}
              title={tpl.label}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#0B0F19] hover:bg-[#182032] border border-slate-800 hover:border-slate-700 disabled:opacity-40 text-left transition-colors"
            >
              {tpl.icon}
              <span className="text-[11px] font-medium text-slate-200 truncate">
                {tpl.shortLabel}
              </span>
              <Plus className="w-3 h-3 text-slate-500 ml-auto shrink-0" />
            </button>
          ))}
        </div>
        {!targetClip && (
          <p className="text-[11px] text-slate-500">
            Sube al menos un clip de video para añadir o editar gráficos animados.
          </p>
        )}
      </div>

      {/* Active Motion Graphic Items */}
      <div className="space-y-2 pt-2 border-t border-slate-800">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-white">
            Gráficos en línea de tiempo ({plan.motionGraphics.length})
          </span>
          <span className="text-[10px] text-slate-400">
            30 fps · determinista
          </span>
        </div>

        {plan.motionGraphics.length === 0 ? (
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Ejecuta «Analizar con IA» para que Gemini elija y configure automáticamente las plantillas más útiles según lo que dices, o añade una arriba.
          </p>
        ) : (
          <div className="space-y-2">
            {plan.motionGraphics.map((item) => {
              const isOpen = expandedId === item.id;
              const summaryText =
                item.props.title ||
                item.props.text ||
                item.props.name ||
                item.props.value ||
                item.props.heading ||
                item.props.label ||
                TEMPLATE_LABELS[item.templateType];

              return (
                <div
                  key={item.id}
                  className="bg-[#0B0F19] border border-slate-800 rounded-lg overflow-hidden"
                >
                  {/* Card Header */}
                  <div className="px-2.5 py-2 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedId(isOpen ? null : item.id);
                        if (onSeek) onSeek(item.timelineStart);
                      }}
                      className="flex-1 min-w-0 text-left flex items-center gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white truncate">
                          <span className="truncate">{summaryText}</span>
                        </div>
                        <div className="text-[10px] font-mono-tabular text-slate-400 flex items-center gap-1.5">
                          <span>{TEMPLATE_LABELS[item.templateType]}</span>
                          <span>·</span>
                          <span>
                            {formatTimecode(item.timelineStart)}–{formatTimecode(item.timelineEnd)}
                          </span>
                        </div>
                      </div>
                      {isOpen ? (
                        <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        onChange={(e) =>
                          updateItem(item.id, (cur) => ({ ...cur, enabled: e.target.checked }))
                        }
                        title="Activar o desactivar gráfico"
                        className="accent-[#8B5CF6]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onChangePlan({
                            ...plan,
                            motionGraphics: plan.motionGraphics.filter((g) => g.id !== item.id),
                          })
                        }
                        title="Eliminar gráfico"
                        className="p-1 text-slate-500 hover:text-rose-400 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Animated Accordion Editor (UI-only Motion) */}
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.18, ease: 'easeOut' }}
                        className="overflow-hidden border-t border-slate-800/80"
                      >
                        <div className="p-2.5 space-y-2.5 bg-[#0E1422]">
                          {/* Template-Specific Fields */}
                          {item.templateType === 'chapter_title' && (
                            <div className="space-y-1.5">
                              <input
                                type="text"
                                placeholder="Etiqueta (ej. MÓDULO 01)"
                                value={item.props.eyebrow || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, eyebrow: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                              />
                              <input
                                type="text"
                                placeholder="Título principal"
                                value={item.props.title || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, title: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-xs font-semibold text-white"
                              />
                              <input
                                type="text"
                                placeholder="Subtítulo breve (opcional)"
                                value={item.props.subtitle || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, subtitle: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-slate-200"
                              />
                            </div>
                          )}

                          {item.templateType === 'highlighted_subtitle' && (
                            <div className="space-y-1.5">
                              <textarea
                                rows={2}
                                placeholder="Frase a destacar"
                                value={item.props.text || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, text: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-xs text-white resize-none"
                              />
                              <input
                                type="text"
                                placeholder="Palabras destacadas (separadas por coma)"
                                value={(item.props.highlightedWords || []).join(', ')}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: {
                                      ...c.props,
                                      highlightedWords: e.target.value
                                        .split(',')
                                        .map((w) => w.trim())
                                        .filter(Boolean),
                                    },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-slate-200"
                              />
                            </div>
                          )}

                          {item.templateType === 'lower_third' && (
                            <div className="space-y-1.5">
                              <input
                                type="text"
                                placeholder="Nombre"
                                value={item.props.name || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, name: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-xs font-semibold text-white"
                              />
                              <input
                                type="text"
                                placeholder="Cargo o descripción"
                                value={item.props.role || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, role: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-slate-200"
                              />
                              <input
                                type="text"
                                placeholder="Etiqueta (opcional, ej. FUNDADOR)"
                                value={item.props.tag || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, tag: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-slate-200"
                              />
                            </div>
                          )}

                          {item.templateType === 'metric_callout' && (
                            <div className="space-y-1.5">
                              <div className="grid grid-cols-3 gap-1.5">
                                <input
                                  type="text"
                                  placeholder="Prefijo ($/+)"
                                  value={item.props.prefix || ''}
                                  onChange={(e) =>
                                    updateItem(item.id, (c) => ({
                                      ...c,
                                      props: { ...c.props, prefix: e.target.value },
                                    }))
                                  }
                                  className="px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                                />
                                <input
                                  type="text"
                                  placeholder="Valor (ej. 42)"
                                  value={
                                    item.props.numericTarget !== undefined
                                      ? String(item.props.numericTarget)
                                      : item.props.value || ''
                                  }
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    const num = Number(raw);
                                    updateItem(item.id, (c) => ({
                                      ...c,
                                      props: {
                                        ...c.props,
                                        value: `${c.props.prefix || ''}${raw}${c.props.suffix || ''}`,
                                        numericTarget:
                                          raw.trim() !== '' && Number.isFinite(num)
                                            ? num
                                            : undefined,
                                      },
                                    }));
                                  }}
                                  className="px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-xs font-mono-tabular font-semibold text-white"
                                />
                                <input
                                  type="text"
                                  placeholder="Sufijo (%/€)"
                                  value={item.props.suffix || ''}
                                  onChange={(e) =>
                                    updateItem(item.id, (c) => ({
                                      ...c,
                                      props: { ...c.props, suffix: e.target.value },
                                    }))
                                  }
                                  className="px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                                />
                              </div>
                              <input
                                type="text"
                                placeholder="Etiqueta del dato"
                                value={item.props.label || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, label: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                              />
                              <input
                                type="text"
                                placeholder="Contexto breve (opcional)"
                                value={item.props.context || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, context: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-slate-300"
                              />
                            </div>
                          )}

                          {item.templateType === 'list_comparison' && (
                            <div className="space-y-1.5">
                              <div className="grid grid-cols-2 gap-1.5">
                                {(['lista', 'comparativa'] as const).map((mode) => (
                                  <button
                                    key={mode}
                                    type="button"
                                    onClick={() =>
                                      updateItem(item.id, (c) => ({
                                        ...c,
                                        props: { ...c.props, comparisonMode: mode },
                                      }))
                                    }
                                    className={`py-1 rounded border text-[11px] ${
                                      (item.props.comparisonMode || 'lista') === mode
                                        ? 'bg-[#182032] border-[#3B82F6] text-white font-semibold'
                                        : 'bg-[#0B0F19] border-slate-800 text-slate-300'
                                    }`}
                                  >
                                    {mode === 'lista' ? 'Lista numerada' : 'Comparativa A vs B'}
                                  </button>
                                ))}
                              </div>
                              <input
                                type="text"
                                placeholder="Encabezado"
                                value={item.props.heading || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, heading: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-xs font-semibold text-white"
                              />
                              {(item.props.comparisonMode || 'lista') === 'lista' ? (
                                <textarea
                                  rows={3}
                                  placeholder="Un punto por línea (máx. 4)"
                                  value={(item.props.items || []).join('\n')}
                                  onChange={(e) =>
                                    updateItem(item.id, (c) => ({
                                      ...c,
                                      props: {
                                        ...c.props,
                                        items: e.target.value
                                          .split('\n')
                                          .map((l) => l.trim())
                                          .filter(Boolean)
                                          .slice(0, 5),
                                      },
                                    }))
                                  }
                                  className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white resize-none"
                                />
                              ) : (
                                <div className="grid grid-cols-2 gap-1.5">
                                  <div className="space-y-1">
                                    <input
                                      type="text"
                                      placeholder="Columna izq."
                                      value={item.props.leftTitle || ''}
                                      onChange={(e) =>
                                        updateItem(item.id, (c) => ({
                                          ...c,
                                          props: { ...c.props, leftTitle: e.target.value },
                                        }))
                                      }
                                      className="w-full px-1.5 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                                    />
                                    <textarea
                                      rows={3}
                                      placeholder="Puntos izq."
                                      value={(item.props.leftItems || []).join('\n')}
                                      onChange={(e) =>
                                        updateItem(item.id, (c) => ({
                                          ...c,
                                          props: {
                                            ...c.props,
                                            leftItems: e.target.value
                                              .split('\n')
                                              .map((l) => l.trim())
                                              .filter(Boolean)
                                              .slice(0, 4),
                                          },
                                        }))
                                      }
                                      className="w-full px-1.5 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-slate-200 resize-none"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <input
                                      type="text"
                                      placeholder="Columna der."
                                      value={item.props.rightTitle || ''}
                                      onChange={(e) =>
                                        updateItem(item.id, (c) => ({
                                          ...c,
                                          props: { ...c.props, rightTitle: e.target.value },
                                        }))
                                      }
                                      className="w-full px-1.5 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                                    />
                                    <textarea
                                      rows={3}
                                      placeholder="Puntos der."
                                      value={(item.props.rightItems || []).join('\n')}
                                      onChange={(e) =>
                                        updateItem(item.id, (c) => ({
                                          ...c,
                                          props: {
                                            ...c.props,
                                            rightItems: e.target.value
                                              .split('\n')
                                              .map((l) => l.trim())
                                              .filter(Boolean)
                                              .slice(0, 4),
                                          },
                                        }))
                                      }
                                      className="w-full px-1.5 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-slate-200 resize-none"
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {item.templateType === 'visual_callout' && (
                            <div className="space-y-1.5">
                              <input
                                type="text"
                                placeholder="Texto de la llamada"
                                value={item.props.label || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, label: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-xs font-semibold text-white"
                              />
                              <input
                                type="text"
                                placeholder="Detalle secundario (opcional)"
                                value={item.props.detail || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, detail: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-slate-200"
                              />
                              <div className="grid grid-cols-2 gap-1.5">
                                <label className="space-y-0.5">
                                  <span className="text-[10px] text-slate-400">Flecha</span>
                                  <select
                                    value={item.props.arrowDirection || 'izquierda'}
                                    onChange={(e) =>
                                      updateItem(item.id, (c) => ({
                                        ...c,
                                        props: {
                                          ...c.props,
                                          arrowDirection: e.target.value as CalloutArrowDirection,
                                        },
                                      }))
                                    }
                                    className="w-full px-1.5 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                                  >
                                    <option value="izquierda">Izquierda</option>
                                    <option value="derecha">Derecha</option>
                                    <option value="arriba">Arriba</option>
                                    <option value="abajo">Abajo</option>
                                    <option value="diagonal">Diagonal</option>
                                  </select>
                                </label>
                                <label className="space-y-0.5">
                                  <span className="text-[10px] text-slate-400">Icono</span>
                                  <select
                                    value={item.props.icon || 'objetivo'}
                                    onChange={(e) =>
                                      updateItem(item.id, (c) => ({
                                        ...c,
                                        props: {
                                          ...c.props,
                                          icon: e.target.value as CalloutIconName,
                                        },
                                      }))
                                    }
                                    className="w-full px-1.5 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                                  >
                                    <option value="objetivo">Objetivo</option>
                                    <option value="check">Check</option>
                                    <option value="alerta">Alerta</option>
                                    <option value="estrella">Estrella</option>
                                    <option value="dinero">Precio / Dinero</option>
                                    <option value="reloj">Tiempo / Reloj</option>
                                  </select>
                                </label>
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <label className="space-y-0.5">
                                  <div className="flex justify-between text-[10px] text-slate-400">
                                    <span>Posición X</span>
                                    <span className="font-mono-tabular">{Math.round(item.anchorX * 100)}%</span>
                                  </div>
                                  <input
                                    type="range"
                                    min={0.12}
                                    max={0.88}
                                    step={0.02}
                                    value={item.anchorX}
                                    onChange={(e) =>
                                      updateItem(item.id, (c) => ({
                                        ...c,
                                        anchorX: parseFloat(e.target.value),
                                      }))
                                    }
                                    className="w-full accent-[#8B5CF6]"
                                  />
                                </label>
                                <label className="space-y-0.5">
                                  <div className="flex justify-between text-[10px] text-slate-400">
                                    <span>Posición Y</span>
                                    <span className="font-mono-tabular">{Math.round(item.anchorY * 100)}%</span>
                                  </div>
                                  <input
                                    type="range"
                                    min={0.12}
                                    max={0.88}
                                    step={0.02}
                                    value={item.anchorY}
                                    onChange={(e) =>
                                      updateItem(item.id, (c) => ({
                                        ...c,
                                        anchorY: parseFloat(e.target.value),
                                      }))
                                    }
                                    className="w-full accent-[#8B5CF6]"
                                  />
                                </label>
                              </div>
                            </div>
                          )}

                          {item.templateType === 'fullscreen_title' && (
                            <div className="space-y-1.5">
                              <input
                                type="text"
                                placeholder="Etiqueta superior (ej. GANCHO / CLAVE)"
                                value={item.props.eyebrow || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, eyebrow: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-slate-200"
                              />
                              <input
                                type="text"
                                placeholder="Título en grande"
                                value={item.props.title || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, title: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-xs font-semibold text-white"
                              />
                              <input
                                type="text"
                                placeholder="Palabras destacadas (separadas por coma)"
                                value={(item.props.highlightedWords || []).join(', ')}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: {
                                      ...c.props,
                                      highlightedWords: e.target.value
                                        .split(',')
                                        .map((w) => w.trim())
                                        .filter(Boolean)
                                        .slice(0, 5),
                                    },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-slate-200"
                              />
                              <input
                                type="text"
                                placeholder="Subtítulo de apoyo (opcional)"
                                value={item.props.subtitle || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, subtitle: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-slate-200"
                              />
                            </div>
                          )}

                          {item.templateType === 'fullscreen_scene' && (
                            <div className="space-y-1.5">
                              <div className="grid grid-cols-2 gap-1.5">
                                <label className="space-y-0.5">
                                  <span className="text-[10px] text-slate-400">Estilo visual</span>
                                  <select
                                    value={item.props.visualStyle || 'impacto'}
                                    onChange={(e) =>
                                      updateItem(item.id, (c) => ({
                                        ...c,
                                        props: {
                                          ...c.props,
                                          visualStyle: e.target.value as FullscreenSceneVisualStyle,
                                        },
                                      }))
                                    }
                                    className="w-full px-1.5 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                                  >
                                    <option value="impacto">Impacto (Icono + clave)</option>
                                    <option value="proceso">Proceso (Pasos animados)</option>
                                    <option value="dato_gigante">Dato gigante (% / $)</option>
                                    <option value="comparativa_full">Comparativa (Antes/Después)</option>
                                  </select>
                                </label>
                                <label className="space-y-0.5">
                                  <span className="text-[10px] text-slate-400">Etiqueta</span>
                                  <input
                                    type="text"
                                    placeholder="ESCENA CLAVE"
                                    value={item.props.eyebrow || ''}
                                    onChange={(e) =>
                                      updateItem(item.id, (c) => ({
                                        ...c,
                                        props: { ...c.props, eyebrow: e.target.value },
                                      }))
                                    }
                                    className="w-full px-1.5 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                                  />
                                </label>
                              </div>
                              <input
                                type="text"
                                placeholder="Titular de la escena"
                                value={item.props.heading || item.props.title || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, heading: e.target.value, title: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-xs font-semibold text-white"
                              />
                              <input
                                type="text"
                                placeholder="Subtítulo / contexto (opcional)"
                                value={item.props.subtitle || ''}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    props: { ...c.props, subtitle: e.target.value },
                                  }))
                                }
                                className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-slate-200"
                              />
                              {(item.props.visualStyle || 'impacto') === 'dato_gigante' && (
                                <div className="grid grid-cols-3 gap-1.5">
                                  <input
                                    type="text"
                                    placeholder="Valor (ej. 99%)"
                                    value={item.props.value || ''}
                                    onChange={(e) =>
                                      updateItem(item.id, (c) => ({
                                        ...c,
                                        props: { ...c.props, value: e.target.value },
                                      }))
                                    }
                                    className="px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                                  />
                                  <input
                                    type="number"
                                    placeholder="Número"
                                    value={item.props.numericTarget ?? ''}
                                    onChange={(e) =>
                                      updateItem(item.id, (c) => ({
                                        ...c,
                                        props: {
                                          ...c.props,
                                          numericTarget: e.target.value === '' ? undefined : Number(e.target.value),
                                        },
                                      }))
                                    }
                                    className="px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                                  />
                                  <input
                                    type="text"
                                    placeholder="Sufijo (%)"
                                    value={item.props.suffix || ''}
                                    onChange={(e) =>
                                      updateItem(item.id, (c) => ({
                                        ...c,
                                        props: { ...c.props, suffix: e.target.value },
                                      }))
                                    }
                                    className="px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                                  />
                                </div>
                              )}
                              {((item.props.visualStyle || 'impacto') === 'proceso' ||
                                (item.props.visualStyle || 'impacto') === 'impacto') && (
                                <textarea
                                  rows={3}
                                  placeholder="Puntos o pasos (uno por línea)"
                                  value={(item.props.items || []).join('\n')}
                                  onChange={(e) =>
                                    updateItem(item.id, (c) => ({
                                      ...c,
                                      props: {
                                        ...c.props,
                                        items: e.target.value
                                          .split('\n')
                                          .map((l) => l.trim())
                                          .filter(Boolean)
                                          .slice(0, 4),
                                      },
                                    }))
                                  }
                                  className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-slate-200 resize-none"
                                />
                              )}
                            </div>
                          )}

                          {/* Common Style & Timing Controls */}
                          <div className="pt-2 border-t border-slate-800/80 space-y-2">
                            <div className="grid grid-cols-2 gap-1.5">
                              <label className="space-y-0.5">
                                <span className="text-[10px] text-slate-400">Fuente</span>
                                <select
                                  value={item.fontFamily}
                                  onChange={(e) =>
                                    updateItem(item.id, (c) => ({
                                      ...c,
                                      fontFamily: e.target.value as FontChoice,
                                    }))
                                  }
                                  className="w-full px-1.5 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                                >
                                  {availableFonts.map((f) => (
                                    <option key={f} value={f}>
                                      {f}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-[10px] text-slate-400">Animación</span>
                                <select
                                  value={item.animationStyle}
                                  onChange={(e) =>
                                    updateItem(item.id, (c) => ({
                                      ...c,
                                      animationStyle: e.target.value as MotionAnimationStyle,
                                    }))
                                  }
                                  className="w-full px-1.5 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                                >
                                  <option value="suave">Suave</option>
                                  <option value="dinamico">Dinámico</option>
                                  <option value="rebote">Rebote</option>
                                  <option value="minimal">Minimal</option>
                                </select>
                              </label>
                            </div>

                            <div className="grid grid-cols-2 gap-1.5">
                              <label className="space-y-0.5">
                                <span className="text-[10px] text-slate-400">Posición</span>
                                <select
                                  value={item.position}
                                  onChange={(e) =>
                                    updateItem(item.id, (c) => ({
                                      ...c,
                                      position: e.target.value as VerticalPosition,
                                    }))
                                  }
                                  className="w-full px-1.5 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] text-white"
                                >
                                  <option value="superior">Superior</option>
                                  <option value="central">Central</option>
                                  <option value="inferior">Inferior</option>
                                </select>
                              </label>
                              <label className="space-y-0.5">
                                <div className="flex justify-between text-[10px] text-slate-400">
                                  <span>Tamaño</span>
                                  <span className="font-mono-tabular text-white">{item.fontSize}px</span>
                                </div>
                                <input
                                  type="range"
                                  min={22}
                                  max={78}
                                  value={item.fontSize}
                                  onChange={(e) =>
                                    updateItem(item.id, (c) => ({
                                      ...c,
                                      fontSize: Number(e.target.value),
                                    }))
                                  }
                                  className="w-full accent-[#3B82F6]"
                                />
                              </label>
                            </div>

                            {/* Timing inputs (Inicio / Duración) */}
                            <div className="grid grid-cols-2 gap-1.5">
                              <label className="space-y-0.5">
                                <span className="text-[10px] text-slate-400">Inicio (seg)</span>
                                <input
                                  type="number"
                                  min={0}
                                  step={0.1}
                                  value={Number(item.sourceStart.toFixed(2))}
                                  onChange={(e) => {
                                    const nextStart = Math.max(0, parseFloat(e.target.value) || 0);
                                    const dur = Math.max(0.8, item.sourceEnd - item.sourceStart);
                                    updateItem(item.id, (c) => ({
                                      ...c,
                                      sourceStart: nextStart,
                                      sourceEnd: Number((nextStart + dur).toFixed(2)),
                                      timelineStart: nextStart,
                                      timelineEnd: Number((nextStart + dur).toFixed(2)),
                                    }));
                                  }}
                                  className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] font-mono-tabular text-white"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-[10px] text-slate-400">Duración (seg)</span>
                                <input
                                  type="number"
                                  min={0.8}
                                  max={20}
                                  step={0.2}
                                  value={Number(Math.max(0.8, item.sourceEnd - item.sourceStart).toFixed(2))}
                                  onChange={(e) => {
                                    const dur = Math.max(0.8, Math.min(20, parseFloat(e.target.value) || 2));
                                    updateItem(item.id, (c) => ({
                                      ...c,
                                      sourceEnd: Number((c.sourceStart + dur).toFixed(2)),
                                      timelineEnd: Number((c.timelineStart + dur).toFixed(2)),
                                    }));
                                  }}
                                  className="w-full px-2 py-1 bg-[#0B0F19] border border-slate-700 rounded text-[11px] font-mono-tabular text-white"
                                />
                              </label>
                            </div>

                            {/* Colors */}
                            <div className="grid grid-cols-3 gap-1.5">
                              <label className="space-y-0.5">
                                <span className="text-[10px] text-slate-400">Texto</span>
                                <input
                                  type="color"
                                  value={item.textColor}
                                  onChange={(e) =>
                                    updateItem(item.id, (c) => ({ ...c, textColor: e.target.value }))
                                  }
                                  className="w-full h-7 bg-[#0B0F19] border border-slate-700 rounded cursor-pointer"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-[10px] text-slate-400">Acento</span>
                                <input
                                  type="color"
                                  value={item.accentColor}
                                  onChange={(e) =>
                                    updateItem(item.id, (c) => ({ ...c, accentColor: e.target.value }))
                                  }
                                  className="w-full h-7 bg-[#0B0F19] border border-slate-700 rounded cursor-pointer"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-[10px] text-slate-400">Fondo</span>
                                <input
                                  type="color"
                                  value={item.backgroundColor}
                                  onChange={(e) =>
                                    updateItem(item.id, (c) => ({
                                      ...c,
                                      backgroundColor: e.target.value,
                                    }))
                                  }
                                  className="w-full h-7 bg-[#0B0F19] border border-slate-700 rounded cursor-pointer"
                                />
                              </label>
                            </div>

                            {/* Deterministic Lottie toggle */}
                            <label className="flex items-center justify-between pt-1 cursor-pointer">
                              <span className="text-[11px] text-slate-300">
                                Acento vectorial Lottie (@remotion/lottie)
                              </span>
                              <input
                                type="checkbox"
                                checked={item.useLottieAccent}
                                onChange={(e) =>
                                  updateItem(item.id, (c) => ({
                                    ...c,
                                    useLottieAccent: e.target.checked,
                                  }))
                                }
                                className="accent-[#8B5CF6]"
                              />
                            </label>

                            {item.reason && (
                              <div className="text-[10px] text-slate-400 leading-relaxed pt-1 border-t border-slate-800/70">
                                Motivo: {item.reason}
                              </div>
                            )}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
