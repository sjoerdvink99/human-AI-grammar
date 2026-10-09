// human specify (instruction audio) + model_1 translate (audio -> language).
import { useRef, useState } from 'react';
import { recognitionSupported, startCapture, type Capture } from '../speech.ts';

export function VoiceInput({ onTranscript, disabled, disabledReason, label }: {
  onTranscript: (text: string) => void;
  disabled?: boolean;
  disabledReason?: string;
  label: string;
}) {
  const [recording, setRecording] = useState(false);
  const [interim, setInterim] = useState('');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const cap = useRef<Capture | null>(null);

  const toggle = async () => {
    setErr(null);
    if (!recording) {
      setInterim('');
      try {
        cap.current = await startCapture(setInterim);
        setRecording(true);
      } catch (e) {
        setErr(String(e));
      }
    } else {
      setRecording(false);
      const res = await cap.current!.stop();
      cap.current = null;
      if (res.audio) setAudioUrl(URL.createObjectURL(res.audio));
      if (res.transcript) onTranscript(res.transcript);
      else setErr(recognitionSupported ? 'Nothing was recognised — try again or type below.' : 'Speech recognition is not available in this browser — type the request below.');
    }
  };

  return (
    <div className="voice">
      <button className={`mic ${recording ? 'on' : ''}`} disabled={disabled && !recording} onClick={toggle} title={disabled ? disabledReason : ''}>
        {recording ? '■ Stop' : '🎙 ' + label}
      </button>
      {disabled && disabledReason && !recording && <div className="muted small">{disabledReason}</div>}
      {recording && <div className="interim">{interim || 'Listening…'}</div>}
      {audioUrl && !recording && <audio className="clip" src={audioUrl} controls />}
      <form className="typed" onSubmit={(e) => { e.preventDefault(); if (typed.trim() && !disabled) { onTranscript(typed.trim()); setTyped(''); } }}>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="…or type the spoken request" disabled={disabled} />
        <button type="submit" disabled={disabled || !typed.trim()}>Send</button>
      </form>
      {err && <div className="error small">{err}</div>}
    </div>
  );
}
