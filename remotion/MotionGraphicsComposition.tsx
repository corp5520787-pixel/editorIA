import React from 'react';
import { AbsoluteFill, Sequence, useVideoConfig } from 'remotion';
import type { MotionGraphicItem, SubtitleCue, SubtitleStyle } from '../shared/types';
import { buildFontFaceCss } from './motionMath';
import { MotionGraphicSwitch, RemotionSubtitleCueOverlay } from './templates/Templates';

export type MotionGraphicsCompositionProps = {
  motionGraphics: MotionGraphicItem[];
  motionGraphicsEnabled: boolean;
  subtitles: SubtitleCue[];
  subtitleStyle: SubtitleStyle;
  useRemotionSubtitles: boolean;
  fontBaseUrl: string;
  /** Used in original-clip preview mode to match sourceStart/sourceEnd instead of timelineStart/timelineEnd */
  timeDomain?: 'timeline' | 'source';
  filterClipId?: string | null;
};

export const MotionGraphicsComposition: React.FC<MotionGraphicsCompositionProps> = ({
  motionGraphics,
  motionGraphicsEnabled,
  subtitles,
  subtitleStyle,
  useRemotionSubtitles,
  fontBaseUrl,
  timeDomain = 'timeline',
  filterClipId = null,
}) => {
  const { fps, durationInFrames } = useVideoConfig();

  const activeGraphics = motionGraphicsEnabled
    ? motionGraphics.filter((mg) => {
        if (!mg.enabled) return false;
        if (filterClipId && mg.clipId !== filterClipId) return false;
        const start = timeDomain === 'source' ? mg.sourceStart : mg.timelineStart;
        const end = timeDomain === 'source' ? mg.sourceEnd : mg.timelineEnd;
        return end > start + 0.05;
      })
    : [];

  const activeSubtitles =
    useRemotionSubtitles && subtitleStyle.enabled
      ? subtitles.filter((cue) => {
          if (!cue.text.trim()) return false;
          if (filterClipId && cue.clipId !== filterClipId) return false;
          const start = timeDomain === 'source' ? cue.sourceStart : cue.timelineStart;
          const end = timeDomain === 'source' ? cue.sourceEnd : cue.timelineEnd;
          return end > start + 0.05;
        })
      : [];

  return (
    <AbsoluteFill style={{ backgroundColor: 'transparent', overflow: 'hidden' }}>
      {fontBaseUrl && <style>{buildFontFaceCss(fontBaseUrl)}</style>}

      {activeGraphics.map((item) => {
        const startSec = timeDomain === 'source' ? item.sourceStart : item.timelineStart;
        const endSec = timeDomain === 'source' ? item.sourceEnd : item.timelineEnd;
        const from = Math.max(0, Math.round(startSec * fps));
        const dur = Math.max(1, Math.min(durationInFrames - from, Math.round((endSec - startSec) * fps)));
        if (from >= durationInFrames || dur <= 0) return null;

        return (
          <Sequence key={item.id} from={from} durationInFrames={dur} layout="none">
            <MotionGraphicSwitch item={item} durationInFrames={dur} />
          </Sequence>
        );
      })}

      {activeSubtitles.map((cue) => {
        const startSec = timeDomain === 'source' ? cue.sourceStart : cue.timelineStart;
        const endSec = timeDomain === 'source' ? cue.sourceEnd : cue.timelineEnd;
        const from = Math.max(0, Math.round(startSec * fps));
        const dur = Math.max(1, Math.min(durationInFrames - from, Math.round((endSec - startSec) * fps)));
        if (from >= durationInFrames || dur <= 0) return null;

        return (
          <Sequence key={cue.id} from={from} durationInFrames={dur} layout="none">
            <RemotionSubtitleCueOverlay cue={cue} style={subtitleStyle} durationInFrames={dur} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
