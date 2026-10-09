import { useState } from "react";
import type { Gallery, Video } from "../../shared/types.ts";
import { fmt } from "./util.ts";

interface Props {
  gallery: Gallery;
  videoById: Map<number, Video>;
  uploading: string[];
  selected: number[]; // selected_video_ids_1
  onSelect: (ids: number[]) => void;
  onUpload: (files: FileList) => void;
  onAddToTimeline: () => void;
  onClearRanking: () => void;
  onRetry: (id: number) => void;
  onDelete: (id: number) => void;
}

const STATUS_LABEL: Record<Video["status"], string> = {
  uploaded: "queued",
  captioning: "captioning frames…",
  narrating: "writing narration…",
  embedding: "indexing…",
  ready: "",
  error: "failed",
};

export function GalleryPanel(p: Props) {
  const [expanded, setExpanded] = useState<number | null>(null);
  const toggle = (id: number) => p.onSelect(p.selected.includes(id) ? p.selected.filter((x) => x !== id) : [...p.selected, id]);

  return (
    <aside className="gallery">
      <div className="panel-head">
        <h2>Footage</h2>
        <label className="btn">
          + Upload
          <input type="file" accept="video/*" multiple hidden onChange={(e) => e.target.files && p.onUpload(e.target.files)} />
        </label>
      </div>
      {p.gallery.query && (
        <div className="ranking-bar">
          Ranked by “{p.gallery.query}” <button className="link" onClick={p.onClearRanking}>clear</button>
        </div>
      )}
      <div className="selection-bar">
        <button className="btn primary" disabled={p.selected.length === 0} onClick={p.onAddToTimeline}>
          Add {p.selected.length || ""} to timeline
        </button>
        {p.selected.length > 0 && <button className="link" onClick={() => p.onSelect([])}>deselect</button>}
      </div>
      {p.uploading.map((n) => (
        <div key={n} className="card pending">Sampling frames of {n}…</div>
      ))}
      {p.gallery.items.length === 0 && p.uploading.length === 0 && (
        <p className="muted">Upload video clips to start. Each clip is sampled, captioned and summarised.</p>
      )}
      <div className="cards">
        {p.gallery.items.map((item) => {
          const v = p.videoById.get(item.videoId);
          if (!v) return null;
          const selected = p.selected.includes(v.videoId);
          return (
            <div key={v.videoId} className={`card ${selected ? "selected" : ""} ${item.inTimeline ? "in-timeline" : ""}`}>
              <div className="thumb" onClick={() => v.status === "ready" && toggle(v.videoId)}>
                <img src={v.frames[Math.floor(v.frames.length / 2)]?.url} alt="" />
                <span className="badge">{v.videoId}</span>
                <span className="dur">{fmt(v.duration)}</span>
                {v.status === "ready" && <input type="checkbox" className="check" checked={selected} readOnly />}
                {item.inTimeline && <span className="tl-flag">in timeline</span>}
              </div>
              {item.score !== undefined && (
                <div className="score" title={`similarity ${item.score.toFixed(3)}`}>
                  <div style={{ width: `${Math.max(0, item.score) * 100}%` }} />
                </div>
              )}
              <div className="card-body">
                <div className="title">{v.narration?.title ?? v.filename}</div>
                {v.status !== "ready" && (
                  <div className={`status ${v.status}`}>
                    {STATUS_LABEL[v.status]} {v.error && <span title={v.error}>({v.error.slice(0, 60)})</span>}
                    {v.status === "error" && <button className="link" onClick={() => p.onRetry(v.videoId)}>retry</button>}
                  </div>
                )}
                {v.narration && <p className="summary">{v.narration.summary}</p>}
                <div className="card-actions">
                  <button className="link" onClick={() => setExpanded(expanded === v.videoId ? null : v.videoId)}>
                    {expanded === v.videoId ? "hide frames" : "frames"}
                  </button>
                  <button className="link danger" onClick={() => p.onDelete(v.videoId)}>delete</button>
                </div>
                {expanded === v.videoId && (
                  <ul className="frame-list">
                    {v.frames.map((f) => (
                      <li key={f.index}>
                        <img src={f.url} alt="" />
                        <span>
                          <b>{fmt(f.time)}</b> {f.caption ?? <i className="muted">no caption yet</i>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
