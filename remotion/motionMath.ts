import { Easing, interpolate, spring } from 'remotion';
import type { MotionAnimationStyle, VerticalPosition } from '../shared/types';

export interface DeterministicMotion {
  opacity: number;
  translateY: number;
  translateX: number;
  scale: number;
  enterProgress: number;
  exitProgress: number;
}

/**
 * Pure deterministic frame-based animation curves.
 * Uses only frame/fps math from Remotion (no CSS transitions, no rAF).
 */
export function computeDeterministicMotion(
  frame: number,
  durationInFrames: number,
  fps: number,
  style: MotionAnimationStyle,
  scaleUnit: number
): DeterministicMotion {
  const exitFrames = Math.max(6, Math.min(12, Math.floor(durationInFrames * 0.2)));
  const exitStart = Math.max(1, durationInFrames - exitFrames);

  let enterProgress = 1;
  if (style === 'rebote') {
    enterProgress = spring({
      frame,
      fps,
      config: { damping: 11, stiffness: 190, mass: 0.8 },
    });
  } else if (style === 'dinamico') {
    enterProgress = spring({
      frame,
      fps,
      config: { damping: 16, stiffness: 220, mass: 0.7 },
    });
  } else if (style === 'minimal') {
    enterProgress = interpolate(frame, [0, 10], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.out(Easing.quad),
    });
  } else {
    // suave
    enterProgress = spring({
      frame,
      fps,
      config: { damping: 22, stiffness: 120, mass: 0.9 },
    });
  }

  const exitProgress = interpolate(frame, [exitStart, durationInFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.in(Easing.cubic),
  });

  const opacity = Math.max(0, Math.min(1, enterProgress * (1 - exitProgress)));

  const offsetPx = (style === 'minimal' ? 12 : style === 'dinamico' ? 42 : 28) * scaleUnit;
  const translateY =
    style === 'dinamico'
      ? interpolate(exitProgress, [0, 1], [0, -14 * scaleUnit])
      : interpolate(enterProgress, [0, 1], [offsetPx, 0]) +
        interpolate(exitProgress, [0, 1], [0, -12 * scaleUnit]);

  const translateX =
    style === 'dinamico' ? interpolate(enterProgress, [0, 1], [-offsetPx * 1.4, 0]) : 0;

  const scale =
    style === 'rebote'
      ? interpolate(enterProgress, [0, 1], [0.82, 1]) * interpolate(exitProgress, [0, 1], [1, 0.94])
      : style === 'minimal'
        ? 1
        : interpolate(enterProgress, [0, 1], [0.95, 1]) * interpolate(exitProgress, [0, 1], [1, 0.97]);

  return {
    opacity,
    translateY,
    translateX,
    scale,
    enterProgress,
    exitProgress,
  };
}

export function getVerticalSlotTopPercent(position: VerticalPosition, isVertical: boolean): number {
  if (position === 'superior') return isVertical ? 14 : 13;
  if (position === 'central') return 47;
  return isVertical ? 76 : 80;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#0B0F19').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 11;
  const g = parseInt(full.slice(2, 4), 16) || 15;
  const b = parseInt(full.slice(4, 6), 16) || 25;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export function buildFontFaceCss(fontBaseUrl: string): string {
  const base = fontBaseUrl.replace(/\/$/, '');
  return `
    @font-face {
      font-family: 'Poppins';
      src: url('${base}/Poppins-Regular.ttf') format('truetype');
      font-weight: 400;
      font-style: normal;
    }
    @font-face {
      font-family: 'Poppins';
      src: url('${base}/Poppins-Bold.ttf') format('truetype');
      font-weight: 700;
      font-style: normal;
    }
    @font-face {
      font-family: 'Montserrat';
      src: url('${base}/Montserrat-Regular.ttf') format('truetype');
      font-weight: 100 900;
      font-style: normal;
    }
    @font-face {
      font-family: 'Inter';
      src: url('${base}/Inter-Regular.ttf') format('truetype');
      font-weight: 100 900;
      font-style: normal;
    }
    @font-face {
      font-family: 'Noto Sans';
      src: url('${base}/NotoSans-Regular.ttf') format('truetype');
      font-weight: 400;
      font-style: normal;
    }
    @font-face {
      font-family: 'Noto Sans';
      src: url('${base}/NotoSans-Bold.ttf') format('truetype');
      font-weight: 700;
      font-style: normal;
    }
  `;
}
