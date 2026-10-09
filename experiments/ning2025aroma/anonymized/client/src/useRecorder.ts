// [human specify] → instruction audio. Push-to-talk recording with MediaRecorder.
import { useCallback, useRef, useState } from "react";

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
      resolver.current = null;
    };
    r.start();
    rec.current = r;
    setRecording(true);
  }, []);

  /** Stops recording and resolves with the recorded audio (r14 / r21 / r25 / r30 / r34). */
  const stop = useCallback(
    () =>
      new Promise<Blob>((resolve) => {
        if (!rec.current || rec.current.state === "inactive") return resolve(new Blob());
        resolver.current = resolve;
        rec.current.stop();
        rec.current = null;
        setRecording(false);
      }),
    [],
  );

  return { recording, start, stop };
}
