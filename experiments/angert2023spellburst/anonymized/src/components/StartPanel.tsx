// P1: (r1_1 code) → [tool_2 execute] → r2 chart → [tool_1 compose] → r3_1 graph with a root node.
import { useState } from 'react';
import { EXAMPLES } from '../examples';
import { useSession } from '../store';
import { CodeEditor } from './CodeEditor';
import { parseSpec, pretty } from '../lib/spec';

export function StartPanel({ onDone }: { onDone?: () => void }) {
  const { addChart } = useSession();
  const [exampleIdx, setExampleIdx] = useState(0);
  const [code, setCode] = useState(pretty(EXAMPLES[0].spec));
  const [label, setLabel] = useState(EXAMPLES[0].name);
  const [error, setError] = useState<string>();

  const start = async () => {
    try {
      parseSpec(code);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    setError(undefined);
    await addChart({ label: label || 'Start', origin: 'root', code }, []);
    onDone?.();
  };

  return (
    <div className="panel start-panel">
      <h2>Start a chart</h2>
      <p className="hint">Pick an example or paste any Vega-Lite spec. Data files are available at <code>data/&lt;file&gt;</code>.</p>
      <label className="field">
        Example
        <select
          value={exampleIdx}
          onChange={(e) => {
            const i = Number(e.target.value);
            setExampleIdx(i);
            setCode(pretty(EXAMPLES[i].spec));
            setLabel(EXAMPLES[i].name);
          }}
        >
          {EXAMPLES.map((ex, i) => (
            <option key={ex.name} value={i}>{ex.name}</option>
          ))}
        </select>
      </label>
      <label className="field">
        Name
        <input value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <CodeEditor value={code} onChange={setCode} height="320px" />
      {error && <div className="error-box">{error}</div>}
      <div className="row">
        <button className="primary" onClick={start}>Run &amp; add to graph</button>
        {onDone && <button onClick={onDone}>Cancel</button>}
      </div>
    </div>
  );
}
