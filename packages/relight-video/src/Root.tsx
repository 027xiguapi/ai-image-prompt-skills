import React from "react";
import { Composition } from "remotion";
import { RelightFilm } from "./RelightFilm";
import { DURATION, FPS, HEIGHT, WIDTH } from "./data";

export const RemotionRoot: React.FC = () => (
  <Composition
    id="RelightFilm"
    component={RelightFilm}
    durationInFrames={DURATION}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
  />
);
