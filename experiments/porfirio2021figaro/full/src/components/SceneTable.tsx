// Tabular view of one scene_recording.
import type { SceneRecording } from "../../shared/types.ts";

export function SceneTable({ scene, audio }: { scene: SceneRecording; audio?: Map<string, string> }) {
  return (
    <div className="scene-table">
      <table className="table small">
        <thead>
          <tr><th>t (s)</th><th>actor</th><th>event</th><th>value</th><th>intent</th><th>human @</th><th>robot @</th><th>near</th></tr>
        </thead>
        <tbody>
          {scene.rows.map((r, i) => (
            <tr key={i} className={`ev-${r.event}`}>
              <td>{(r.t / 1000).toFixed(1)}</td>
              <td><span className={`dot ${r.actor}`} />{r.actor}</td>
              <td>{r.event}</td>
              <td>
                {r.event === "speech" ? `“${r.value || "…"}”` : r.value}
                {r.utteranceId && audio?.get(r.utteranceId) && <audio controls src={audio.get(r.utteranceId)} className="mini-audio" />}
              </td>
              <td>{r.speechLabel && <span className={`tag ${r.speechLabel === "unknown" ? "warn" : ""}`}>{r.speechLabel}</span>}</td>
              <td>{r.humanRegion ?? "—"}</td>
              <td>{r.robotRegion ?? "—"}</td>
              <td>{r.near ? "yes" : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
