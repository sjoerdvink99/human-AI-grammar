// tool_1 compose: build moment_context from the moment's parts.
import type { AudioType, Location, MomentContext, PhotoLabel } from './types.ts';

export function tool1ComposeMomentContext(p: {
  timestamp: number;
  location: Location | null;
  voiceTranscript: string;
  photoLabels: PhotoLabel[];
  ocrText: string;
  photoCaption: string;
  ambientCategory: AudioType | null;
}): MomentContext {
  return {
    timestamp: p.timestamp,
    timeText: new Date(p.timestamp).toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' }),
    location: p.location,
    voiceTranscript: p.voiceTranscript.trim(),
    photoLabels: [...p.photoLabels].sort((a, b) => b.score - a.score).slice(0, 10),
    ocrText: p.ocrText.trim(),
    photoCaption: p.photoCaption.trim(),
    ambientCategory: p.ambientCategory,
  };
}
