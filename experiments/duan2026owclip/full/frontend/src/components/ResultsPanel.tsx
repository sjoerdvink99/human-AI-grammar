import { useEffect, useState } from "react";
import { api, CropItem, ImageDetections, imageUrl, Metrics } from "../api";
import CropGrid from "./CropGrid";

interface Props {
  version: number;
  labels: string[];
  newClasses: string[];
  onError: (e: unknown) => void;
}

const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${(100 * v).toFixed(1)}%`);

/** Process 7: [tool_3 evaluate] performance_metrics_1 → [tool_2 translate] performance_view_1. */
export default function ResultsPanel({ version, labels, newClasses, onError }: Props) {
  const [metrics, setMetrics] = useState<Metrics[]>([]);
  const [round, setRound] = useState<number | null>(null);
  const [label, setLabel] = useState<string>("");
  const [dets, setDets] = useState<CropItem[]>([]);
  const [image, setImage] = useState<ImageDetections | null>(null);

  useEffect(() => {
    api
      .metrics()
      .then((m) => {
        setMetrics(m);
        setRound(m.length ? m.length - 1 : null);
      })
      .catch(onError);
  }, [version]);

  // default to the most recently trained class whenever one is added
  useEffect(() => {
    setLabel(newClasses[newClasses.length - 1] ?? labels[0] ?? "");
  }, [newClasses.join(",")]);
  useEffect(() => {
    if (!label || !labels.includes(label)) setLabel(newClasses[newClasses.length - 1] ?? labels[0] ?? "");
  }, [labels.join(",")]);

  useEffect(() => {
    if (label) api.detections(label).then(setDets).catch(onError);
  }, [label, version]);

  const m = round !== null ? metrics[round] : null;

  return (
    <div className="panel-body results">
      {!m ? (
        <div className="muted">No training rounds yet. Results appear here after incremental tuning.</div>
      ) : (
        <div className="results-grid">
          <div>
            <div className="toolbar">
              <label>
                round
                <select value={round ?? 0} onChange={(e) => setRound(+e.target.value)}>
                  {metrics.map((r, i) => (
                    <option key={i} value={i}>
                      {r.round}: {r.trained} ({r.time})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="tiles">
              <Tile label="Macro F1 (new classes)" value={pct(m.overall.macro_f1)} />
              <Tile label="Mean AP (new classes)" value={pct(m.overall.mean_ap)} />
              <Tile label="Known-class retention" value={pct(m.overall.known_retention)} />
              <Tile label="Newly recognised crops" value={String(m.overall.newly_recognised)} />
              <Tile label="Still unknown" value={`${m.overall.unknown_remaining} / ${m.overall.crops}`} />
            </div>
            {metrics.length > 1 && <History metrics={metrics} />}
          </div>
          <div>
            <h3>Per class</h3>
            <table className="metrics">
              <thead>
                <tr>
                  <th>class</th>
                  <th>precision</th>
                  <th>recall</th>
                  <th>F1</th>
                  <th>AP</th>
                  <th>held-out (pos/neg)</th>
                  <th>detections</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(m.per_class).map(([c, v]) => (
                  <tr key={c} className={c === m.trained ? "hl" : ""} onClick={() => setLabel(c)}>
                    <td>
                      <b>{c}</b> <span className="chip small">new</span>
                    </td>
                    <BarCell v={v.precision} />
                    <BarCell v={v.recall} />
                    <BarCell v={v.f1} />
                    <BarCell v={v.ap} />
                    <td className="num">
                      {v.val_pos}/{v.val_neg}
                      {!v.held_out && <span title="Too few curated images to hold out; scored on training positives"> *</span>}
                    </td>
                    <td className="num">{v.detections}</td>
                  </tr>
                ))}
                {Object.entries(m.known).map(([c, v]) => (
                  <tr key={c} onClick={() => setLabel(c)}>
                    <td>{c}</td>
                    <td colSpan={4} className="muted small">
                      retention of zero-shot labels
                    </td>
                    {v.retention === null ? <td className="muted">—</td> : <BarCell v={v.retention} />}
                    <td className="num">{v.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="detections">
        <div className="toolbar">
          <h3>Detection results</h3>
          <select value={label} onChange={(e) => setLabel(e.target.value)}>
            {labels.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
          <span className="muted small">top crops by confidence · click to see the full image with all boxes</span>
        </div>
        <CropGrid
          items={dets.map((d) => ({ ...d, score: d.label_score }))}
          size={60}
          showScore
          maxHeight={150}
          onClick={(c) => api.imageDetections(c.image).then(setImage).catch(onError)}
        />
      </div>

      {image && <ImageModal det={image} newClasses={newClasses} onClose={() => setImage(null)} />}
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="tile">
      <div className="tile-value">{value}</div>
      <div className="tile-label">{label}</div>
    </div>
  );
}

function BarCell({ v }: { v: number }) {
  return (
    <td className="bar-cell">
      <div className="bar-track">
        <div className="bar" style={{ width: `${100 * v}%` }} />
      </div>
      <span className="num">{(100 * v).toFixed(0)}</span>
    </td>
  );
}

function History({ metrics }: { metrics: Metrics[] }) {
  const W = 300;
  const H = 70;
  const pts = (key: "macro_f1" | "known_retention") =>
    metrics
      .map((m, i) => [10 + (i * (W - 20)) / Math.max(1, metrics.length - 1), H - 10 - (m.overall[key] ?? 0) * (H - 20)])
      .map((p) => p.join(","))
      .join(" ");
  return (
    <div className="history">
      <svg viewBox={`0 0 ${W} ${H}`}>
        <polyline points={pts("macro_f1")} className="line-a" />
        <polyline points={pts("known_retention")} className="line-b" />
      </svg>
      <div className="legend small">
        <span>
          <i className="line-a-key" /> macro F1
        </span>
        <span>
          <i className="line-b-key" /> known retention
        </span>
        <span className="muted">across {metrics.length} rounds</span>
      </div>
    </div>
  );
}

function ImageModal({ det, newClasses, onClose }: { det: ImageDetections; newClasses: string[]; onClose: () => void }) {
  const fs = Math.max(12, Math.round(Math.max(det.w, det.h) / 32));
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-body" onClick={(e) => e.stopPropagation()}>
        <div className="toolbar">
          <b>{det.image}</b>
          <button onClick={onClose}>Close</button>
        </div>
        <svg viewBox={`0 0 ${det.w} ${det.h}`} className="det-image">
          <image href={imageUrl(det.image)} width={det.w} height={det.h} />
          {det.boxes.map((b) => {
            const kind = b.label === "unknown" ? "unknown" : newClasses.includes(b.label) ? "new" : "known";
            return (
              <g key={b.id} className={`det ${kind}`}>
                <rect x={b.box[0]} y={b.box[1]} width={b.box[2] - b.box[0]} height={b.box[3] - b.box[1]} vectorEffect="non-scaling-stroke" />
                <text x={b.box[0] + 3} y={b.box[1] + fs} fontSize={fs} strokeWidth={fs / 5}>
                  {b.label} {b.label === "unknown" ? "" : b.score.toFixed(2)}
                </text>
              </g>
            );
          })}
        </svg>
        <div className="legend small">
          <span><i className="box-new" /> new class</span>
          <span><i className="box-known" /> known class</span>
          <span><i className="box-unknown" /> unknown</span>
        </div>
      </div>
    </div>
  );
}
