import { useEffect, useRef, useState } from 'react';
import { frameFromFile, frameFromVideo } from './media.ts';

/** Live webcam with capture, plus image upload as a fallback. */
export function Camera({ onCapture, label = 'Capture frame' }: { onCapture: (dataUrl: string) => void; label?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);

  async function start() {
    setError(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } });
      setStream(s);
      if (video.current) video.current.srcObject = s;
    } catch (e) {
      setError(`Camera unavailable: ${(e as Error).message}. Upload an image instead.`);
    }
  }

  useEffect(() => {
    if (video.current && stream) video.current.srcObject = stream;
  }, [stream]);

  return (
    <div className="camera">
      {stream ? (
        <video ref={video} autoPlay playsInline muted />
      ) : (
        <div className="camera-off">Camera off</div>
      )}
      <div className="row">
        {stream ? (
          <>
            <button className="primary" onClick={() => video.current && onCapture(frameFromVideo(video.current))}>
              📸 {label}
            </button>
            <button onClick={() => { stream.getTracks().forEach((t) => t.stop()); setStream(null); }}>Stop camera</button>
          </>
        ) : (
          <button onClick={start}>Start camera</button>
        )}
        <label className="button">
          Upload image
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) onCapture(await frameFromFile(f));
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
