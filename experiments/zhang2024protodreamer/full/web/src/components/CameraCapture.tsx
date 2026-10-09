// UI for [tool_1 translate]: take a photo of the physical prototype (camera, or upload as fallback).
import { useEffect, useRef, useState } from 'react';
import { capture, closeCamera, openCamera, readFile } from '../tools/camera';
import type { Photo } from '../tools/image';

export function CameraCapture({ onCapture, label }: { onCapture: (p: Photo) => void; label: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => closeCamera(stream), [stream]);

  const start = async () => {
    setError(null);
    try {
      setStream(await openCamera(video.current!));
    } catch (e) {
      setError(`Camera unavailable (${(e as Error).message}). Upload a photo instead.`);
    }
  };
  const shoot = async () => {
    onCapture(await capture(video.current!));
    closeCamera(stream);
    setStream(null);
  };

  return (
    <div className="camera">
      <video ref={video} playsInline muted style={{ display: stream ? 'block' : 'none' }} />
      <div className="row">
        {stream ? (
          <button className="primary" onClick={shoot}>📸 Capture</button>
        ) : (
          <button onClick={start}>📷 {label}</button>
        )}
        <label className="button">
          ⬆ Upload photo
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) onCapture(await readFile(f));
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {error && <p className="warn">{error}</p>}
    </div>
  );
}
