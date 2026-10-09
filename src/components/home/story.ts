import { notationLines } from "@/domain/grammar/formatter";
import { parseProcessOrThrow } from "@/domain/grammar/parser";

export const storyProcess = parseProcessOrThrow(`(prompt_1: instruction language)
-> [model generate]
-> (images_1: artifact visual)
-> [human select]
-> (image_1: artifact visual)
-> [tool extract]
-> (image_1) + (palette_1: artifact record)
-> [human modify]
-> (prompt_1)`);

export const storyLines = notationLines(storyProcess);

export const frames = ["representation", "transformation", "actors", "state", "loop", "expression"] as const;

export type Frame = (typeof frames)[number];

export const hasReached = (frame: Frame, target: Frame) => frames.indexOf(frame) >= frames.indexOf(target);

export const frameDurations: Record<Frame, number> = {
  representation: 1400,
  transformation: 2600,
  actors: 2800,
  state: 2800,
  loop: 4600,
  expression: 5200,
};
