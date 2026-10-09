// Process 4 — operationalize a concept of the finished map into a computed feature.
// r1_3 -[human select]-> r13_1 -[human specify]-> r14_1 -[tool extract]-> r15_1
// -[model_1 generate]~-> r16_1* -[model_2 evaluate]~-> r17_1 -[tool execute]-> back to r15_1 + r14_1.
// The loop is a check in code: repeat until execution succeeds and the best candidate scores well enough.
import { useRef, useState } from "react";
import type {
  CodeCandidate,
  CodeEvaluation,
  ConceptMap,
  ConceptSpec,
  Dataset,
  ExecutionResult,
  OperationalizeRequest,
  OperationalizeRound,
} from "../../shared/types";
import { extractConceptSpec } from "../../shared/tools";
import { api } from "../state";
import { Json } from "./Step";

export const MAX_ROUNDS = 3;
export const SCORE_THRESHOLD = 6; // mean of validity and fidelity, 0–10

interface Props {
  map: ConceptMap;
  dataset: Dataset | null;
  selectedId: string | null;
  setHighlight: (cols: string[]) => void;
  setPreviewColumn: (c: { name: string; values: ExecutionResult["values"] } | undefined) => void;
}

export function roundAccepted(ev: CodeEvaluation, ex: ExecutionResult): boolean {
  const best = ev.scores.find((s) => s.index === ev.bestIndex);
  return ex.ok && !!best && (best.validity + best.fidelity) / 2 >= SCORE_THRESHOLD;
}

export function OperationalizePanel({ map, dataset, selectedId, setHighlight, setPreviewColumn }: Props) {
  const [request, setRequest] = useState<OperationalizeRequest>({ goal: "", outputType: "number", candidates: 3 }); // r14_1
  const [spec, setSpec] = useState<ConceptSpec | null>(null); // r15_1
  const [rounds, setRounds] = useState<OperationalizeRound[]>([]);
  const [phase, setPhase] = useState<string>("");
  const [error, setError] = useState("");
  const [shownRound, setShownRound] = useState(0);
  const runId = useRef(0);

  const node = selectedId ? map.nodes[selectedId] : null;
  const busy = phase !== "";

  async function run() {
    if (!selectedId || !dataset) return;
    const my = ++runId.current;
    setRounds([]);
    setError("");
    setPreviewColumn(undefined);
    try {
      // [tool extract] r1_3 + r13_1 → r15_1
      const s = extractConceptSpec(map, selectedId, dataset);
      setSpec(s);
      setHighlight(s.columns.map((c) => c.name));
      const all: OperationalizeRound[] = [];
      for (let round = 1; round <= MAX_ROUNDS; round++) {
        // [model_1 generate]~ r15_1 + r14_1 → r16_1*
        setPhase(`Round ${round}: model_1 generating ${request.candidates} candidates…`);
        const candidates = await api<CodeCandidate[]>("/api/p4/generate", { spec: s, request });
        if (my !== runId.current) return;
        // [model_2 evaluate]~ r15_1 + r14_1 + r16_1* → r17_1
        setPhase(`Round ${round}: model_2 evaluating candidates…`);
        const evaluation = await api<CodeEvaluation>("/api/p4/evaluate", { spec: s, request, candidates });
        if (my !== runId.current) return;
        // [tool execute] best candidate over r2 → back to r15_1 + r14_1
        setPhase(`Round ${round}: executing best candidate…`);
        const execution = await api<ExecutionResult>("/api/p4/execute", {
          code: candidates[evaluation.bestIndex].code,
          dataset,
          request,
        });
        if (my !== runId.current) return;
        const accepted = roundAccepted(evaluation, execution);
        all.push({ round, candidates, evaluation, execution, accepted });
        setRounds([...all]);
        setShownRound(all.length - 1);
        if (execution.ok) setPreviewColumn({ name: `${s.label} (round ${round})`, values: execution.values });
        if (accepted) break;
      }
    } catch (e) {
      if (my === runId.current) setError((e as Error).message);
    } finally {
      if (my === runId.current) setPhase("");
    }
  }

  const r = rounds[shownRound];

  return (
    <div className="panel">
      <p className="hint">
        Turn a concept into a computed feature. model_1 writes candidate code from the concept specification, model_2 scores the
        candidates, and the best one is executed on every row. Rounds repeat (max {MAX_ROUNDS}) until execution succeeds and the
        best score ≥ {SCORE_THRESHOLD}.
      </p>
      <div className="focus">
        Concept (r13): <strong>{node ? node.label : "— select a concept in the map —"}</strong>
      </div>
      <fieldset className="request">
        <legend>Request (r14)</legend>
        <textarea
          rows={2}
          placeholder="Goal, e.g. 'a 0–1 burnout risk score'"
          value={request.goal}
          onChange={(e) => setRequest({ ...request, goal: e.target.value })}
        />
        <div className="row">
          <div className="seg">
            {(["number", "category", "boolean"] as const).map((k) => (
              <button key={k} className={request.outputType === k ? "on" : ""} onClick={() => setRequest({ ...request, outputType: k })}>
                {k}
              </button>
            ))}
          </div>
          <label className="inline">
            Candidates
            <input
              type="number"
              min={1}
              max={5}
              value={request.candidates}
              onChange={(e) => setRequest({ ...request, candidates: Math.max(1, Math.min(5, Number(e.target.value) || 1)) })}
            />
          </label>
        </div>
        <button className="primary" disabled={!node || !dataset || busy} onClick={run}>
          Operationalize
        </button>
        {node && spec === null && node.columns.length === 0 && (
          <div className="small">Tip: link dataset columns to this concept (or its children) in the Edit tab first.</div>
        )}
      </fieldset>

      {spec && (
        <details className="step done">
          <summary>
            <span className="actor tool">[tool extract]</span> → <code>r15 concept spec</code> <span className="status">✓</span>
          </summary>
          <Json value={spec} />
        </details>
      )}
      {phase && (
        <div className="phase">
          <span className="spinner" /> {phase}
        </div>
      )}
      {error && <div className="error">{error}</div>}

      {rounds.length > 0 && (
        <div className="rounds">
          <div className="seg">
            {rounds.map((x, i) => (
              <button key={i} className={i === shownRound ? "on" : ""} onClick={() => {
                setShownRound(i);
                if (x.execution.ok) setPreviewColumn({ name: `${spec?.label} (round ${x.round})`, values: x.execution.values });
              }}>
                Round {x.round} {x.accepted ? "✓" : "✗"}
              </button>
            ))}
          </div>
          {r && (
            <>
              <h4>
                <span className="actor model">[model_1 generate]~</span> r16 candidates · <span className="actor model">[model_2 evaluate]~</span> r17
              </h4>
              {r.candidates.map((c, i) => {
                const sc = r.evaluation.scores.find((s) => s.index === i);
                return (
                  <div key={i} className={`card ${i === r.evaluation.bestIndex ? "best" : ""}`}>
                    <div className="row">
                      <strong className="grow">
                        {i === r.evaluation.bestIndex && "★ "}
                        {c.title}
                      </strong>
                      {sc && (
                        <span className="scores">
                          <Bar label="validity" v={sc.validity} />
                          <Bar label="fidelity" v={sc.fidelity} />
                        </span>
                      )}
                    </div>
                    <div className="small">{c.approach}</div>
                    <pre className="code">{c.code}</pre>
                    {sc && <div className="small eval">model_2: {sc.comment}</div>}
                  </div>
                );
              })}
              <h4>
                <span className="actor tool">[tool execute]</span> best candidate
              </h4>
              <div className={`exec ${r.execution.ok ? "ok" : "fail"}`}>
                {r.execution.ok ? "Executed" : "Failed"}: {r.execution.error ?? r.execution.summary}
                {r.execution.errorsPerRow > 0 && <span className="small"> · {r.execution.errorsPerRow} row errors</span>}
                {r.execution.ok && <div className="small">Values are shown as the first column of the dataset table below.</div>}
              </div>
              <div className="small">
                {r.accepted
                  ? "Round accepted: execution succeeded and the best candidate met the score threshold."
                  : r.round < MAX_ROUNDS
                    ? "Round rejected; regenerated from the same specification and request."
                    : "Maximum rounds reached."}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Bar({ label, v }: { label: string; v: number }) {
  return (
    <span className="bar" title={`${label}: ${v}/10`}>
      <span className="bar-label">{label}</span>
      <span className="bar-track">
        <span className="bar-fill" style={{ width: `${v * 10}%` }} />
      </span>
      <span className="bar-v">{v}</span>
    </span>
  );
}
