import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { env, pipeline } from '@huggingface/transformers';
import { DATA_DIR, getProviderApiKey } from '../config.ts';
import type { AiProviderId, ClipRecord, SubtitleCue } from '../../shared/types.ts';
import type { RawSilenceDetection } from '../worker/timelineMapper.ts';
import {
  deriveSpeechWindows,
  transcribeClipWithGemini,
  type TokenUsage,
} from './gemini.ts';

const execFileAsync = promisify(execFile);

const LOCAL_WHISPER_MODEL = (process.env.LOCAL_WHISPER_MODEL || '').trim() || 'Xenova/whisper-base';
const OPENAI_AUDIO_ENDPOINT = 'https://api.openai.com/v1/audio/transcriptions';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let localWhisperPipelinePromise: Promise<any> | null = null;

async function getLocalWhisperPipeline() {
  if (!localWhisperPipelinePromise) {
    const cacheDir = path.resolve(DATA_DIR, 'whisper_cache');
    fs.mkdirSync(cacheDir, { recursive: true });
    env.cacheDir = cacheDir;
    env.allowLocalModels = true;

    localWhisperPipelinePromise = pipeline(
      'automatic-speech-recognition',
      LOCAL_WHISPER_MODEL,
      { dtype: 'q8' }
    ).catch((err) => {
      localWhisperPipelinePromise = null;
      throw err;
    });
  }
  return localWhisperPipelinePromise;
}

export function isGeminiBillingError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    msg.includes('402') ||
    msg.toLowerCase().includes('prepayment credits are depleted') ||
    msg.toLowerCase().includes('billing') ||
    msg.toLowerCase().includes('payment required')
  );
}

export function formatGeminiErrorSpanish(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err || '');
  if (isGeminiBillingError(err)) {
    return 'Tus créditos prepago de Google AI se agotaron (HTTP 402). Recarga en https://ai.studio/projects o cambia el modelo en el menú superior a DeepSeek, OpenAI/Codex o Claude para analizar sin usar créditos de Google AI.';
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return 'Clave GEMINI_API_KEY inválida o sin permisos. Verifica tu clave en Settings > Secrets o cambia a otro proveedor (DeepSeek, OpenAI/Codex o Claude) en el menú superior.';
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return 'Límite de cuota de Gemini alcanzado (HTTP 429). Puedes esperar unos segundos o cambiar a DeepSeek / OpenAI / Claude en el menú superior.';
  }
  return msg || 'Error al comunicarse con Gemini.';
}

async function decodeToFloat32Pcm16k(inputMediaPath: string, tempPcmPath: string): Promise<Float32Array> {
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      inputMediaPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-f',
      'f32le',
      '-acodec',
      'pcm_f32le',
      tempPcmPath,
    ],
    { timeout: 120_000, maxBuffer: 10 * 1024 * 1024 }
  );

  const buf = fs.readFileSync(tempPcmPath);
  try {
    fs.unlinkSync(tempPcmPath);
  } catch {
    // ignore
  }
  const aligned = new Uint8Array(buf.byteLength);
  aligned.set(buf);
  return new Float32Array(aligned.buffer);
}

function isMostlyInsideSilence(
  start: number,
  end: number,
  silences: RawSilenceDetection[]
): boolean {
  const dur = Math.max(0.05, end - start);
  let silentOverlap = 0;
  for (const s of silences) {
    const ovStart = Math.max(start, s.start);
    const ovEnd = Math.min(end, s.end);
    if (ovEnd > ovStart) {
      silentOverlap += ovEnd - ovStart;
    }
  }
  return silentOverlap / dur > 0.88;
}

function splitLongCue(
  clipId: string,
  start: number,
  end: number,
  text: string
): SubtitleCue[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const maxWords = 8;
  if (words.length <= maxWords) {
    return [
      {
        id: `sub_${crypto.randomUUID().slice(0, 8)}`,
        clipId,
        sourceStart: Math.round(start * 1000) / 1000,
        sourceEnd: Math.round(end * 1000) / 1000,
        timelineStart: Math.round(start * 1000) / 1000,
        timelineEnd: Math.round(end * 1000) / 1000,
        text: words.join(' '),
        highlightedWords: [],
        alignmentMode: 'phrase',
      },
    ];
  }

  const out: SubtitleCue[] = [];
  const totalWords = words.length;
  const dur = Math.max(0.3, end - start);
  let cursor = 0;
  while (cursor < totalWords) {
    const slice = words.slice(cursor, cursor + maxWords);
    const segStart = start + (cursor / totalWords) * dur;
    const segEnd = start + (Math.min(totalWords, cursor + slice.length) / totalWords) * dur;
    out.push({
      id: `sub_${crypto.randomUUID().slice(0, 8)}`,
      clipId,
      sourceStart: Math.round(segStart * 1000) / 1000,
      sourceEnd: Math.round(Math.max(segStart + 0.25, segEnd) * 1000) / 1000,
      timelineStart: Math.round(segStart * 1000) / 1000,
      timelineEnd: Math.round(Math.max(segStart + 0.25, segEnd) * 1000) / 1000,
      text: slice.join(' '),
      highlightedWords: [],
      alignmentMode: 'phrase',
    });
    cursor += slice.length;
  }
  return out;
}

async function transcribeWithOpenAiWhisper(params: {
  clip: ClipRecord;
  audioMp3Path: string;
  apiKey: string;
}): Promise<{
  transcriptText: string;
  cues: SubtitleCue[];
  usages: TokenUsage[];
  transcribeModel: string;
}> {
  const fileBuffer = fs.readFileSync(params.audioMp3Path);
  const form = new FormData();
  form.append('file', new Blob([fileBuffer], { type: 'audio/mpeg' }), 'audio.mp3');
  form.append('model', 'whisper-1');
  form.append('language', 'es');
  form.append('response_format', 'verbose_json');

  const resp = await fetch(OPENAI_AUDIO_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: form,
  });

  if (!resp.ok) {
    throw new Error(`OpenAI Whisper devolvió HTTP ${resp.status}`);
  }

  const data = (await resp.json()) as {
    text?: string;
    segments?: Array<{ start?: number; end?: number; text?: string }>;
  };

  const cues: SubtitleCue[] = [];
  for (const seg of data.segments || []) {
    const text = String(seg.text || '').trim();
    if (!text) continue;
    const start = Math.max(0, Math.min(params.clip.metadata.duration - 0.1, Number(seg.start || 0)));
    const end = Math.max(start + 0.25, Math.min(params.clip.metadata.duration, Number(seg.end || start + 1)));
    cues.push(...splitLongCue(params.clip.id, start, end, text));
  }

  return {
    transcriptText: (data.text || cues.map((c) => c.text).join(' ')).trim(),
    cues,
    usages: [],
    transcribeModel: 'openai:whisper-1',
  };
}

async function transcribeWithLocalWhisper(params: {
  clip: ClipRecord;
  audioMp3Path: string;
  rawSilences: RawSilenceDetection[];
}): Promise<{
  transcriptText: string;
  cues: SubtitleCue[];
  usages: TokenUsage[];
  transcribeModel: string;
}> {
  const speechWindows = deriveSpeechWindows(params.clip.metadata.duration, params.rawSilences);
  const totalSpeechSec = speechWindows.reduce((acc, w) => acc + Math.max(0, w.end - w.start), 0);
  if (totalSpeechSec < 0.25) {
    return {
      transcriptText: '',
      cues: [],
      usages: [],
      transcribeModel: `local:${LOCAL_WHISPER_MODEL}`,
    };
  }

  const pcmPath = `${params.audioMp3Path}.f32.pcm`;
  const pcmData = await decodeToFloat32Pcm16k(params.audioMp3Path, pcmPath);
  const transcriber = await getLocalWhisperPipeline();

  const output = (await transcriber(pcmData, {
    language: 'spanish',
    task: 'transcribe',
    return_timestamps: true,
    chunk_length_s: 30,
    stride_length_s: 5,
  })) as {
    text?: string;
    chunks?: Array<{ timestamp?: [number | null, number | null]; text?: string }>;
  };

  const cues: SubtitleCue[] = [];
  const duration = params.clip.metadata.duration;

  for (const ch of output.chunks || []) {
    const text = String(ch.text || '').trim();
    if (!text) continue;
    const rawStart = ch.timestamp?.[0] ?? 0;
    const rawEnd = ch.timestamp?.[1] ?? Math.min(duration, rawStart + 2.5);
    const start = Math.max(0, Math.min(duration - 0.1, Number(rawStart)));
    const end = Math.max(start + 0.25, Math.min(duration, Number(rawEnd)));

    if (isMostlyInsideSilence(start, end, params.rawSilences)) {
      continue;
    }

    cues.push(...splitLongCue(params.clip.id, start, end, text));
  }

  cues.sort((a, b) => a.sourceStart - b.sourceStart);
  const transcriptText = cues.length > 0 ? cues.map((c) => c.text).join(' ') : '';

  return {
    transcriptText,
    cues,
    usages: [],
    transcribeModel: `local:${LOCAL_WHISPER_MODEL}`,
  };
}

export async function transcribeClipForProvider(params: {
  provider: AiProviderId;
  clip: ClipRecord;
  audioMp3Path: string;
  rawSilences: RawSilenceDetection[];
}): Promise<{
  transcriptText: string;
  cues: SubtitleCue[];
  usages: TokenUsage[];
  transcribeModel: string;
}> {
  // 1. If user chose Gemini, use Gemini Transcribe first; surface friendly 402 message if Gemini billing is depleted
  if (params.provider === 'gemini') {
    try {
      return await transcribeClipWithGemini({
        clip: params.clip,
        audioMp3Path: params.audioMp3Path,
        rawSilences: params.rawSilences,
      });
    } catch (err) {
      throw new Error(formatGeminiErrorSpanish(err));
    }
  }

  // 2. If OpenAI key is configured (either chosen directly or available alongside DeepSeek/Claude), use OpenAI Whisper
  const openAiKey = getProviderApiKey('openai');
  if (openAiKey) {
    try {
      return await transcribeWithOpenAiWhisper({
        clip: params.clip,
        audioMp3Path: params.audioMp3Path,
        apiKey: openAiKey,
      });
    } catch {
      // Fall back to local Whisper ONNX so DeepSeek/Claude never break on Whisper API issues
    }
  }

  // 3. For DeepSeek & Claude (or OpenAI fallback): run real local Whisper ONNX on the server — ZERO Gemini billing required!
  return transcribeWithLocalWhisper({
    clip: params.clip,
    audioMp3Path: params.audioMp3Path,
    rawSilences: params.rawSilences,
  });
}
