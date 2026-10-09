import { useEffect, useRef, useState } from 'react';
import { RECORDING_REQUESTS } from '../../../shared/types';
import { api, useArtwork } from '../api';
import { toWav16k } from '../wav';

/**
 * Process 3, step 2: artwork_photo + recording_request -> [human_2 generate] -> audio_recording.
 * The recorder sees the artwork and the request, records with the microphone (or uploads a file),
 * reviews the take, and sends it. The server then runs [tool translate] -> transcript.
 */
export function RecorderPage({ id }: { id: string }) {
  const { artwork: a, setArtwork, loadError } = useArtwork(id);
  const [recording, setRecording] = useState(false);
  const [take, setTake] = useState<Blob | null>(null);
  const [takeUrl, setTakeUrl] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    if (!take) return setTakeUrl(null);
    const u = URL.createObjectURL(take);
    setTakeUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [take]);

  useEffect(() => {
    if (!recording) return;
    const start = Date.now();
    const t = setInterval(() => setElapsed((Date.now() - start) / 1000), 200);
    return () => clearInterval(t);
  }, [recording]);

  async function start() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setTake(new Blob(chunks, { type: mr.mimeType }));
      };
      mr.start();
      rec.current = mr;
      setTake(null);
      setSent(false);
      setRecording(true);
    } catch (e) {
      setError(`Microphone unavailable: ${(e as Error).message}`);
    }
  }

  function stop() {
    rec.current?.stop();
    setRecording(false);
  }

  async function send() {
    if (!take) return;
    setSending(true);
    setError(null);
    try {
      const { wav } = await toWav16k(take);
      setArtwork(await api.uploadRecording(id, wav));
      setSent(true);
      setTake(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  if (loadError) return <main className="center error">{loadError}</main>;
  if (!a) return <main className="center">Loading…</main>;

  return (
    <div className="app recorder">
      <header className="topbar">
        <span className="brand">
          System X <span>· recorder</span>
        </span>
      </header>
      <main className="recorder-main">
        <img className="recorder-photo" src={a.artwork_photo.url} alt="Artwork to talk about" />
        <div className="card">
          {!a.recording_request ? (
            <p>No recording has been requested for this artwork yet.</p>
          ) : (
            <>
              <p className="muted small">You have been asked to record:</p>
              <h2>{RECORDING_REQUESTS[a.recording_request]}</h2>
              <div className="row">
                {!recording ? (
                  <button className="primary record" onClick={start} disabled={sending}>
                    ● {take ? 'Record again' : 'Start recording'}
                  </button>
                ) : (
                  <button className="danger" onClick={stop}>
                    ■ Stop ({elapsed.toFixed(0)} s)
                  </button>
                )}
                <label className="button secondary">
                  Upload audio file
                  <input
                    type="file"
                    accept="audio/*"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        setTake(f);
                        setSent(false);
                      }
                    }}
                  />
                </label>
              </div>
              {takeUrl && (
                <div className="take">
                  <audio controls src={takeUrl} />
                  <button className="primary" onClick={send} disabled={sending}>
                    {sending ? 'Sending…' : 'Send recording'}
                  </button>
                </div>
              )}
              {error && <p className="error">{error}</p>}
              {sent && (
                <p className="ok">
                  Thank you, your recording was sent.{' '}
                  {a.busy === 'transcribe' ? 'Transcribing…' : a.transcript ? 'Transcript ready.' : ''}
                </p>
              )}
              {sent && a.transcript && <blockquote>{a.transcript}</blockquote>}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
