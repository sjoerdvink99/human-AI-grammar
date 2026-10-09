import { useEffect, useRef, useState } from "react";
import type { DepthMap, RoomImage, SegmentationMap } from "../../shared/types.ts";

const CATEGORY_COLORS: Record<string, string> = {
  structure: "#4f7cac",
  opening: "#f2c14e",
  furniture: "#e07a5f",
  decor: "#81b29a",
  fixture: "#9d79bc",
};

type Status = "idle" | "running" | "done" | "error";

interface Props {
  roomImage: RoomImage | null;
  segmentationMap: SegmentationMap | null;
  depthMap: DepthMap | null;
  segStatus: Status;
  depthStatus: Status;
  error: string | null;
  onUpload: (f: File) => void;
  onRetry: () => void;
}

/** Shows room_image with segmentation_map and depth_map as overlays. */
export default function RoomPanel(p: Props) {
  const [view, setView] = useState<"photo" | "segmentation" | "depth">("photo");
  const [hover, setHover] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (p.segStatus === "done" && view === "photo") setView("segmentation");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.segStatus]);

  const onFiles = (files: FileList | null) => {
    const f = files?.[0];
    if (f && f.type.startsWith("image/")) p.onUpload(f);
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <h2>Room</h2>
        {p.roomImage && (
          <button className="ghost small" onClick={() => fileRef.current?.click()}>
            Replace photo
          </button>
        )}
      </div>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => onFiles(e.target.files)} />

      {!p.roomImage ? (
        <div
          className={`dropzone ${dragOver ? "over" : ""}`}
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            onFiles(e.dataTransfer.files);
          }}
        >
          <strong>Upload a photo of your room</strong>
          <span>Drop an image here or click to choose</span>
        </div>
      ) : (
        <>
          <div className="tabs">
            <button className={view === "photo" ? "on" : ""} onClick={() => setView("photo")}>
              Photo
            </button>
            <button className={view === "segmentation" ? "on" : ""} disabled={!p.segmentationMap} onClick={() => setView("segmentation")}>
              Segmentation {p.segStatus === "running" && <span className="spinner" />}
            </button>
            <button className={view === "depth" ? "on" : ""} disabled={!p.depthMap} onClick={() => setView("depth")}>
              Depth {p.depthStatus === "running" && <span className="spinner" />}
            </button>
          </div>
          <div className="room-view" style={{ aspectRatio: `${p.roomImage.width} / ${p.roomImage.height}` }}>
            <img src={p.roomImage.dataUrl} alt="Room" />
            {view === "segmentation" && p.segmentationMap && (
              <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="overlay">
                {p.segmentationMap.regions.map((r, i) => (
                  <polygon
                    key={i}
                    points={r.polygon.map(([x, y]) => `${x},${y}`).join(" ")}
                    fill={CATEGORY_COLORS[r.category]}
                    fillOpacity={hover === i ? 0.7 : 0.35}
                    stroke={CATEGORY_COLORS[r.category]}
                    strokeWidth={0.004}
                    vectorEffect="non-scaling-stroke"
                    onMouseEnter={() => setHover(i)}
                    onMouseLeave={() => setHover(null)}
                  >
                    <title>{`${r.label} (${r.category})`}</title>
                  </polygon>
                ))}
              </svg>
            )}
            {view === "depth" && p.depthMap && <DepthCanvas depth={p.depthMap} />}
          </div>
          {view === "segmentation" && p.segmentationMap && (
            <div className="legend">
              {p.segmentationMap.regions.map((r, i) => (
                <span
                  key={i}
                  className={`chip ${hover === i ? "hl" : ""}`}
                  style={{ borderColor: CATEGORY_COLORS[r.category] }}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                >
                  <i style={{ background: CATEGORY_COLORS[r.category] }} />
                  {r.label}
                </span>
              ))}
            </div>
          )}
          {view === "depth" && (
            <div className="depth-legend">
              <span>near</span>
              <div className="ramp" />
              <span>far</span>
            </div>
          )}
          <div className="status-line">
            <StatusPill label="Segmentation" s={p.segStatus} />
            <StatusPill label="Depth" s={p.depthStatus} />
            {(p.segStatus === "error" || p.depthStatus === "error") && (
              <button className="ghost small" onClick={p.onRetry}>
                Retry analysis
              </button>
            )}
          </div>
        </>
      )}
      {p.error && <div className="error">{p.error}</div>}
    </div>
  );
}

function StatusPill({ label, s }: { label: string; s: Status }) {
  const text = { idle: "waiting", running: "analysing…", done: "ready", error: "failed" }[s];
  return <span className={`pill ${s}`}>{label}: {text}</span>;
}

/** depth_map rendered as a smoothed heat map (near = warm, far = cool). */
function DepthCanvas({ depth }: { depth: DepthMap }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    c.width = depth.cols;
    c.height = depth.rows;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(depth.cols, depth.rows);
    depth.grid.forEach((row, y) =>
      row.forEach((v, x) => {
        const [r, g, b] = ramp(v);
        const k = (y * depth.cols + x) * 4;
        img.data.set([r, g, b, 200], k);
      }),
    );
    ctx.putImageData(img, 0, 0);
  }, [depth]);
  const [vx, vy] = depth.vanishingPoint;
  return (
    <>
      <canvas ref={ref} className="overlay depth" />
      <div className="vp" style={{ left: `${vx * 100}%`, top: `${vy * 100}%` }} title="vanishing point" />
    </>
  );
}

function ramp(v: number): [number, number, number] {
  // near (0) = warm orange, far (1) = deep blue
  const a = [244, 162, 97];
  const b = [38, 70, 120];
  return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * v)) as [number, number, number];
}
