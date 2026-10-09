import { useRef, useState } from 'react';
import { post } from '../api';
import { EmotionPicker, ErrorNote, GenButton, Step, Svg, useAsync } from '../components';
import { clearAfter } from '../session';
import type { StageProps } from './Process1';

interface Props extends StageProps {
  /** spoken_meditation_1 — kept in memory only (object URL). */
  audioUrl: string | null;
  setAudioUrl: (u: string | null) => void;
}

/** Process 4 — choose an image, generate the meditation, review it, record it, check in on emotions. */
export default function Process4({ s, update, audioUrl, setAudioUrl }: Props) {
  const med = useAsync();
  const chosen = s.dreamImages.find((im) => im.id === s.chosenDreamImageId);
  const [notes, setNotes] = useState(s.textReview?.notes ?? '');

  /** [model_1 generate]~ meditation_text_1 */
  const generate = () =>
    med.run(async () => {
      if (!chosen) return;
      const { meditationText } = await post<{ meditationText: string }>('/api/meditation', {
        chosenImagePrompt: chosen.prompt,
        chosenImageSvg: chosen.svg,
        dreamScene: s.dreamScene,
        initialEmotions: s.initialEmotions,
        reprocessInstruction: s.reprocessInstruction,
        reprocessedEnding: s.reprocessedEnding,
      });
      setAudioUrl(null);
      update({ ...clearAfter('chosenDreamImageId'), meditationText });
      setNotes('');
    });

  const rounds = [...new Set(s.dreamImages.map((im) => im.round))].sort((a, b) => b - a);

  return (
    <>
      <Step who="dreamer" op="select" title="Pick the picture of your new dream" done={!!chosen}>
        {rounds.map((r) => (
          <div key={r} className="round">
            <div className="caption">Round {r}</div>
            <div className="gallery pickable">
              {s.dreamImages
                .filter((im) => im.round === r)
                .map((im) => (
                  <button
                    key={im.id}
                    className={`pick ${im.id === s.chosenDreamImageId ? 'on' : ''}`}
                    aria-pressed={im.id === s.chosenDreamImageId}
                    onClick={() => {
                      if (im.id === s.chosenDreamImageId) return;
                      setAudioUrl(null);
                      update({ ...clearAfter('imageFeedback'), chosenDreamImageId: im.id });
                    }}
                  >
                    <Svg svg={im.svg} />
                  </button>
                ))}
            </div>
          </div>
        ))}
      </Step>

      {chosen && (
        <Step who="model_1" op="generate ~" title="Guided meditation script" done={!!s.meditationText}>
          <GenButton busy={med.busy} onClick={generate} label="Write the meditation" regenerate={!!s.meditationText} />
          <ErrorNote error={med.error} />
          {s.meditationText && (
            <div className="meditation">
              <Svg svg={chosen.svg} className="thumb" />
              <p className="prose script">{s.meditationText}</p>
            </div>
          )}
        </Step>
      )}

      {s.meditationText && (
        <Step who="guide" op="evaluate" title="Review the script before reading it" done={!!s.textReview?.approved}>
          <textarea
            rows={2}
            value={notes}
            placeholder="Review notes (tone, pacing, anything to watch for while reading)"
            onChange={(e) => setNotes(e.target.value)}
          />
          <div className="row">
            <button className="primary" onClick={() => update({ textReview: { approved: true, notes } })}>
              ✓ Approve script
            </button>
            <button className="secondary" onClick={() => update({ textReview: { approved: false, notes } })}>
              ✗ Not suitable
            </button>
            {s.textReview && (
              <span className={`verdict ${s.textReview.approved ? 'ok' : 'bad'}`}>
                {s.textReview.approved ? 'Approved' : 'Not approved — regenerate the script above'}
              </span>
            )}
          </div>
        </Step>
      )}

      {s.textReview?.approved && (
        <Step who="guide" op="generate" title="Record the meditation aloud" done={!!audioUrl}>
          <Recorder audioUrl={audioUrl} setAudioUrl={setAudioUrl} />
        </Step>
      )}

      {audioUrl && (
        <Step who="dreamer" op="select" title="After listening — how do you feel now?" done={s.reviewEmotions.length > 0}>
          <EmotionPicker value={s.reviewEmotions} onChange={(reviewEmotions) => update({ reviewEmotions })} />
        </Step>
      )}
    </>
  );
}

function Recorder({ audioUrl, setAudioUrl }: { audioUrl: string | null; setAudioUrl: (u: string | null) => void }) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);

  const start = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setAudioUrl(URL.createObjectURL(new Blob(chunks, { type: mr.mimeType })));
      };
      mr.start();
      rec.current = mr;
      setRecording(true);
    } catch (e) {
      setError('Microphone unavailable: ' + (e instanceof Error ? e.message : String(e)) + '. You can upload a recording instead.');
    }
  };
  const stop = () => {
    rec.current?.stop();
    setRecording(false);
  };

  return (
    <div className="recorder">
      <div className="row">
        {!recording ? (
          <button className="primary" onClick={start}>
            ● {audioUrl ? 'Record again' : 'Start recording'}
          </button>
        ) : (
          <button className="danger" onClick={stop}>
            ■ Stop recording <span className="rec-dot" />
          </button>
        )}
        <label className="secondary upload">
          Upload audio
          <input
            type="file"
            accept="audio/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setAudioUrl(URL.createObjectURL(f));
            }}
          />
        </label>
      </div>
      {error && <div className="error">⚠ {error}</div>}
      {audioUrl && <audio controls src={audioUrl} />}
    </div>
  );
}
