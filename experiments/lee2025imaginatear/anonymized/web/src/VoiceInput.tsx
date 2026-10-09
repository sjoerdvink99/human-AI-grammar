// Spoken instruction (r14 / r23 / r38 / r44 / r50, audio) → transcript via model_5 translate.
import { useRef, useState } from 'react';
import { speechSupported, startTranslateSpeech, type SpeechSession } from './speech';

export function VoiceInput({ transcript, onTranscript, disabled }: { transcript: string; onTranscript: (t: string) => void; disabled?: boolean }) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [typing, setTyping] = useState(!speechSupported());
  const session = useRef<SpeechSession | null>(null);

  const toggle = async () => {
    if (listening) {
      session.current?.stop();
      return;
    }
    setError('');
    onTranscript('');
    try {
      session.current = startTranslateSpeech(onTranscript);
      setListening(true);
      const text = await session.current.result;
      onTranscript(text);
    } catch (e) {
      setError(String((e as Error).message));
    } finally {
      setListening(false);
    }
  };

  return (
    <div className="voice">
      {!typing ? (
        <>
          <button className={`mic ${listening ? 'on' : ''}`} onClick={toggle} disabled={disabled}>
            {listening ? '■ Stop' : '🎤 Speak'}
          </button>
          <div className="transcript" title="model_5 translate: transcript">
            {transcript || <span className="muted">{listening ? 'Listening…' : 'Press Speak and say your instruction'}</span>}
          </div>
        </>
      ) : (
        <input
          className="transcript-input"
          placeholder="Type the instruction (speech unavailable)"
          value={transcript}
          onChange={(e) => onTranscript(e.target.value)}
          disabled={disabled}
        />
      )}
      <button className="link" onClick={() => setTyping(!typing)} disabled={!speechSupported() && typing}>
        {typing ? (speechSupported() ? 'use mic' : 'no mic support') : 'type instead'}
      </button>
      {error && <div className="error">{error}</div>}
    </div>
  );
}
