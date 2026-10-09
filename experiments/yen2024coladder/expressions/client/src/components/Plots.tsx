// plots_1: artifact visual* — gallery produced by P8 [tool_2 execute].
import { useState } from "react";
import type { ExecutionResult } from "../../../shared/types.ts";

export default function Plots({ result, running }: { result: ExecutionResult | null; running: boolean }) {
  const [zoom, setZoom] = useState<number | null>(null);
  if (running) return <div className="empty pulse">Running code…</div>;
  if (!result) return <div className="empty">Press “▶ Run” to execute the code and see its plots.</div>;
  return (
    <div className="plots">
      {result.error && <pre className="error">{result.error}</pre>}
      {result.plots.length === 0 && !result.error && <div className="empty">The code produced no figures.</div>}
      <div className="gallery">
        {result.plots.map((p, i) => (
          <figure key={i} onClick={() => setZoom(i)}>
            <img src={`data:image/png;base64,${p}`} alt={`plot ${i + 1}`} />
            <figcaption>Figure {i + 1}</figcaption>
          </figure>
        ))}
      </div>
      {result.stdout && (
        <details open>
          <summary>Printed output</summary>
          <pre className="stdout">{result.stdout}</pre>
        </details>
      )}
      {zoom !== null && (
        <div className="lightbox" onClick={() => setZoom(null)}>
          <img src={`data:image/png;base64,${result.plots[zoom]}`} alt="" />
        </div>
      )}
    </div>
  );
}
