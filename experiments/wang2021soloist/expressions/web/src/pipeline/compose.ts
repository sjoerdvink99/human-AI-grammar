import type { Note, PitchFrame, Region, Track, Tutorial, Video } from '../types';

/** P1 tool_2 compose: video + stems + regions + notes → tutorial_1. */
export function composeTutorial(
  video: Video,
  voice: Track,
  instrument: Track,
  regions: Region[],
  notes: Note[],
  pitch: PitchFrame[],
  version = 1,
): Tutorial {
  return { version, video, voice, instrument, regions: [...regions].sort((a, b) => a.start - b.start), notes, pitch };
}

/** P2 human modify: produce tutorial_2 with edited regions_2; reference_notes_1 is carried forward unchanged. */
export function modifyTutorial(t: Tutorial, regions: Region[]): Tutorial {
  return { ...t, version: t.version + 1, regions: [...regions].sort((a, b) => a.start - b.start) };
}
