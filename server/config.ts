import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  AI_PROVIDER_CATALOG,
  type AiProviderCapability,
  type AiProviderId,
  type FontChoice,
  type SystemCapabilities,
} from '../shared/types.ts';

export const APP_ROOT = process.cwd();
export const DATA_DIR = path.resolve(APP_ROOT, 'data');
export const DB_PATH = path.resolve(DATA_DIR, 'andres_editor.db');
export const STORAGE_ROOT = path.resolve(DATA_DIR, 'storage');
export const FONTS_DIR = path.resolve(APP_ROOT, 'assets', 'fonts');

export const LIMITS = {
  maxVideoSizeMb: Math.max(10, Number(process.env.MAX_VIDEO_SIZE_MB || 250)),
  maxBrollSizeMb: Math.max(5, Number(process.env.MAX_BROLL_SIZE_MB || 100)),
  maxProjectDurationMin: Math.max(1, Number(process.env.MAX_PROJECT_DURATION_MIN || 20)),
  maxClipsPerProject: Math.max(1, Number(process.env.MAX_CLIPS_PER_PROJECT || 12)),
  workerConcurrency: Math.max(1, Number(process.env.WORKER_CONCURRENCY || 1)),
  maxExportHeight: 1080,
  previewHeight: 480,
};

export const FONT_FILE_MAP: Record<FontChoice, { regular: string; bold: string; familyName: string }> = {
  Poppins: {
    regular: 'Poppins-Regular.ttf',
    bold: 'Poppins-Bold.ttf',
    familyName: 'Poppins',
  },
  Montserrat: {
    regular: 'Montserrat-Regular.ttf',
    bold: 'Montserrat-Regular.ttf',
    familyName: 'Montserrat',
  },
  Inter: {
    regular: 'Inter-Regular.ttf',
    bold: 'Inter-Regular.ttf',
    familyName: 'Inter',
  },
  'Noto Sans': {
    regular: 'NotoSans-Regular.ttf',
    bold: 'NotoSans-Bold.ttf',
    familyName: 'Noto Sans',
  },
};

export function getGeminiModel(): string {
  const configured = (process.env.GEMINI_MODEL || '').trim();
  return configured || 'gemini-4-neon';
}

export function getGeminiTranscribeModel(): string {
  const configured = (process.env.GEMINI_TRANSCRIBE_MODEL || '').trim();
  return configured || 'gemini-3.5-transcribe';
}

export function isGeminiConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export function getProviderApiKey(provider: AiProviderId): string | null {
  const envName = AI_PROVIDER_CATALOG[provider].envVarName;
  const val = (process.env[envName] || '').trim();
  if (!val || val === 'MY_GEMINI_API_KEY') return null;
  return val;
}

export function isProviderConfigured(provider: AiProviderId): boolean {
  return Boolean(getProviderApiKey(provider));
}

export function getAiProvidersCapabilities(): AiProviderCapability[] {
  const order: AiProviderId[] = ['gemini', 'deepseek', 'openai', 'anthropic'];
  return order.map((id) => {
    const meta = AI_PROVIDER_CATALOG[id];
    return {
      id,
      label: meta.label,
      envVarName: meta.envVarName,
      configured: isProviderConfigured(id),
      defaultModel: id === 'gemini' ? getGeminiModel() : meta.defaultModel,
      models: meta.models,
      supportsVision: meta.supportsVision,
    };
  });
}

export function isPexelsConfigured(): boolean {
  const key = (process.env.PEXELS_API_KEY || '').trim();
  return Boolean(key);
}

export const REMOTION_LICENSE_SUMMARY =
  'Licencia Remotion: gratuita para uso individual, sin fines de lucro o empresas con hasta 3 personas (incluye uso comercial). Organizaciones con 4 o más personas requieren Company License (desde $25/usuario/mes para creadores o $0.01/render con mínimo $100/mes para SaaS automatizado).';

export function findRemotionBrowserExecutable(): string | null {
  const envPath = (process.env.REMOTION_BROWSER_EXECUTABLE || '').trim();
  if (envPath && fs.existsSync(envPath)) return envPath;

  // Check Remotion's downloaded chrome-headless-shell under node_modules/.remotion
  const remotionDir = path.resolve(APP_ROOT, 'node_modules', '.remotion', 'chrome-headless-shell');
  if (fs.existsSync(remotionDir)) {
    const stack = [remotionDir];
    while (stack.length > 0) {
      const current = stack.pop()!;
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.name === 'chrome-headless-shell' || entry.name === 'chrome') {
          return full;
        }
      }
    }
  }

  for (const sysPath of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) {
    if (fs.existsSync(sysPath)) return sysPath;
  }

  return null;
}

let cachedCapabilities: SystemCapabilities | null = null;

export function detectSystemCapabilities(forceRefresh = false): SystemCapabilities {
  const browserPath = findRemotionBrowserExecutable();
  const remotionAvailable = Boolean(browserPath);
  const remotionStatusMessage = remotionAvailable
    ? 'Chrome Headless Shell disponible para renderizado determinista de Motion Graphics con Remotion.'
    : 'Falta Chrome Headless Shell / Chromium en el worker. Ejecuta "npx remotion browser ensure" o despliega worker/Dockerfile para exportar Motion Graphics en MP4.';

  if (cachedCapabilities && !forceRefresh) {
    return {
      ...cachedCapabilities,
      remotionAvailable,
      remotionBrowserPath: browserPath,
      remotionStatusMessage,
      remotionLicenseSummary: REMOTION_LICENSE_SUMMARY,
      geminiConfigured: isGeminiConfigured(),
      geminiModel: getGeminiModel(),
      geminiTranscribeModel: getGeminiTranscribeModel(),
      aiProviders: getAiProvidersCapabilities(),
      pexelsConfigured: isPexelsConfigured(),
    };
  }

  let ffmpegAvailable = false;
  let ffmpegVersion: string | null = null;
  let ffprobeAvailable = false;

  try {
    const out = execFileSync('ffmpeg', ['-version'], { encoding: 'utf8', timeout: 3000 });
    ffmpegAvailable = true;
    ffmpegVersion = out.split('\n')[0]?.trim() || 'ffmpeg';
  } catch {
    ffmpegAvailable = false;
  }

  try {
    execFileSync('ffprobe', ['-version'], { encoding: 'utf8', timeout: 3000 });
    ffprobeAvailable = true;
  } catch {
    ffprobeAvailable = false;
  }

  const fontsAvailable: FontChoice[] = (Object.keys(FONT_FILE_MAP) as FontChoice[]).filter((font) => {
    const entry = FONT_FILE_MAP[font];
    return fs.existsSync(path.join(FONTS_DIR, entry.regular));
  });

  cachedCapabilities = {
    ffmpegAvailable,
    ffmpegVersion,
    ffprobeAvailable,
    remotionAvailable,
    remotionBrowserPath: browserPath,
    remotionStatusMessage,
    remotionLicenseSummary: REMOTION_LICENSE_SUMMARY,
    geminiConfigured: isGeminiConfigured(),
    geminiModel: getGeminiModel(),
    geminiTranscribeModel: getGeminiTranscribeModel(),
    aiProviders: getAiProvidersCapabilities(),
    pexelsConfigured: isPexelsConfigured(),
    fontsAvailable: fontsAvailable.length > 0 ? fontsAvailable : ['Noto Sans'],
    limits: {
      maxVideoSizeMb: LIMITS.maxVideoSizeMb,
      maxBrollSizeMb: LIMITS.maxBrollSizeMb,
      maxProjectDurationMin: LIMITS.maxProjectDurationMin,
      maxClipsPerProject: LIMITS.maxClipsPerProject,
      workerConcurrency: LIMITS.workerConcurrency,
      maxExportHeight: LIMITS.maxExportHeight,
    },
  };

  return cachedCapabilities;
}
