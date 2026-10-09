import { useState } from "react";
import type { GalleryItem, GenerationSource } from "../../shared/types.ts";

const SOURCE_LABEL: Record<GenerationSource, string> = {
  keyword: "keyword",
  tone: "tone",
  keywordIcon: "keyword concept",
  toneIcon: "tone concept",
  subjectStyle: "recommended style",
  searchedStyle: "searched style",
  defaultStyle: "predefined style",
  customSubject: "custom subject",
  customPrompt: "custom prompt",
  headline: "headline",
};

interface Props {
  items: GalleryItem[];
  onRemove: (ids: string[]) => void;
  onRetry: (id: string) => void;
}

/** gallery_view_1 — the cumulative Oeuvre gallery (process 18) with curation (process 19). */
export function Gallery({ items, onRemove, onRetry }: Props) {
  const [discarded, setDiscarded] = useState<string[]>([]); // discarded_images_1*
  const [zoom, setZoom] = useState<GalleryItem | null>(null);
  const toggle = (id: string) => setDiscarded((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]));
  const pending = items.filter((i) => i.status === "pending").length;
  const live = discarded.filter((id) => items.some((i) => i.id === id));

  return (
    <section className="panel gallery-panel">
      <div className="section-head">
        <h2>Oeuvre</h2>
        <span className="muted">
          {items.length} image{items.length === 1 ? "" : "s"}
          {pending ? ` · ${pending} generating` : ""}
        </span>
      </div>
      <div className="curate-bar">
        <span className="muted">{live.length ? `${live.length} marked for removal` : "Mark images to remove them"}</span>
        {live.length > 0 && (
          <>
            <button className="link" onClick={() => setDiscarded([])}>
              clear
            </button>
            <button
              className="danger small"
              onClick={() => {
                onRemove(live);
                setDiscarded([]);
              }}
            >
              Remove {live.length}
            </button>
          </>
        )}
      </div>
      {!items.length && <p className="hint">Generated illustrations accumulate here.</p>}
      <div className="grid">
        {items.map((it) => (
          <figure key={it.id} className={`card ${discarded.includes(it.id) ? "discard" : ""}`}>
            <div className="thumb">
              {it.status === "done" && it.file && <img src={it.file} alt={it.text} onClick={() => setZoom(it)} />}
              {it.status === "pending" && <div className="spinner" />}
              {it.status === "error" && (
                <div className="err">
                  <span>Failed</span>
                  <small>{it.error}</small>
                  <button className="small" onClick={() => onRetry(it.id)}>
                    Retry
                  </button>
                </div>
              )}
              <label className="mark" title="Mark for removal">
                <input type="checkbox" checked={discarded.includes(it.id)} onChange={() => toggle(it.id)} />
              </label>
            </div>
            <figcaption>
              <span className="subject" title={it.subject}>{it.subject}</span>
              {it.style && <span className="style-tag">{it.style}</span>}
              <span className="source">{SOURCE_LABEL[it.source]}</span>
            </figcaption>
          </figure>
        ))}
      </div>
      {zoom && zoom.file && (
        <div className="lightbox" onClick={() => setZoom(null)}>
          <figure onClick={(e) => e.stopPropagation()}>
            <img src={zoom.file} alt={zoom.text} />
            <figcaption>
              <strong>{zoom.subject}</strong> {zoom.style && <>· {zoom.style}</>}
              <div className="muted">Prompt: {zoom.text}</div>
              <a href={zoom.file} download>
                Download SVG
              </a>
            </figcaption>
          </figure>
        </div>
      )}
    </section>
  );
}
