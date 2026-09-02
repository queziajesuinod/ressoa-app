import React from 'react';
import { Composition } from 'remotion';
import { CaptionReel } from './CaptionReel';
import { MotionReel } from './MotionReel';

// Duração/tamanho/fps vêm dos inputProps (o recorte varia), via calculateMetadata.
const calcMeta = ({ props }) => {
  const fps = Number(props.fps) || 30;
  const dur = Number(props.durationSeconds) || 10;
  return {
    durationInFrames: Math.max(1, Math.round(dur * fps)),
    fps,
    width: Number(props.width) || 1080,
    height: Number(props.height) || 1920,
  };
};

export const RemotionRoot = () => (
  <>
    {/* Camada de LEGENDA (transparente). */}
    <Composition
      id="CaptionReel"
      component={CaptionReel}
      durationInFrames={300}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{ words: [], tracks: [], style: {} }}
      calculateMetadata={calcMeta}
    />
    {/* Camada de MOTION GRAPHICS (transparente): tarjas, chips, barra de progresso. */}
    <Composition
      id="MotionReel"
      component={MotionReel}
      durationInFrames={300}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{ elements: [], style: {} }}
      calculateMetadata={calcMeta}
    />
  </>
);

export default RemotionRoot;
