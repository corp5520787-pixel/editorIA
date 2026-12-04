import fs from 'node:fs';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { ensureBrowser, makeCancelSignal, renderMedia, selectComposition } from '@remotion/renderer';
import { APP_ROOT, FONTS_DIR, findRemotionBrowserExecutable } from '../config.ts';
import type { MotionGraphicItem, SubtitleCue, SubtitleStyle } from '../../shared/types.ts';

let cachedServeUrlPromise: Promise<string> | null = null;
const activeCancelHandles = new Map<string, () => void>();

export function cancelActiveRemotionRender(jobId: string): boolean {
  const cancel = activeCancelHandles.get(jobId);
  if (!cancel) return false;
  try {
    cancel();
    return true;
  } catch {
    return false;
  }
}

async function getOrCreateRemotionBundle(): Promise<string> {
  if (!cachedServeUrlPromise) {
    const entryPoint = path.resolve(APP_ROOT, 'remotion', 'index.ts');
    cachedServeUrlPromise = bundle({
      entryPoint,
      publicDir: FONTS_DIR,
      onProgress: () => {},
    }).catch((err) => {
      cachedServeUrlPromise = null;
      throw err;
    });
  }
  return cachedServeUrlPromise;
}

export interface RenderRemotionOverlayParams {
  jobId: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  motionGraphics: MotionGraphicItem[];
  motionGraphicsEnabled: boolean;
  subtitles: SubtitleCue[];
  subtitleStyle: SubtitleStyle;
  useRemotionSubtitles: boolean;
  outputWebmPath: string;
  onProgress?: (percent: number) => void;
}

export async function renderRemotionOverlay(params: RenderRemotionOverlayParams): Promise<{
  outputWebmPath: string;
  renderSeconds: number;
}> {
  let browserExecutable = findRemotionBrowserExecutable();
  if (!browserExecutable) {
    try {
      const ensured = await ensureBrowser();
      browserExecutable =
        ensured && 'path' in ensured && typeof ensured.path === 'string'
          ? ensured.path
          : findRemotionBrowserExecutable();
    } catch {
      browserExecutable = null;
    }
  }
  if (!browserExecutable) {
    throw new Error(
      'Falta infraestructura de renderizado Remotion (Chrome Headless Shell / Chromium no detectado en el worker). Despliega el worker con worker/Dockerfile antes de exportar Motion Graphics.'
    );
  }

  const startedAt = Date.now();
  const serveUrl = await getOrCreateRemotionBundle();
  const durationInFrames = Math.max(1, Math.round(params.durationSec * params.fps));

  const inputProps: Record<string, unknown> = {
    width: params.width,
    height: params.height,
    fps: params.fps,
    durationInFrames,
    motionGraphics: params.motionGraphics,
    motionGraphicsEnabled: params.motionGraphicsEnabled,
    subtitles: params.subtitles,
    subtitleStyle: params.subtitleStyle,
    useRemotionSubtitles: params.useRemotionSubtitles,
    // Remotion's internal bundle server mounts publicDir (assets/fonts) at '/public'
    fontBaseUrl: '/public',
    timeDomain: 'timeline',
  };

  const composition = await selectComposition({
    serveUrl,
    id: 'AndresMotionOverlay',
    inputProps,
    browserExecutable,
    chromiumOptions: {
      disableWebSecurity: false,
      headless: true,
    },
  });

  const { cancelSignal, cancel } = makeCancelSignal();
  activeCancelHandles.set(params.jobId, cancel);

  try {
    await renderMedia({
      composition,
      serveUrl,
      codec: 'vp9',
      imageFormat: 'png',
      pixelFormat: 'yuva420p',
      outputLocation: params.outputWebmPath,
      inputProps,
      browserExecutable,
      concurrency: 1,
      cancelSignal,
      chromiumOptions: {
        headless: true,
      },
      onProgress: ({ progress }) => {
        if (params.onProgress) {
          params.onProgress(Math.max(1, Math.min(99, Math.round(progress * 100))));
        }
      },
    });
  } finally {
    activeCancelHandles.delete(params.jobId);
  }

  if (!fs.existsSync(params.outputWebmPath) || fs.statSync(params.outputWebmPath).size < 256) {
    throw new Error('Remotion no generó el archivo transparente de Motion Graphics.');
  }

  const renderSeconds = Math.round(((Date.now() - startedAt) / 1000) * 100) / 100;
  return { outputWebmPath: params.outputWebmPath, renderSeconds };
}
