import { FRAME_HEIGHT, FRAME_WIDTH, type ObjectDetection } from "../../shared/types.ts";
import { labelColor } from "../../shared/tools.ts";

/** A frame with object boxes and the gaze point drawn on top. */
export function FrameOverlay(props: { src: string; objects?: ObjectDetection[]; gaze?: [number, number]; dimmed?: boolean; caption?: string }) {
  const { src, objects = [], gaze } = props;
  return (
    <div className="frame">
      <img src={src} width={FRAME_WIDTH} height={FRAME_HEIGHT} alt="sensor frame" draggable={false} />
      <svg viewBox={`0 0 ${FRAME_WIDTH} ${FRAME_HEIGHT}`} preserveAspectRatio="none" style={{ opacity: props.dimmed ? 0.55 : 1 }}>
        {objects.map((o, i) => {
          const [x, y, w, h] = o.bbox;
          const c = labelColor(o.label);
          return (
            <g key={i}>
              <rect x={x * FRAME_WIDTH} y={y * FRAME_HEIGHT} width={w * FRAME_WIDTH} height={h * FRAME_HEIGHT} fill="none" stroke={c} strokeWidth={2} />
              <rect x={x * FRAME_WIDTH} y={y * FRAME_HEIGHT - 15} width={o.label.length * 6.5 + 34} height={15} fill={c} />
              <text x={x * FRAME_WIDTH + 3} y={y * FRAME_HEIGHT - 4} fontSize={11} fill="#111">
                {o.label} {Math.round(o.confidence * 100)}%
              </text>
            </g>
          );
        })}
        {gaze && (
          <g>
            <circle cx={gaze[0]} cy={gaze[1]} r={10} fill="none" stroke="#00e5ff" strokeWidth={2} />
            <circle cx={gaze[0]} cy={gaze[1]} r={2.5} fill="#00e5ff" />
          </g>
        )}
      </svg>
      {props.caption && <div className="frame-caption">{props.caption}</div>}
    </div>
  );
}

export function ConfidenceBar({ value }: { value: number }) {
  return (
    <span className="cbar">
      <span style={{ width: `${Math.round(value * 100)}%` }} />
      <em>{Math.round(value * 100)}%</em>
    </span>
  );
}
