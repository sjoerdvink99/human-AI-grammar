// Steps 9–13: [human specify] r8 → [model_2 compose]~ r9 → ([human specify] r10 → [model_2 modify]~ r9)* → [model_2 evaluate]~ r11
import { runOp } from "../api";
import { ModelStep } from "../components/ModelStep";
import { RecordEditor } from "../components/RecordEditor";
import { clearFrom } from "../state";
import type { Criterion, Score } from "../../shared/schemas";
import type { StageProps } from "./types";

const drafts = (s: StageProps["s"]) => s.drafts.filter((d) => d.text.trim());

export function CriteriaStage({ s, set, goTo }: StageProps) {
  const ctx = { imageId: s.imageId, task: s.task, insights: s.insights, drafts: drafts(s) };
  const round = s.criteriaHistory.length;

  return (
    <section>
      <h2>Evaluation criteria</h2>
      <div className="field">
        <label>Guidelines <span className="rep">r3 · instruction record* (from setup)</span></label>
        <RecordEditor rows={s.guidelines} columns={[
          { key: "id", label: "id", type: "readonly", width: "50px" },
          { key: "title", label: "Title", type: "readonly", width: "30%" },
          { key: "text", label: "Guideline", type: "readonly" },
        ]} />
      </div>
      <div className="field">
        <label>Evaluation goal <span className="rep">r8 · instruction language</span></label>
        <textarea
          rows={2}
          placeholder="What matters most when judging the drafts? e.g. Accuracy first, then whether a screen-reader user gets the trend in one sentence."
          value={s.evalGoal}
          onChange={(e) => set((x) => ({ ...x, evalGoal: e.target.value }))}
        />
      </div>
      <ModelStep
        label="Compose criteria"
        op="[model_2 compose]"
        generative
        hasResult={s.criteria.length > 0}
        disabled={!s.evalGoal.trim()}
        disabledReason="Describe the evaluation goal first."
        run={async () => {
          const criteria = await runOp<Criterion>("compose-criteria", {
            ...ctx, guidelines: s.guidelines.filter((g) => g.title.trim()), evalGoal: s.evalGoal,
          });
          set((x) => ({ ...clearFrom(x, 5), criteria, criteriaHistory: [{ criteria, feedback: null }] }));
        }}
      />

      {s.criteria.length > 0 && (
        <>
          <h3>Criteria <span className="rep">r9 · instruction record* · round {Math.max(1, s.criteriaHistory.findIndex((h) => JSON.stringify(h.criteria) === JSON.stringify(s.criteria)) + 1)} of {round}</span></h3>
          <RecordEditor rows={s.criteria} columns={[
            { key: "id", label: "id", type: "readonly", width: "50px" },
            { key: "name", label: "Criterion", type: "readonly", width: "22%" },
            { key: "description", label: "What 5 vs 1 looks like", type: "readonly" },
            { key: "guideline_ids", label: "Guidelines", type: "readonly", width: "12%" },
          ]} />

          <div className="field">
            <label>Feedback on the criteria <span className="rep">r10 · instruction language</span></label>
            <textarea
              rows={2}
              placeholder="e.g. Merge the two clarity criteria; add one about mentioning the data source."
              value={s.criteriaFeedback}
              onChange={(e) => set((x) => ({ ...x, criteriaFeedback: e.target.value }))}
            />
          </div>
          <ModelStep
            label="Refine criteria"
            op="[model_2 modify]"
            generative
            hasResult={false}
            disabled={!s.criteriaFeedback.trim()}
            disabledReason="Write feedback to refine, or evaluate with these criteria."
            run={async () => {
              const criteria = await runOp<Criterion>("refine-criteria", {
                ...ctx, criteria: s.criteria, feedback: s.criteriaFeedback,
              });
              set((x) => ({
                ...clearFrom(x, 6),
                criteria,
                criteriaFeedback: "",
                criteriaHistory: [...x.criteriaHistory, { criteria, feedback: x.criteriaFeedback }],
              }));
            }}
          />

          {s.criteriaHistory.length > 1 && (
            <details className="history">
              <summary>Earlier rounds ({s.criteriaHistory.length - 1})</summary>
              {s.criteriaHistory.map((h, i) => (
                <div key={i} className="round">
                  <strong>Round {i + 1}</strong>
                  {h.feedback && <em> — after feedback: “{h.feedback}”</em>}
                  <ul>{h.criteria.map((c) => <li key={c.id}><b>{c.name}</b>: {c.description}</li>)}</ul>
                  {JSON.stringify(h.criteria) !== JSON.stringify(s.criteria) && (
                    <button className="secondary small" onClick={() => set((x) => ({ ...clearFrom(x, 6), criteria: h.criteria }))}>
                      Use these criteria
                    </button>
                  )}
                </div>
              ))}
            </details>
          )}

          <ModelStep
            label="Evaluate drafts"
            op="[model_2 evaluate]"
            generative
            hasResult={s.scores.length > 0}
            run={async () => {
              const scores = await runOp<Score>("evaluate-drafts", { ...ctx, criteria: s.criteria });
              set((x) => ({ ...clearFrom(x, 6), scores }));
              goTo(6);
            }}
          />
        </>
      )}
    </section>
  );
}
