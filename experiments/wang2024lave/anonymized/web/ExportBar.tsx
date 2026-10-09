// P15: choose resolution (r49) → render (tool_3 execute) → r50.
import { useState } from "react";
import type { Resolution } from "../server/types";
import { post, type AppState } from "./api";

export default function ExportBar({ state, act }: { state: AppState; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [res, setRes] = useState<Resolution>("720p");
  const latest = state.exports[0];
  return (
    <div className="export">
      <div className="seg">
        {(["480p", "720p", "1080p"] as Resolution[]).map((r) => (
          <button key={r} className={res === r ? "on" : ""} onClick={() => setRes(r)}>{r}</button>
        ))}
      </div>
      <button className="btn primary" disabled={state.busy.export || !state.timeline.clips.length}
        onClick={() => act(() => post("/api/export", { resolution: res }))}>
        {state.busy.export ? "Rendering…" : "Export video"}
      </button>
      {latest && <a href={`/media/exports/${latest.file}`} target="_blank" rel="noreferrer">Latest export ({latest.resolution})</a>}
    </div>
  );
}
