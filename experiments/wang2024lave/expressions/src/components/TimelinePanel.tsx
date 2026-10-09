import { useState } from "react";
import type { Timeline, Video } from "../../shared/types.ts";
import { totalDuration } from "../state/timeline.ts";
import { fmt } from "./util.ts";

interface Props {
  timeline: Timeline;
  videoById: Map<number, Video>;
  canUndo: boolean;
  selectedClipId: string | null; // selected_clip_id_1
  onSelectClip: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onRemove: (clipIds: string[]) => void;
  onUndo: () => void; // undo_command_1
  onPreview: () => void; // preview_command_1
}

const PX_PER_SEC = 14;

export function TimelinePanel(p: Props) {
  const [removeSel, setRemoveSel] = useState<string[]>([]); // removed_video_ids_1
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const toggle = (id: string) => setRemoveSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div className="timeline">
      <div className="panel-head">
        <h2>Timeline</h2>
        <span className="muted">
          {p.timeline.clips.length} clips · {fmt(totalDuration(p.timeline))}
        </span>
        <div className="spacer" />
        <button
          className="btn danger"
          disabled={removeSel.length === 0}
          onClick={() => {
            p.onRemove(removeSel);
            setRemoveSel([]);
          }}
        >
          Remove {removeSel.length || ""} selected
        </button>
        <button className="btn" disabled={!p.canUndo} onClick={p.onUndo}>↶ Undo</button>
        <button className="btn primary" disabled={p.timeline.clips.length === 0} onClick={p.onPreview}>▶ Preview</button>
      </div>
      <div className="track">
        {p.timeline.clips.length === 0 && <p className="muted">Select clips in the gallery and add them here.</p>}
        {p.timeline.clips.map((c, i) => {
          const v = p.videoById.get(c.videoId);
          const len = c.end - c.start;
          const frame = v?.frames.find((f) => f.time >= c.start) ?? v?.frames[0];
          return (
            <div
              key={c.clipId}
              className={`clip ${p.selectedClipId === c.clipId ? "active" : ""} ${removeSel.includes(c.clipId) ? "marked" : ""}`}
              style={{ width: Math.max(110, len * PX_PER_SEC) }}
              draggable
              onDragStart={() => setDragFrom(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragFrom !== null && dragFrom !== i) p.onMove(dragFrom, i);
                setDragFrom(null);
              }}
              onClick={() => p.onSelectClip(c.clipId)}
              title="Click to trim · drag to reorder"
            >
              {frame && <img src={frame.url} alt="" draggable={false} />}
              <div className="clip-meta">
                <span className="badge">{c.videoId}</span>
                <span className="clip-title">{v?.narration?.title ?? v?.filename}</span>
                <span className="muted">
                  {fmt(c.start)}–{fmt(c.end)}
                </span>
              </div>
              <input
                type="checkbox"
                className="check"
                checked={removeSel.includes(c.clipId)}
                onClick={(e) => e.stopPropagation()}
                onChange={() => toggle(c.clipId)}
                title="mark for removal"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
