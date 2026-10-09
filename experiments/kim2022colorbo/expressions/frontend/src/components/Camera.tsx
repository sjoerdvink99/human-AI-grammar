// Camera source for [tool_1 translate]: captures the physical sketch/mandala on paper.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { CaptureSourceHandle } from "../pipeline";

export const Camera = forwardRef<CaptureSourceHandle>(function Camera(_props, ref) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    navigator.mediaDevices
      ?.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 960 } } })
      .then((s) => {
        stream = s;
        if (video.current) video.current.srcObject = s;
      })
      .catch((e) => setError(String(e)));
    if (!navigator.mediaDevices) setError("No camera API in this browser (needs https or localhost).");
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, []);

  useImperativeHandle(ref, () => ({
    snapshot() {
      const v = video.current;
      if (!v || !v.videoWidth) return null;
      const c = document.createElement("canvas");
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext("2d")!.drawImage(v, 0, 0);
      return c.toDataURL("image/png");
    },
  }));

  return (
    <div className="camera">
      {error ? <p className="error">Camera unavailable: {error}</p> : null}
      <video ref={video} autoPlay playsInline muted />
      <p className="muted">Centre the mandala in the frame; the middle square is captured.</p>
    </div>
  );
});
