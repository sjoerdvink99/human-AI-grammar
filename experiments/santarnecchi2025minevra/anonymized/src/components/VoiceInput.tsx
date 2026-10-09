import { useEffect, useRef, useState } from 'react';

// Minimal typing for the Web Speech API (not in lib.dom for all browsers).
interface SR {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type SRCtor = new () => SR;

function getRecognizer(): SRCtor | null {
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Process 1 — (r1: instruction audio) -> [tool_5 translate] -> (r2: instruction language).
 * Speech recognition is the browser's Web Speech API. A typed fallback appears when it is unavailable.
 */
export function VoiceInput({ utterance, onUtterance }: { utterance: string; onUtterance: (t: string) => void }) {
  const Ctor = getRecognizer();
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');
  const [typed, setTyped] = useState('');
  const [showTyped, setShowTyped] = useState(!Ctor);
  const rec = useRef<SR | null>(null);

  useEffect(() => () => rec.current?.stop(), []);

  const start = () => {
    if (!Ctor) return;
    setError('');
    setInterim('');
    const r = new Ctor();
    r.lang = navigator.language || 'en-US';
    r.interimResults = true;
    r.continuous = false;
    let finalText = '';
    r.onresult = (e) => {
      let live = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else live += res[0].transcript;
      }
      setInterim(finalText + live);
    };
    r.onerror = (e) => setError(e.error === 'not-allowed' ? 'Microphone permission denied.' : `Speech error: ${e.error}`);
    r.onend = () => {
      setListening(false);
      setInterim('');
      if (finalText.trim()) onUtterance(finalText.trim()); // r2_1
    };
    rec.current = r;
    r.start();
    setListening(true);
  };

  const stop = () => rec.current?.stop();

  return (
    <section className="card">
      <h2>
        <span className="step">1</span> Say what you want
      </h2>
      <div className="voice-row">
        <button
          className={`mic ${listening ? 'on' : ''}`}
          disabled={!Ctor}
          onClick={listening ? stop : start}
          title={Ctor ? 'Hold a short spoken request, e.g. “a cosy reading lamp”' : 'Speech recognition not supported in this browser'}
        >
          {listening ? '■ Stop' : '🎙 Speak'}
        </button>
        <div className="transcript" aria-live="polite">
          {listening ? (
            <span className="interim">{interim || 'Listening…'}</span>
          ) : utterance ? (
            <>“{utterance}”</>
          ) : (
            <span className="muted">No request yet</span>
          )}
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {!Ctor && <p className="muted small">Speech recognition isn’t available in this browser (try Chrome or Safari). Type the request instead.</p>}
      {showTyped ? (
        <form
          className="typed"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) onUtterance(typed.trim());
            setTyped('');
          }}
        >
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type a request, e.g. a red armchair" />
          <button type="submit">Use</button>
        </form>
      ) : (
        <button className="link small" onClick={() => setShowTyped(true)}>
          Type instead
        </button>
      )}
    </section>
  );
}
