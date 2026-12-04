import React from "react";
import { Audio, Sequence, staticFile, useVideoConfig } from "remotion";
import { CLIPS, CLIP_FRAMES } from "./data";

/**
 * 音轨：持续的背景音乐 + 每次画面切换一声鼠标点击。
 * 音频文件由 scripts/build-audio.mjs 合成，放在 public/audio/。
 */
export const AudioTrack: React.FC = () => {
  const { fps } = useVideoConfig();
  const clickDurationInFrames = Math.round(0.085 * fps);

  return (
    <>
      <Audio src={staticFile("/audio/bgm.wav")} volume={0.75} />

      {CLIPS.map((clip, i) => (
        <Sequence
          key={`click-${clip.id}`}
          from={i * CLIP_FRAMES}
          durationInFrames={clickDurationInFrames}
          name={`click-${i + 1}`}
        >
          <Audio src={staticFile("/audio/click.wav")} volume={0.9} />
        </Sequence>
      ))}
    </>
  );
};
