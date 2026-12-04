import React from "react";
import {
  AbsoluteFill,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { CLIPS, CLIP_FRAMES, OVERLAP, WIDTH, HEIGHT, type Clip } from "./data";
import { AudioTrack } from "./AudioTrack";

const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
const mainSrc = (id: string) => staticFile(`/relight/skills/${id}.webp`);
const stillSrc = (id: string) => staticFile(`/relight/stills/${id}.webp`);

const Scene: React.FC<{ clip: Clip; index: number; isLast: boolean }> = ({ clip, index, isLast }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // 片段交叉淡入淡出
  const fadeIn = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: "clamp" });
  const fadeOut = isLast
    ? 1
    : interpolate(frame, [CLIP_FRAMES - 1, CLIP_FRAMES + OVERLAP], [1, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
  const opacity = fadeIn * fadeOut;

  // 缓慢 Ken Burns 推进
  const ken = interpolate(frame, [0, CLIP_FRAMES + OVERLAP], [1, 1.07], {
    extrapolateRight: "clamp",
  });

  // 参考卡入场：从下滑入 + 轻微放大
  const card = spring({ frame, fps, config: { damping: 200, mass: 0.6 } });
  const cardY = interpolate(card, [0, 1], [34, 0]);
  const cardScale = interpolate(card, [0, 1], [0.94, 1]);

  return (
    <AbsoluteFill style={{ opacity, backgroundColor: "#0a0a0a" }}>
      {/* 模糊铺底：用同一张打光图撑满竖屏，避免 4:3 主图上下留黑 */}
      <Img
        src={mainSrc(clip.id)}
        style={{
          position: "absolute",
          top: -60,
          left: -60,
          width: "calc(100% + 120px)",
          height: "calc(100% + 120px)",
          objectFit: "cover",
          filter: "blur(46px) brightness(0.42) saturate(1.25)",
          transform: `scale(${ken})`,
        }}
      />
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(to bottom, rgba(0,0,0,.42) 0%, rgba(0,0,0,.06) 36%, rgba(0,0,0,.14) 68%, rgba(0,0,0,.62) 100%)",
        }}
      />

      {/* 主画面：完整 4:3 人像，落在竖屏中下部，上方留给参考卡 */}
      <div
        style={{
          position: "absolute",
          top: 690,
          left: 0,
          width: WIDTH,
          height: 810,
          overflow: "hidden",
          boxShadow: "0 -14px 70px rgba(0,0,0,.38)",
          transform: `scale(${ken})`,
        }}
      >
        <Img src={mainSrc(clip.id)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      </div>

      {/* 悬浮参考卡：片名 + 电影剧照 + 年份·署名 */}
      <div
        style={{
          position: "absolute",
          top: 156 + cardY,
          left: 0,
          width: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          opacity: card,
          transform: `scale(${cardScale})`,
        }}
      >
        <div
          style={{
            fontFamily: FONT,
            fontSize: 56,
            fontWeight: 700,
            color: "#fff",
            letterSpacing: 2,
            textShadow: "0 3px 18px rgba(0,0,0,.55)",
          }}
        >
          {clip.film}
        </div>
        <div
          style={{
            marginTop: 26,
            width: 560,
            height: 330,
            borderRadius: 22,
            overflow: "hidden",
            boxShadow: "0 20px 60px rgba(0,0,0,.5), inset 0 0 0 1px rgba(255,255,255,.18)",
          }}
        >
          <Img src={stillSrc(clip.id)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </div>
        <div
          style={{
            marginTop: 20,
            fontFamily: FONT,
            fontSize: 26,
            color: "rgba(255,255,255,.92)",
            letterSpacing: 1,
            textShadow: "0 2px 12px rgba(0,0,0,.5)",
          }}
        >
          {clip.year ?? "—"} · {clip.by}
        </div>
      </div>

      {/* 底部：光型编号 + 进度点 */}
      <div
        style={{
          position: "absolute",
          bottom: 92,
          left: 0,
          width: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 18,
        }}
      >
        <div style={{ fontFamily: FONT, fontSize: 30, color: "rgba(255,255,255,.96)", letterSpacing: 2 }}>
          {String(index + 1).padStart(2, "0")} / {CLIPS.length} · {clip.name}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {CLIPS.map((_, i) => (
            <div
              key={i}
              style={{
                width: i === index ? 34 : 10,
                height: 4,
                borderRadius: 2,
                background: i === index ? "#fff" : "rgba(255,255,255,.35)",
              }}
            />
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const RelightFilm: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: "#0a0a0a" }}>
    <AudioTrack />
    {CLIPS.map((clip, i) => (
      <Sequence
        key={clip.id}
        from={i * CLIP_FRAMES}
        durationInFrames={CLIP_FRAMES + (i === CLIPS.length - 1 ? 0 : OVERLAP)}
      >
        <Scene clip={clip} index={i} isLast={i === CLIPS.length - 1} />
      </Sequence>
    ))}
  </AbsoluteFill>
);
