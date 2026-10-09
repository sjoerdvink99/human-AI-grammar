// r29 timeline: P10 (drag reorder), P13 (select r47* + delete), P14 (keep/undo r48), r36 narrative, r39 clip selection.
import { useState } from "react";
import { fmt, post, type AppState } from "./api";

interface Props {
  state: AppState;
  act: (fn: () => Promise<unknown>) => Promise<void>;
  selected: number | null;
  onSelect: (id: number | null) => void;
}

export default function Timeline({ state, act, selected, onSelect }: Props) {
  const [marked, setMarked] = useState<number[]>([]); // r47
  const [dragId, setDragId] = useState<number | null>(null);
  const clips = state.timeline.clips;
  const total = clips.reduce((s, c) => s + (c.end - c.start), 0);

  const drop = (targetId: number) => {
    if (dragId === null || dragId === targetId) return;
    const ids = clips.map((c) => c.clipId).filter((id) => id !== dragId);
    ids.splice(ids.indexOf(targetId), 0, dragId);
    void act(() => post("/api/timeline/reorder", { clipIds: ids }));
    setDragId(null);
  };

  return (
    <div className="panel timeline">
      <h2>Timeline <small>{clips.length} clips · {fmt(total)} · v{state.timeline.version}</small></h2>
      {state.timeline.narrative && <p className="narrative"><b>Storyboard:</b> {state.timeline.narrative}</p>}
      {state.pendingDeletion && (
        <div className="decision">
          Removed {state.pendingDeletion.removed} clip{state.pendingDeletion.removed === 1 ? "" : "s"}.
          <button className="btn" onClick={() => act(() => post("/api/timeline/deletion", { decision: "keep" }))}>Keep</button>
          <button className="btn" onClick={() => act(() => post("/api/timeline/deletion", { decision: "undo" }))}>Undo</button>
        </div>
      )}
      {!clips.length && <p className="hint">Select videos in the footage gallery and add them to the timeline.</p>}
      <div className="strip">
        {clips.map((c, i) => {
          const v = state.videos.find((x) => x.id === c.videoId);
          const frame = v?.frames.find((f) => f.time >= c.start) ?? v?.frames[0];
          return (
            <div key={c.clipId}
              className={`clip ${selected === c.clipId ? "selected" : ""} ${marked.includes(c.clipId) ? "marked" : ""} ${state.busy.trim === c.clipId ? "busy" : ""}`}
              style={{ flexGrow: Math.max(1, c.end - c.start) }}
              draggable onDragStart={() => setDragId(c.clipId)} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(c.clipId)}
              onClick={() => onSelect(selected === c.clipId ? null : c.clipId)}>
              {frame && <img src={`/media/frames/${frame.file}`} alt="" draggable={false} />}
              <div className="clip-label">
                <input type="checkbox" checked={marked.includes(c.clipId)} onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setMarked(e.target.checked ? [...marked, c.clipId] : marked.filter((x) => x !== c.clipId))} />
                <span>{i + 1}. {v?.title ?? `#${c.videoId}`}</span>
                <small>{fmt(c.start)}–{fmt(c.end)}</small>
              </div>
            </div>
          );
        })}
      </div>
      {clips.length > 0 && (
        <div className="footer">
          <span className="hint">Drag clips to reorder · click to select · tick to mark for removal</span>
          <button className="btn danger" disabled={!marked.length || !!state.pendingDeletion}
            onClick={() => act(async () => {
              await post("/api/timeline/delete", { clipIds: marked });
              if (selected !== null && marked.includes(selected)) onSelect(null);
              setMarked([]);
            })}>
            Delete {marked.length || ""}
          </button>
        </div>
      )}
    </div>
  );
}
