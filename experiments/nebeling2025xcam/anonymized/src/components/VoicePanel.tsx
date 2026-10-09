import { useRef, useState } from 'react';
import type { CommandSelection } from '../design/types';
import { speechSupported, transcribe, type TranscribeHandle } from '../tools/tool2';

/**
 * P4 — [human specify] r8 (speech) → [tool_2 translate] r9 (transcript).
 * The transcript is handed to the parent, which runs tool_1 extract/modify.
 */
export function VoicePanel({ onTranscript, last }: { onTranscript: (r9: string, spoken: boolean) => void; last: { r9: string; r10: CommandSelection | null } | null }) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const handle = useRef<TranscribeHandle | null>(null);
  const supported = speechSupported();

  const start = () => {
    setError(null);
    setInterim('');
    handle.current = transcribe({
      onInterim: setInterim,
      onFinal: (t) => onTranscript(t, true),
      onError: (m) => setError(m),
      onEnd: () => setListening(false),
    });
    if (handle.current) setListening(true);
  };

  return (
    <div className="form">
      <div className="row">
        <button className={listening ? 'rec' : 'primary'} disabled={!supported} onClick={() => (listening ? handle.current?.stop() : start())}>
          {listening ? '■ Stop' : '🎙 Speak'}
        </button>
        {!supported && <span className="muted small">No speech API in this browser — type below.</span>}
      </div>
      {listening && <div className="interim">{interim || 'Listening…'}</div>}
      {error && <div className="error">{error}</div>}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.trim()) onTranscript(typed.trim(), false);
          setTyped('');
        }}
      >
        <input placeholder='e.g. "zoom in", "go to Harrow"' value={typed} onChange={(e) => setTyped(e.target.value)} />
        <button type="submit">Run</button>
      </form>
      {last && (
        <div className="trace small">
          <div>
            <span className="tag">r9</span> “{last.r9}”
          </div>
          <div>
            <span className="tag">r10</span>{' '}
            {last.r10 ? <code>{JSON.stringify(last.r10)}</code> : <span className="error">No command recognised — nothing changed.</span>}
          </div>
        </div>
      )}
      <details className="small muted">
        <summary>Commands</summary>
        zoom in/out [n] · pan/move north|south|east|west · go to &lt;site&gt; · highest / lowest point · &lt;colormap&gt; colours · show/hide contours|hillshade|sites · reset
      </details>
    </div>
  );
}
