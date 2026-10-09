// Process 1 trigger: edit r1 (configs) and r2 (examples), then run tool_1 execute → model_1 assign → model_1 generate → tool_3 compose.
import { useEffect, useState } from "react";
import type { Example, PromptConfig } from "../shared/types";
import { api } from "./api";
import { JobBar, type ViewProps } from "./App";

export function SetupView({ state, jobs, refresh, onDone }: ViewProps & { onDone: () => void }) {
  const [configs, setConfigs] = useState<PromptConfig[]>(state.configs);
  const [examples, setExamples] = useState<Example[]>(state.examples);
  const [err, setErr] = useState("");
  const [importText, setImportText] = useState("");
  const job = jobs.process1;
  const running = job?.running;

  // sync from server only when the stored inputs actually change (polling creates new references)
  const serverKey = JSON.stringify([state.configs, state.examples]);
  useEffect(() => {
    setConfigs(state.configs);
    setExamples(state.examples);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey]);

  const wasRunning = useState({ v: false })[0];
  useEffect(() => {
    if (wasRunning.v && job && !job.running && !job.error) onDone();
    wasRunning.v = Boolean(job?.running);
  }, [job, onDone, wasRunning]);

  const save = async () => {
    setErr("");
    try {
      await api("/inputs", "PUT", { configs, examples });
      await refresh();
      return true;
    } catch (e) {
      setErr((e as Error).message);
      return false;
    }
  };
  const run = async () => {
    if (!(await save())) return;
    try {
      await api("/process1", "POST");
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const doImport = () => {
    try {
      const parsed = JSON.parse(importText);
      const arr: unknown[] = Array.isArray(parsed) ? parsed : [];
      const ex = arr.map((x, i) =>
        typeof x === "string"
          ? { id: `imp${i + 1}`, input: x }
          : { id: String((x as Example).id ?? `imp${i + 1}`), input: String((x as Example).input), reference: (x as Example).reference },
      );
      if (!ex.length || ex.some((e) => !e.input || e.input === "undefined")) throw new Error("expected a JSON array of strings or {id,input,reference}");
      setExamples(ex);
      setImportText("");
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const n = configs.length * examples.length;
  return (
    <div className="view">
      <section>
        <h2>Prompt configurations <small>r1</small></h2>
        <div className="cards">
          {configs.map((c, i) => (
            <div className="card" key={c.id}>
              <div className="row">
                <input value={c.name} onChange={(e) => setConfigs(configs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <select value={c.model} onChange={(e) => setConfigs(configs.map((x, j) => (j === i ? { ...x, model: e.target.value } : x)))}>
                  <option value="haiku">haiku</option>
                  <option value="sonnet">sonnet</option>
                  <option value="opus">opus</option>
                </select>
                <button className="ghost" onClick={() => setConfigs(configs.filter((_, j) => j !== i))} disabled={configs.length <= 1}>✕</button>
              </div>
              <textarea rows={4} value={c.template} onChange={(e) => setConfigs(configs.map((x, j) => (j === i ? { ...x, template: e.target.value } : x)))} />
              <div className="muted small">Use <code>{"{{input}}"}</code> where the example input goes.</div>
            </div>
          ))}
          <button
            className="ghost add"
            onClick={() => setConfigs([...configs, { id: `cfg_${Date.now().toString(36)}`, name: `config ${configs.length + 1}`, template: "{{input}}", model: "haiku" }])}
          >
            + configuration
          </button>
        </div>
      </section>

      <section>
        <h2>Test inputs <small>r2</small></h2>
        <table className="grid">
          <thead><tr><th>id</th><th>input</th><th>reference (optional)</th><th /></tr></thead>
          <tbody>
            {examples.map((e, i) => (
              <tr key={i}>
                <td><input className="narrow" value={e.id} onChange={(ev) => setExamples(examples.map((x, j) => (j === i ? { ...x, id: ev.target.value } : x)))} /></td>
                <td><textarea rows={1} value={e.input} onChange={(ev) => setExamples(examples.map((x, j) => (j === i ? { ...x, input: ev.target.value } : x)))} /></td>
                <td><textarea rows={1} value={e.reference ?? ""} onChange={(ev) => setExamples(examples.map((x, j) => (j === i ? { ...x, reference: ev.target.value } : x)))} /></td>
                <td><button className="ghost" onClick={() => setExamples(examples.filter((_, j) => j !== i))}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row">
          <button className="ghost" onClick={() => setExamples([...examples, { id: `ex${examples.length + 1}_${Date.now().toString(36).slice(-3)}`, input: "" }])}>+ input</button>
          <details>
            <summary>Import JSON</summary>
            <textarea rows={4} placeholder='["question 1", ...] or [{"id":"a","input":"...","reference":"..."}]' value={importText} onChange={(e) => setImportText(e.target.value)} />
            <button onClick={doImport}>Replace inputs</button>
          </details>
        </div>
      </section>

      <section className="actions">
        {err && <div className="error">{err}</div>}
        <button onClick={save} className="ghost" disabled={running}>Save</button>
        <button onClick={run} disabled={running}>
          Run evaluation ({n} runs) {state.table.length > 0 && "· replaces current results"}
        </button>
        <JobBar job={job} />
        <p className="muted small">
          Runs each configuration on each input (tool_1 execute), then a judge model labels each output pass / partial / fail (model_1 assign)
          and explains it (model_1 generate), and the results are composed into a table (tool_3 compose).
        </p>
      </section>
    </div>
  );
}
