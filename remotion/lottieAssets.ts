import type { LottieAnimationData } from '@remotion/lottie';

/**
 * Self-contained Bodymovin/Lottie v5.7.4 vector ring-pulse + accent burst animation.
 * Rendered deterministically frame-by-frame via @remotion/lottie (<Lottie />),
 * with zero external network dependencies for both browser Preview and headless MP4 Export.
 */
export const LOTTIE_PULSE_BADGE: LottieAnimationData = {
  v: '5.7.4',
  fr: 30,
  ip: 0,
  op: 60,
  w: 100,
  h: 100,
  nm: 'AndresAccentPulse',
  ddd: 0,
  assets: [],
  layers: [
    {
      ddd: 0,
      ind: 1,
      ty: 4,
      nm: 'OuterRing',
      sr: 1,
      ks: {
        o: {
          a: 1,
          k: [
            { t: 0, s: [0], e: [85] },
            { t: 10, s: [85], e: [0] },
            { t: 45, s: [0], e: [0] },
            { t: 60, s: [0] },
          ],
        },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [50, 50, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [45, 45, 100], e: [125, 125, 100] },
            { t: 45, s: [125, 125, 100] },
          ],
        },
      },
      ao: 0,
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', d: 1, s: { a: 0, k: [64, 64] }, p: { a: 0, k: [0, 0] }, nm: 'Ellipse' },
            {
              ty: 'st',
              c: { a: 0, k: [0.376, 0.647, 0.98, 1] },
              o: { a: 0, k: 100 },
              w: { a: 0, k: 5 },
              lc: 2,
              lj: 2,
              nm: 'Stroke',
            },
            {
              ty: 'tr',
              p: { a: 0, k: [0, 0] },
              a: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
          nm: 'RingGroup',
        },
      ],
      ip: 0,
      op: 60,
      st: 0,
    },
    {
      ddd: 0,
      ind: 2,
      ty: 4,
      nm: 'InnerCore',
      sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: {
          a: 1,
          k: [
            { t: 0, s: [0], e: [180] },
            { t: 60, s: [180] },
          ],
        },
        p: { a: 0, k: [50, 50, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [85, 85, 100], e: [105, 105, 100] },
            { t: 30, s: [105, 105, 100], e: [85, 85, 100] },
            { t: 60, s: [85, 85, 100] },
          ],
        },
      },
      ao: 0,
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'sr',
              sy: 1,
              d: 1,
              pt: { a: 0, k: 4 },
              p: { a: 0, k: [0, 0] },
              r: { a: 0, k: 0 },
              ir: { a: 0, k: 9 },
              is: { a: 0, k: 0 },
              or: { a: 0, k: 22 },
              os: { a: 0, k: 0 },
              nm: 'Star',
            },
            {
              ty: 'fl',
              c: { a: 0, k: [0.545, 0.361, 0.965, 1] },
              o: { a: 0, k: 100 },
              r: 1,
              nm: 'Fill',
            },
            {
              ty: 'tr',
              p: { a: 0, k: [0, 0] },
              a: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
          nm: 'StarGroup',
        },
      ],
      ip: 0,
      op: 60,
      st: 0,
    },
  ],
};
