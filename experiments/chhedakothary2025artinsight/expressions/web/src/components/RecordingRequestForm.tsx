import { useState } from 'react';
import { RECORDING_REQUESTS, type Artwork, type RecordingRequest } from '../../../shared/types';

/**
 * Process 3, step 1: artwork_photo -> [human_1 specify] -> recording_request (categorical).
 * After choosing, human_1 passes the recorder link to human_2.
 */
export function RecordingRequestForm({ artwork: a, onChange }: { artwork: Artwork; onChange: (r: RecordingRequest) => void }) {
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}${location.pathname}#/record/${a.id}`;
  return (
    <div className="card recording-request">
      <h3>Ask for a recording</h3>
      <p className="muted small">Choose what the recorder (for example the artist) should talk about.</p>
      <div className="chips" role="radiogroup">
        {(Object.keys(RECORDING_REQUESTS) as RecordingRequest[]).map((k) => (
          <button
            key={k}
            role="radio"
            aria-checked={a.recording_request === k}
            className={`chip ${a.recording_request === k ? 'on' : ''}`}
            onClick={() => onChange(k)}
            disabled={a.busy === 'transcribe'}
          >
            {RECORDING_REQUESTS[k]}
          </button>
        ))}
      </div>
      {a.recording_request && (
        <div className="share">
          <p className="small">Send this link to the recorder:</p>
          <div className="row">
            <input readOnly value={link} onFocus={(e) => e.target.select()} />
            <button
              className="secondary"
              onClick={() => {
                void navigator.clipboard?.writeText(link);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
            <a className="button secondary" href={link} target="_blank" rel="noreferrer">
              Open
            </a>
          </div>
          {!a.audio_recording && <p className="muted small">Waiting for a recording…</p>}
        </div>
      )}
    </div>
  );
}
