import crypto from 'node:crypto';
import type {
  BrollPlacement,
  ClipRecord,
  EditPlan,
  EditSettings,
  EditorialDecision,
  FontChoice,
  MotionGraphicItem,
  SilenceInterval,
  SilenceSettings,
  SubtitleCue,
  SubtitleStyle,
  TimelineSegment,
  TitleOverlay,
  VerticalPosition,
  ZoomEvent,
} from '../../shared/types.ts';

export interface RawSilenceDetection {
  start: number;
  end: number;
  duration: number;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function buildSilenceIntervalsForClip(
  clip: ClipRecord,
  rawDetections: RawSilenceDetection[],
  settings: SilenceSettings,
  existingByKey?: Map<string, SilenceInterval>
): SilenceInterval[] {
  if (!clip.metadata.hasAudio) return [];

  const intervals: SilenceInterval[] = [];
  const isScreen = clip.contentType === 'grabacion_pantalla';

  for (const det of rawDetections) {
    const start = Math.max(0, round3(det.start));
    const end = Math.min(clip.metadata.duration, round3(det.end));
    const duration = round3(end - start);

    if (duration < settings.minSilenceSec) continue;

    // Protect word endings (padBeforeSec after speech stops) and next word onset (padAfterSec before speech resumes)
    // Plus leave half of keepPauseSec on each side so breaths/cadence remain natural.
    const leadingKeep = settings.padBeforeSec + settings.keepPauseSec / 2;
    const trailingKeep = settings.padAfterSec + settings.keepPauseSec / 2;
    const cutStart = round3(start + leadingKeep);
    const cutEnd = round3(end - trailingKeep);

    if (cutEnd - cutStart < 0.08) continue;

    const key = `${clip.id}:${start.toFixed(1)}:${end.toFixed(1)}`;
    const prev = existingByKey?.get(key);

    const defaultAction: 'cut' | 'keep' = isScreen ? 'keep' : 'cut';
    const action = prev ? prev.action : defaultAction;
    const needsReview = isScreen ? true : false;
    const reason = isScreen
      ? `Pausa de ${duration.toFixed(2)}s en grabación de pantalla conservada por defecto para revisión.`
      : `Silencio detectado de ${duration.toFixed(2)}s (recorte seguro de ${(cutEnd - cutStart).toFixed(2)}s manteniendo márgenes de voz).`;

    intervals.push({
      id: prev?.id || `sil_${crypto.randomUUID().slice(0, 8)}`,
      clipId: clip.id,
      start,
      end,
      duration,
      cutStart,
      cutEnd,
      action,
      needsReview,
      reason,
    });
  }

  return intervals;
}

export function buildTimelineSegments(
  clips: ClipRecord[],
  silences: SilenceInterval[],
  silencesEnabled: boolean
): { segments: TimelineSegment[]; totalOriginalDuration: number; totalEditedDuration: number } {
  const orderedClips = [...clips].sort((a, b) => a.orderIndex - b.orderIndex);
  const segments: TimelineSegment[] = [];
  let cursor = 0;
  let totalOriginal = 0;

  for (let i = 0; i < orderedClips.length; i++) {
    const clip = orderedClips[i];
    const clipDuration = Math.max(0, round3(clip.metadata.duration));
    totalOriginal = round3(totalOriginal + clipDuration);

    if (clipDuration <= 0.05) continue;

    const activeCuts = silencesEnabled
      ? silences
          .filter((s) => s.clipId === clip.id && s.action === 'cut' && s.cutEnd > s.cutStart)
          .sort((a, b) => a.cutStart - b.cutStart)
      : [];

    let sourcePos = 0;
    for (const cut of activeCuts) {
      const clampedStart = Math.max(sourcePos, Math.min(clipDuration, cut.cutStart));
      const clampedEnd = Math.max(clampedStart, Math.min(clipDuration, cut.cutEnd));

      if (clampedStart - sourcePos >= 0.05) {
        const segDur = round3(clampedStart - sourcePos);
        segments.push({
          id: `seg_${i}_${segments.length}`,
          clipId: clip.id,
          clipOrder: i,
          sourceStart: round3(sourcePos),
          sourceEnd: round3(clampedStart),
          timelineStart: round3(cursor),
          timelineEnd: round3(cursor + segDur),
          duration: segDur,
        });
        cursor = round3(cursor + segDur);
      }
      sourcePos = Math.max(sourcePos, clampedEnd);
    }

    if (clipDuration - sourcePos >= 0.05) {
      const segDur = round3(clipDuration - sourcePos);
      segments.push({
        id: `seg_${i}_${segments.length}`,
        clipId: clip.id,
        clipOrder: i,
        sourceStart: round3(sourcePos),
        sourceEnd: round3(clipDuration),
        timelineStart: round3(cursor),
        timelineEnd: round3(cursor + segDur),
        duration: segDur,
      });
      cursor = round3(cursor + segDur);
    }
  }

  return {
    segments,
    totalOriginalDuration: totalOriginal,
    totalEditedDuration: round3(cursor),
  };
}

/**
 * Maps a source interval [sourceStart, sourceEnd] from a specific clip onto the edited final timeline.
 * Returns null if the entire interval was cut away.
 */
export function mapSourceRangeToTimeline(
  segments: TimelineSegment[],
  clipId: string,
  sourceStart: number,
  sourceEnd: number
): { timelineStart: number; timelineEnd: number } | null {
  const clipSegs = segments.filter((s) => s.clipId === clipId);
  if (clipSegs.length === 0) return null;

  let mappedStart: number | null = null;
  let mappedEnd: number | null = null;

  for (const seg of clipSegs) {
    const overlapStart = Math.max(seg.sourceStart, sourceStart);
    const overlapEnd = Math.min(seg.sourceEnd, sourceEnd);
    if (overlapEnd > overlapStart + 0.02) {
      const tStart = round3(seg.timelineStart + (overlapStart - seg.sourceStart));
      const tEnd = round3(seg.timelineStart + (overlapEnd - seg.sourceStart));
      if (mappedStart === null || tStart < mappedStart) mappedStart = tStart;
      if (mappedEnd === null || tEnd > mappedEnd) mappedEnd = tEnd;
    }
  }

  if (mappedStart === null || mappedEnd === null || mappedEnd - mappedStart < 0.05) {
    return null;
  }

  return { timelineStart: mappedStart, timelineEnd: mappedEnd };
}

export function resyncEditPlan(clips: ClipRecord[], settings: EditSettings, plan: EditPlan): EditPlan {
  const validClipIds = new Set(clips.map((c) => c.id));

  // Filter out items belonging to deleted clips
  const silences = plan.silences.filter((s) => validClipIds.has(s.clipId));
  const { segments, totalOriginalDuration, totalEditedDuration } = buildTimelineSegments(
    clips,
    silences,
    settings.silences.enabled
  );

  const subtitles: SubtitleCue[] = [];
  for (const cue of plan.subtitles) {
    if (!validClipIds.has(cue.clipId)) continue;
    const mapped = mapSourceRangeToTimeline(segments, cue.clipId, cue.sourceStart, cue.sourceEnd);
    if (!mapped) continue;
    subtitles.push({
      ...cue,
      timelineStart: mapped.timelineStart,
      timelineEnd: mapped.timelineEnd,
    });
  }
  subtitles.sort((a, b) => a.timelineStart - b.timelineStart);

  const titles: TitleOverlay[] = [];
  for (const t of plan.titles) {
    if (!validClipIds.has(t.clipId)) continue;
    const mapped = mapSourceRangeToTimeline(segments, t.clipId, t.sourceStart, t.sourceEnd);
    if (!mapped) continue;
    titles.push({
      ...t,
      timelineStart: mapped.timelineStart,
      timelineEnd: Math.max(mapped.timelineEnd, round3(Math.min(totalEditedDuration, mapped.timelineStart + 1.5))),
    });
  }
  titles.sort((a, b) => a.timelineStart - b.timelineStart);

  const zooms: ZoomEvent[] = [];
  for (const z of plan.zooms) {
    if (!validClipIds.has(z.clipId)) continue;
    const mapped = mapSourceRangeToTimeline(segments, z.clipId, z.sourceStart, z.sourceEnd);
    if (!mapped) continue;
    zooms.push({
      ...z,
      timelineStart: mapped.timelineStart,
      timelineEnd: mapped.timelineEnd,
    });
  }
  zooms.sort((a, b) => a.timelineStart - b.timelineStart);

  const brollPlacements: BrollPlacement[] = [];
  for (const b of plan.brollPlacements) {
    if (!validClipIds.has(b.clipId)) continue;
    const mapped = mapSourceRangeToTimeline(segments, b.clipId, b.sourceStart, b.sourceEnd);
    if (!mapped) continue;
    brollPlacements.push({
      ...b,
      timelineStart: mapped.timelineStart,
      timelineEnd: mapped.timelineEnd,
    });
  }
  brollPlacements.sort((a, b) => a.timelineStart - b.timelineStart);

  const motionGraphics: MotionGraphicItem[] = [];
  for (const mg of plan.motionGraphics || []) {
    if (!validClipIds.has(mg.clipId)) continue;
    const mapped = mapSourceRangeToTimeline(segments, mg.clipId, mg.sourceStart, mg.sourceEnd);
    if (!mapped) continue;
    motionGraphics.push({
      ...mg,
      timelineStart: mapped.timelineStart,
      timelineEnd: Math.max(mapped.timelineEnd, round3(Math.min(totalEditedDuration, mapped.timelineStart + 1.2))),
    });
  }
  motionGraphics.sort((a, b) => a.timelineStart - b.timelineStart);

  // Rebuild unified decisions list synchronized to final timeline
  const decisions: EditorialDecision[] = [];

  for (const s of silences) {
    const mapped = mapSourceRangeToTimeline(segments, s.clipId, s.start, s.end);
    decisions.push({
      id: `dec_${s.id}`,
      type: s.needsReview ? 'silence_review' : 'silence_cut',
      clipId: s.clipId,
      sourceStart: s.start,
      sourceEnd: s.end,
      timelineStart: mapped?.timelineStart ?? null,
      timelineEnd: mapped?.timelineEnd ?? null,
      params: { action: s.action, cutStart: s.cutStart, cutEnd: s.cutEnd, duration: s.duration },
      reason: s.reason,
      confidence: 0.95,
    });
  }

  for (const z of zooms) {
    decisions.push({
      id: `dec_${z.id}`,
      type: 'zoom',
      clipId: z.clipId,
      sourceStart: z.sourceStart,
      sourceEnd: z.sourceEnd,
      timelineStart: z.timelineStart,
      timelineEnd: z.timelineEnd,
      params: { scale: z.scale, anchorX: z.anchorX, anchorY: z.anchorY, enabled: z.enabled },
      reason: z.reason,
      confidence: z.confidence,
    });
  }

  for (const t of titles) {
    decisions.push({
      id: `dec_${t.id}`,
      type: 'title',
      clipId: t.clipId,
      sourceStart: t.sourceStart,
      sourceEnd: t.sourceEnd,
      timelineStart: t.timelineStart,
      timelineEnd: t.timelineEnd,
      params: { text: t.text, position: t.position, animation: t.animation, enabled: t.enabled },
      reason: t.reason,
      confidence: t.confidence,
    });
  }

  for (const b of brollPlacements) {
    decisions.push({
      id: `dec_${b.id}`,
      type: b.status === 'matched' ? 'broll' : 'broll_marker',
      clipId: b.clipId,
      sourceStart: b.sourceStart,
      sourceEnd: b.sourceEnd,
      timelineStart: b.timelineStart,
      timelineEnd: b.timelineEnd,
      params: {
        assetId: b.assetId,
        assetTitle: b.assetTitle,
        suggestedQuery: b.suggestedQuery,
        fitMode: b.fitMode,
        enabled: b.enabled,
      },
      reason: b.reason,
      confidence: b.confidence,
    });
  }

  for (const mg of motionGraphics) {
    decisions.push({
      id: `dec_${mg.id}`,
      type: 'motion_graphic',
      clipId: mg.clipId,
      sourceStart: mg.sourceStart,
      sourceEnd: mg.sourceEnd,
      timelineStart: mg.timelineStart,
      timelineEnd: mg.timelineEnd,
      params: {
        templateType: mg.templateType,
        animationStyle: mg.animationStyle,
        position: mg.position,
        enabled: mg.enabled,
      },
      reason: mg.reason,
      confidence: mg.confidence,
    });
  }

  decisions.sort((a, b) => (a.timelineStart ?? a.sourceStart) - (b.timelineStart ?? b.sourceStart));

  return {
    ...plan,
    version: plan.version + 1,
    updatedAt: new Date().toISOString(),
    totalOriginalDuration,
    totalEditedDuration,
    timelineSegments: segments,
    silences,
    subtitles,
    titles,
    zooms,
    brollPlacements,
    motionGraphics,
    decisions,
  };
}

// ---------- Subtitle & Title Export Generators (SRT + ASS) ----------

function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
}

function formatAssTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.min(99, Math.round((safe - Math.floor(safe)) * 100));
  return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

/** Convert #RRGGBB + opacity (0..1) into ASS &HAABBGGRR& */
function hexToAssColor(hex: string, opacity = 1): string {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, 'F').slice(0, 6);
  const r = full.slice(0, 2);
  const g = full.slice(2, 4);
  const b = full.slice(4, 6);
  const alphaByte = Math.round((1 - Math.max(0, Math.min(1, opacity))) * 255);
  const a = alphaByte.toString(16).padStart(2, '0').toUpperCase();
  return `&H${a}${b}${g}${r}`.toUpperCase();
}

function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\r?\n/g, '\\N');
}

function wrapLines(text: string, maxLines: 1 | 2, maxCharsPerLine: number): string {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (maxLines === 1 || cleaned.length <= maxCharsPerLine) return cleaned;

  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxCharsPerLine) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) {
        // Put remaining words on the last line
        const remainingIdx = words.indexOf(word);
        if (remainingIdx >= 0) {
          // handled incrementally below
        }
      }
    }
  }
  if (current) lines.push(current);

  if (lines.length <= maxLines) {
    return lines.join('\n');
  }

  // Re-balance into 2 even lines
  const mid = Math.ceil(words.length / 2);
  return `${words.slice(0, mid).join(' ')}\n${words.slice(mid).join(' ')}`;
}

export function generateSrtContent(subtitles: SubtitleCue[], maxLines: 1 | 2 = 2): string {
  return subtitles
    .filter((c) => c.text.trim().length > 0 && c.timelineEnd > c.timelineStart)
    .map((cue, index) => {
      const wrapped = wrapLines(cue.text, maxLines, 42);
      return `${index + 1}\n${formatSrtTime(cue.timelineStart)} --> ${formatSrtTime(cue.timelineEnd)}\n${wrapped}\n`;
    })
    .join('\n');
}

function resolveNonCollidingTitleY(
  titlePos: VerticalPosition,
  subtitleEnabled: boolean,
  subtitleOffsetYPercent: number,
  height: number
): number {
  let yPercent = titlePos === 'superior' ? 16 : titlePos === 'central' ? 46 : 82;
  if (subtitleEnabled && Math.abs(yPercent - subtitleOffsetYPercent) < 20) {
    // Shift title to avoid overlapping subtitles
    yPercent = subtitleOffsetYPercent > 50 ? 18 : 80;
  }
  return Math.round((yPercent / 100) * height);
}

export function generateUnifiedAssContent(options: {
  width: number;
  height: number;
  subtitles: SubtitleCue[];
  subtitleStyle: SubtitleStyle;
  titles: TitleOverlay[];
  titlesEnabled: boolean;
}): string {
  const { width, height, subtitles, subtitleStyle, titles, titlesEnabled } = options;
  const scaleFactor = height / 1080;
  const subFontSize = Math.max(18, Math.round(subtitleStyle.fontSize * scaleFactor));
  const titleFontSize = Math.max(24, Math.round(58 * scaleFactor));
  const subtitleSmallFontSize = Math.max(16, Math.round(30 * scaleFactor));

  const primaryColor = hexToAssColor(subtitleStyle.textColor, 1);
  const highlightAss = hexToAssColor(subtitleStyle.highlightColor, 1);
  const outlineColor = hexToAssColor(subtitleStyle.outlineColor, 1);
  const backColor = subtitleStyle.backgroundEnabled
    ? hexToAssColor(subtitleStyle.backgroundColor, subtitleStyle.backgroundOpacity)
    : hexToAssColor('#000000', 0.45);
  const borderStyle = subtitleStyle.backgroundEnabled ? 3 : 1;
  const outlineWidth = subtitleStyle.backgroundEnabled
    ? Math.max(4, Math.round(8 * scaleFactor))
    : Math.max(1, Math.round(subtitleStyle.outlineWidth * scaleFactor));
  const shadowDepth = Math.max(0, Math.round(subtitleStyle.shadowDepth * scaleFactor));
  const marginLR = Math.round((subtitleStyle.safeMarginPercent / 100) * width);

  const fontName: FontChoice = subtitleStyle.fontFamily || 'Poppins';

  const header = `[Script Info]
Title: ANDRES AI EDITOR
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
PlayResX: ${width}
PlayResY: ${height}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Subtitle,${fontName},${subFontSize},${primaryColor},${highlightAss},${outlineColor},${backColor},-1,0,0,0,100,100,0,0,${borderStyle},${outlineWidth},${shadowDepth},5,${marginLR},${marginLR},40,1
Style: TitleMain,${fontName},${titleFontSize},&H00FFFFFF,&H0060A5FA,&H000B0F19,&H990B0F19,-1,0,0,0,100,100,1,0,3,${Math.max(6, Math.round(12 * scaleFactor))},0,5,${marginLR},${marginLR},40,1
Style: TitleSub,${fontName},${subtitleSmallFontSize},&H00E2E8F0,&H0060A5FA,&H000B0F19,&H880B0F19,0,0,0,0,100,100,0,0,3,${Math.max(4, Math.round(8 * scaleFactor))},0,5,${marginLR},${marginLR},40,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const events: string[] = [];

  if (subtitleStyle.enabled) {
    const subX = Math.round(width / 2);
    const clampedYPercent = Math.max(
      subtitleStyle.safeMarginPercent + 4,
      Math.min(100 - subtitleStyle.safeMarginPercent - 4, subtitleStyle.offsetYPercent)
    );
    const subY = Math.round((clampedYPercent / 100) * height);
    const maxChars = width > height ? 44 : 26;
    const highlightSet = new Set(
      subtitles.flatMap((s) => s.highlightedWords.map((w) => w.toLowerCase().replace(/[.,!?¿¡;:]/g, '')))
    );

    for (const cue of subtitles) {
      if (!cue.text.trim() || cue.timelineEnd <= cue.timelineStart) continue;
      const wrapped = wrapLines(cue.text, subtitleStyle.maxLines, maxChars);
      let formatted = escapeAssText(wrapped);

      if (subtitleStyle.preset === 'palabras_destacadas') {
        const cueHighlights = new Set([
          ...cue.highlightedWords.map((w) => w.toLowerCase().replace(/[.,!?¿¡;:]/g, '')),
          ...highlightSet,
        ]);
        formatted = formatted
          .split(' ')
          .map((token) => {
            const norm = token.toLowerCase().replace(/\\N/g, '').replace(/[.,!?¿¡;:]/g, '');
            if (norm.length >= 3 && cueHighlights.has(norm)) {
              return `{\\c${highlightAss}\\b1}${token}{\\c${primaryColor}}`;
            }
            return token;
          })
          .join(' ');
      }

      const tagPrefix = `{\\an5\\pos(${subX},${subY})}`;
      events.push(
        `Dialogue: 1,${formatAssTime(cue.timelineStart)},${formatAssTime(cue.timelineEnd)},Subtitle,,0,0,0,,${tagPrefix}${formatted}`
      );
    }
  }

  if (titlesEnabled) {
    const centerX = Math.round(width / 2);
    for (const title of titles) {
      if (!title.enabled || !title.text.trim() || title.timelineEnd <= title.timelineStart) continue;
      const y = resolveNonCollidingTitleY(title.position, subtitleStyle.enabled, subtitleStyle.offsetYPercent, height);
      const tColor = hexToAssColor(title.color || '#FFFFFF', 1);
      const tFont = title.fontFamily || fontName;
      const safeText = escapeAssText(title.text.trim());
      const motionTag =
        title.animation === 'slide'
          ? `\\move(${centerX},${y + Math.round(28 * scaleFactor)},${centerX},${y},0,260)\\fad(220,240)`
          : `\\pos(${centerX},${y})\\fad(260,260)`;

      events.push(
        `Dialogue: 2,${formatAssTime(title.timelineStart)},${formatAssTime(title.timelineEnd)},TitleMain,,0,0,0,,{\\an5\\fn${tFont}\\c${tColor}${motionTag}}${safeText}`
      );

      if (title.subtitleText && title.subtitleText.trim()) {
        const subY = y + Math.round(titleFontSize * 1.15);
        const safeSub = escapeAssText(title.subtitleText.trim());
        events.push(
          `Dialogue: 2,${formatAssTime(title.timelineStart)},${formatAssTime(title.timelineEnd)},TitleSub,,0,0,0,,{\\an5\\fn${tFont}\\pos(${centerX},${subY})\\fad(260,260)}${safeSub}`
        );
      }
    }
  }

  return header + events.join('\n') + '\n';
}
