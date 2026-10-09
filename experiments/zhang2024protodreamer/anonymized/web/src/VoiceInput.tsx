import { useRef, useState } from 'react';

interface Props {
  /** r4: recorded audio (object URL) */
  audioUrl: string | null;
  onAudio: (url: string | null) => void;
  /** r5: transcript produced by tool_2 */
  transcript: string;
  onTranscript: (t: string) => void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SR: any = typeof window !== 'undefined' ? ((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition) : undefined;

/**
 * human specify -> r4 (voice clip, MediaRecorder)
 * tool_2 translate r4 -> r5 (speech-to-text via the browser's speech recognition, run while recording)
 */
export function VoiceInput({ audioUrl, onAudio, transcript, onTranscript }: Props) {
  const [recording, setRecording] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const srRef = useRef<any>(null);

  const start = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        onAudio(URL.createObjectURL(new Blob(chunks, { type: rec.mimeType })));
      };
      rec.start();
      recRef.current = rec;
    } catch (e) {
      setError('Microphone unavailable: ' + (e instanceof Error ? e.message : String(e)));
      return;
    }
    onTranscript('');
    if (SR) {
      const sr = new SR();
      sr.continuous = true;
      sr.interimResults = true;
      sr.lang = 'en-US';
      sr.onresult = (ev: any) => {
        let fin = '';
        let int = '';
        for (let i = 0; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r.isFinal) fin += r[0].transcript + ' ';
          else int += r[0].transcript;
        }
        setInterim(int);
        onTranscript(fin.trim());
      };
      sr.onerror = (ev: any) => setError('Speech recognition: ' + ev.error);
      sr.start();
      srRef.current = sr;
    }
    setRecording(true);
  };

  const stop = () => {
    recRef.current?.stop();
    srRef.current?.stop();
    setRecording(false);
    setInterim('');
  };

  return (
    <div className="voice">
      <div className="row">
        {!recording ? (
          <button className="primary" onClick={start}>
            ● Record description
          </button>
        ) : (
          <button className="danger" onClick={stop}>
            ■ Stop
          </button>
        )}
        {recording && <span className="pulse">listening…</span>}
        {audioUrl && !recording && <audio controls src={audioUrl} />}
      </div>
      {error && <div className="error">{error}</div>}
      {SR && !error ? (
        <div className="transcript" aria-label="Transcript (r5)">
          {transcript || interim ? (
            <>
              {transcript} <span className="interim">{interim}</span>
            </>
          ) : (
            <span className="muted">Transcript appears here as you speak.</span>
          )}
        </div>
      ) : (
        <>
          <div className="muted small">
            {SR ? 'Speech recognition failed.' : 'This browser has no speech recognition (try Chrome).'} Type what you said instead:
          </div>
          <textarea value={transcript} onChange={(e) => onTranscript(e.target.value)} rows={3} />
        </>
      )}
    </div>
  );
}
