import React from 'react';
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { Lottie } from '@remotion/lottie';
import type {
  CalloutArrowDirection,
  CalloutIconName,
  MotionGraphicItem,
  SubtitleCue,
  SubtitleStyle,
} from '../../shared/types';
import { LOTTIE_PULSE_BADGE } from '../lottieAssets';
import { computeDeterministicMotion, getVerticalSlotTopPercent, hexToRgba } from '../motionMath';

interface TemplateRenderProps {
  item: MotionGraphicItem;
  durationInFrames: number;
}

function useLayoutMetrics(baseFontSize: number) {
  const { width, height, fps } = useVideoConfig();
  const isVertical = height > width * 1.05;
  const isSquare = Math.abs(width - height) <= Math.min(width, height) * 0.12;
  // Normalize scale relative to 1080px short edge so 480p preview & 1080p export match proportionally
  const shortEdge = Math.min(width, height);
  const scaleUnit = shortEdge / 1080;
  const px = (n: number) => Math.round(n * scaleUnit);
  const fontScale = baseFontSize / 44;
  return { width, height, fps, isVertical, isSquare, scaleUnit, px, fontScale };
}

function CalloutSvgIcon({ name, color, size }: { name: CalloutIconName; color: string; size: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: color,
    strokeWidth: 2.3,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  if (name === 'check') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="M8.5 12.5l2.5 2.5 4.8-5.5" />
      </svg>
    );
  }
  if (name === 'estrella') {
    return (
      <svg {...common}>
        <polygon points="12 2.5 15.1 8.8 22 9.8 17 14.7 18.2 21.5 12 18.2 5.8 21.5 7 14.7 2 9.8 8.9 8.8 12 2.5" />
      </svg>
    );
  }
  if (name === 'objetivo') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="5" />
        <circle cx="12" cy="12" r="1.5" fill={color} />
      </svg>
    );
  }
  if (name === 'dinero') {
    return (
      <svg {...common}>
        <line x1="12" y1="2" x2="12" y2="22" />
        <path d="M17 5.5H9.8a3.2 3.2 0 0 0 0 6.4h4.4a3.2 3.2 0 0 1 0 6.4H6.5" />
      </svg>
    );
  }
  if (name === 'reloj') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <polyline points="12 7 12 12 15.5 14" />
      </svg>
    );
  }
  // alerta
  return (
    <svg {...common}>
      <path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
      <line x1="12" y1="9" x2="12" y2="13.5" />
      <circle cx="12" cy="17" r="0.8" fill={color} />
    </svg>
  );
}

/** 1. Títulos de capítulos y módulos */
export const ChapterTitleTemplate: React.FC<TemplateRenderProps> = ({ item, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps, isVertical, scaleUnit, px, fontScale } = useLayoutMetrics(item.fontSize);
  const m = computeDeterministicMotion(frame, durationInFrames, fps, item.animationStyle, scaleUnit);
  const topPct = getVerticalSlotTopPercent(item.position, isVertical);

  const lineWidthPct = interpolate(frame, [4, 20], [0, 100], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  const eyebrow = (item.props.eyebrow || 'CAPÍTULO').trim();
  const title = (item.props.title || 'MÓDULO 1').trim();
  const subtitle = (item.props.subtitle || '').trim();

  return (
    <div
      style={{
        position: 'absolute',
        left: isVertical ? '6%' : '8%',
        right: isVertical ? '6%' : '8%',
        top: `${topPct}%`,
        transform: `translate3d(${m.translateX}px, calc(-50% + ${m.translateY}px), 0) scale(${m.scale})`,
        opacity: m.opacity,
        display: 'flex',
        justifyContent: 'center',
        fontFamily: `'${item.fontFamily}', 'Noto Sans', sans-serif`,
      }}
    >
      <div
        style={{
          backgroundColor: hexToRgba(item.backgroundColor, 0.86),
          border: `${Math.max(1, px(2))}px solid ${hexToRgba(item.accentColor, 0.55)}`,
          borderRadius: px(18),
          padding: `${px(22)}px ${px(34)}px`,
          maxWidth: isVertical ? '94%' : '76%',
          boxShadow: `0 ${px(16)}px ${px(40)}px rgba(0,0,0,0.45)`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: px(10),
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: px(10) }}>
          {item.useLottieAccent && (
            <div style={{ width: px(34), height: px(34) }}>
              <Lottie animationData={LOTTIE_PULSE_BADGE} loop />
            </div>
          )}
          <span
            style={{
              fontSize: Math.round(px(22) * fontScale),
              fontWeight: 700,
              letterSpacing: '0.14em',
              color: item.accentColor,
              textTransform: 'uppercase',
            }}
          >
            {eyebrow}
          </span>
        </div>

        <div
          style={{
            fontSize: Math.round(px(isVertical ? 52 : 58) * fontScale),
            fontWeight: 700,
            lineHeight: 1.12,
            color: item.textColor,
          }}
        >
          {title}
        </div>

        <div
          style={{
            width: `${lineWidthPct}%`,
            maxWidth: px(220),
            height: Math.max(2, px(4)),
            borderRadius: px(4),
            backgroundColor: item.accentColor,
          }}
        />

        {subtitle && (
          <div
            style={{
              fontSize: Math.round(px(28) * fontScale),
              fontWeight: 400,
              lineHeight: 1.3,
              color: hexToRgba(item.textColor, 0.82),
            }}
          >
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
};

/** 2. Subtítulos con palabras destacadas (standalone card OR synchronized cue track) */
export const HighlightedSubtitleTemplate: React.FC<TemplateRenderProps> = ({ item, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps, isVertical, scaleUnit, px, fontScale } = useLayoutMetrics(item.fontSize);
  const m = computeDeterministicMotion(frame, durationInFrames, fps, item.animationStyle, scaleUnit);
  const topPct = getVerticalSlotTopPercent(item.position, isVertical);

  const text = (item.props.text || item.props.title || 'Frase destacada del video').trim();
  const highlights = new Set(
    (item.props.highlightedWords || []).map((w) => w.toLowerCase().replace(/[.,!?¿¡;:]/g, ''))
  );

  return (
    <div
      style={{
        position: 'absolute',
        left: isVertical ? '6%' : '10%',
        right: isVertical ? '6%' : '10%',
        top: `${topPct}%`,
        transform: `translate3d(${m.translateX}px, calc(-50% + ${m.translateY}px), 0) scale(${m.scale})`,
        opacity: m.opacity,
        display: 'flex',
        justifyContent: 'center',
        fontFamily: `'${item.fontFamily}', 'Noto Sans', sans-serif`,
      }}
    >
      <div
        style={{
          backgroundColor: hexToRgba(item.backgroundColor, 0.84),
          border: `${Math.max(1, px(2))}px solid ${hexToRgba(item.accentColor, 0.45)}`,
          borderRadius: px(16),
          padding: `${px(18)}px ${px(28)}px`,
          textAlign: 'center',
          lineHeight: 1.25,
          fontWeight: 700,
          fontSize: Math.round(px(isVertical ? 44 : 48) * fontScale),
          boxShadow: `0 ${px(12)}px ${px(32)}px rgba(0,0,0,0.45)`,
        }}
      >
        {text.split(/\s+/).map((word, idx) => {
          const clean = word.toLowerCase().replace(/[.,!?¿¡;:]/g, '');
          const isHi = highlights.has(clean);
          const wordPop = isHi
            ? spring({
                frame: Math.max(0, frame - idx * 2),
                fps,
                config: { damping: 14, stiffness: 220 },
              })
            : 1;
          return (
            <span
              key={idx}
              style={{
                display: 'inline-block',
                marginRight: px(10),
                color: isHi ? item.accentColor : item.textColor,
                transform: isHi ? `scale(${interpolate(wordPop, [0, 1], [0.92, 1.04])})` : undefined,
              }}
            >
              {word}
            </span>
          );
        })}
      </div>
    </div>
  );
};

/** Synchronized Remotion Subtitle Track (exact frame parity between Player & MP4 export) */
export const RemotionSubtitleCueOverlay: React.FC<{
  cue: SubtitleCue;
  style: SubtitleStyle;
  durationInFrames: number;
}> = ({ cue, style, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const isVertical = height > width * 1.05;
  const scaleUnit = Math.min(width, height) / 1080;
  const px = (n: number) => Math.round(n * scaleUnit);

  const enter = spring({ frame, fps, config: { damping: 20, stiffness: 240, mass: 0.6 } });
  const exit = interpolate(frame, [Math.max(1, durationInFrames - 4), durationInFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const opacity = Math.max(0, Math.min(1, enter * exit));
  const translateY = interpolate(enter, [0, 1], [px(12), 0]);

  const clampedY = Math.max(
    style.safeMarginPercent + 4,
    Math.min(100 - style.safeMarginPercent - 4, style.offsetYPercent)
  );
  const highlightSet = new Set(
    (cue.highlightedWords || []).map((w) => w.toLowerCase().replace(/[.,!?¿¡;:]/g, ''))
  );
  const fontSizePx = Math.max(14, Math.round(style.fontSize * (height / 1080)));
  const outlinePx = Math.max(1, Math.round(style.outlineWidth * (height / 1080)));
  const shadowPx = Math.max(0, Math.round(style.shadowDepth * (height / 1080)));
  const textShadow = `${outlinePx}px 0 0 ${style.outlineColor}, -${outlinePx}px 0 0 ${style.outlineColor}, 0 ${outlinePx}px 0 ${style.outlineColor}, 0 -${outlinePx}px 0 ${style.outlineColor}, 0 ${shadowPx * 2}px ${shadowPx * 4}px rgba(0,0,0,0.85)`;

  return (
    <div
      style={{
        position: 'absolute',
        left: `${style.safeMarginPercent}%`,
        right: `${style.safeMarginPercent}%`,
        top: `${clampedY}%`,
        transform: `translate3d(0, calc(-50% + ${translateY}px), 0)`,
        opacity,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        fontFamily: `'${style.fontFamily}', 'Noto Sans', sans-serif`,
      }}
    >
      <div
        style={{
          maxWidth: isVertical ? '94%' : '82%',
          padding: style.backgroundEnabled ? `${px(12)}px ${px(24)}px` : `${px(4)}px ${px(10)}px`,
          borderRadius: px(12),
          backgroundColor: style.backgroundEnabled
            ? hexToRgba(style.backgroundColor, style.backgroundOpacity)
            : 'transparent',
          textAlign: 'center',
          fontSize: fontSizePx,
          fontWeight: 700,
          lineHeight: 1.24,
          color: style.textColor,
          textShadow,
        }}
      >
        {cue.text.split(/\s+/).map((word, idx) => {
          const clean = word.toLowerCase().replace(/[.,!?¿¡;:]/g, '');
          const isHi = style.preset === 'palabras_destacadas' && highlightSet.has(clean);
          return (
            <span
              key={idx}
              style={{
                color: isHi ? style.highlightColor : style.textColor,
                marginRight: '0.28em',
                display: 'inline-block',
              }}
            >
              {word}
            </span>
          );
        })}
      </div>
    </div>
  );
};

/** 3. Rótulos con nombre y descripción (Lower Third) */
export const LowerThirdTemplate: React.FC<TemplateRenderProps> = ({ item, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps, isVertical, scaleUnit, px, fontScale } = useLayoutMetrics(item.fontSize);
  const m = computeDeterministicMotion(frame, durationInFrames, fps, item.animationStyle, scaleUnit);
  const topPct = getVerticalSlotTopPercent(item.position, isVertical);

  const barScaleY = interpolate(frame, [0, 14], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  const name = (item.props.name || 'Andrés Escalante').trim();
  const role = (item.props.role || 'Creador de contenido y mentor').trim();
  const tag = (item.props.tag || '').trim();

  return (
    <div
      style={{
        position: 'absolute',
        left: isVertical ? '6%' : '7%',
        right: isVertical ? '6%' : 'auto',
        top: `${topPct}%`,
        transform: `translate3d(${m.translateX}px, calc(-50% + ${m.translateY}px), 0) scale(${m.scale})`,
        opacity: m.opacity,
        fontFamily: `'${item.fontFamily}', 'Noto Sans', sans-serif`,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'stretch',
          backgroundColor: hexToRgba(item.backgroundColor, 0.88),
          borderRadius: px(14),
          overflow: 'hidden',
          border: `${Math.max(1, px(1.5))}px solid rgba(255,255,255,0.14)`,
          boxShadow: `0 ${px(14)}px ${px(34)}px rgba(0,0,0,0.48)`,
          maxWidth: isVertical ? '100%' : px(760),
        }}
      >
        <div
          style={{
            width: Math.max(4, px(8)),
            backgroundColor: item.accentColor,
            transformOrigin: 'top',
            transform: `scaleY(${barScaleY})`,
          }}
        />
        <div style={{ padding: `${px(18)}px ${px(26)}px`, display: 'flex', flexDirection: 'column', gap: px(4) }}>
          {tag && (
            <span
              style={{
                fontSize: Math.round(px(18) * fontScale),
                fontWeight: 700,
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                color: item.accentColor,
              }}
            >
              {tag}
            </span>
          )}
          <div
            style={{
              fontSize: Math.round(px(isVertical ? 40 : 44) * fontScale),
              fontWeight: 700,
              color: item.textColor,
              lineHeight: 1.15,
            }}
          >
            {name}
          </div>
          <div
            style={{
              fontSize: Math.round(px(isVertical ? 26 : 28) * fontScale),
              fontWeight: 400,
              color: hexToRgba(item.textColor, 0.8),
              lineHeight: 1.25,
            }}
          >
            {role}
          </div>
        </div>
      </div>
    </div>
  );
};

/** 4. Precios, porcentajes y datos importantes */
export const MetricCalloutTemplate: React.FC<TemplateRenderProps> = ({ item, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps, isVertical, scaleUnit, px, fontScale } = useLayoutMetrics(item.fontSize);
  const m = computeDeterministicMotion(frame, durationInFrames, fps, item.animationStyle, scaleUnit);
  const topPct = getVerticalSlotTopPercent(item.position, isVertical);

  const hasNumeric = typeof item.props.numericTarget === 'number' && Number.isFinite(item.props.numericTarget);
  const countProgress = interpolate(frame, [4, Math.min(28, Math.max(12, durationInFrames - 8))], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  let displayValue = (item.props.value || '49%').trim();
  if (hasNumeric) {
    const target = item.props.numericTarget!;
    const decimals = Number.isInteger(target) ? 0 : 1;
    const currentVal = target * countProgress;
    const formatted = currentVal.toLocaleString('es-ES', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    displayValue = `${item.props.prefix || ''}${formatted}${item.props.suffix || ''}`;
  }

  const label = (item.props.label || 'Dato clave').trim();
  const context = (item.props.context || '').trim();

  return (
    <div
      style={{
        position: 'absolute',
        left: isVertical ? '8%' : 'auto',
        right: isVertical ? '8%' : '7%',
        top: `${topPct}%`,
        transform: `translate3d(${m.translateX}px, calc(-50% + ${m.translateY}px), 0) scale(${m.scale})`,
        opacity: m.opacity,
        display: 'flex',
        justifyContent: isVertical ? 'center' : 'flex-end',
        fontFamily: `'${item.fontFamily}', 'Noto Sans', sans-serif`,
      }}
    >
      <div
        style={{
          backgroundColor: hexToRgba(item.backgroundColor, 0.9),
          border: `${Math.max(1, px(2))}px solid ${hexToRgba(item.accentColor, 0.7)}`,
          borderRadius: px(20),
          padding: `${px(22)}px ${px(34)}px`,
          minWidth: px(isVertical ? 360 : 320),
          boxShadow: `0 ${px(16)}px ${px(40)}px rgba(0,0,0,0.5)`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: isVertical ? 'center' : 'flex-start',
          textAlign: isVertical ? 'center' : 'left',
          gap: px(6),
        }}
      >
        <div
          style={{
            fontSize: Math.round(px(isVertical ? 76 : 82) * fontScale),
            fontWeight: 700,
            lineHeight: 1.02,
            fontVariantNumeric: 'tabular-nums',
            color: item.accentColor,
          }}
        >
          {displayValue}
        </div>
        <div
          style={{
            fontSize: Math.round(px(30) * fontScale),
            fontWeight: 700,
            color: item.textColor,
            lineHeight: 1.2,
          }}
        >
          {label}
        </div>
        {context && (
          <div
            style={{
              fontSize: Math.round(px(22) * fontScale),
              color: hexToRgba(item.textColor, 0.76),
              lineHeight: 1.28,
            }}
          >
            {context}
          </div>
        )}
      </div>
    </div>
  );
};

/** 5. Listas y comparativas */
export const ListComparisonTemplate: React.FC<TemplateRenderProps> = ({ item, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps, isVertical, scaleUnit, px, fontScale } = useLayoutMetrics(item.fontSize);
  const m = computeDeterministicMotion(frame, durationInFrames, fps, item.animationStyle, scaleUnit);
  const topPct = getVerticalSlotTopPercent(item.position, isVertical);

  const mode = item.props.comparisonMode || 'lista';
  const heading = (item.props.heading || (mode === 'comparativa' ? 'Comparativa' : 'Puntos clave')).trim();
  const items = item.props.items?.length ? item.props.items : ['Primer paso', 'Segundo paso', 'Tercer paso'];
  const leftTitle = (item.props.leftTitle || 'Antes').trim();
  const rightTitle = (item.props.rightTitle || 'Después').trim();
  const leftItems = item.props.leftItems?.length ? item.props.leftItems : ['Proceso manual', 'Tiempos muertos'];
  const rightItems = item.props.rightItems?.length ? item.props.rightItems : ['Edición automática', 'Ritmo limpio'];

  return (
    <div
      style={{
        position: 'absolute',
        left: isVertical ? '6%' : '10%',
        right: isVertical ? '6%' : '10%',
        top: `${topPct}%`,
        transform: `translate3d(${m.translateX}px, calc(-50% + ${m.translateY}px), 0) scale(${m.scale})`,
        opacity: m.opacity,
        display: 'flex',
        justifyContent: 'center',
        fontFamily: `'${item.fontFamily}', 'Noto Sans', sans-serif`,
      }}
    >
      <div
        style={{
          backgroundColor: hexToRgba(item.backgroundColor, 0.9),
          border: `${Math.max(1, px(2))}px solid rgba(255,255,255,0.14)`,
          borderRadius: px(18),
          padding: `${px(24)}px ${px(30)}px`,
          width: isVertical ? '100%' : '78%',
          boxShadow: `0 ${px(16)}px ${px(44)}px rgba(0,0,0,0.52)`,
          display: 'flex',
          flexDirection: 'column',
          gap: px(16),
        }}
      >
        <div
          style={{
            fontSize: Math.round(px(isVertical ? 36 : 40) * fontScale),
            fontWeight: 700,
            color: item.textColor,
            borderBottom: `${Math.max(1, px(2))}px solid ${hexToRgba(item.accentColor, 0.45)}`,
            paddingBottom: px(10),
          }}
        >
          {heading}
        </div>

        {mode === 'lista' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: px(12) }}>
            {items.map((entry, idx) => {
              const rowEnter = spring({
                frame: Math.max(0, frame - 5 - idx * 6),
                fps,
                config: { damping: 18, stiffness: 180 },
              });
              return (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: px(14),
                    opacity: rowEnter,
                    transform: `translateX(${interpolate(rowEnter, [0, 1], [-px(22), 0])}px)`,
                  }}
                >
                  <div
                    style={{
                      width: px(32),
                      height: px(32),
                      borderRadius: px(8),
                      backgroundColor: item.accentColor,
                      color: '#FFFFFF',
                      fontWeight: 700,
                      fontSize: Math.round(px(20) * fontScale),
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {idx + 1}
                  </div>
                  <span
                    style={{
                      fontSize: Math.round(px(isVertical ? 30 : 32) * fontScale),
                      fontWeight: 500,
                      color: item.textColor,
                      lineHeight: 1.22,
                    }}
                  >
                    {entry}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isVertical ? '1fr' : '1fr 1fr',
              gap: px(16),
            }}
          >
            <div
              style={{
                backgroundColor: 'rgba(255,255,255,0.05)',
                borderRadius: px(12),
                padding: px(16),
                display: 'flex',
                flexDirection: 'column',
                gap: px(8),
              }}
            >
              <div
                style={{
                  fontSize: Math.round(px(26) * fontScale),
                  fontWeight: 700,
                  color: '#94A3B8',
                }}
              >
                {leftTitle}
              </div>
              {leftItems.map((txt, i) => (
                <div
                  key={i}
                  style={{
                    fontSize: Math.round(px(25) * fontScale),
                    color: hexToRgba(item.textColor, 0.85),
                    lineHeight: 1.25,
                  }}
                >
                  – {txt}
                </div>
              ))}
            </div>

            <div
              style={{
                backgroundColor: hexToRgba(item.accentColor, 0.16),
                border: `${Math.max(1, px(1.5))}px solid ${hexToRgba(item.accentColor, 0.6)}`,
                borderRadius: px(12),
                padding: px(16),
                display: 'flex',
                flexDirection: 'column',
                gap: px(8),
              }}
            >
              <div
                style={{
                  fontSize: Math.round(px(26) * fontScale),
                  fontWeight: 700,
                  color: item.accentColor,
                }}
              >
                {rightTitle}
              </div>
              {rightItems.map((txt, i) => (
                <div
                  key={i}
                  style={{
                    fontSize: Math.round(px(25) * fontScale),
                    color: item.textColor,
                    fontWeight: 600,
                    lineHeight: 1.25,
                  }}
                >
                  ✓ {txt}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/** 6. Llamadas visuales con flechas e iconos (+ Lottie opcional frame-synced) */
export const VisualCalloutTemplate: React.FC<TemplateRenderProps> = ({ item, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps, isVertical, scaleUnit, px, fontScale } = useLayoutMetrics(item.fontSize);
  const m = computeDeterministicMotion(frame, durationInFrames, fps, item.animationStyle, scaleUnit);

  const arrowDir: CalloutArrowDirection = item.props.arrowDirection || 'derecha';
  const iconName: CalloutIconName = item.props.icon || 'alerta';
  const label = (item.props.label || 'Punto clave aquí').trim();
  const detail = (item.props.detail || '').trim();

  const drawProgress = interpolate(frame, [4, 20], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const dashLength = 120;
  const dashOffset = dashLength * (1 - drawProgress);

  const rotationDeg =
    arrowDir === 'derecha'
      ? 0
      : arrowDir === 'abajo'
        ? 90
        : arrowDir === 'izquierda'
          ? 180
          : arrowDir === 'arriba'
            ? -90
            : 45;

  const anchorX = Math.min(82, Math.max(18, Math.round(item.anchorX * 100)));
  const anchorY = Math.min(82, Math.max(16, Math.round(item.anchorY * 100)));

  return (
    <div
      style={{
        position: 'absolute',
        left: `${anchorX}%`,
        top: `${anchorY}%`,
        transform: `translate3d(calc(-50% + ${m.translateX}px), calc(-50% + ${m.translateY}px), 0) scale(${m.scale})`,
        opacity: m.opacity,
        display: 'flex',
        flexDirection: isVertical ? 'column' : 'row',
        alignItems: 'center',
        gap: px(16),
        fontFamily: `'${item.fontFamily}', 'Noto Sans', sans-serif`,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: px(14),
          backgroundColor: hexToRgba(item.backgroundColor, 0.9),
          border: `${Math.max(1, px(2))}px solid ${item.accentColor}`,
          borderRadius: px(16),
          padding: `${px(16)}px ${px(24)}px`,
          boxShadow: `0 ${px(14)}px ${px(36)}px rgba(0,0,0,0.5)`,
          maxWidth: px(isVertical ? 540 : 480),
        }}
      >
        <div
          style={{
            width: px(50),
            height: px(50),
            borderRadius: px(12),
            backgroundColor: hexToRgba(item.accentColor, 0.18),
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            position: 'relative',
          }}
        >
          {item.useLottieAccent && (
            <div style={{ position: 'absolute', inset: -px(8), pointerEvents: 'none' }}>
              <Lottie animationData={LOTTIE_PULSE_BADGE} loop />
            </div>
          )}
          <CalloutSvgIcon name={iconName} color={item.accentColor} size={px(28)} />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: px(2) }}>
          <div
            style={{
              fontSize: Math.round(px(isVertical ? 32 : 34) * fontScale),
              fontWeight: 700,
              color: item.textColor,
              lineHeight: 1.18,
            }}
          >
            {label}
          </div>
          {detail && (
            <div
              style={{
                fontSize: Math.round(px(22) * fontScale),
                color: hexToRgba(item.textColor, 0.78),
                lineHeight: 1.24,
              }}
            >
              {detail}
            </div>
          )}
        </div>
      </div>

      {/* Deterministic frame-drawn directional arrow */}
      <svg
        width={px(88)}
        height={px(46)}
        viewBox="0 0 88 46"
        fill="none"
        style={{
          transform: `rotate(${rotationDeg}deg)`,
          filter: 'drop-shadow(0 4px 10px rgba(0,0,0,0.6))',
          flexShrink: 0,
        }}
      >
        <path
          d="M6 23 C 28 23, 46 23, 76 23"
          stroke={item.accentColor}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={dashLength}
          strokeDashoffset={dashOffset}
        />
        <path
          d="M58 9 L78 23 L58 37"
          stroke={item.accentColor}
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={interpolate(drawProgress, [0.55, 1], [0, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          })}
        />
      </svg>
    </div>
  );
};

/** 7. Título en grande / Pantalla completa (Tipografía cinética de alto impacto) */
export const FullscreenTitleTemplate: React.FC<TemplateRenderProps> = ({ item, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { width, height, fps, isVertical, px, fontScale } = useLayoutMetrics(item.fontSize);

  const enterFade = interpolate(frame, [0, 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const exitFade = interpolate(frame, [Math.max(8, durationInFrames - 8), durationInFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.in(Easing.cubic),
  });
  const containerOpacity = Math.max(0, Math.min(1, enterFade * exitFade));

  // Subtle deterministic drifting background grid & pulsing spotlight
  const gridDrift = interpolate(frame, [0, Math.max(1, durationInFrames)], [0, px(54)]);
  const glowScale = interpolate(Math.sin((frame / fps) * 2.2), [-1, 1], [0.95, 1.08]);
  const barWidthPct = interpolate(frame, [5, 22], [0, 100], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  const eyebrow = (item.props.eyebrow || item.props.badgeText || '').trim();
  const title = (item.props.title || item.props.text || 'IDEA CLAVE').trim();
  const subtitle = (item.props.subtitle || '').trim();
  const highlights = new Set(
    (item.props.highlightedWords || []).map((w) => w.toLowerCase().replace(/[.,!?¿¡;:]/g, ''))
  );
  const words = title.split(/\s+/).filter(Boolean);

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        width,
        height,
        opacity: containerOpacity,
        background: `radial-gradient(circle at 50% 42%, ${hexToRgba(item.accentColor, 0.28)} 0%, ${hexToRgba(item.backgroundColor, 0.96)} 68%, ${item.backgroundColor} 100%)`,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: isVertical ? `${px(120)}px ${px(64)}px` : `${px(80)}px ${px(110)}px`,
        fontFamily: `'${item.fontFamily}', 'Noto Sans', sans-serif`,
      }}
    >
      {/* Animated geometric studio grid */}
      <div
        style={{
          position: 'absolute',
          inset: -px(80),
          backgroundImage: `linear-gradient(${hexToRgba(item.textColor, 0.06)} 1px, transparent 1px), linear-gradient(90deg, ${hexToRgba(item.textColor, 0.06)} 1px, transparent 1px)`,
          backgroundSize: `${px(72)}px ${px(72)}px`,
          transform: `translate3d(${gridDrift * 0.4}px, ${gridDrift}px, 0)`,
          pointerEvents: 'none',
        }}
      />

      {/* Ambient radial light orb */}
      <div
        style={{
          position: 'absolute',
          width: px(isVertical ? 760 : 880),
          height: px(isVertical ? 760 : 880),
          borderRadius: '50%',
          background: `radial-gradient(circle, ${hexToRgba(item.accentColor, 0.34)} 0%, transparent 68%)`,
          transform: `scale(${glowScale})`,
          pointerEvents: 'none',
        }}
      />

      {/* Accent corner frame markers */}
      <div
        style={{
          position: 'absolute',
          inset: px(isVertical ? 42 : 48),
          border: `${Math.max(1, px(2))}px solid ${hexToRgba(item.textColor, 0.09)}`,
          borderRadius: px(28),
          pointerEvents: 'none',
        }}
      />

      {/* Content block */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: px(24),
          maxWidth: isVertical ? '94%' : '86%',
        }}
      >
        {eyebrow && (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: px(12),
              padding: `${px(10)}px ${px(24)}px`,
              borderRadius: px(12),
              backgroundColor: hexToRgba(item.accentColor, 0.2),
              border: `${Math.max(1, px(2))}px solid ${hexToRgba(item.accentColor, 0.65)}`,
              transform: `scale(${spring({ frame, fps, config: { damping: 16, stiffness: 200 } })})`,
            }}
          >
            {item.useLottieAccent && (
              <div style={{ width: px(32), height: px(32) }}>
                <Lottie animationData={LOTTIE_PULSE_BADGE} loop />
              </div>
            )}
            <span
              style={{
                fontSize: Math.round(px(isVertical ? 26 : 28) * fontScale),
                fontWeight: 700,
                letterSpacing: '0.16em',
                textTransform: 'uppercase',
                color: item.accentColor,
              }}
            >
              {eyebrow}
            </span>
          </div>
        )}

        {/* Huge kinetic word-by-word headline */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: `${px(10)}px ${px(18)}px`,
            fontSize: Math.round(px(isVertical ? 88 : 104) * Math.min(1.25, Math.max(0.75, fontScale))),
            fontWeight: 800,
            lineHeight: 1.06,
            letterSpacing: '-0.02em',
            textTransform: 'uppercase',
          }}
        >
          {words.map((word, idx) => {
            const clean = word.toLowerCase().replace(/[.,!?¿¡;:]/g, '');
            const isHi = highlights.has(clean);
            const wordSpring = spring({
              frame: Math.max(0, frame - 2 - idx * 3),
              fps,
              config: {
                damping: item.animationStyle === 'rebote' ? 11 : 17,
                stiffness: item.animationStyle === 'dinamico' ? 240 : 180,
              },
            });
            const ty = interpolate(wordSpring, [0, 1], [px(48), 0]);
            return (
              <span
                key={idx}
                style={{
                  display: 'inline-block',
                  opacity: wordSpring,
                  transform: `translate3d(0, ${ty}px, 0) scale(${interpolate(wordSpring, [0, 1], [0.88, 1])})`,
                  color: isHi ? item.accentColor : item.textColor,
                  textShadow: isHi
                    ? `0 ${px(8)}px ${px(32)}px ${hexToRgba(item.accentColor, 0.55)}`
                    : `0 ${px(10)}px ${px(32)}px rgba(0,0,0,0.55)`,
                }}
              >
                {word}
              </span>
            );
          })}
        </div>

        {/* Animated accent bar */}
        <div
          style={{
            width: `${barWidthPct}%`,
            maxWidth: px(320),
            height: Math.max(4, px(7)),
            borderRadius: px(6),
            backgroundColor: item.accentColor,
            boxShadow: `0 0 ${px(24)}px ${hexToRgba(item.accentColor, 0.7)}`,
          }}
        />

        {subtitle && (
          <div
            style={{
              fontSize: Math.round(px(isVertical ? 36 : 40) * fontScale),
              fontWeight: 500,
              lineHeight: 1.32,
              color: hexToRgba(item.textColor, 0.85),
              maxWidth: isVertical ? '92%' : '78%',
              opacity: interpolate(frame, [10, 22], [0, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              }),
              transform: `translateY(${interpolate(frame, [10, 22], [px(18), 0], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: Easing.out(Easing.cubic),
              })}px)`,
            }}
          >
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
};

/** 8. Animación a pantalla completa (Escena visual animada / B-roll gráfico determinista) */
export const FullscreenSceneTemplate: React.FC<TemplateRenderProps> = ({ item, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { width, height, fps, isVertical, px, fontScale } = useLayoutMetrics(item.fontSize);

  const enterFade = interpolate(frame, [0, 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const exitFade = interpolate(frame, [Math.max(8, durationInFrames - 8), durationInFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.in(Easing.cubic),
  });
  const containerOpacity = Math.max(0, Math.min(1, enterFade * exitFade));

  const visualStyle = item.props.visualStyle || 'impacto';
  const eyebrow = (item.props.eyebrow || item.props.badgeText || 'ESCENA CLAVE').trim();
  const heading = (item.props.heading || item.props.title || item.props.label || 'CONCEPTO CLAVE').trim();
  const subtitle = (item.props.subtitle || item.props.context || item.props.detail || '').trim();
  const iconName: CalloutIconName = item.props.icon || 'estrella';

  const orbAngle = (frame / fps) * 0.9;
  const orbX = Math.cos(orbAngle) * px(55);
  const orbY = Math.sin(orbAngle) * px(35);
  const ringRotate = (frame / fps) * 26;

  // For dato_gigante counter
  const hasNumeric = typeof item.props.numericTarget === 'number' && Number.isFinite(item.props.numericTarget);
  const countProgress = interpolate(frame, [4, Math.min(34, Math.max(14, durationInFrames - 10))], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  let bigMetricValue = (item.props.value || '100%').trim();
  if (hasNumeric) {
    const target = item.props.numericTarget!;
    const decimals = Number.isInteger(target) ? 0 : 1;
    const formatted = (target * countProgress).toLocaleString('es-ES', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    bigMetricValue = `${item.props.prefix || ''}${formatted}${item.props.suffix || ''}`;
  }

  const listItems = item.props.items?.length
    ? item.props.items
    : ['Analiza el problema real', 'Aplica el método exacto', 'Mide y escala resultados'];
  const leftTitle = (item.props.leftTitle || 'Error común').trim();
  const rightTitle = (item.props.rightTitle || 'Estrategia correcta').trim();
  const leftItems = item.props.leftItems?.length ? item.props.leftItems : ['Sin validar demanda', 'Márgenes bajos'];
  const rightItems = item.props.rightItems?.length ? item.props.rightItems : ['Datos reales', 'Escala rentable'];

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        width,
        height,
        opacity: containerOpacity,
        background: `linear-gradient(145deg, ${item.backgroundColor} 0%, #091224 55%, ${item.backgroundColor} 100%)`,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: isVertical ? `${px(100)}px ${px(56)}px` : `${px(72)}px ${px(96)}px`,
        fontFamily: `'${item.fontFamily}', 'Noto Sans', sans-serif`,
      }}
    >
      {/* Orbiting ambient glow layers */}
      <div
        style={{
          position: 'absolute',
          top: '18%',
          left: '22%',
          width: px(560),
          height: px(560),
          borderRadius: '50%',
          background: `radial-gradient(circle, ${hexToRgba(item.accentColor, 0.28)} 0%, transparent 68%)`,
          transform: `translate3d(${orbX}px, ${orbY}px, 0)`,
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          bottom: '12%',
          right: '18%',
          width: px(520),
          height: px(520),
          borderRadius: '50%',
          background: `radial-gradient(circle, rgba(99, 102, 241, 0.22) 0%, transparent 70%)`,
          transform: `translate3d(${-orbX}px, ${-orbY}px, 0)`,
          pointerEvents: 'none',
        }}
      />

      {/* Animated SVG concentric arcs backdrop */}
      <svg
        width={px(isVertical ? 820 : 960)}
        height={px(isVertical ? 820 : 960)}
        viewBox="0 0 600 600"
        fill="none"
        style={{
          position: 'absolute',
          opacity: 0.16,
          transform: `rotate(${ringRotate}deg)`,
          pointerEvents: 'none',
        }}
      >
        <circle cx="300" cy="300" r="240" stroke={item.accentColor} strokeWidth="2" strokeDasharray="18 14" />
        <circle cx="300" cy="300" r="185" stroke={item.textColor} strokeWidth="1.5" strokeDasharray="8 12" />
      </svg>

      {/* Main full-screen scene content */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          width: '100%',
          maxWidth: isVertical ? '96%' : '88%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: px(28),
        }}
      >
        {/* Top pill badge */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: px(12),
            padding: `${px(10)}px ${px(22)}px`,
            borderRadius: px(12),
            backgroundColor: hexToRgba(item.accentColor, 0.18),
            border: `${Math.max(1, px(2))}px solid ${hexToRgba(item.accentColor, 0.55)}`,
          }}
        >
          {item.useLottieAccent && (
            <div style={{ width: px(30), height: px(30) }}>
              <Lottie animationData={LOTTIE_PULSE_BADGE} loop />
            </div>
          )}
          <span
            style={{
              fontSize: Math.round(px(22) * fontScale),
              fontWeight: 700,
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              color: item.accentColor,
            }}
          >
            {eyebrow}
          </span>
        </div>

        {/* Mode 1: DATO GIGANTE */}
        {visualStyle === 'dato_gigante' && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: px(18) }}>
            <div
              style={{
                fontSize: Math.round(px(isVertical ? 148 : 176) * fontScale),
                fontWeight: 800,
                lineHeight: 0.96,
                fontVariantNumeric: 'tabular-nums',
                color: item.accentColor,
                textShadow: `0 ${px(16)}px ${px(48)}px ${hexToRgba(item.accentColor, 0.48)}`,
                transform: `scale(${spring({ frame, fps, config: { damping: 14, stiffness: 170 } })})`,
              }}
            >
              {bigMetricValue}
            </div>
            <div
              style={{
                fontSize: Math.round(px(isVertical ? 48 : 54) * fontScale),
                fontWeight: 700,
                color: item.textColor,
                lineHeight: 1.15,
                maxWidth: isVertical ? '94%' : '80%',
              }}
            >
              {heading}
            </div>
            {subtitle && (
              <div
                style={{
                  fontSize: Math.round(px(30) * fontScale),
                  color: hexToRgba(item.textColor, 0.78),
                  lineHeight: 1.32,
                  maxWidth: '80%',
                }}
              >
                {subtitle}
              </div>
            )}
          </div>
        )}

        {/* Mode 2: PROCESO (animated stepped cards) */}
        {visualStyle === 'proceso' && (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: px(28) }}>
            <div
              style={{
                fontSize: Math.round(px(isVertical ? 54 : 62) * fontScale),
                fontWeight: 800,
                color: item.textColor,
                textAlign: 'center',
                lineHeight: 1.1,
              }}
            >
              {heading}
            </div>
            <div
              style={{
                width: '100%',
                display: 'grid',
                gridTemplateColumns: isVertical ? '1fr' : `repeat(${Math.min(3, Math.max(1, listItems.length))}, 1fr)`,
                gap: px(20),
              }}
            >
              {listItems.slice(0, 4).map((stepText, idx) => {
                const s = spring({
                  frame: Math.max(0, frame - 6 - idx * 7),
                  fps,
                  config: { damping: 16, stiffness: 180 },
                });
                return (
                  <div
                    key={idx}
                    style={{
                      backgroundColor: 'rgba(15, 23, 42, 0.86)',
                      border: `${Math.max(1, px(2))}px solid ${hexToRgba(item.accentColor, 0.5)}`,
                      borderRadius: px(22),
                      padding: `${px(26)}px ${px(26)}px`,
                      display: 'flex',
                      flexDirection: isVertical ? 'row' : 'column',
                      alignItems: isVertical ? 'center' : 'flex-start',
                      gap: px(16),
                      opacity: s,
                      transform: `translate3d(0, ${interpolate(s, [0, 1], [px(36), 0])}px, 0) scale(${interpolate(s, [0, 1], [0.94, 1])})`,
                      boxShadow: `0 ${px(18)}px ${px(44)}px rgba(0,0,0,0.45)`,
                    }}
                  >
                    <div
                      style={{
                        width: px(54),
                        height: px(54),
                        borderRadius: px(14),
                        backgroundColor: item.accentColor,
                        color: '#FFFFFF',
                        fontSize: Math.round(px(28) * fontScale),
                        fontWeight: 800,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      0{idx + 1}
                    </div>
                    <div
                      style={{
                        fontSize: Math.round(px(isVertical ? 32 : 34) * fontScale),
                        fontWeight: 600,
                        color: item.textColor,
                        lineHeight: 1.24,
                      }}
                    >
                      {stepText}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Mode 3: COMPARATIVA FULL */}
        {visualStyle === 'comparativa_full' && (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: px(26) }}>
            <div
              style={{
                fontSize: Math.round(px(isVertical ? 52 : 60) * fontScale),
                fontWeight: 800,
                color: item.textColor,
                textAlign: 'center',
                lineHeight: 1.1,
              }}
            >
              {heading}
            </div>
            <div
              style={{
                width: '100%',
                display: 'grid',
                gridTemplateColumns: isVertical ? '1fr' : '1fr 1fr',
                gap: px(24),
              }}
            >
              <div
                style={{
                  backgroundColor: 'rgba(15, 23, 42, 0.85)',
                  border: `${Math.max(1, px(2))}px solid rgba(244, 63, 94, 0.45)`,
                  borderRadius: px(24),
                  padding: px(30),
                  display: 'flex',
                  flexDirection: 'column',
                  gap: px(14),
                  transform: `translateX(${interpolate(spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 18, stiffness: 170 } }), [0, 1], [-px(40), 0])}px)`,
                }}
              >
                <div style={{ fontSize: Math.round(px(34) * fontScale), fontWeight: 700, color: '#FB7185' }}>
                  ✕ {leftTitle}
                </div>
                {leftItems.map((t, i) => (
                  <div key={i} style={{ fontSize: Math.round(px(28) * fontScale), color: hexToRgba(item.textColor, 0.85), lineHeight: 1.28 }}>
                    – {t}
                  </div>
                ))}
              </div>
              <div
                style={{
                  backgroundColor: hexToRgba(item.accentColor, 0.16),
                  border: `${Math.max(1, px(2))}px solid ${item.accentColor}`,
                  borderRadius: px(24),
                  padding: px(30),
                  display: 'flex',
                  flexDirection: 'column',
                  gap: px(14),
                  transform: `translateX(${interpolate(spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 18, stiffness: 170 } }), [0, 1], [px(40), 0])}px)`,
                }}
              >
                <div style={{ fontSize: Math.round(px(34) * fontScale), fontWeight: 700, color: item.accentColor }}>
                  ✓ {rightTitle}
                </div>
                {rightItems.map((t, i) => (
                  <div key={i} style={{ fontSize: Math.round(px(28) * fontScale), color: item.textColor, fontWeight: 600, lineHeight: 1.28 }}>
                    ✓ {t}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Mode 4: IMPACTO (default cinematic icon + big headline + animated highlights) */}
        {visualStyle === 'impacto' && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: px(24), maxWidth: isVertical ? '94%' : '82%' }}>
            <div
              style={{
                width: px(isVertical ? 136 : 148),
                height: px(isVertical ? 136 : 148),
                borderRadius: px(34),
                backgroundColor: hexToRgba(item.accentColor, 0.2),
                border: `${Math.max(2, px(3))}px solid ${item.accentColor}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: `0 ${px(20)}px ${px(60)}px ${hexToRgba(item.accentColor, 0.35)}`,
                transform: `scale(${spring({ frame, fps, config: { damping: 13, stiffness: 180 } })})`,
              }}
            >
              <CalloutSvgIcon name={iconName} color={item.accentColor} size={px(72)} />
            </div>
            <div
              style={{
                fontSize: Math.round(px(isVertical ? 66 : 76) * fontScale),
                fontWeight: 800,
                lineHeight: 1.08,
                color: item.textColor,
              }}
            >
              {heading}
            </div>
            {subtitle && (
              <div
                style={{
                  fontSize: Math.round(px(32) * fontScale),
                  color: hexToRgba(item.textColor, 0.82),
                  lineHeight: 1.32,
                }}
              >
                {subtitle}
              </div>
            )}
            {item.props.items && item.props.items.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: px(14), marginTop: px(6) }}>
                {item.props.items.slice(0, 4).map((point, idx) => {
                  const pSpring = spring({
                    frame: Math.max(0, frame - 8 - idx * 5),
                    fps,
                    config: { damping: 16, stiffness: 180 },
                  });
                  return (
                    <div
                      key={idx}
                      style={{
                        padding: `${px(12)}px ${px(22)}px`,
                        borderRadius: px(14),
                        backgroundColor: 'rgba(15, 23, 42, 0.88)',
                        border: `${Math.max(1, px(1.5))}px solid ${hexToRgba(item.accentColor, 0.55)}`,
                        fontSize: Math.round(px(26) * fontScale),
                        fontWeight: 600,
                        color: item.textColor,
                        opacity: pSpring,
                        transform: `translateY(${interpolate(pSpring, [0, 1], [px(20), 0])}px)`,
                      }}
                    >
                      {point}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export const MotionGraphicSwitch: React.FC<TemplateRenderProps> = (props) => {
  switch (props.item.templateType) {
    case 'chapter_title':
      return <ChapterTitleTemplate {...props} />;
    case 'highlighted_subtitle':
      return <HighlightedSubtitleTemplate {...props} />;
    case 'lower_third':
      return <LowerThirdTemplate {...props} />;
    case 'metric_callout':
      return <MetricCalloutTemplate {...props} />;
    case 'list_comparison':
      return <ListComparisonTemplate {...props} />;
    case 'visual_callout':
      return <VisualCalloutTemplate {...props} />;
    case 'fullscreen_title':
      return <FullscreenTitleTemplate {...props} />;
    case 'fullscreen_scene':
      return <FullscreenSceneTemplate {...props} />;
    default:
      return null;
  }
};
