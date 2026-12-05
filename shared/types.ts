import { z } from 'zod';

export type ProjectPreset = 'tutorial_educativo' | 'youtube_dinamico' | 'reel_vertical';
export type AspectFormat = 'original' | '16:9' | '9:16' | '1:1';
export type FitMode = 'ajustar_fondo' | 'recortar';
export type Orientation = 'horizontal' | 'vertical' | 'cuadrado';
export type ContentType = 'persona_camara' | 'grabacion_pantalla' | 'video_mixto';
export type SilenceProfile = 'natural' | 'agil' | 'intenso';
export type ZoomMode = 'desactivados' | 'sutiles' | 'dinamicos';
export type SubtitlePreset = 'tutorial_limpio' | 'palabras_destacadas' | 'minimalista' | 'karaoke';
export type FontChoice = 'Poppins' | 'Montserrat' | 'Inter' | 'Noto Sans';
export type VerticalPosition = 'superior' | 'central' | 'inferior';
export type JobType =
  | 'detect_silences'
  | 'transcribe_and_plan'
  | 'render_preview'
  | 'render_export'
  | 'auto_edit';
export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export type JobPhase =
  | 'Subiendo'
  | 'Subiendo video'
  | 'Analizando'
  | 'Transcribiendo'
  | 'Preparando edición'
  | 'Preparando la edición'
  | 'Renderizando'
  | 'Generando MP4'
  | 'Completado'
  | 'Listo'
  | 'Error';

export interface UserInfo {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface ClipMetadata {
  width: number;
  height: number;
  rotation: number;
  displayWidth: number;
  displayHeight: number;
  displayAspectRatio: number;
  aspectLabel: string;
  duration: number;
  fps: number;
  hasAudio: boolean;
  videoCodec: string;
  audioCodec: string | null;
  sampleRate: number | null;
  channels: number | null;
  fileSizeBytes: number;
  orientation: Orientation;
}

export interface ClipRecord {
  id: string;
  projectId: string;
  userId: string;
  orderIndex: number;
  originalName: string;
  storedFilename: string;
  thumbFilename: string | null;
  mimeType: string;
  contentType: ContentType;
  contentTypeManual: boolean;
  metadata: ClipMetadata;
  createdAt: string;
}

export interface SilenceSettings {
  enabled: boolean;
  profile: SilenceProfile;
  minSilenceSec: number;
  padBeforeSec: number;
  padAfterSec: number;
  keepPauseSec: number;
  noiseDb: number;
}

export interface SilenceInterval {
  id: string;
  clipId: string;
  start: number;
  end: number;
  duration: number;
  cutStart: number;
  cutEnd: number;
  action: 'cut' | 'keep';
  needsReview: boolean;
  reason: string;
}

export interface TimelineSegment {
  id: string;
  clipId: string;
  clipOrder: number;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  timelineEnd: number;
  duration: number;
}

export interface SubtitleWord {
  word: string;
  start: number;
  end: number;
}

export interface SubtitleCue {
  id: string;
  clipId: string;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  timelineEnd: number;
  text: string;
  highlightedWords: string[];
  words?: SubtitleWord[];
  alignmentMode: 'phrase' | 'word';
}

export interface SubtitleStyle {
  enabled: boolean;
  preset: SubtitlePreset;
  fontFamily: FontChoice;
  fontSize: number;
  textColor: string;
  highlightColor: string;
  outlineColor: string;
  outlineWidth: number;
  shadowDepth: number;
  backgroundEnabled: boolean;
  backgroundColor: string;
  backgroundOpacity: number;
  maxLines: 1 | 2;
  position: VerticalPosition;
  offsetYPercent: number;
  safeMarginPercent: number;
  suggestedPosition: VerticalPosition;
  suggestedReason: string;
}

export interface TitleOverlay {
  id: string;
  clipId: string;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  timelineEnd: number;
  text: string;
  subtitleText?: string;
  position: VerticalPosition;
  fontFamily: FontChoice;
  color: string;
  accentColor: string;
  animation: 'fade' | 'slide';
  reason: string;
  confidence: number;
  enabled: boolean;
}

export interface ZoomSettings {
  enabled: boolean;
  mode: ZoomMode;
  intensity: number; // 1.05 to 1.25
  maxPerMinute: number;
}

export interface ZoomEvent {
  id: string;
  clipId: string;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  timelineEnd: number;
  scale: number;
  anchorX: number; // 0 to 1
  anchorY: number; // 0 to 1
  reason: string;
  confidence: number;
  enabled: boolean;
}

export interface BrollSettings {
  enabled: boolean;
  frequency: 'baja' | 'media' | 'alta';
  defaultDurationSec: number;
  allowAiGeneration: boolean;
}

export interface BrollAsset {
  id: string;
  userId: string;
  originalName: string;
  storedFilename: string;
  thumbFilename: string | null;
  mediaType: 'image' | 'video';
  mimeType: string;
  title: string;
  tags: string[];
  description: string;
  duration: number | null;
  width: number;
  height: number;
  source: 'local' | 'pexels' | 'openverse' | 'wikimedia';
  licenseInfo: string | null;
  attribution: string | null;
  sourceUrl: string | null;
  createdAt: string;
}

export interface BrollPlacement {
  id: string;
  clipId: string;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  timelineEnd: number;
  assetId: string | null;
  assetTitle: string | null;
  suggestedQuery: string;
  fitMode: 'cover' | 'contain';
  muteBrollAudio: boolean;
  reason: string;
  confidence: number;
  status: 'matched' | 'marker_missing';
  enabled: boolean;
}

export type MotionTemplateType =
  | 'chapter_title'
  | 'highlighted_subtitle'
  | 'lower_third'
  | 'metric_callout'
  | 'list_comparison'
  | 'visual_callout'
  | 'fullscreen_title'
  | 'fullscreen_scene';

export type FullscreenSceneVisualStyle = 'impacto' | 'proceso' | 'dato_gigante' | 'comparativa_full';
export type MotionAnimationStyle = 'suave' | 'dinamico' | 'rebote' | 'minimal';
export type CalloutArrowDirection = 'arriba' | 'abajo' | 'izquierda' | 'derecha' | 'diagonal';
export type CalloutIconName = 'alerta' | 'check' | 'estrella' | 'objetivo' | 'dinero' | 'reloj';

export interface MotionGraphicPropsPayload {
  // 1. chapter_title
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  // 2. highlighted_subtitle (standalone callout subtitle card)
  text?: string;
  highlightedWords?: string[];
  // 3. lower_third
  name?: string;
  role?: string;
  tag?: string;
  // 4. metric_callout
  value?: string;
  numericTarget?: number;
  prefix?: string;
  suffix?: string;
  label?: string;
  context?: string;
  // 5. list_comparison
  comparisonMode?: 'lista' | 'comparativa';
  heading?: string;
  items?: string[];
  leftTitle?: string;
  rightTitle?: string;
  leftItems?: string[];
  rightItems?: string[];
  // 6. visual_callout
  detail?: string;
  arrowDirection?: CalloutArrowDirection;
  icon?: CalloutIconName;
  // 7 & 8. fullscreen_title / fullscreen_scene
  visualStyle?: FullscreenSceneVisualStyle;
  badgeText?: string;
}

export interface MotionGraphicItem {
  id: string;
  templateType: MotionTemplateType;
  clipId: string;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  timelineEnd: number;
  enabled: boolean;
  fontFamily: FontChoice;
  fontSize: number; // px reference at 1080p
  textColor: string;
  accentColor: string;
  backgroundColor: string;
  position: VerticalPosition;
  anchorX: number; // 0.1 to 0.9 (especially for visual_callout)
  anchorY: number; // 0.1 to 0.9
  animationStyle: MotionAnimationStyle;
  useLottieAccent: boolean;
  props: MotionGraphicPropsPayload;
  reason: string;
  confidence: number;
}

export interface MotionGraphicsSettings {
  enabled: boolean;
  useRemotionSubtitles: boolean;
  defaultAnimationStyle: MotionAnimationStyle;
  defaultAccentColor: string;
}

export interface EditorialDecision {
  id: string;
  type:
    | 'silence_cut'
    | 'silence_review'
    | 'intentional_pause'
    | 'zoom'
    | 'title'
    | 'broll'
    | 'broll_marker'
    | 'safe_zone'
    | 'chapter'
    | 'motion_graphic';
  clipId: string;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number | null;
  timelineEnd: number | null;
  params: Record<string, unknown>;
  reason: string;
  confidence: number;
}

export type AiProviderId = 'gemini' | 'deepseek' | 'openai' | 'anthropic';

export interface AiAnalysisConfig {
  provider: AiProviderId;
  model: string;
}

export interface AiProviderModelOption {
  id: string;
  label: string;
  supportsVision: boolean;
  note?: string;
}

export interface AiProviderCapability {
  id: AiProviderId;
  label: string;
  envVarName: string;
  configured: boolean;
  defaultModel: string;
  models: AiProviderModelOption[];
  supportsVision: boolean;
}

export const AI_PROVIDER_CATALOG: Record<
  AiProviderId,
  {
    label: string;
    envVarName: string;
    defaultModel: string;
    supportsVision: boolean;
    models: AiProviderModelOption[];
  }
> = {
  gemini: {
    label: 'Google Gemini',
    envVarName: 'GEMINI_API_KEY',
    defaultModel: 'gemini-4-neon',
    supportsVision: true,
    models: [
      { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Plan de pago · Multimodal)', supportsVision: true },
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Rápido · Multimodal)', supportsVision: true },
      { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Razonamiento profundo)', supportsVision: true },
    ],
  },
  deepseek: {
    label: 'DeepSeek',
    envVarName: 'DEEPSEEK_API_KEY',
    defaultModel: 'deepseek-chat',
    supportsVision: false,
    models: [
      { id: 'deepseek-chat', label: 'DeepSeek Chat (V3 · Rápido y económico)', supportsVision: false },
      { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner (R1 · Razonamiento)', supportsVision: false },
      { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro', supportsVision: false },
      { id: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash', supportsVision: false },
    ],
  },
  openai: {
    label: 'OpenAI / Codex',
    envVarName: 'OPENAI_API_KEY',
    defaultModel: 'codex-mini-latest',
    supportsVision: true,
    models: [
      { id: 'codex-mini-latest', label: 'Codex Mini Latest (Responses API)', supportsVision: false },
      { id: 'gpt-5-codex', label: 'GPT-5 Codex (Responses API)', supportsVision: false },
      { id: 'gpt-4.1', label: 'GPT-4.1 (Multimodal · Fotogramas)', supportsVision: true },
      { id: 'gpt-4o', label: 'GPT-4o (Multimodal · Fotogramas)', supportsVision: true },
      { id: 'o4-mini', label: 'o4-mini (Razonamiento rápido)', supportsVision: true },
    ],
  },
  anthropic: {
    label: 'Anthropic Claude',
    envVarName: 'ANTHROPIC_API_KEY',
    defaultModel: 'claude-sonnet-4-5',
    supportsVision: true,
    models: [
      { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5 (Equilibrado · Visión)', supportsVision: true },
      { id: 'claude-opus-4-1', label: 'Claude Opus 4.1 (Máxima precisión · Visión)', supportsVision: true },
      { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5 (Rápido · Visión)', supportsVision: true },
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', supportsVision: true },
    ],
  },
};

export const AiAnalysisConfigSchema = z.object({
  provider: z.enum(['gemini', 'deepseek', 'openai', 'anthropic']),
  model: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._:-]{2,80}$/, 'Identificador de modelo no válido.'),
});

export interface EditSettings {
  preset: ProjectPreset;
  aspectFormat: AspectFormat;
  fitMode: FitMode;
  silences: SilenceSettings;
  zooms: ZoomSettings;
  subtitles: SubtitleStyle;
  titlesEnabled: boolean;
  broll: BrollSettings;
  motionGraphics: MotionGraphicsSettings;
  aiAnalysis: AiAnalysisConfig;
}

export interface EditPlan {
  version: number;
  updatedAt: string;
  totalOriginalDuration: number;
  totalEditedDuration: number;
  hasWordLevelAlignment: boolean;
  timelineSegments: TimelineSegment[];
  silences: SilenceInterval[];
  subtitles: SubtitleCue[];
  titles: TitleOverlay[];
  zooms: ZoomEvent[];
  brollPlacements: BrollPlacement[];
  motionGraphics: MotionGraphicItem[];
  decisions: EditorialDecision[];
  rawTranscriptByClip: Record<string, string>;
  analysisModel: string | null;
  transcribeModel: string | null;
}

export interface ExportVerification {
  exists: boolean;
  sizeBytes: number;
  playable: boolean;
  hasVideo: boolean;
  hasAudio: boolean;
  expectedAudio: boolean;
  expectedDurationSec: number;
  actualDurationSec: number;
  durationDeltaSec: number;
  width: number;
  height: number;
  videoCodec: string;
  audioCodec: string | null;
  includesSubtitles: boolean;
  includesTitles: boolean;
  includesZooms: boolean;
  includesBroll: boolean;
  includesMotionGraphics?: boolean;
  renderedWithRemotion?: boolean;
  passed: boolean;
  issues: string[];
}

export interface ExportRecord {
  id: string;
  projectId: string;
  userId: string;
  jobId: string;
  kind: 'preview' | 'export';
  storedFilename: string;
  srtFilename: string | null;
  verification: ExportVerification;
  createdAt: string;
}

export interface JobRecord {
  id: string;
  projectId: string;
  userId: string;
  type: JobType;
  status: JobStatus;
  phase: JobPhase;
  progress: number | null;
  attempts: number;
  maxAttempts: number;
  idempotencyKey: string | null;
  error: string | null;
  resultJson: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface UsageSummary {
  totalPromptTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  totalFfmpegSeconds: number;
  aiCallsCount: number;
  renderCallsCount: number;
  pricingNote: string;
}

export interface ProjectRecord {
  id: string;
  userId: string;
  name: string;
  settings: EditSettings;
  plan: EditPlan;
  previewExportId: string | null;
  latestExportId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectListItem extends ProjectRecord {
  clipCount: number;
  totalDurationSec: number;
  latestJob: {
    id: string;
    type: JobType;
    status: JobStatus;
    phase: JobPhase;
    progress: number | null;
    error: string | null;
    updatedAt: string;
  } | null;
  latestExport: {
    id: string;
    createdAt: string;
    actualDurationSec: number;
    width: number;
    height: number;
    sizeBytes: number;
  } | null;
}

export interface ProjectDetailResponse {
  project: ProjectRecord;
  clips: ClipRecord[];
  jobs: JobRecord[];
  exports: ExportRecord[];
  usage: UsageSummary;
  hasMixedFormats: boolean;
}

export interface SystemCapabilities {
  ffmpegAvailable: boolean;
  ffmpegVersion: string | null;
  ffprobeAvailable: boolean;
  remotionAvailable: boolean;
  remotionBrowserPath: string | null;
  remotionStatusMessage: string;
  remotionLicenseSummary: string;
  geminiConfigured: boolean;
  geminiModel: string;
  geminiTranscribeModel: string;
  aiProviders: AiProviderCapability[];
  pexelsConfigured: boolean;
  fontsAvailable: FontChoice[];
  limits: {
    maxVideoSizeMb: number;
    maxBrollSizeMb: number;
    maxProjectDurationMin: number;
    maxClipsPerProject: number;
    workerConcurrency: number;
    maxExportHeight: number;
  };
}

// ---------- Zod Schemas for Validation ----------

export const SilenceProfilePresets: Record<SilenceProfile, Omit<SilenceSettings, 'enabled' | 'profile'>> = {
  natural: {
    minSilenceSec: 0.85,
    padBeforeSec: 0.15,
    padAfterSec: 0.20,
    keepPauseSec: 0.24,
    noiseDb: -32,
  },
  agil: {
    minSilenceSec: 0.50,
    padBeforeSec: 0.12,
    padAfterSec: 0.15,
    keepPauseSec: 0.12,
    noiseDb: -30,
  },
  intenso: {
    minSilenceSec: 0.32,
    padBeforeSec: 0.08,
    padAfterSec: 0.10,
    keepPauseSec: 0.05,
    noiseDb: -28,
  },
};

export function createDefaultSettings(preset: ProjectPreset = 'tutorial_educativo'): EditSettings {
  const isReel = preset === 'reel_vertical';
  const isDynamic = preset === 'youtube_dinamico';

  const silenceProfile: SilenceProfile = isReel ? 'intenso' : isDynamic ? 'agil' : 'natural';
  const silenceDefaults = SilenceProfilePresets[silenceProfile];

  return {
    preset,
    aspectFormat: 'original',
    fitMode: 'ajustar_fondo',
    silences: {
      enabled: true,
      profile: silenceProfile,
      ...silenceDefaults,
    },
    zooms: {
      enabled: true,
      mode: isDynamic || isReel ? 'dinamicos' : 'sutiles',
      intensity: isDynamic || isReel ? 1.12 : 1.08,
      maxPerMinute: isDynamic || isReel ? 4 : 2,
    },
    subtitles: {
      enabled: true,
      preset: isReel ? 'palabras_destacadas' : isDynamic ? 'palabras_destacadas' : 'tutorial_limpio',
      fontFamily: isReel ? 'Montserrat' : 'Poppins',
      fontSize: isReel ? 48 : 42,
      textColor: '#FFFFFF',
      highlightColor: '#60A5FA',
      outlineColor: '#0B0F19',
      outlineWidth: 3,
      shadowDepth: 2,
      backgroundEnabled: !isReel,
      backgroundColor: '#0B0F19',
      backgroundOpacity: 0.65,
      maxLines: 2,
      position: 'inferior',
      offsetYPercent: isReel ? 76 : 85,
      safeMarginPercent: 8,
      suggestedPosition: 'inferior',
      suggestedReason: 'Zona inferior despejada por defecto con margen de seguridad.',
    },
    titlesEnabled: true,
    broll: {
      enabled: true,
      frequency: isDynamic ? 'media' : 'baja',
      defaultDurationSec: 3.5,
      allowAiGeneration: false,
    },
    motionGraphics: {
      enabled: true,
      useRemotionSubtitles: true,
      defaultAnimationStyle: isDynamic || isReel ? 'dinamico' : 'suave',
      defaultAccentColor: isReel ? '#8B5CF6' : '#3B82F6',
    },
    aiAnalysis: {
      provider: 'gemini',
      model: 'gemini-4-neon',
    },
  };
}

export function createEmptyPlan(): EditPlan {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    totalOriginalDuration: 0,
    totalEditedDuration: 0,
    hasWordLevelAlignment: false,
    timelineSegments: [],
    silences: [],
    subtitles: [],
    titles: [],
    zooms: [],
    brollPlacements: [],
    motionGraphics: [],
    decisions: [],
    rawTranscriptByClip: {},
    analysisModel: null,
    transcribeModel: null,
  };
}

export const GeminiMotionGraphicSelectionSchema = z.object({
  templateType: z.enum([
    'chapter_title',
    'highlighted_subtitle',
    'lower_third',
    'metric_callout',
    'list_comparison',
    'visual_callout',
    'fullscreen_title',
    'fullscreen_scene',
  ]),
  clipId: z.string().min(1),
  sourceStart: z.number().min(0),
  sourceEnd: z.number().min(0),
  position: z.enum(['superior', 'central', 'inferior']).default('superior'),
  anchorX: z.number().min(0.1).max(0.9).optional(),
  anchorY: z.number().min(0.1).max(0.9).optional(),
  animationStyle: z.enum(['suave', 'dinamico', 'rebote', 'minimal']).default('suave'),
  useLottieAccent: z.boolean().default(false),
  reason: z.string().min(1).max(300),
  confidence: z.number().min(0).max(1),
  // Safe parameterized fields only (NO arbitrary code)
  eyebrow: z.string().max(50).optional(),
  title: z.string().max(90).optional(),
  subtitle: z.string().max(140).optional(),
  text: z.string().max(160).optional(),
  highlightedWords: z.array(z.string().max(30)).max(5).optional(),
  name: z.string().max(70).optional(),
  role: z.string().max(110).optional(),
  tag: z.string().max(40).optional(),
  value: z.string().max(30).optional(),
  numericTarget: z.number().optional(),
  prefix: z.string().max(12).optional(),
  suffix: z.string().max(16).optional(),
  label: z.string().max(80).optional(),
  context: z.string().max(120).optional(),
  comparisonMode: z.enum(['lista', 'comparativa']).optional(),
  heading: z.string().max(80).optional(),
  items: z.array(z.string().max(80)).max(5).optional(),
  leftTitle: z.string().max(40).optional(),
  rightTitle: z.string().max(40).optional(),
  leftItems: z.array(z.string().max(70)).max(4).optional(),
  rightItems: z.array(z.string().max(70)).max(4).optional(),
  detail: z.string().max(120).optional(),
  arrowDirection: z.enum(['arriba', 'abajo', 'izquierda', 'derecha', 'diagonal']).optional(),
  icon: z.enum(['alerta', 'check', 'estrella', 'objetivo', 'dinero', 'reloj']).optional(),
  visualStyle: z.enum(['impacto', 'proceso', 'dato_gigante', 'comparativa_full']).optional(),
  badgeText: z.string().max(40).optional(),
});

export const GeminiEditorialActionSchema = z.object({
  type: z.enum(['zoom', 'title', 'broll', 'chapter', 'safe_zone', 'intentional_pause']),
  clipId: z.string().min(1),
  sourceStart: z.number().min(0),
  sourceEnd: z.number().min(0),
  reason: z.string().min(1).max(300),
  confidence: z.number().min(0).max(1),
  scale: z.number().min(1.03).max(1.3).optional(),
  anchorX: z.number().min(0.15).max(0.85).optional(),
  anchorY: z.number().min(0.15).max(0.85).optional(),
  titleText: z.string().max(80).optional(),
  subtitleText: z.string().max(120).optional(),
  position: z.enum(['superior', 'central', 'inferior']).optional(),
  brollAssetId: z.string().nullable().optional(),
  suggestedQuery: z.string().max(120).optional(),
});

export const GeminiEditorialPlanSchema = z.object({
  clipContentTypes: z
    .array(
      z.object({
        clipId: z.string(),
        contentType: z.enum(['persona_camara', 'grabacion_pantalla', 'video_mixto']),
        reason: z.string(),
      })
    )
    .default([]),
  suggestedSubtitlePosition: z.enum(['superior', 'central', 'inferior']).default('inferior'),
  suggestedSubtitleReason: z.string().default('Zona despejada recomendada.'),
  importantWords: z.array(z.string()).default([]),
  actions: z.array(GeminiEditorialActionSchema).default([]),
  motionGraphics: z.array(GeminiMotionGraphicSelectionSchema).default([]),
});

export type GeminiEditorialPlanOutput = z.infer<typeof GeminiEditorialPlanSchema>;
