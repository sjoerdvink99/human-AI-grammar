import type { Artwork, UseRecording } from '../../../shared/types';

/**
 * Process 3 output (audio_recording + transcript) shown to human_1, then
 * Process 4: [human_1 select] use_recording -> [model modify]~ (runs when 'use' is chosen).
 */
export function UseRecordingPanel({ artwork: a, onSelect }: { artwork: Artwork; onSelect: (v: UseRecording) => void }) {
  if (!a.audio_recording) return null;
  const canDecide = !!a.transcript && a.versions.length > 0 && !a.busy;
  return (
    <div className="card recording">
      <h3>Recording</h3>
      <audio controls src={a.audio_recording.url} />
      <p className="muted small">
        {a.audio_recording.durationSec.toFixed(1)} s · recorded {new Date(a.audio_recording.recordedAt).toLocaleString()}
      </p>
      <h4>Transcript</h4>
      {a.transcript ? <blockquote>{a.transcript}</blockquote> : <p className="muted">{a.busy === 'transcribe' ? 'Transcribing…' : '—'}</p>}

      {a.transcript && (
        <div className="decision">
          <p>Use this recording to revise the descriptions and questions?</p>
          <div className="row" role="radiogroup">
            <button role="radio" aria-checked={a.use_recording === 'use'} className="primary" disabled={!canDecide} onClick={() => onSelect('use')}>
              {a.use_recording === 'use' && a.busy !== 'modify' ? 'Revise again with recording' : 'Use recording'}
            </button>
            <button
              role="radio"
              aria-checked={a.use_recording === 'ignore'}
              className={a.use_recording === 'ignore' ? 'primary' : 'secondary'}
              disabled={!canDecide}
              onClick={() => onSelect('ignore')}
            >
              {a.use_recording === 'ignore' ? '✓ Ignored' : 'Ignore'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
