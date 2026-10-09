// model_1 (author) part of the process: steps 2–8.
import { runOp } from "../api";
import { ModelStep } from "../components/ModelStep";
import { RecordEditor, nextId } from "../components/RecordEditor";
import { clearFrom } from "../state";
import type { Draft, Element, Fact, Insight } from "../../shared/schemas";
import type { StageProps } from "./types";

const base = (s: StageProps["s"]) => ({ imageId: s.imageId, task: s.task });

// step 2: [human modify] r4_1 → r4_2 ; step 3: [model_1 extract] → r5
export function ElementsStage({ s, set, goTo }: StageProps) {
  return (
    <section>
      <h2>Elements <span className="rep">r4 · artifact record*</span></h2>
      <p className="hint">Review what the author model found in the image. Correct, delete or add elements before facts are extracted.</p>
      <RecordEditor<Element>
        rows={s.elements}
        columns={[
          { key: "id", label: "id", type: "readonly", width: "50px" },
          { key: "name", label: "Name", type: "text", width: "22%" },
          { key: "kind", label: "Kind", type: "text", width: "14%" },
          { key: "details", label: "Details", type: "textarea" },
        ]}
        onChange={(elements) => set((x) => ({ ...x, elements }))}
        newRow={() => ({ id: nextId(s.elements, "e"), name: "", kind: "", details: "" })}
      />
      <ModelStep
        label="Extract facts"
        op="[model_1 extract]"
        hasResult={s.facts.length > 0}
        disabled={s.elements.length === 0}
        run={async () => {
          const facts = await runOp<Fact>("extract-facts", { ...base(s), elements: s.elements.filter((e) => e.name.trim()) });
          set((x) => ({ ...clearFrom(x, 2), facts }));
          goTo(2);
        }}
      />
    </section>
  );
}

// step 4: [human modify] r5 ; step 5: [model_1 generate]~ → r6
export function FactsStage({ s, set, goTo }: StageProps) {
  return (
    <section>
      <h2>Facts <span className="rep">r5 · artifact record*</span></h2>
      <p className="hint">Facts must be verifiable in the image. Element ids refer to the elements (r4) listed on the left.</p>
      <RecordEditor<Fact>
        rows={s.facts}
        columns={[
          { key: "id", label: "id", type: "readonly", width: "50px" },
          { key: "statement", label: "Statement", type: "textarea" },
          { key: "element_ids", label: "Elements", type: "refs", width: "18%" },
        ]}
        onChange={(facts) => set((x) => ({ ...x, facts }))}
        newRow={() => ({ id: nextId(s.facts, "f"), statement: "", element_ids: [] })}
      />
      <ModelStep
        label="Generate insights"
        op="[model_1 generate]"
        generative
        hasResult={s.insights.length > 0}
        disabled={s.facts.length === 0}
        run={async () => {
          const insights = await runOp<Insight>("generate-insights", {
            ...base(s), elements: s.elements, facts: s.facts.filter((f) => f.statement.trim()),
          });
          set((x) => ({ ...clearFrom(x, 3), insights }));
          goTo(3);
        }}
      />
    </section>
  );
}

// step 6: [human modify] r6 ; step 7: [model_1 compose]~ → r7
export function InsightsStage({ s, set, goTo }: StageProps) {
  return (
    <section>
      <h2>Insights <span className="rep">r6 · artifact record*</span></h2>
      <p className="hint">Keep the insights the descriptions should convey. Delete ones that miss the point; adjust importance.</p>
      <RecordEditor<Insight>
        rows={s.insights}
        columns={[
          { key: "id", label: "id", type: "readonly", width: "50px" },
          { key: "insight", label: "Insight", type: "textarea" },
          { key: "fact_ids", label: "Facts", type: "refs", width: "14%" },
          { key: "importance", label: "Importance", type: "select", options: ["high", "medium", "low"], width: "110px" },
        ]}
        onChange={(insights) => set((x) => ({ ...x, insights }))}
        newRow={() => ({ id: nextId(s.insights, "i"), insight: "", fact_ids: [], importance: "medium" })}
      />
      <ModelStep
        label="Compose drafts"
        op="[model_1 compose]"
        generative
        hasResult={s.drafts.length > 0}
        disabled={s.insights.length === 0}
        run={async () => {
          const drafts = await runOp<Draft>("compose-drafts", {
            ...base(s), elements: s.elements, facts: s.facts, insights: s.insights.filter((i) => i.insight.trim()),
          });
          set((x) => ({ ...clearFrom(x, 4), drafts }));
          goTo(4);
        }}
      />
    </section>
  );
}

// step 8: [human modify] r7_1 → r7_2
export function DraftsStage({ s, set, goTo }: StageProps) {
  const update = (i: number, patch: Partial<Draft>) =>
    set((x) => ({ ...x, drafts: x.drafts.map((d, j) => (j === i ? { ...d, ...patch } : d)) }));
  return (
    <section>
      <h2>Drafts <span className="rep">r7 · artifact record*</span></h2>
      <p className="hint">Edit the drafts directly. When they are ready, continue to evaluation.</p>
      <div className="cards">
        {s.drafts.map((d, i) => (
          <div className="card" key={d.id}>
            <div className="card-head">
              <span className="pill">{d.id}</span>
              <input className="title" value={d.title} onChange={(e) => update(i, { title: e.target.value })} />
              <button className="icon" title="Delete draft" onClick={() => set((x) => ({ ...x, drafts: x.drafts.filter((_, j) => j !== i) }))}>×</button>
            </div>
            <textarea rows={7} value={d.text} onChange={(e) => update(i, { text: e.target.value })} />
            <div className="meta">uses insights: {d.insight_ids.join(", ") || "—"} · {d.text.trim().split(/\s+/).filter(Boolean).length} words</div>
          </div>
        ))}
      </div>
      <button
        className="secondary small"
        onClick={() => set((x) => ({ ...x, drafts: [...x.drafts, { id: nextId(x.drafts, "d"), title: "My draft", text: "", insight_ids: [] }] }))}
      >
        + Add draft
      </button>
      <div className="model-step">
        <button className="primary" disabled={!s.drafts.some((d) => d.text.trim())} onClick={() => goTo(5)}>
          Continue to evaluation →
        </button>
      </div>
    </section>
  );
}
