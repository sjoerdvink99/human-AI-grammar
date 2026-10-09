// r6 gallery (P1 output, P7 search results) + P8 human select (r30) → add to timeline.
import { useState } from "react";
import { post, type AppState } from "./api";

const STATUS: Record<string, string> = {
  uploaded: "Queued", extracting: "Extracting keyframes…", captioning: "Captioning frames…",
  summarizing: "Summarizing…", indexing: "Indexing…", error: "Failed",
};

export default function Gallery({ state, act }: { state: AppState; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [picked, setPicked] = useState<number[]>([]); // r30
  const [open, setOpen] = useState<number | null>(null);
  const scores = new Map(state.gallery.results?.map((r) => [r.id, r.score]));
  const videos = state.gallery.order.map((id) => state.videos.find((v) => v.id === id)).filter((v) => !!v);

  return (
    <section className="panel gallery">
      <h2>Footage <small>{videos.length} videos</small></h2>
      {state.gallery.query && <div className="search-banner">Sorted by relevance to “{state.gallery.query}”</div>}
      {!videos.length && <p className="hint">Upload video files to start. Each video gets keyframes, captions, a title and a summary.</p>}
      <div className="cards">
        {videos.map((v) => {
          const ready = v.status === "ready";
          const score = scores.get(v.id);
          return (
            <div key={v.id} className={`card ${picked.includes(v.id) ? "picked" : ""} ${state.gallery.inTimeline.includes(v.id) ? "used" : ""}`}>
              <div className="thumb" onClick={() => setOpen(open === v.id ? null : v.id)}>
                {v.frames[0] ? <img src={`/media/frames/${v.frames[0].file}`} alt="" /> : <div className="noimg">…</div>}
                <span className="badge id">#{v.id}</span>
                {score !== undefined && <span className="badge score" title="similarity to the search query">
                  <span className="bar" style={{ width: `${Math.max(0, score) * 100}%` }} />{score.toFixed(2)}
                </span>}
                {state.gallery.inTimeline.includes(v.id) && <span className="badge used">on timeline</span>}
              </div>
              <div className="meta">
                <label className="pick">
                  <input type="checkbox" disabled={!ready} checked={picked.includes(v.id)}
                    onChange={(e) => setPicked(e.target.checked ? [...picked, v.id] : picked.filter((x) => x !== v.id))} />
                  <strong>{v.title || v.originalName}</strong>
                </label>
                {ready ? <p>{v.summary}</p> : (
                  <p className={`status ${v.status}`}>
                    {STATUS[v.status]} {v.status === "error" && <>
                      <span title={v.error}>({v.error?.slice(0, 80)})</span>{" "}
                      <button className="link" onClick={() => act(() => post(`/api/videos/${v.id}/retry`, {}))}>Retry</button>
                    </>}
                  </p>
                )}
                <small>{v.duration ? `${v.duration.toFixed(1)}s` : ""}</small>
              </div>
              {open === v.id && (
                <div className="frames">
                  <video src={`/media/videos/${v.file}`} controls preload="metadata" />
                  {v.frames.map((f) => (
                    <figure key={f.file}>
                      <img src={`/media/frames/${f.file}`} alt="" />
                      <figcaption><b>{f.time.toFixed(1)}s</b> {f.caption || "…"}</figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="footer">
        <button className="btn primary" disabled={!picked.length}
          onClick={() => act(async () => { await post("/api/timeline/add", { videoIds: picked }); setPicked([]); })}>
          Add {picked.length || ""} to timeline
        </button>
      </div>
    </section>
  );
}
