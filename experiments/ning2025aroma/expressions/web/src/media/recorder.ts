// human specify (audio): push-to-talk microphone recording.
import { useCallback, useRef, useState } from 'react';

export function useRecorder() {
  const [recording, setRecording] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const resolver = useRef<((b: Blob) => void) | null>(null);

  const start = useCallback(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const r = new MediaRecorder(stream);
    chunks.current = [];
    r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      resolver.current?.(new Blob(chunks.current, { type: r.mimeType }));
    };
    rec.current = r;
    r.start();
    setRecording(true);
  }, []);

  /** stop and return the recorded utterance */
  const stop = useCallback(
    () =>
      new Promise<Blob>((resolve) => {
        resolver.current = resolve;
        rec.current?.stop();
        rec.current = null;
        setRecording(false);
      }),
    [],
  );

  return { recording, start, stop };
}
