import type { ObjectDetection, SensorSample } from "../../shared/types.ts";
import { CAMERA, projectCam, toCamera } from "../../shared/geometry.ts";

const PALETTE = ["#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f", "#edc948", "#b07aa1", "#ff9da7", "#9c755f", "#bab0ac"];
const assigned = new Map<string, string>();
/** Stable categorical colour per label across views. */
export function labelColor(label: string, order?: string[]): string {
  if (order) {
    const i = order.indexOf(label);
    if (i >= 0) return PALETTE[i % PALETTE.length];
  }
  if (!assigned.has(label)) assigned.set(label, PALETTE[assigned.size % PALETTE.length]);
  return assigned.get(label)!;
}

export function ConfBar({ value, color = "#4e79a7", threshold }: { value: number; color?: string; threshold?: number }) {
  return (
    <span className="confbar" title={value.toFixed(2)}>
      <span className="fill" style={{ width: `${Math.round(value * 100)}%`, background: color, opacity: threshold !== undefined && value < threshold ? 0.25 : 1 }} />
      {threshold !== undefined && <span className="thr" style={{ left: `${threshold * 100}%` }} />}
      <span className="num">{value.toFixed(2)}</span>
    </span>
  );
}

/** Normalised gaze position in the camera frame (or null when off-screen). */
export function gazePixel(sample: SensorSample): [number, number] | null {
  if (!sample.gaze.hit) return null;
  const c = toCamera(sample.head, sample.gaze.hit);
  if (c[2] <= 0.05) return null;
  const [x, y] = projectCam(c);
  return [x / CAMERA.width, y / CAMERA.height];
}

/** SVG overlay for bounding boxes + gaze; sits on top of an image with the same aspect ratio. */
export function FrameOverlay({
  objects,
  gaze,
  objectOrder,
  dashed,
  threshold = 0,
}: {
  objects: ObjectDetection[];
  gaze?: [number, number] | null;
  objectOrder?: string[];
  dashed?: boolean;
  threshold?: number;
}) {
  const W = CAMERA.width;
  const H = CAMERA.height;
  return (
    <svg className="overlay" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
      {objects
        .filter((o) => o.confidence >= threshold)
        .map((o, i) => {
          const [x, y, w, h] = o.bbox;
          const c = labelColor(o.label, objectOrder);
          return (
            <g key={i}>
              <rect x={x * W} y={y * H} width={w * W} height={h * H} fill="none" stroke={c} strokeWidth={2.5} strokeDasharray={dashed ? "6 4" : undefined} />
              <rect x={x * W} y={Math.max(0, y * H - 16)} width={Math.max(60, o.label.length * 7 + 34)} height={16} fill={c} />
              <text x={x * W + 3} y={Math.max(0, y * H - 16) + 12} fontSize={12} fill="#fff" fontFamily="system-ui">
                {o.label} {o.confidence.toFixed(2)}
              </text>
            </g>
          );
        })}
      {gaze && (
        <g>
          <circle cx={gaze[0] * W} cy={gaze[1] * H} r={14} fill="none" stroke="#00e5ff" strokeWidth={2.5} />
          <circle cx={gaze[0] * W} cy={gaze[1] * H} r={3} fill="#00e5ff" />
        </g>
      )}
    </svg>
  );
}

export const fmtT = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
