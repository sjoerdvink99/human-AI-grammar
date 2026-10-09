// Process 2: (r1) -> [human specify] -> (r1 + r8) -> [model_1 generate]~ -> (r9)
import { useState } from "react";
import { post } from "../api";
import { Spinner } from "./SvgImage";

const PRESETS = ["Continue the story with one more paragraph", "Suggest a title", "Rewrite the last paragraph more vividly"];

export function WritingAssistant({ story }: { story: string }) {
  const [writingRequest, setWritingRequest] = useState(""); // r8
  const [outputs, setOutputs] = useState<{ request: string; text: string }[]>([]); // r9 (earlier results kept)
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const { text } = await post<{ text: string }>("/api/p2/generate", { story, writingRequest });
      setOutputs((o) => [{ request: writingRequest, text }, ...o]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <h2>Writing assistant</h2>
      </div>
      <div className="chips">
        {PRESETS.map((p) => (
          <button key={p} className="chip" onClick={() => setWritingRequest(p)}>
            {p}
          </button>
        ))}
      </div>
      <textarea
        rows={2}
        placeholder="What should be written? e.g. 'Describe the village at night'"
        value={writingRequest}
        onChange={(e) => setWritingRequest(e.target.value)}
      />
      <div className="row">
        <button className="primary" disabled={busy || !writingRequest.trim()} onClick={run}>
          Generate text
        </button>
        {busy && <Spinner label="Writing…" />}
      </div>
      {error && <div className="error">{error}</div>}
      {outputs.map((o, i) => (
        <div key={i} className="generated">
          <div className="muted small">“{o.request}”</div>
          <p>{o.text}</p>
          <div className="row">
            <button className="ghost small" onClick={() => navigator.clipboard.writeText(o.text)}>
              Copy
            </button>
            {i === 0 && (
              <button className="ghost small" disabled={busy} onClick={run}>
                Regenerate
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
