// Output panel (process 8): plots* and printed output from tool_2.
import { useStore } from '../store.ts';

export function OutputPanel() {
  const run = useStore((s) => s.run);
  const status = useStore((s) => s.runStatus);
  return (
    <div className="output">
      {status && <div className="muted shimmer">{status}</div>}
      {!run && !status && <div className="muted">Run the program to see printed output and plots here. Python runs in your browser (Pyodide); the first run downloads the runtime.</div>}
      {run && (
        <>
          <div className="muted small">finished in {run.durationMs} ms</div>
          {run.images.map((src, i) => <img key={i} src={src} alt={`plot ${i + 1}`} className="plot" />)}
          {run.stdout && <pre className="stdout">{run.stdout}</pre>}
          {run.error && <pre className="stderr">{run.error}</pre>}
          {!run.stdout && !run.error && !run.images.length && <div className="muted">(no output)</div>}
        </>
      )}
    </div>
  );
}
