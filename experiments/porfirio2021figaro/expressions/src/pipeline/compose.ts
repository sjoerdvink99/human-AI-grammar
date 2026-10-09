import type {
  GestureLabel,
  SceneRecording,
  SceneRow,
  SpeechLabel,
  SpeechLabelEntry,
  TrackedMotion,
  Transcript,
  UndefinedUtterance,
  Utterance,
} from '../types';
import { uid } from './geometry';

/**
 * [tool_1 compose] tracked_motions_1 + gesture_labels_1 + transcripts_1 + speech_labels_1 -> scene_recordings_1
 * Merges the labeled streams into one time-ordered table for the scene.
 */
export function composeScene(input: {
  name: string;
  durationMs: number;
  trackedMotions: TrackedMotion[];
  gestureLabels: GestureLabel[];
  transcripts: Transcript[];
  speechLabels: SpeechLabelEntry[];
  utterances: Utterance[];
}): SceneRecording {
  const labelOf = new Map(input.speechLabels.map((l) => [l.utteranceId, l.label]));
  const rows: SceneRow[] = [
    ...input.trackedMotions.map(
      (m): SceneRow => ({ t: m.tStart, actor: m.figurine, kind: 'move', value: m.to, path: m.path }),
    ),
    ...input.gestureLabels.map((g): SceneRow => ({ t: g.t, actor: 'robot', kind: 'gesture', value: g.gesture })),
    ...input.transcripts.map(
      (tr): SceneRow => ({
        t: tr.t,
        actor: tr.speaker,
        kind: 'say',
        value: labelOf.get(tr.utteranceId) ?? 'undefined',
        text: tr.text,
        utteranceId: tr.utteranceId,
      }),
    ),
  ].sort((a, b) => a.t - b.t);
  return {
    id: uid('scene'),
    name: input.name,
    createdAt: Date.now(),
    durationMs: input.durationMs,
    rows,
    transcripts: input.transcripts,
    speechLabels: input.speechLabels,
    utterances: input.utterances,
  };
}

/** [tool_1 select] -> undefined_utterances_1 : every utterance labeled 'undefined'. */
export function selectUndefinedUtterances(recordings: SceneRecording[]): UndefinedUtterance[] {
  const out: UndefinedUtterance[] = [];
  for (const r of recordings) {
    const label = new Map(r.speechLabels.map((l) => [l.utteranceId, l.label]));
    for (const t of r.transcripts) {
      if ((label.get(t.utteranceId) ?? 'undefined') === 'undefined')
        out.push({ recordingId: r.id, utteranceId: t.utteranceId, speaker: t.speaker, text: t.text });
    }
  }
  return out;
}

/**
 * [tool_1 modify] scene_recordings_1 + speech_labels_2 -> scene_recordings_2
 * Writes human-assigned labels into the recordings' speech labels and say rows.
 */
export function applySpeechLabels(
  recordings: SceneRecording[],
  assigned: Record<string, SpeechLabel>,
): SceneRecording[] {
  return recordings.map((r) => {
    const touched = r.transcripts.some((t) => assigned[t.utteranceId]);
    if (!touched) return r;
    return {
      ...r,
      speechLabels: r.speechLabels.map((l) =>
        assigned[l.utteranceId] ? { ...l, label: assigned[l.utteranceId] } : l,
      ),
      rows: r.rows.map((row) =>
        row.kind === 'say' && row.utteranceId && assigned[row.utteranceId]
          ? { ...row, value: assigned[row.utteranceId] }
          : row,
      ),
    };
  });
}
