import { useRef, useState } from 'react';

type SR = { start(): void; stop(): void; continuous: boolean; interimResults: boolean; lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void; onerror: () => void };

/**
 * Records one clip (part of r5). While recording, the browser's speech recognizer (if any) listens too;
 * its text is handed to tool_3 as a fallback transcript.
 */
export default function Recorder({ onDone }: { onDone: (blob: Blob, liveTranscript: string) => void }) {
  const [recording, setRecording] = useState(false);
  const [live, setLive] = useState('');
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const sr = useRef<SR | null>(null);
  const text = useRef('');

  const start = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        onDone(new Blob(chunks, { type: mr.mimeType || 'audio/webm' }), text.current);
      };
      text.current = '';
      setLive('');
      const Ctor = (window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }).SpeechRecognition
        ?? (window as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition;
      if (Ctor) {
        const s = new Ctor();
        s.continuous = true;
        s.interimResults = true;
        s.lang = navigator.language || 'en-US';
        s.onresult = (e) => {
          let finalText = '';
          let interim = '';
          for (let i = 0; i < e.results.length; i++) {
            const r = e.results[i];
            if (r.isFinal) finalText += r[0].transcript + ' ';
            else interim += r[0].transcript;
          }
          text.current = finalText.trim();
          setLive((finalText + interim).trim());
        };
        s.onerror = () => undefined;
        s.start();
        sr.current = s;
      }
      mr.start();
      rec.current = mr;
      setRecording(true);
    } catch (e) {
      setError(`Microphone unavailable: ${(e as Error).message}`);
    }
  };

  const stop = () => {
    sr.current?.stop();
    sr.current = null;
    // give the recognizer a moment to deliver final results
    setTimeout(() => rec.current?.stop(), 400);
    setRecording(false);
  };

  return (
    <div className="recorder">
      {recording ? (
        <button className="danger" onClick={stop}>■ Stop</button>
      ) : (
        <button onClick={start}>● Record</button>
      )}
      {recording && <span className="live">{live || 'listening…'}</span>}
      {error && <span className="error">{error}</span>}
    </div>
  );
}
