import React from 'react';
import { Composition } from 'remotion';
import { createDefaultSettings } from '../shared/types';
import {
  MotionGraphicsComposition,
  type MotionGraphicsCompositionProps,
} from './MotionGraphicsComposition';

export interface AndresOverlayInputProps extends MotionGraphicsCompositionProps {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
}

const defaultSettings = createDefaultSettings('tutorial_educativo');

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="AndresMotionOverlay"
      component={MotionGraphicsComposition as unknown as React.FC<Record<string, unknown>>}
      durationInFrames={150}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{
        width: 1920,
        height: 1080,
        fps: 30,
        durationInFrames: 150,
        motionGraphics: [],
        motionGraphicsEnabled: true,
        subtitles: [],
        subtitleStyle: defaultSettings.subtitles,
        useRemotionSubtitles: true,
        fontBaseUrl: '',
        timeDomain: 'timeline',
      }}
      calculateMetadata={({ props }) => {
        const p = props as unknown as AndresOverlayInputProps;
        return {
          width: Math.max(16, Math.round(p.width || 1920)),
          height: Math.max(16, Math.round(p.height || 1080)),
          fps: Math.max(1, Math.round(p.fps || 30)),
          durationInFrames: Math.max(1, Math.round(p.durationInFrames || 150)),
        };
      }}
    />
  );
};
