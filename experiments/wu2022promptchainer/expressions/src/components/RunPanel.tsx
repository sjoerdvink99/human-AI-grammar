// P4: chain_2 + chain_input -> [tool_1 execute] -> chain_output + execution_trace + intermediate_output
//     -> [human evaluate] chain_feedback
// P5: [human modify] intermediate_output_1 -> _2 -> [tool_1 execute] downstream_output + downstream_trace
import { useState } from "react";
import { hooks } from "../api";
import { chainOutputOf, descendants, executeChain, runDownstream } from "../engine/execute";
import type { MaybeValue, NodeStep, Run } from "../engine/types";
import { getState, setState, uid, updateRun, useStore } from "../state/store";
import { KIND_META } from "./ChainNodeView";
import { ValueView, fromEditable, preview, toEditable } from "./ValueView";

function startRun(base: Partial<Run>): Run {
  const s = getState();
  const run: Run = {
    id: uid("run_"),
    at: Date.now(),
    chainVersion: s.chain.version,
    chainInput: s.chain_input,
    trace: { steps: {}, order: [] },
    chainOutput: {},
    feedback: "",
    rating: null,
    status: "running",
    ...base,
  };
  setState((st) => ({ runs: [run, ...st.runs].slice(0, 30), activeRunId: run.id }));
  return run;
}

const onStepFor = (runId: string) => (step: NodeStep) => {
  updateRun(runId, (r) => ({
    status: step.status === "waiting" ? "waiting" : "running",
    trace: { ...r.trace, steps: { ...r.trace.steps, [step.nodeId]: step } },
  }));
};

async function finish(runId: string, p: Promise<import("../engine/types").Trace>) {
  try {
    const trace = await p;
    const chain = getState().chain;
    updateRun(runId, {
      trace,
      chainOutput: chainOutputOf(chain, trace),
      status: Object.values(trace.steps).some((s) => s.status === "error") ? "error" : "done",
    });
  } catch (e) {
    updateRun(runId, (r) => ({ status: "error", trace: { ...r.trace, error: (e as Error).message } }));
  }
}

/** P4 tool_1 execute */
export function runChain() {
  const s = getState();
  const run = startRun({});
  return finish(run.id, executeChain(s.chain, { chainInput: s.chain_input, hooks, onStep: onStepFor(run.id) }));
}

/** P5 tool_1 execute (downstream only) */
function rerunDownstream(parent: Run, nodeId: string, outputs: Record<string, MaybeValue>) {
  const s = getState();
  const run = startRun({ chainInput: parent.chainInput, parentRunId: parent.id, editedNodeId: nodeId });
  return finish(
    run.id,
    runDownstream(s.chain, parent.trace, nodeId, outputs, { chainInput: parent.chainInput, hooks, onStep: onStepFor(run.id) }),
  );
}

export function RunPanel() {
  const chainInput = useStore((s) => s.chain_input);
  const runs = useStore((s) => s.runs);
  const activeId = useStore((s) => s.activeRunId);
  const chain = useStore((s) => s.chain);
  const run = runs.find((r) => r.id === activeId) ?? null;
  const busy = runs.some((r) => r.status === "running" || r.status === "waiting");

  return (
    <div className="runpanel">
      <section>
        <h3>Run the chain</h3>
        <label>
          chain_input
          <textarea rows={3} value={chainInput} onChange={(e) => setState({ chain_input: e.target.value })} />
        </label>
        <button className="primary" disabled={busy || !chainInput.trim()} onClick={runChain}>
          {busy ? "Running…" : "▶ Run chain"}
        </button>
      </section>

      {run && (
        <>
          <section className="run-out">
            <div className="row between">
              <h3>Chain output</h3>
              <span className={`badge st-${run.status}`}>{run.status}</span>
            </div>
            {run.parentRunId && (
              <p className="hint">
                Downstream re-run after editing <b>{chain.nodes.find((n) => n.id === run.editedNodeId)?.data.label ?? run.editedNodeId}</b>{" "}
                (from <a href="#" onClick={(e) => { e.preventDefault(); setState({ activeRunId: run.parentRunId! }); }}>earlier run</a>).
              </p>
            )}
            {run.chainVersion !== chain.version && <p className="warn">This run used chain v{run.chainVersion}; the chain is now v{chain.version}.</p>}
            {run.status === "running" || run.status === "waiting" ? (
              <div className="loading">{run.status === "waiting" ? "Waiting for your selection…" : "Executing…"}</div>
            ) : Object.keys(run.chainOutput).length ? (
              Object.entries(run.chainOutput).map(([k, v]) => (
                <div key={k} className="outblock">
                  <div className="muted">{k}</div>
                  <ValueView value={v} />
                </div>
              ))
            ) : (
              <p className="warn">The chain has no Output node.</p>
            )}
            {run.trace.error && <div className="cnode-err">{run.trace.error}</div>}
            <div className="row eval">
              <button className={run.rating === "up" ? "on" : ""} onClick={() => updateRun(run.id, { rating: run.rating === "up" ? null : "up" })}>
                👍
              </button>
              <button className={run.rating === "down" ? "on" : ""} onClick={() => updateRun(run.id, { rating: run.rating === "down" ? null : "down" })}>
                👎
              </button>
              <input
                placeholder="Feedback on this run (chain_feedback)"
                value={run.feedback}
                onChange={(e) => updateRun(run.id, { feedback: e.target.value })}
              />
            </div>
          </section>

          <section>
            <h3>Execution trace</h3>
            <p className="hint">Edit any intermediate output and re-run only the nodes after it.</p>
            {(run.trace.order.length ? run.trace.order : Object.keys(run.trace.steps))
              .filter((id) => run.trace.steps[id])
              .map((id) => (
                <TraceStep key={id} run={run} step={run.trace.steps[id]} busy={busy} />
              ))}
          </section>
        </>
      )}

      {runs.length > 0 && (
        <section>
          <h3>Run history</h3>
          <ul className="history">
            {runs.map((r) => (
              <li key={r.id} className={r.id === activeId ? "active" : ""} onClick={() => setState({ activeRunId: r.id })}>
                <span className={`badge st-${r.status}`}>{r.status}</span>
                {r.parentRunId ? "↳ downstream " : ""}
                {preview(r.chainInput, 40)}
                <span className="muted right">
                  {r.rating === "up" ? "👍" : r.rating === "down" ? "👎" : ""} {new Date(r.at).toLocaleTimeString()}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function TraceStep({ run, step, busy }: { run: Run; step: NodeStep; busy: boolean }) {
  const chain = useStore((s) => s.chain);
  const [editing, setEditing] = useState<Record<string, { text: string; mode: "text" | "lines" | "json" }> | null>(null);
  const [err, setErr] = useState("");
  const meta = KIND_META[step.kind];
  const hasDownstream = chain.nodes.some((n) => n.id === step.nodeId) && descendants(chain, step.nodeId).size > 0;
  const outEntries = Object.entries(step.outputs).filter(([k]) => !k.startsWith("cat:"));

  const startEdit = () =>
    setEditing(Object.fromEntries(Object.entries(step.outputs).filter(([k]) => !k.startsWith("cat:")).map(([k, v]) => [k, toEditable(v)])));

  const submit = () => {
    try {
      const outputs: Record<string, MaybeValue> = { ...step.outputs };
      for (const [k, e] of Object.entries(editing!)) outputs[k] = fromEditable(e.text, e.mode);
      // keep classifier gates consistent with an edited label
      if (step.kind === "classifier" && typeof outputs.label === "string") {
        const firstIn = Object.values(step.inputs)[0] ?? null;
        for (const k of Object.keys(outputs)) if (k.startsWith("cat:")) outputs[k] = k === `cat:${outputs.label}` ? firstIn : null;
      }
      setEditing(null);
      setErr("");
      rerunDownstream(run, step.nodeId, outputs);
    } catch (e) {
      setErr("Invalid value: " + (e as Error).message);
    }
  };

  return (
    <details className={`trace st-${step.status}`} open={step.edited || step.status === "error"}>
      <summary onClick={() => setState({ selectedNodeId: step.nodeId })}>
        <span className="dot" style={{ background: meta.color }} />
        <b>{step.label}</b> <span className="muted">{meta.title}</span>
        <span className={`badge st-${step.status}`}>
          {step.status}
          {step.edited ? " · edited" : step.carried ? " · carried" : ""}
        </span>
        {step.ms !== undefined && <span className="muted right">{(step.ms / 1000).toFixed(1)}s</span>}
      </summary>
      {Object.keys(step.inputs).length > 0 && (
        <div className="io">
          <div className="muted">inputs</div>
          {Object.entries(step.inputs).map(([k, v]) => (
            <div key={k}>
              <code>{k}</code> <ValueView value={v} compact />
            </div>
          ))}
        </div>
      )}
      {step.prompts && step.prompts.length > 0 && (
        <details>
          <summary className="muted">{step.prompts.length} model prompt(s)</summary>
          {step.prompts.map((p, i) => (
            <pre key={i} className="filled">{p}</pre>
          ))}
        </details>
      )}
      {step.error && <div className="cnode-err">{step.error}</div>}
      {step.status === "done" && !editing && (
        <div className="io">
          <div className="muted">intermediate output</div>
          {outEntries.map(([k, v]) => (
            <div key={k}>
              {outEntries.length > 1 && <code>{k}</code>} <ValueView value={v} compact />
            </div>
          ))}
          {hasDownstream && run.status !== "running" && (
            <button className="small" disabled={busy} onClick={startEdit}>
              ✎ Edit output
            </button>
          )}
        </div>
      )}
      {editing && (
        <div className="io">
          {Object.entries(editing).map(([k, e]) => (
            <label key={k}>
              <code>{k}</code> <small className="muted">({e.mode === "lines" ? "one item per line" : e.mode})</small>
              <textarea
                className={e.mode === "json" ? "mono" : ""}
                rows={Math.min(12, e.text.split("\n").length + 1)}
                value={e.text}
                onChange={(ev) => setEditing({ ...editing, [k]: { ...e, text: ev.target.value } })}
              />
            </label>
          ))}
          {err && <div className="cnode-err">{err}</div>}
          <div className="row">
            <button className="primary" onClick={submit}>
              ▶ Run downstream
            </button>
            <button onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </div>
      )}
    </details>
  );
}
