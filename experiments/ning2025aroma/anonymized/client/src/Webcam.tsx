// Source of r8 (the user's workspace snapshot): a camera preview that can capture a JPEG frame.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

export interface WebcamHandle {
  capture: () => Promise<Blob | null>;
}

export const Webcam = forwardRef<WebcamHandle>(function Webcam(_props, ref) {
  const video = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [err, setErr] = useState("");
  const stream = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!on) return;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment", width: 1280 } })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        if (video.current) video.current.srcObject = s;
      })
      .catch((e) => {
        setErr(e.message);
        setOn(false);
      });
    return () => {
      cancelled = true;
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
  }, [on]);

  useImperativeHandle(ref, () => ({
    capture: async () => {
      const v = video.current;
      if (!on || !v || !v.videoWidth) return null;
      const c = document.createElement("canvas");
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext("2d")!.drawImage(v, 0, 0);
      return new Promise((res) => c.toBlob((b) => res(b), "image/jpeg", 0.85));
    },
  }));

  return (
    <div className="webcam">
      {on ? <video ref={video} autoPlay muted playsInline aria-label="Camera preview" /> : <div className="cam-off">Camera off</div>}
      <button className="link small" onClick={() => setOn((o) => !o)} aria-pressed={on}>
        {on ? "Turn camera off" : "Turn camera on"}
      </button>
      {err && <span className="error small"> {err}</span>}
    </div>
  );
});
