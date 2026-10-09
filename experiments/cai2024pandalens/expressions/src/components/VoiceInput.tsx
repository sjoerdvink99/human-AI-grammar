// Human "specify" by voice: records audio (the *_audio representation) and transcribes it with model_4.
import { useEffect, useRef, useState } from 'react';
import { blobToBase64, type VoiceResult } from '../api.ts';
import { Model4Translate, speechSupported } from './speech.ts';

interface Props {
  prompt?: string;
  submitLabel?: string;
  busy?: boolean;
  autoStart?: boolean;
  onSubmit: (v: VoiceResult) => void | Promise<void>;
  onActivity?: () => void; // called when the user starts interacting
  compact?: boolean;
}

type Phase = 'idle' | 'recording' | 'review' | 'typing';

export function VoiceInput({ prompt, submitLabel = 'Send', busy, autoStart, onSubmit, onActivity, compact }: Props) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [live, setLive] = useState('');
  const [result, setResult] = useState<VoiceResult | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stt = useRef<Model4Translate | null>(null);
  const stream = useRef<MediaStream | null>(null);

  const cleanup = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };
  useEffect(() => () => {
    void stt.current?.stop();
    cleanup();
  }, []);

  const start = async () => {
    onActivity?.();
    setError(null);
    setResult(null);
    setLive('');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = s;
      const mr = new MediaRecorder(s);
      chunks.current = [];
      mr.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      mr.start();
      rec.current = mr;
    } catch {
      setError('No microphone available — type instead.');
      setPhase('typing');
      return;
    }
    if (speechSupported()) {
      stt.current = new Model4Translate((f, i) => setLive((f + ' ' + i).trim()));
      stt.current.start();
    }
    setPhase('recording');
  };

  useEffect(() => {
    if (autoStart) void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stop = async () => {
    const mr = rec.current;
    const blob = await new Promise<Blob | null>((resolve) => {
      if (!mr || mr.state === 'inactive') return resolve(null);
      mr.onstop = () => resolve(new Blob(chunks.current, { type: mr.mimeType }));
      mr.stop();
    });
    const transcript = stt.current ? await stt.current.stop() : '';
    if (stt.current?.error) setError(stt.current.error);
    cleanup();
    const audio = blob ? await blobToBase64(blob) : null;
    setAudioUrl(blob ? URL.createObjectURL(blob) : null);
    setResult({ transcript, audio, mime: blob?.type ?? null });
    setPhase('review');
    if (!speechSupported()) setError('This browser cannot transcribe speech; please type what you said.');
  };

  const send = async (v: VoiceResult) => {
    await onSubmit(v);
    setPhase('idle');
    setResult(null);
    setTyped('');
    setLive('');
  };

  const needsTyping = phase === 'typing' || (phase === 'review' && !result?.transcript);

  return (
    <div className={`voice ${compact ? 'compact' : ''}`}>
      {prompt && <div className="voice-prompt">{prompt}</div>}
      {phase === 'idle' && (
        <div className="row">
          <button className="mic" onClick={start} disabled={busy}>🎙 Record</button>
          <button className="link" onClick={() => { onActivity?.(); setPhase('typing'); }} disabled={busy}>type instead</button>
        </div>
      )}
      {phase === 'recording' && (
        <div className="row">
          <button className="mic recording" onClick={stop}>■ Stop</button>
          <span className="live">{live || (speechSupported() ? 'Listening…' : 'Recording…')}</span>
        </div>
      )}
      {phase === 'review' && result && (
        <div className="review">
          {audioUrl && <audio controls src={audioUrl} />}
          {result.transcript && <blockquote>“{result.transcript}”</blockquote>}
        </div>
      )}
      {needsTyping && (
        <textarea value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="What you said…" rows={2} autoFocus />
      )}
      {(phase === 'review' || phase === 'typing') && (
        <div className="row">
          <button
            className="primary"
            disabled={busy || !(result?.transcript || typed.trim())}
            onClick={() => send(result?.transcript ? result : { transcript: typed.trim(), audio: result?.audio ?? null, mime: result?.mime ?? null })}
          >
            {busy ? 'Working…' : submitLabel}
          </button>
          <button onClick={() => { setPhase('idle'); setResult(null); }} disabled={busy}>Retake</button>
        </div>
      )}
      {error && <div className="error small">{error}</div>}
    </div>
  );
}
