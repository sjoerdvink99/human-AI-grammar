import { useMemo, useState } from 'react';
import type { SceneRecording, SpeechLabel } from '../types';
import { SPEECH_LABELS, SPEECH_LABEL_HINTS } from '../../shared/labels';
import { selectUndefinedUtterances, applySpeechLabels } from '../pipeline/compose';
import { SceneTable } from './SceneTable';

/**
 * Process 3: [tool_1 select] undefined utterances -> [human assign] labels ->
 * [tool_1 modify] recordings.
 */
export function UndefinedSpeechPanel({
  recordings,
  onApply,
  onDelete,
}: {
  recordings: SceneRecording[];
  onApply: (next: SceneRecording[]) => void;
  onDelete: (id: string) => void;
}) {
  const undefinedUtterances = useMemo(() => selectUndefinedUtterances(recordings), [recordings]);
  const [assigned, setAssigned] = useState<Record<string, SpeechLabel>>({}); // speech_labels_2 (in progress)
  const assignable = SPEECH_LABELS.filter((l) => l !== 'undefined');
  const nAssigned = undefinedUtterances.filter((u) => assigned[u.utteranceId]).length;
  const audioOf = (recId: string, uttId: string) =>
    recordings.find((r) => r.id === recId)?.utterances.find((u) => u.id === uttId)?.audioUrl;
  const highlight = new Set(undefinedUtterances.map((u) => u.utteranceId));

  return (
    <div className="review">
      <section>
        <h3>Undefined speech ({undefinedUtterances.length})</h3>
        {undefinedUtterances.length === 0 ? (
          <p className="ok">Every utterance has a label. You can synthesize the program.</p>
        ) : (
          <>
            <p className="hint">
              The model could not place these utterances in a category. Pick one for each — it becomes the event the
              program reacts to or the robot performs.
            </p>
            <ul className="undef-list">
              {undefinedUtterances.map((u) => {
                const audio = audioOf(u.recordingId, u.utteranceId);
                return (
                  <li key={u.utteranceId}>
                    <div className="undef-head">
                      <span className={`who ${u.speaker}`}>{u.speaker}</span>
                      <span className="quote">{u.text ? `“${u.text}”` : <em>(no transcript)</em>}</span>
                      <span className="muted">{recordings.find((r) => r.id === u.recordingId)?.name}</span>
                      {audio && <audio controls src={audio} />}
                    </div>
                    <div className="label-buttons">
                      {assignable.map((l) => (
                        <button
                          key={l}
                          title={SPEECH_LABEL_HINTS[l]}
                          className={assigned[u.utteranceId] === l ? 'chip say on' : 'chip say'}
                          onClick={() => setAssigned((a) => ({ ...a, [u.utteranceId]: l }))}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="row">
              <button
                className="primary"
                disabled={nAssigned === 0}
                onClick={() => {
                  onApply(applySpeechLabels(recordings, assigned));
                  setAssigned({});
                }}
              >
                Apply {nAssigned} label{nAssigned === 1 ? '' : 's'} to recordings
              </button>
            </div>
          </>
        )}
      </section>
      <section>
        <h3>Scene recordings ({recordings.length})</h3>
        {recordings.length === 0 && <p className="muted">No scenes yet — record one in Demonstrate.</p>}
        {recordings.map((r) => (
          <details key={r.id} open={recordings.length <= 2}>
            <summary>
              <strong>{r.name}</strong> <span className="muted">· {r.rows.length} events · {(r.durationMs / 1000).toFixed(0)}s</span>
              <button className="ghost small" onClick={() => onDelete(r.id)}>
                delete
              </button>
            </summary>
            <SceneTable recording={r} highlight={highlight} />
          </details>
        ))}
      </section>
    </div>
  );
}
