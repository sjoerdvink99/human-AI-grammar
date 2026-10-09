// Process 2 — data-grounded suggestions.
// (r1_2 + r2_1) -[human select]-> r3_1 -[human specify]-> r4_1 -[tool match]-> r5_1
// -[tool match]-> r6_1 -[model_1 extract]-> r7_1 -[model_1 generate]~-> r8_1* -[human modify]-> back.
import { useRef, useState } from "react";
import type { ConceptMap, DataEvidence, DataFacets, DataRequest, Dataset, NodeContext, Suggestion } from "../../shared/types";
import { matchDataEvidence, matchNodeContext } from "../../shared/tools";
import { api, integrateSuggestions } from "../state";
import { Json, Step, type StepStatus } from "./Step";
import { SuggestionList } from "./SuggestionList";

interface Props {
  map: ConceptMap;
  dataset: Dataset | null;
  selectedId: string | null;
  commit: (m: ConceptMap) => void;
  setGhosts: (g: { parentId: string; items: Suggestion[] } | undefined) => void;
  setHighlight: (cols: string[]) => void;
}

type S = { status: StepStatus; error?: string };

export function DataSuggestPanel({ map, dataset, selectedId, commit, setGhosts, setHighlight }: Props) {
  // r4: instruction record
  const [request, setRequest] = useState<DataRequest>({ kind: "children", count: 4, note: "" });
  const [ctx, setCtx] = useState<NodeContext | null>(null); // r5_1
  const [evidence, setEvidence] = useState<DataEvidence | null>(null); // r6_1
  const [facets, setFacets] = useState<DataFacets | null>(null); // r7_1
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null); // r8_1*
  const [focusId, setFocusId] = useState<string | null>(null);
  const [steps, setSteps] = useState<Record<string, S>>({});
  const [round, setRound] = useState(0);
  const runId = useRef(0);

  const node = selectedId ? map.nodes[selectedId] : null;
  const busy = Object.values(steps).some((s) => s.status === "running");
  const mark = (k: string, s: S) => setSteps((x) => ({ ...x, [k]: s }));

  async function run() {
    if (!selectedId || !dataset) return;
    const my = ++runId.current;
    setSteps({});
    setSuggestions(null);
    setFacets(null);
    setGhosts(undefined);
    setFocusId(selectedId);
    let step = "match1";
    try {
      // [tool match] r1_2 + r3_1 → r5_1
      const c = matchNodeContext(map, selectedId);
      setCtx(c);
      mark("match1", { status: "done" });
      // [tool match] r5_1 + r2_1 → r6_1
      step = "match2";
      const ev = matchDataEvidence(c, dataset);
      setEvidence(ev);
      setHighlight(ev.matchedColumns.map((m) => m.name));
      mark("match2", { status: "done" });
      // [model_1 extract] r5_1 + r6_1 + r4_1 → r7_1
      step = "extract";
      mark("extract", { status: "running" });
      const f = await api<DataFacets>("/api/p2/extract", { context: c, evidence: ev, request });
      if (my !== runId.current) return;
      setFacets(f);
      mark("extract", { status: "done" });
      // [model_1 generate]~ r7_1 + r4_1 → r8_1*
      step = "generate";
      mark("generate", { status: "running" });
      const s = await api<Suggestion[]>("/api/p2/generate", { facets: f, request, context: c, columns: dataset.columns });
      if (my !== runId.current) return;
      setSuggestions(s);
      setRound((r) => r + 1);
      mark("generate", { status: "done" });
    } catch (e) {
      if (my === runId.current) mark(step, { status: "error", error: (e as Error).message });
    }
  }

  const ghostParent = (id: string) => (request.kind === "children" ? id : map.nodes[id]?.parentId ?? id);

  return (
    <div className="panel">
      <p className="hint">
        Grow the map from the data: the selected concept is matched against the dataset, the model extracts data facets, and
        proposes new concepts linked to columns.
      </p>
      <div className="focus">
        Focus (r3): <strong>{node ? node.label : "— select a concept in the map —"}</strong>
      </div>
      {/* [human specify] → r4_1 */}
      <fieldset className="request">
        <legend>Request (r4)</legend>
        <div className="row">
          <label className="inline">
            Suggest
            <input
              type="number"
              min={1}
              max={10}
              value={request.count}
              onChange={(e) => setRequest({ ...request, count: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })}
            />
          </label>
          <div className="seg">
            {(["children", "siblings"] as const).map((k) => (
              <button key={k} className={request.kind === k ? "on" : ""} onClick={() => setRequest({ ...request, kind: k })}>
                {k}
              </button>
            ))}
          </div>
        </div>
        <textarea
          rows={2}
          placeholder="Optional note, e.g. 'focus on workload-related factors'"
          value={request.note}
          onChange={(e) => setRequest({ ...request, note: e.target.value })}
        />
        <button className="primary" disabled={!node || !dataset || busy || (request.kind === "siblings" && !node?.parentId)} onClick={run}>
          {round > 0 ? "Suggest again" : "Suggest from data"}
        </button>
        {request.kind === "siblings" && node && !node.parentId && <div className="small">The root has no siblings.</div>}
        {!dataset && <div className="small">Load a dataset first.</div>}
      </fieldset>

      <Step actor="tool" op="match" output="r5 node context" status={steps.match1?.status ?? "idle"} error={steps.match1?.error}>
        <Json value={ctx} />
      </Step>
      <Step actor="tool" op="match" output="r6 data evidence" status={steps.match2?.status ?? "idle"} error={steps.match2?.error}>
        {evidence && (
          <ul className="evidence">
            {evidence.matchedColumns.map((m) => (
              <li key={m.name}>
                <strong>{m.name}</strong> <span className="small">(score {m.score})</span> — {m.summary}
              </li>
            ))}
          </ul>
        )}
      </Step>
      <Step actor="model_1" op="extract" output="r7 data facets" status={steps.extract?.status ?? "idle"} error={steps.extract?.error}>
        {facets && (
          <ul className="evidence">
            {facets.facets.map((f, i) => (
              <li key={i}>
                <strong>{f.name}</strong> {f.columns.length > 0 && <span className="small">[{f.columns.join(", ")}]</span>} — {f.evidence}
              </li>
            ))}
          </ul>
        )}
      </Step>
      <Step actor="model_1" op="generate" generative output="r8 suggestions*" status={steps.generate?.status ?? "idle"} error={steps.generate?.error} open>
        {suggestions && focusId && (
          <SuggestionList
            suggestions={suggestions}
            onPreview={(items) => setGhosts(items.length ? { parentId: ghostParent(focusId), items } : undefined)}
            onCommit={(accepted) => {
              // [human modify] → back to r1_2 + r2_1 + r3_1 + r4_1
              if (accepted.length && map.nodes[focusId]) commit(integrateSuggestions(map, focusId, request.kind, accepted, "data"));
              setSuggestions(null);
              setGhosts(undefined);
              setSteps({});
            }}
          />
        )}
      </Step>
    </div>
  );
}
