// r8 (audio) + r9 (visual) rendered by tool_2.
import type { Rendering } from "../../shared/types.ts";

export function Media({ rendering, label, compact }: { rendering: Rendering; label?: string; compact?: boolean }) {
  return (
    <div className={`media ${compact ? "compact" : ""}`}>
      {label && <div className="media-label">{label}</div>}
      {!compact && <img src={rendering.visualUrl} alt={`spectrogram of ${label ?? "sound"}`} className="spectrogram" />}
      <audio controls src={rendering.audioUrl} preload="auto" />
    </div>
  );
}
