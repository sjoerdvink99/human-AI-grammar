// Button + status for one model transformation. Handles loading, elapsed time, errors and regeneration (`~`).
import { useEffect, useState } from "react";

interface Props {
  label: string; // e.g. "Extract elements"
  op: string; // design notation, e.g. "[model_1 extract]"
  generative?: boolean;
  hasResult: boolean;
  disabled?: boolean;
  disabledReason?: string;
  run: () => Promise<void>;
}

export function ModelStep({ label, op, generative, hasResult, disabled, disabledReason, run }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    const t = setInterval(() => setElapsed(Math.round((Date.now() - start) / 1000)), 500);
    return () => clearInterval(t);
  }, [busy]);

  const go = async () => {
    if (hasResult && !confirm("Re-running replaces this result and clears later steps. Continue?")) return;
    setBusy(true);
    setError(null);
    setElapsed(0);
    try {
      await run();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="model-step">
      <button className="primary" disabled={busy || disabled} onClick={go} title={disabled ? disabledReason : undefined}>
        {busy ? `Working… ${elapsed}s` : hasResult ? (generative ? `Regenerate: ${label}` : `Re-run: ${label}`) : label}
      </button>
      <code className="op">{op}{generative ? "~" : ""}</code>
      {busy && <span className="spinner" />}
      {disabled && disabledReason && <span className="hint">{disabledReason}</span>}
      {error && <div className="error">⚠ {error}</div>}
    </div>
  );
}
