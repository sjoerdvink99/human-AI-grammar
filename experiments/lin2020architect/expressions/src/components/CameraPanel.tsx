// camera_feed source: webcam, uploaded photo, or the synthetic sample room.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { CameraFeed } from '../../shared/types.ts';
import { renderSampleRoom } from '../tools/sampleRoom.ts';
import { captureVideoFrame, fileToFrame } from '../tools/frame.ts';

export interface CameraHandle {
  /** Grab a fresh frame if the webcam is live; otherwise return the current feed. */
  capture(): CameraFeed | null;
}

interface Props {
  feed: CameraFeed | null;
  onFeed: (f: CameraFeed) => void;
}

export const CameraPanel = forwardRef<CameraHandle, Props>(function CameraPanel({ feed, onFeed }, ref) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!feed) loadSample();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);

  function loadSample() {
    stopWebcam();
    onFeed({ dataUrl: renderSampleRoom(), width: 640, height: 480, source: 'sample', capturedAt: Date.now() });
  }

  function stopWebcam() {
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
  }

  async function startWebcam() {
    setError(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, facingMode: 'environment' } });
      setStream(s);
      const v = videoRef.current!;
      v.srcObject = s;
      await v.play();
      captureFromVideo();
    } catch (e) {
      setError(`Webcam unavailable: ${(e as Error).message}`);
    }
  }

  function captureFromVideo(): CameraFeed | null {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const dataUrl = captureVideoFrame(v);
    const scale = Math.min(1, 640 / v.videoWidth);
    const f: CameraFeed = {
      dataUrl, width: Math.round(v.videoWidth * scale), height: Math.round(v.videoHeight * scale),
      source: 'webcam', capturedAt: Date.now(),
    };
    onFeed(f);
    return f;
  }

  useImperativeHandle(ref, () => ({
    capture: () => (stream ? captureFromVideo() : feed),
  }));

  return (
    <section className="panel camera-panel">
      <h3>Camera feed</h3>
      <div className="btn-row">
        <button className={feed?.source === 'sample' ? 'on' : ''} onClick={loadSample}>Sample room</button>
        <button className={stream ? 'on' : ''} onClick={stream ? stopWebcam : startWebcam}>{stream ? 'Stop webcam' : 'Webcam'}</button>
        <label className={`file-btn ${feed?.source === 'upload' ? 'on' : ''}`}>
          Photo…
          <input
            type="file" accept="image/*" hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              stopWebcam();
              const fr = await fileToFrame(f);
              onFeed({ ...fr, source: 'upload', capturedAt: Date.now() });
              e.target.value = '';
            }}
          />
        </label>
      </div>
      <video ref={videoRef} muted playsInline className="webcam" style={{ display: stream ? 'block' : 'none' }} />
      {stream && <button className="primary" onClick={captureFromVideo}>Capture frame</button>}
      {error && <p className="error">{error}</p>}
      {feed && <p className="muted small">Current frame: {feed.source}, {feed.width}×{feed.height}, {new Date(feed.capturedAt).toLocaleTimeString()}</p>}
    </section>
  );
});
