import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { findRemotionBrowserExecutable, FONTS_DIR, LIMITS } from '../config.ts';
import type {
  AspectFormat,
  BrollAsset,
  ClipMetadata,
  ClipRecord,
  EditPlan,
  EditSettings,
  ExportVerification,
  Orientation,
} from '../../shared/types.ts';
import { generateSrtContent, generateUnifiedAssContent, type RawSilenceDetection } from './timelineMapper.ts';
import { renderRemotionOverlay } from './remotionRenderer.ts';

const execFileAsync = promisify(execFile);

const activeProcesses = new Map<string, ChildProcess>();

export function cancelActiveFfmpegProcess(jobId: string): boolean {
  const proc = activeProcesses.get(jobId);
  if (!proc) return false;
  try {
    proc.kill('SIGTERM');
    setTimeout(() => {
      try {
        if (!proc.killed) proc.kill('SIGKILL');
      } catch {
        // ignore
      }
    }, 1500);
    return true;
  } catch {
    return false;
  }
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  sample_rate?: string;
  channels?: number;
  tags?: Record<string, string>;
  side_data_list?: Array<{ rotation?: number; side_data_type?: string }>;
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: {
    duration?: string;
    size?: string;
  };
}

function parseFrameRate(rate?: string): number {
  if (!rate || rate === '0/0') return 30;
  const parts = rate.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && num > 0) return Math.round((num / den) * 100) / 100;
  }
  const parsed = Number(rate);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 30;
}

function extractRotation(stream: FfprobeStream): number {
  if (stream.tags?.rotate !== undefined) {
    const r = Number(stream.tags.rotate);
    if (Number.isFinite(r) && r !== 0) return ((Math.round(r) % 360) + 360) % 360;
  }
  if (Array.isArray(stream.side_data_list)) {
    for (const sd of stream.side_data_list) {
      if (sd.rotation !== undefined && sd.rotation !== null) {
        const r = Number(sd.rotation);
        if (Number.isFinite(r) && r !== 0) {
          return ((Math.round(r) % 360) + 360) % 360;
        }
      }
    }
  }
  return 0;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function formatAspectLabel(w: number, h: number): string {
  const ratio = w / Math.max(1, h);
  if (Math.abs(ratio - 16 / 9) < 0.03) return '16:9';
  if (Math.abs(ratio - 9 / 16) < 0.03) return '9:16';
  if (Math.abs(ratio - 1) < 0.03) return '1:1';
  if (Math.abs(ratio - 4 / 3) < 0.03) return '4:3';
  if (Math.abs(ratio - 3 / 4) < 0.03) return '3:4';
  if (Math.abs(ratio - 4 / 5) < 0.03) return '4:5';
  const g = gcd(w, h);
  const rw = Math.round(w / g);
  const rh = Math.round(h / g);
  if (rw <= 25 && rh <= 25) return `${rw}:${rh}`;
  return `${ratio.toFixed(2)}:1`;
}

export function classifyOrientation(displayWidth: number, displayHeight: number): Orientation {
  const ratio = displayWidth / Math.max(1, displayHeight);
  if (ratio > 1.08) return 'horizontal';
  if (ratio < 0.92) return 'vertical';
  return 'cuadrado';
}

export async function probeMedia(filePath: string): Promise<ClipMetadata> {
  const { stdout } = await execFileAsync(
    'ffprobe',
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { timeout: 15000, maxBuffer: 8 * 1024 * 1024 }
  );

  const data = JSON.parse(stdout) as FfprobeOutput;
  const streams = data.streams || [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  if (!videoStream || !videoStream.width || !videoStream.height) {
    throw new Error('El archivo no contiene una pista de video válida.');
  }

  const width = videoStream.width;
  const height = videoStream.height;
  const rotation = extractRotation(videoStream);
  const swapped = rotation === 90 || rotation === 270;
  const displayWidth = swapped ? height : width;
  const displayHeight = swapped ? width : height;
  const displayAspectRatio = Math.round((displayWidth / Math.max(1, displayHeight)) * 1000) / 1000;
  const duration = Math.max(0, Number(data.format?.duration || 0));
  const stat = fs.statSync(filePath);

  return {
    width,
    height,
    rotation,
    displayWidth,
    displayHeight,
    displayAspectRatio,
    aspectLabel: formatAspectLabel(displayWidth, displayHeight),
    duration: Math.round(duration * 1000) / 1000,
    fps: parseFrameRate(videoStream.avg_frame_rate || videoStream.r_frame_rate),
    hasAudio: Boolean(audioStream),
    videoCodec: videoStream.codec_name || 'unknown',
    audioCodec: audioStream?.codec_name || null,
    sampleRate: audioStream?.sample_rate ? Number(audioStream.sample_rate) : null,
    channels: audioStream?.channels || null,
    fileSizeBytes: stat.size,
    orientation: classifyOrientation(displayWidth, displayHeight),
  };
}

export async function probeImageDimensions(filePath: string): Promise<{ width: number; height: number }> {
  const { stdout } = await execFileAsync(
    'ffprobe',
    ['-v', 'quiet', '-print_format', 'json', '-show_streams', filePath],
    { timeout: 10000 }
  );
  const data = JSON.parse(stdout) as FfprobeOutput;
  const stream = (data.streams || []).find((s) => s.width && s.height);
  if (!stream?.width || !stream?.height) {
    throw new Error('No se pudieron leer las dimensiones de la imagen.');
  }
  return { width: stream.width, height: stream.height };
}

export async function generateThumbnail(
  inputPath: string,
  outputPath: string,
  seekSeconds = 0.5
): Promise<void> {
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-ss',
      String(Math.max(0, seekSeconds)),
      '-i',
      inputPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=480:-2:force_original_aspect_ratio=decrease',
      '-q:v',
      '4',
      outputPath,
    ],
    { timeout: 20000 }
  );
}

export async function detectSilencesFfmpeg(
  filePath: string,
  noiseDb = -30,
  minSilenceSec = 0.3
): Promise<RawSilenceDetection[]> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-i',
        filePath,
        '-vn',
        '-af',
        `silencedetect=noise=${noiseDb}dB:d=${Math.max(0.15, minSilenceSec)}`,
        '-f',
        'null',
        '-',
      ],
      { shell: false }
    );

    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0 && !stderr.includes('silence_')) {
        // Might be a video without audio
        if (stderr.includes('does not contain any stream')) {
          resolve([]);
          return;
        }
        reject(new Error(`Error analizando audio con FFmpeg (código ${code}).`));
        return;
      }

      const detections: RawSilenceDetection[] = [];
      let currentStart: number | null = null;

      for (const line of stderr.split('\n')) {
        const startMatch = line.match(/silence_start:\s*([0-9.]+)/);
        if (startMatch) {
          currentStart = parseFloat(startMatch[1]);
          continue;
        }
        const endMatch = line.match(/silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/);
        if (endMatch) {
          const end = parseFloat(endMatch[1]);
          const dur = parseFloat(endMatch[2]);
          const start = currentStart !== null ? currentStart : Math.max(0, end - dur);
          detections.push({ start, end, duration: dur });
          currentStart = null;
        }
      }

      resolve(detections);
    });
  });
}

export async function extractAudioForTranscription(inputPath: string, outputMp3Path: string): Promise<void> {
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      inputPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-b:a',
      '48k',
      outputMp3Path,
    ],
    { timeout: 60000 }
  );
}

export async function extractSampledFrames(
  inputPath: string,
  duration: number,
  outDir: string,
  maxFrames = 4
): Promise<Array<{ timeSec: number; filePath: string }>> {
  fs.mkdirSync(outDir, { recursive: true });
  const count = Math.min(maxFrames, Math.max(1, Math.floor(duration / 4) || 1));
  const results: Array<{ timeSec: number; filePath: string }> = [];

  for (let i = 0; i < count; i++) {
    const timeSec = Math.min(Math.max(0.2, ((i + 0.5) / count) * duration), Math.max(0.2, duration - 0.1));
    const outPath = path.join(outDir, `frame_${i}.jpg`);
    try {
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-ss',
          timeSec.toFixed(2),
          '-i',
          inputPath,
          '-frames:v',
          '1',
          '-vf',
          'scale=640:-2:force_original_aspect_ratio=decrease',
          '-q:v',
          '5',
          outPath,
        ],
        { timeout: 15000 }
      );
      if (fs.existsSync(outPath)) {
        results.push({ timeSec: Math.round(timeSec * 100) / 100, filePath: outPath });
      }
    } catch {
      // skip frame if unreadable
    }
  }
  return results;
}

function makeEven(n: number): number {
  const rounded = Math.max(16, Math.round(n));
  return rounded % 2 === 0 ? rounded : rounded - 1;
}

export function resolveCanvasDimensions(
  clips: ClipRecord[],
  aspectFormat: AspectFormat,
  maxHeight: number
): { width: number; height: number } {
  const ordered = [...clips].sort((a, b) => a.orderIndex - b.orderIndex);
  const first = ordered[0];
  const maxSourceHeight = Math.max(...ordered.map((c) => c.metadata.displayHeight), 480);
  const maxSourceWidth = Math.max(...ordered.map((c) => c.metadata.displayWidth), 480);

  if (aspectFormat === 'original' && first) {
    const srcW = first.metadata.displayWidth;
    const srcH = first.metadata.displayHeight;
    // Never artificially upscale above source dimensions
    const capH = Math.min(maxHeight, srcH);
    const scale = Math.min(1, capH / Math.max(1, srcH), (maxHeight * 1.8) / Math.max(1, srcW));
    return {
      width: makeEven(srcW * scale),
      height: makeEven(srcH * scale),
    };
  }

  if (aspectFormat === '9:16') {
    const targetW = Math.min(maxHeight === LIMITS.previewHeight ? 480 : 1080, Math.max(480, Math.min(1080, maxSourceWidth)));
    const h = maxHeight === LIMITS.previewHeight ? 854 : Math.min(1920, makeEven((targetW * 16) / 9));
    const w = makeEven((h * 9) / 16);
    return { width: w, height: makeEven(h) };
  }

  if (aspectFormat === '1:1') {
    const side = makeEven(Math.min(maxHeight, Math.max(480, Math.min(maxSourceWidth, maxSourceHeight))));
    return { width: side, height: side };
  }

  // Default 16:9
  const h = makeEven(Math.min(maxHeight, Math.max(480, maxSourceHeight)));
  const w = makeEven((h * 16) / 9);
  return { width: w, height: h };
}

function escapeFilterPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

export interface RenderPlanInput {
  jobId: string;
  kind: 'preview' | 'export';
  clips: ClipRecord[];
  clipPaths: Map<string, string>;
  brollAssets: Map<string, { asset: BrollAsset; filePath: string }>;
  settings: EditSettings;
  plan: EditPlan;
  workDir: string;
  outputMp4Path: string;
  outputSrtPath: string;
  onProgress?: (percent: number) => void;
}

export interface RenderPlanResult {
  verification: ExportVerification;
  ffmpegSeconds: number;
}

export async function renderEditPlan(input: RenderPlanInput): Promise<RenderPlanResult> {
  const {
    jobId,
    kind,
    clips,
    clipPaths,
    brollAssets,
    settings,
    plan,
    workDir,
    outputMp4Path,
    outputSrtPath,
    onProgress,
  } = input;

  if (plan.timelineSegments.length === 0) {
    throw new Error('No hay segmentos activos en la línea de tiempo para renderizar.');
  }

  fs.mkdirSync(workDir, { recursive: true });
  const maxHeight = kind === 'preview' ? LIMITS.previewHeight : LIMITS.maxExportHeight;
  const { width, height } = resolveCanvasDimensions(clips, settings.aspectFormat, maxHeight);
  const targetFps = 30;
  const clipById = new Map(clips.map((c) => [c.id, c]));
  const projectHasAudio = plan.timelineSegments.some((seg) => clipById.get(seg.clipId)?.metadata.hasAudio);

  // Determine if Remotion Motion Graphics / Remotion Subtitles should render for this edit plan
  const mgSettings = settings.motionGraphics || {
    enabled: true,
    useRemotionSubtitles: true,
    defaultAnimationStyle: 'suave' as const,
    defaultAccentColor: '#3B82F6',
  };
  const activeMotionGraphics = mgSettings.enabled
    ? (plan.motionGraphics || []).filter((mg) => mg.enabled && mg.timelineEnd > mg.timelineStart + 0.05)
    : [];
  const hasVisibleSubtitles = settings.subtitles.enabled && plan.subtitles.some((c) => c.text.trim().length > 0);
  const remotionBrowserReady = Boolean(findRemotionBrowserExecutable());
  const useRemotionForSubtitles = hasVisibleSubtitles && mgSettings.useRemotionSubtitles && remotionBrowserReady;
  const needsRemotionOverlay = remotionBrowserReady && (activeMotionGraphics.length > 0 || useRemotionForSubtitles);

  let remotionOverlayPath: string | null = null;
  let remotionRenderSeconds = 0;

  if (needsRemotionOverlay) {
    remotionOverlayPath = path.join(workDir, `remotion_overlay_${jobId}.webm`);
    const remRes = await renderRemotionOverlay({
      jobId,
      width,
      height,
      fps: targetFps,
      durationSec: Math.max(0.2, plan.totalEditedDuration),
      motionGraphics: activeMotionGraphics,
      motionGraphicsEnabled: mgSettings.enabled,
      subtitles: plan.subtitles,
      subtitleStyle: settings.subtitles,
      useRemotionSubtitles: useRemotionForSubtitles,
      outputWebmPath: remotionOverlayPath,
      onProgress: (pct) => {
        if (onProgress) onProgress(Math.max(1, Math.min(55, Math.round(pct * 0.55))));
      },
    });
    remotionRenderSeconds = remRes.renderSeconds;
  }

  // Build input file index map (unique clip files first, then active matched B-roll assets, then Remotion alpha track)
  const ffmpegInputs: string[] = [];
  const clipInputIdx = new Map<string, number>();
  let nextInputIndex = 0;

  for (const seg of plan.timelineSegments) {
    if (!clipInputIdx.has(seg.clipId)) {
      const filePath = clipPaths.get(seg.clipId);
      if (!filePath || !fs.existsSync(filePath)) {
        throw new Error(`Falta el archivo de video origen para el clip ${seg.clipId}.`);
      }
      ffmpegInputs.push('-i', filePath);
      clipInputIdx.set(seg.clipId, nextInputIndex++);
    }
  }

  const activeBrolls = settings.broll.enabled
    ? plan.brollPlacements.filter(
        (b) => b.enabled && b.status === 'matched' && b.assetId && brollAssets.has(b.assetId) && b.timelineEnd > b.timelineStart
      )
    : [];

  const brollInputIdx = new Map<string, number>();
  for (const placement of activeBrolls) {
    const assetEntry = brollAssets.get(placement.assetId!);
    if (!assetEntry || !fs.existsSync(assetEntry.filePath)) continue;
    if (assetEntry.asset.mediaType === 'image') {
      ffmpegInputs.push('-loop', '1', '-t', String(Math.max(0.5, placement.timelineEnd - placement.timelineStart + 0.5)), '-i', assetEntry.filePath);
    } else {
      ffmpegInputs.push('-stream_loop', '-1', '-i', assetEntry.filePath);
    }
    brollInputIdx.set(placement.id, nextInputIndex++);
  }

  let remotionInputIdx: number | null = null;
  if (remotionOverlayPath) {
    ffmpegInputs.push('-c:v', 'libvpx-vp9', '-i', remotionOverlayPath);
    remotionInputIdx = nextInputIndex++;
  }

  const filterLines: string[] = [];
  const concatInputs: string[] = [];

  // 1. Segment trimming + aspect-ratio normalization (never stretch!)
  for (let i = 0; i < plan.timelineSegments.length; i++) {
    const seg = plan.timelineSegments[i];
    const inIdx = clipInputIdx.get(seg.clipId)!;
    const clip = clipById.get(seg.clipId)!;
    const vLabel = `segv${i}`;
    const aLabel = `sega${i}`;

    const baseTrim = `[${inIdx}:v]trim=start=${seg.sourceStart.toFixed(3)}:end=${seg.sourceEnd.toFixed(3)},setpts=PTS-STARTPTS,fps=${targetFps},setsar=1`;

    if (settings.fitMode === 'recortar') {
      filterLines.push(
        `${baseTrim},scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,format=yuv420p[${vLabel}]`
      );
    } else {
      // ajustar_fondo: blurred dark backdrop + aspect-preserved foreground (no distortion)
      filterLines.push(`${baseTrim},split=2[fgraw${i}][bgraw${i}]`);
      filterLines.push(
        `[bgraw${i}]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,boxblur=16:2,eq=brightness=-0.22[bg${i}]`
      );
      filterLines.push(
        `[fgraw${i}]scale=${width}:${height}:force_original_aspect_ratio=decrease,setsar=1[fg${i}]`
      );
      filterLines.push(
        `[bg${i}][fg${i}]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p[${vLabel}]`
      );
    }

    if (projectHasAudio) {
      if (clip.metadata.hasAudio) {
        filterLines.push(
          `[${inIdx}:a]atrim=start=${seg.sourceStart.toFixed(3)}:end=${seg.sourceEnd.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[${aLabel}]`
        );
      } else {
        filterLines.push(
          `anullsrc=r=48000:cl=stereo,atrim=duration=${seg.duration.toFixed(3)},asetpts=PTS-STARTPTS[${aLabel}]`
        );
      }
      concatInputs.push(`[${vLabel}][${aLabel}]`);
    } else {
      concatInputs.push(`[${vLabel}]`);
    }
  }

  // 2. Concatenate all kept segments
  let currentVideo = 'vconcat';
  const currentAudio = projectHasAudio ? 'aconcat' : null;
  if (plan.timelineSegments.length === 1) {
    filterLines.push(`[segv0]copy[${currentVideo}]`);
    if (projectHasAudio) {
      filterLines.push(`[sega0]acopy[${currentAudio}]`);
    }
  } else {
    filterLines.push(
      `${concatInputs.join('')}concat=n=${plan.timelineSegments.length}:v=1:a=${projectHasAudio ? 1 : 0}[${currentVideo}]${projectHasAudio ? `[${currentAudio}]` : ''}`
    );
  }

  // 3. Apply editorial zooms safely without stretching (per-frame scale + anchored static WxH crop)
  // Note: FFmpeg's `crop` filter only evaluates w/h once at init time, NOT per-frame.
  // Using `scale=...:eval=frame` followed by a fixed WxH `crop` with dynamic x/y guarantees
  // genuine per-frame zoom-in/out on the exact editorial intervals.
  const activeZooms =
    settings.zooms.enabled && settings.zooms.mode !== 'desactivados'
      ? plan.zooms.filter((z) => z.enabled && z.scale > 1.02 && z.timelineEnd > z.timelineStart + 0.3)
      : [];

  if (activeZooms.length > 0) {
    // Build piecewise smooth zoom factor expression Z(t) and anchor X/Y expressions.
    // Without face-tracking coordinates, default to conservative upper-center framing (0.5, 0.35).
    let zoomExpr = '1';
    let axExpr = '0.500';
    let ayExpr = '0.350';

    for (const z of activeZooms) {
      const s = z.timelineStart.toFixed(3);
      const e = z.timelineEnd.toFixed(3);
      const dur = Math.max(0.4, z.timelineEnd - z.timelineStart);
      const ramp = Math.min(0.32, dur / 4).toFixed(3);
      const delta = (Math.min(1.25, Math.max(1.03, z.scale)) - 1).toFixed(3);
      const ax = Math.min(0.8, Math.max(0.2, z.anchorX ?? 0.5)).toFixed(3);
      const ay = Math.min(0.75, Math.max(0.2, z.anchorY ?? 0.35)).toFixed(3);

      const easeIn = `min(1,(t-${s})/${ramp})`;
      const easeOut = `min(1,(${e}-t)/${ramp})`;
      const envelope = `min(${easeIn},${easeOut})`;
      zoomExpr = `if(between(t,${s},${e}),1+${delta}*${envelope},${zoomExpr})`;
      axExpr = `if(between(t,${s},${e}),${ax},${axExpr})`;
      ayExpr = `if(between(t,${s},${e}),${ay},${ayExpr})`;
    }

    const nextVideo = 'vzoomed';
    filterLines.push(
      `[${currentVideo}]scale=w='max(${width},trunc(${width}*(${zoomExpr})/2)*2)':h='max(${height},trunc(${height}*(${zoomExpr})/2)*2)':eval=frame:flags=bicubic,crop=w=${width}:h=${height}:x='max(0,min(iw-${width},(iw-${width})*(${axExpr})))':y='max(0,min(ih-${height},(ih-${height})*(${ayExpr})))',setsar=1[${nextVideo}]`
    );
    currentVideo = nextVideo;
  }

  // 4. Overlay matched B-Roll assets (preserving original voiceover, B-roll audio muted by default)
  let brollOverlayCount = 0;
  for (const placement of activeBrolls) {
    const bIdx = brollInputIdx.get(placement.id);
    if (bIdx === undefined) continue;
    const assetEntry = placement.assetId ? brollAssets.get(placement.assetId) : undefined;
    const isImageBroll = assetEntry?.asset.mediaType === 'image';
    const bDur = Math.max(0.4, placement.timelineEnd - placement.timelineStart);
    const bScaled = `broll_${brollOverlayCount}`;
    const vOut = `vbroll_${brollOverlayCount}`;

    let scalePart: string;
    if (placement.fitMode === 'contain') {
      scalePart = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=#0B0F19,setsar=1`;
    } else if (isImageBroll) {
      // Smooth Ken Burns per-frame slow zoom (1.00x -> 1.09x) using scale(eval=frame) + static WxH crop
      const tStart = placement.timelineStart.toFixed(3);
      const durSafe = Math.max(0.5, bDur).toFixed(3);
      const kbZoomExpr = `1+0.09*min(1,max(0,(t-${tStart})/${durSafe}))`;
      scalePart = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},scale=w='max(${width},trunc(${width}*(${kbZoomExpr})/2)*2)':h='max(${height},trunc(${height}*(${kbZoomExpr})/2)*2)':eval=frame:flags=bicubic,crop=w=${width}:h=${height}:x='(iw-${width})/2':y='(ih-${height})/2',setsar=1`;
    } else {
      scalePart = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`;
    }

    filterLines.push(
      `[${bIdx}:v]trim=duration=${bDur.toFixed(3)},setpts=PTS-STARTPTS+${placement.timelineStart.toFixed(3)}/TB,fps=${targetFps},setsar=1,${scalePart},format=yuva420p,fade=t=in:st=${placement.timelineStart.toFixed(3)}:d=0.20:alpha=1,fade=t=out:st=${Math.max(placement.timelineStart, placement.timelineEnd - 0.2).toFixed(3)}:d=0.20:alpha=1[${bScaled}]`
    );
    filterLines.push(
      `[${currentVideo}][${bScaled}]overlay=0:0:enable='between(t,${placement.timelineStart.toFixed(3)},${placement.timelineEnd.toFixed(3)})':eof_action=pass[${vOut}]`
    );
    currentVideo = vOut;
    brollOverlayCount++;
  }

  // 5. Generate SRT & ASS (skipping ASS subtitles when Remotion already renders them deterministically)
  const srtContent = generateSrtContent(plan.subtitles, settings.subtitles.maxLines);
  fs.writeFileSync(outputSrtPath, srtContent, 'utf8');

  const burnAssSubtitles = hasVisibleSubtitles && !useRemotionForSubtitles;
  const hasVisibleTitles = settings.titlesEnabled && plan.titles.some((t) => t.enabled && t.text.trim().length > 0);

  const assPath = path.join(workDir, `overlays_${jobId}.ass`);
  if (burnAssSubtitles || hasVisibleTitles) {
    const assContent = generateUnifiedAssContent({
      width,
      height,
      subtitles: plan.subtitles,
      subtitleStyle: { ...settings.subtitles, enabled: burnAssSubtitles },
      titles: plan.titles,
      titlesEnabled: settings.titlesEnabled,
    });
    fs.writeFileSync(assPath, assContent, 'utf8');
    const nextVideo = 'vsubtitled';
    filterLines.push(
      `[${currentVideo}]ass=filename='${escapeFilterPath(assPath)}':fontsdir='${escapeFilterPath(FONTS_DIR)}'[${nextVideo}]`
    );
    currentVideo = nextVideo;
  }

  // 5b. Composite deterministic Remotion transparent overlay (Motion Graphics + Remotion Subtitles)
  if (remotionInputIdx !== null) {
    const nextVideo = 'vremotion';
    filterLines.push(
      `[${currentVideo}][${remotionInputIdx}:v]overlay=0:0:shortest=1:format=auto,format=yuv420p[${nextVideo}]`
    );
    currentVideo = nextVideo;
  }

  const filterScriptPath = path.join(workDir, `filter_${jobId}.txt`);
  fs.writeFileSync(filterScriptPath, filterLines.join(';\n'), 'utf8');

  const preset = kind === 'preview' ? 'ultrafast' : 'medium';
  const crf = kind === 'preview' ? '28' : '21';

  const args: string[] = [
    '-y',
    '-hide_banner',
    ...ffmpegInputs,
    '-filter_complex_script',
    filterScriptPath,
    '-map',
    `[${currentVideo}]`,
  ];

  if (currentAudio) {
    args.push('-map', `[${currentAudio}]`);
  }

  args.push(
    '-c:v',
    'libx264',
    '-preset',
    preset,
    '-crf',
    crf,
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart'
  );

  if (currentAudio) {
    args.push('-c:a', 'aac', '-b:a', kind === 'preview' ? '128k' : '192k', '-ar', '48000', '-ac', '2');
  } else {
    args.push('-an');
  }

  args.push('-progress', 'pipe:1', '-nostats', outputMp4Path);

  const startedAt = Date.now();
  const expectedDuration = Math.max(0.1, plan.totalEditedDuration);

  await new Promise<void>((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { shell: false });
    activeProcesses.set(jobId, proc);

    let stderrTail = '';
    proc.stderr.on('data', (chunk) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-3000);
    });

    proc.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      const match = text.match(/out_time_us=(\d+)/);
      if (match && onProgress) {
        const currentSec = parseInt(match[1], 10) / 1_000_000;
        const rawPct = Math.max(0, Math.min(1, currentSec / expectedDuration));
        const pct = needsRemotionOverlay
          ? Math.max(56, Math.min(98, Math.round(55 + rawPct * 43)))
          : Math.max(1, Math.min(98, Math.round(rawPct * 98)));
        onProgress(pct);
      }
    });

    proc.on('error', (err) => {
      activeProcesses.delete(jobId);
      reject(err);
    });

    proc.on('close', (code, signal) => {
      activeProcesses.delete(jobId);
      if (signal === 'SIGTERM' || signal === 'SIGKILL') {
        reject(new Error('Trabajo cancelado por el usuario.'));
        return;
      }
      if (code !== 0) {
        reject(new Error(`FFmpeg falló al renderizar (código ${code}): ${stderrTail.slice(-400)}`));
        return;
      }
      resolve();
    });
  });

  const ffmpegSeconds =
    Math.round((((Date.now() - startedAt) / 1000) + remotionRenderSeconds) * 100) / 100;

  // Clean up temporary filter, ASS, and Remotion alpha scripts
  try {
    fs.unlinkSync(filterScriptPath);
    if (fs.existsSync(assPath)) fs.unlinkSync(assPath);
    if (remotionOverlayPath && fs.existsSync(remotionOverlayPath)) fs.unlinkSync(remotionOverlayPath);
  } catch {
    // ignore cleanup error
  }

  // 6. Mandatory post-export verification with real ffprobe
  const verification = await verifyExportedVideo({
    filePath: outputMp4Path,
    expectedAudio: projectHasAudio,
    expectedDurationSec: expectedDuration,
    includesSubtitles: hasVisibleSubtitles,
    includesTitles: hasVisibleTitles,
    includesZooms: activeZooms.length > 0,
    includesBroll: brollOverlayCount > 0,
    includesMotionGraphics: activeMotionGraphics.length > 0 && Boolean(remotionOverlayPath),
    renderedWithRemotion: Boolean(remotionOverlayPath),
  });

  if (!verification.passed) {
    throw new Error(`El archivo exportado no superó la verificación: ${verification.issues.join(' ')}`);
  }

  return { verification, ffmpegSeconds };
}

export async function verifyExportedVideo(params: {
  filePath: string;
  expectedAudio: boolean;
  expectedDurationSec: number;
  includesSubtitles: boolean;
  includesTitles: boolean;
  includesZooms: boolean;
  includesBroll: boolean;
  includesMotionGraphics?: boolean;
  renderedWithRemotion?: boolean;
}): Promise<ExportVerification> {
  const issues: string[] = [];
  const exists = fs.existsSync(params.filePath);
  const sizeBytes = exists ? fs.statSync(params.filePath).size : 0;

  if (!exists || sizeBytes < 1024) {
    return {
      exists,
      sizeBytes,
      playable: false,
      hasVideo: false,
      hasAudio: false,
      expectedAudio: params.expectedAudio,
      expectedDurationSec: params.expectedDurationSec,
      actualDurationSec: 0,
      durationDeltaSec: params.expectedDurationSec,
      width: 0,
      height: 0,
      videoCodec: '',
      audioCodec: null,
      includesSubtitles: params.includesSubtitles,
      includesTitles: params.includesTitles,
      includesZooms: params.includesZooms,
      includesBroll: params.includesBroll,
      includesMotionGraphics: Boolean(params.includesMotionGraphics),
      renderedWithRemotion: Boolean(params.renderedWithRemotion),
      passed: false,
      issues: ['El archivo MP4 generado no existe o está vacío.'],
    };
  }

  let meta: ClipMetadata;
  try {
    meta = await probeMedia(params.filePath);
  } catch {
    return {
      exists: true,
      sizeBytes,
      playable: false,
      hasVideo: false,
      hasAudio: false,
      expectedAudio: params.expectedAudio,
      expectedDurationSec: params.expectedDurationSec,
      actualDurationSec: 0,
      durationDeltaSec: params.expectedDurationSec,
      width: 0,
      height: 0,
      videoCodec: '',
      audioCodec: null,
      includesSubtitles: params.includesSubtitles,
      includesTitles: params.includesTitles,
      includesZooms: params.includesZooms,
      includesBroll: params.includesBroll,
      includesMotionGraphics: Boolean(params.includesMotionGraphics),
      renderedWithRemotion: Boolean(params.renderedWithRemotion),
      passed: false,
      issues: ['El archivo MP4 no pudo leerse con ffprobe.'],
    };
  }

  if (params.expectedAudio && !meta.hasAudio) {
    issues.push('Se esperaba pista de audio en el MP4 exportado, pero no se encontró.');
  }

  const delta = Math.round(Math.abs(meta.duration - params.expectedDurationSec) * 1000) / 1000;
  const maxAllowedDelta = Math.max(0.6, params.expectedDurationSec * 0.08);
  if (delta > maxAllowedDelta) {
    issues.push(
      `La duración exportada (${meta.duration.toFixed(2)}s) difiere demasiado de la esperada (${params.expectedDurationSec.toFixed(2)}s).`
    );
  }

  if (meta.videoCodec !== 'h264') {
    issues.push(`Códec de video inesperado: ${meta.videoCodec} (se esperaba h264).`);
  }

  return {
    exists: true,
    sizeBytes,
    playable: true,
    hasVideo: true,
    hasAudio: meta.hasAudio,
    expectedAudio: params.expectedAudio,
    expectedDurationSec: Math.round(params.expectedDurationSec * 100) / 100,
    actualDurationSec: Math.round(meta.duration * 100) / 100,
    durationDeltaSec: delta,
    width: meta.displayWidth,
    height: meta.displayHeight,
    videoCodec: meta.videoCodec,
    audioCodec: meta.audioCodec,
    includesSubtitles: params.includesSubtitles,
    includesTitles: params.includesTitles,
    includesZooms: params.includesZooms,
    includesBroll: params.includesBroll,
    includesMotionGraphics: Boolean(params.includesMotionGraphics),
    renderedWithRemotion: Boolean(params.renderedWithRemotion),
    passed: issues.length === 0,
    issues,
  };
}
