// Plan mode.
// P1: text_1 -> [human select] argument -> [model generate]~ aspects* -> [human select] -> [model generate]~ discussion points*
//     -> [human select] -> [tool compose] outline_1
// P2: [human modify] text -> [human select] user_goal -> [tool compose] outline_2 -> [human modify] outline_3
// P3: [human modify] outline
import { useRef } from "react";
import { addGoalNode, composeOutline } from "../shared/outline.ts";
import { api, useStep } from "./api.ts";
import { OutlineView } from "./OutlineView.tsx";
import { pointKey, type Actions, type Doc } from "./store.ts";
import { CheckList, Status, toggle } from "./ui.tsx";

const EXAMPLE = `Assignment: Should cities ban private cars from their centres? Take a position.

My notes: I live in a mid-sized city where the centre is choked with traffic. I think city centres should become car-free, because it would make streets safer and cleaner and bring life back to local shops. But I worry about people with disabilities and delivery workers. Some shop owners say they would lose customers who drive in from the suburbs.`;

export function PlanView({ doc, actions, onWriteDraft, drafting }: { doc: Doc; actions: Actions; onWriteDraft: () => void; drafting: boolean }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const { plan } = doc;
  const aspectsStep = useStep();
  const pointsStep = useStep();

  const selectionInText = () => {
    const el = ta.current;
    if (!el) return "";
    return el.value.slice(el.selectionStart, el.selectionEnd).trim();
  };

  // P1 [human select] argument_1
  const useAsArgument = () => {
    const s = selectionInText() || doc.text.trim();
    if (s) actions.setPlan((p) => ({ ...p, argument: s }));
  };

  // P1 [tool compose] + [model generate]~ aspects_1*
  const suggestAspects = () =>
    aspectsStep.run(async () => {
      const r = await api.aspects(doc.text, plan.argument);
      actions.setPlan((p) => ({ ...p, aspects: r.items, selectedAspects: [], discussionPoints: [], selectedPoints: [] }));
    });

  // P1 [tool compose] discussion_prompts_1* + [model generate]~ discussion_points_1*
  const suggestPoints = () =>
    pointsStep.run(async () => {
      const r = await api.discussionPoints({ argument: plan.argument, aspects: plan.selectedAspects, text: doc.text });
      actions.setPlan((p) => ({ ...p, discussionPoints: r.results, selectedPoints: [] }));
    });

  // P1 [tool compose] outline_1
  const buildOutline = () => {
    if (doc.outline && !confirm("Replace the current outline with a new one built from your selections? (You can undo.)")) return;
    const selected = plan.discussionPoints
      .map((ap) => ({ aspect: ap.aspect, points: ap.points.filter((pt) => plan.selectedPoints.includes(pointKey(ap.aspect, pt))) }))
      .filter((ap) => ap.points.length > 0);
    actions.commitOutline(composeOutline(plan.argument, selected));
  };

  // P2 [human select] user_goal_1 + [tool compose] outline_2
  const addGoal = () => {
    const s = selectionInText();
    if (s && doc.outline) actions.commitOutline((o) => (o ? addGoalNode(o, s) : o));
  };

  const pointsChosen = plan.selectedPoints.length;

  return (
    <div className="plan">
      <section className="col">
        <h2>Your text</h2>
        <p className="hint">Write or paste your assignment, notes or position. Then highlight the sentence that states your argument.</p>
        <textarea
          ref={ta}
          className="source"
          value={doc.text}
          placeholder="e.g. an essay prompt and your rough thoughts…"
          onFocus={actions.snapshotText}
          onChange={(e) => actions.setText(e.target.value)}
        />
        <div className="row">
          <button className="primary" disabled={!doc.text.trim()} onClick={useAsArgument}>
            Use selection as argument
          </button>
          {doc.outline && (
            <button onClick={addGoal} title="Highlight a sentence describing something you want the essay to do">
              Add selection to outline as goal
            </button>
          )}
          {!doc.text && (
            <button className="link" onClick={() => actions.setText(EXAMPLE)}>
              Insert example
            </button>
          )}
        </div>
        {doc.textVersions.length > 0 && <div className="meta">text version {doc.textVersions.length + 1}</div>}
      </section>

      <section className="col">
        <h2>Explore</h2>
        <div className="card">
          <div className="focus-label">Argument</div>
          {plan.argument ? <blockquote>{plan.argument}</blockquote> : <p className="hint">No argument selected yet.</p>}
          <button className="primary" disabled={!plan.argument || aspectsStep.loading} onClick={suggestAspects}>
            {plan.aspects.length ? "Suggest different aspects" : "Suggest aspects"}
          </button>
          <Status {...aspectsStep} label="Finding aspects…" onRetry={suggestAspects} />
        </div>

        {plan.aspects.length > 0 && (
          <div className="card">
            <div className="focus-label">Aspects — pick the ones to discuss</div>
            <CheckList
              items={plan.aspects}
              selected={plan.selectedAspects}
              onToggle={(a) => actions.setPlan((p) => ({ ...p, selectedAspects: toggle(p.selectedAspects, a) }))}
            />
            <button className="primary" disabled={!plan.selectedAspects.length || pointsStep.loading} onClick={suggestPoints}>
              Suggest discussion points ({plan.selectedAspects.length})
            </button>
            <Status {...pointsStep} label="Developing discussion points…" onRetry={suggestPoints} />
          </div>
        )}

        {plan.discussionPoints.length > 0 && (
          <div className="card">
            <div className="focus-label">Discussion points — pick the ones to keep</div>
            {plan.discussionPoints.map((ap) => (
              <div key={ap.aspect} className="group">
                <h4>{ap.aspect}</h4>
                <CheckList
                  items={ap.points}
                  selected={ap.points.filter((pt) => plan.selectedPoints.includes(pointKey(ap.aspect, pt)))}
                  onToggle={(pt) => actions.setPlan((p) => ({ ...p, selectedPoints: toggle(p.selectedPoints, pointKey(ap.aspect, pt)) }))}
                />
              </div>
            ))}
            <button className="primary" disabled={!pointsChosen} onClick={buildOutline}>
              Build outline from {pointsChosen} point{pointsChosen === 1 ? "" : "s"}
            </button>
          </div>
        )}
      </section>

      <section className="col">
        <div className="col-head">
          <h2>Outline</h2>
          {doc.outlineVersions.length > 0 && (
            <button className="small" onClick={actions.undoOutline}>Undo</button>
          )}
        </div>
        {doc.outline ? (
          <>
            <p className="hint">Double-click to edit; hover for more actions.</p>
            <OutlineView outline={doc.outline} draft={null} selectedNodeId={null} onChange={(o) => actions.commitOutline(o)} />
            <button className="primary wide" disabled={drafting} onClick={onWriteDraft}>
              {doc.draft ? "Rewrite the whole draft from this outline" : "Write draft"}
            </button>
          </>
        ) : (
          <p className="hint">Your outline appears here once you pick discussion points.</p>
        )}
      </section>
    </div>
  );
}
