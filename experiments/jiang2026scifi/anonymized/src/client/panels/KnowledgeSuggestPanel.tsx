// Process 3 — knowledge-grounded suggestions.
// (r1_2 + r2_1) -[human select]-> r3_2 -[human specify]-> r9_1 -[tool match]-> r5_2
// -[model_1 extract]-> r10_1* -[model_1 expand]~-> r11_1* -[model_1 generate]~-> r12_1* -[human modify]-> back.
import { useRef, useState } from "react";
import type { ConceptMap, KnowledgeRequest, NodeContext, Suggestion } from "../../shared/types";
import { matchNodeContext } from "../../shared/tools";
import { api, integrateSuggestions } from "../state";
import { Json, Step, type StepStatus } from "./Step";
import { SuggestionList } from "./SuggestionList";

interface Props {
  map: ConceptMap;
  selectedId: string | null;
  commit: (m: ConceptMap) => void;
  setGhosts: (g: { parentId: string; items: Suggestion[] } | undefined) => void;
}

type S = { status: StepStatus; error?: string };

export function KnowledgeSuggestPanel({ map, selectedId, commit, setGhosts }: Props) {
  const [request, setRequest] = useState<KnowledgeRequest>({ kind: "children", count: 4, perspective: "" }); // r9_1
  const [ctx, setCtx] = useState<NodeContext | null>(null); // r5_2
  const [keywords, setKeywords] = useState<string[] | null>(null); // r10_1*
  const [expanded, setExpanded] = useState<string[] | null>(null); // r11_1*
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null); // r12_1*
  const [focusId, setFocusId] = useState<string | null>(null);
  const [steps, setSteps] = useState<Record<string, S>>({});
  const [round, setRound] = useState(0);
  const runId = useRef(0);

  const node = selectedId ? map.nodes[selectedId] : null;
  const busy = Object.values(steps).some((s) => s.status === "running");
  const mark = (k: string, s: S) => setSteps((x) => ({ ...x, [k]: s }));

  async function run() {
    if (!selectedId) return;
    const my = ++runId.current;
    setSteps({});
    setKeywords(null);
    setExpanded(null);
    setSuggestions(null);
    setGhosts(undefined);
    setFocusId(selectedId);
    let step = "match";
    try {
      // [tool match] r1_2 + r3_2 → r5_2
      const c = matchNodeContext(map, selectedId);
      setCtx(c);
      mark("match", { status: "done" });
      // [model_1 extract] r5_2 + r9_1 → r10_1*
      step = "extract";
      mark(step, { status: "running" });
      const k = await api<string[]>("/api/p3/extract", { context: c, request });
      if (my !== runId.current) return;
      setKeywords(k);
      mark(step, { status: "done" });
      // [model_1 expand]~ r10_1* + r9_1 → r11_1*
      step = "expand";
      mark(step, { status: "running" });
      const x = await api<string[]>("/api/p3/expand", { terms: k, request });
      if (my !== runId.current) return;
      setExpanded(x);
      mark(step, { status: "done" });
      // [model_1 generate]~ r11_1* + r9_1 → r12_1*
      step = "generate";
      mark(step, { status: "running" });
      const s = await api<Suggestion[]>("/api/p3/generate", { terms: x, request, context: c });
      if (my !== runId.current) return;
      setSuggestions(s);
      setRound((r) => r + 1);
      mark(step, { status: "done" });
    } catch (e) {
      if (my === runId.current) mark(step, { status: "error", error: (e as Error).message });
    }
  }

  const ghostParent = (id: string) => (request.kind === "children" ? id : map.nodes[id]?.parentId ?? id);

  return (
    <div className="panel">
      <p className="hint">
        Grow the map from domain knowledge: the model extracts key terms for the selected concept, expands them, and proposes new
        concepts.
      </p>
      <div className="focus">
        Focus (r3): <strong>{node ? node.label : "— select a concept in the map —"}</strong>
      </div>
      <fieldset className="request">
        <legend>Request (r9)</legend>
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
        <input
          placeholder="Perspective, e.g. 'organizational psychology'"
          value={request.perspective}
          onChange={(e) => setRequest({ ...request, perspective: e.target.value })}
        />
        <button className="primary" disabled={!node || busy || (request.kind === "siblings" && !node?.parentId)} onClick={run}>
          {round > 0 ? "Suggest again" : "Suggest from knowledge"}
        </button>
      </fieldset>

      <Step actor="tool" op="match" output="r5 node context" status={steps.match?.status ?? "idle"} error={steps.match?.error}>
        <Json value={ctx} />
      </Step>
      <Step actor="model_1" op="extract" output="r10 key terms*" status={steps.extract?.status ?? "idle"} error={steps.extract?.error}>
        <div className="chips">{keywords?.map((k) => <span key={k} className="chip static">{k}</span>)}</div>
      </Step>
      <Step actor="model_1" op="expand" generative output="r11 expanded terms*" status={steps.expand?.status ?? "idle"} error={steps.expand?.error}>
        <div className="chips">{expanded?.map((k) => <span key={k} className="chip static alt">{k}</span>)}</div>
      </Step>
      <Step actor="model_1" op="generate" generative output="r12 suggestions*" status={steps.generate?.status ?? "idle"} error={steps.generate?.error} open>
        {suggestions && focusId && (
          <SuggestionList
            suggestions={suggestions}
            onPreview={(items) => setGhosts(items.length ? { parentId: ghostParent(focusId), items } : undefined)}
            onCommit={(accepted) => {
              if (accepted.length && map.nodes[focusId]) commit(integrateSuggestions(map, focusId, request.kind, accepted, "knowledge"));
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
