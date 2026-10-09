// human specify (… _speech: instruction audio) → model_1 translate (… _command: instruction language).
// Press the mic, speak; the transcript is submitted automatically when recognition ends.
// A text field doubles as fallback when the browser has no speech recognition.
import { useEffect, useRef, useState } from 'react';
import { isRecognitionSupported, transcribe, type TranscribeHandle } from '../speech';

export function VoicePanel(props: {
  prompt: string;
  placeholder: string;
  disabled?: boolean;
  busy?: boolean;
  onCommand: (text: string) => void;
}) {
  const [listening, setListening] = useState(false);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const handle = useRef<TranscribeHandle | null>(null);
  const supported = isRecognitionSupported();

  useEffect(() => () => handle.current?.stop(), []);

  const start = () => {
    setErr(null);
    setText('');
    setListening(true);
    handle.current = transcribe({
      onInterim: setText,
      onFinal: (t) => {
        setText(t);
        props.onCommand(t);
      },
      onError: setErr,
      onEnd: () => setListening(false),
    });
  };
  const stop = () => handle.current?.stop();

  const submit = () => {
    if (text.trim()) props.onCommand(text.trim());
  };

  return (
    <div className={`voice ${props.disabled ? 'disabled' : ''}`}>
      <div className="voice-prompt">{props.prompt}</div>
      <div className="voice-row">
        <button
          className={`mic ${listening ? 'on' : ''}`}
          disabled={props.disabled || props.busy || !supported}
          onClick={listening ? stop : start}
          title={supported ? (listening ? 'Stop listening' : 'Speak') : 'Speech recognition unavailable in this browser'}
        >
          {listening ? '■' : '🎤'}
        </button>
        <input
          value={text}
          disabled={props.disabled || props.busy}
          placeholder={listening ? 'Listening…' : props.placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        <button className="send" disabled={props.disabled || props.busy || !text.trim()} onClick={submit}>
          {props.busy ? '…' : 'Send'}
        </button>
      </div>
      {!supported && <div className="hint">No speech recognition in this browser (try Chrome/Edge). Type the command instead.</div>}
      {err && <div className="error">{err}</div>}
    </div>
  );
}

/** Shows a record-medium representation (a request) as labelled fields. */
export function RecordView({ title, record }: { title: string; record: object | null }) {
  if (!record) return null;
  return (
    <div className="record">
      <div className="record-title">{title}</div>
      <dl>
        {Object.entries(record).map(([k, v]) => {
          const shown = Array.isArray(v)
            ? v.map((x) => (typeof x === 'object' ? Object.values(x).filter(Boolean).join(': ') : String(x))).join(', ') || '—'
            : v === null || v === '' ? '—' : String(v);
          return (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{shown}</dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

export function Status({ busy, error }: { busy: string | null; error: string | null }) {
  if (busy) return <div className="status"><span className="spinner" /> {busy}</div>;
  if (error) return <div className="error">{error}</div>;
  return null;
}
