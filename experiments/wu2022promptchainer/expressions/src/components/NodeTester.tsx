// P3: node_prompt + test_input -> [tool_1 compose] filled_prompt -> [model_1 generate]~ test_output
//     -> [human evaluate] node_feedback -> [human modify] node_prompt (loop: "Test again")
import { useState } from "react";
import { hooks } from "../api";
import { applyHandles, extractHandles, fillPrompt } from "../engine/handles";
import { classifyOne } from "../engine/steps";
import type { ChainNode, TestRound } from "../engine/types";
import { getState, setState, uid, useStore } from "../state/store";

const EMPTY: TestRound[] = [];
const NO_INPUT: Record<string, string> = {};

export function NodeTester({ node }: { node: ChainNode }) {
  const rounds = useStore((s) => s.testRounds[node.id] ?? EMPTY);
  const testInput = useStore((s) => s.testInputs[node.id] ?? NO_INPUT);
  const [busy, setBusy] = useState(false);
  const handles = node.data.handles ?? [];
  const prompt = node.data.prompt ?? "";
  const filledPrompt = fillPrompt(prompt, testInput); // tool_1 compose (live preview)

  const setInput = (h: string, v: string) =>
    setState((s) => ({ testInputs: { ...s.testInputs, [node.id]: { ...(s.testInputs[node.id] ?? {}), [h]: v } } }));
  const setRound = (id: string, patch: Partial<TestRound>) =>
    setState((s) => ({
      testRounds: { ...s.testRounds, [node.id]: (s.testRounds[node.id] ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r)) },
    }));

  const run = async () => {
    setBusy(true);
    const round: TestRound = {
      id: uid("r_"),
      at: Date.now(),
      prompt,
      testInput: { ...testInput },
      filledPrompt,
      output: "",
      rating: null,
      feedback: "",
    };
    try {
      if (node.type === "classifier") {
        round.output = await classifyOne(filledPrompt, node.data.categories ?? [], node.data.role ?? "model_1", hooks, []);
      } else {
        round.output = await hooks.model({ role: node.data.role ?? "model_1", prompt: filledPrompt });
      }
    } catch (e) {
      round.error = (e as Error).message;
    }
    setState((s) => ({ testRounds: { ...s.testRounds, [node.id]: [round, ...(s.testRounds[node.id] ?? [])] } }));
    setBusy(false);
  };

  return (
    <section className="tester">
      <h4>Test this node</h4>
      {handles.map((h) => (
        <label key={h}>
          test input <code>{h}</code>
          <textarea rows={2} value={testInput[h] ?? ""} onChange={(e) => setInput(h, e.target.value)} />
        </label>
      ))}
      <details>
        <summary>Filled prompt (sent to {node.data.role ?? "model_1"})</summary>
        <pre className="filled">{filledPrompt}</pre>
      </details>
      <button className="primary" disabled={busy || !prompt.trim()} onClick={run}>
        {busy ? "Running…" : rounds.length ? "Test again" : "Run test"}
      </button>
      {busy && <div className="loading">Waiting for the model…</div>}

      {rounds.map((r, i) => {
        const promptChanged = i < rounds.length - 1 && rounds[i + 1].prompt !== r.prompt;
        return (
          <div key={r.id} className={`round ${i === 0 ? "latest" : ""}`}>
            <div className="row between">
              <strong>Round {rounds.length - i}</strong>
              <span className="muted">
                {new Date(r.at).toLocaleTimeString()}
                {promptChanged ? " · prompt changed" : ""}
                {r.prompt !== prompt ? " · older prompt" : ""}
              </span>
            </div>
            {r.prompt !== prompt && (
              <details>
                <summary>Prompt used</summary>
                <pre className="filled">{r.prompt}</pre>
                <button className="small" onClick={() => restorePrompt(node.id, r.prompt)}>
                  Restore this prompt
                </button>
              </details>
            )}
            {r.error ? <div className="cnode-err">{r.error}</div> : <div className="val-text output">{r.output}</div>}
            <div className="row eval">
              <button className={r.rating === "up" ? "on" : ""} onClick={() => setRound(r.id, { rating: r.rating === "up" ? null : "up" })}>
                👍
              </button>
              <button className={r.rating === "down" ? "on" : ""} onClick={() => setRound(r.id, { rating: r.rating === "down" ? null : "down" })}>
                👎
              </button>
              <input
                placeholder="Feedback: what should change in the prompt?"
                value={r.feedback}
                onChange={(e) => setRound(r.id, { feedback: e.target.value })}
              />
            </div>
          </div>
        );
      })}
      {rounds.length > 0 && <p className="hint">Edit the prompt above based on your feedback, then press “Test again”.</p>}
    </section>
  );
}

/** human modify (loop back): restore an earlier node_prompt and re-derive its handles. */
function restorePrompt(nodeId: string, prompt: string) {
  const s = getState();
  const chain = { ...s.chain, nodes: s.chain.nodes.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, prompt } } : n)) };
  setState({ chain: applyHandles(chain, extractHandles(nodeId, prompt)) });
}
