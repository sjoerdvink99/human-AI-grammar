// P6: [human select] goal_focus -> [model generate]~ elaboration_aspects* -> [human select]
// -> [model generate]~ elaboration_discussion_points* -> [human select] -> [tool compose] outline (+ draft via P5)
import { useEffect, useState } from "react";
import { draftToText, matchSpanToNode } from "../../shared/draft.ts";
import { addChildren, type AspectPoints } from "../../shared/outline.ts";
import { api, useStep } from "../api.ts";
import { pointKey } from "../store.ts";
import { CheckList, Focus, Status, toggle } from "../ui.tsx";
import type { PanelProps } from "./common.ts";

export function ElaboratePanel({ focus, actions, updateDraft }: PanelProps) {
  const [aspects, setAspects] = useState<string[]>([]);
  const [selAspects, setSelAspects] = useState<string[]>([]);
  const [points, setPoints] = useState<AspectPoints[]>([]);
  const [selPoints, setSelPoints] = useState<string[]>([]);
  const [added, setAdded] = useState(0);
  const s1 = useStep();
  const s2 = useStep();
  const s3 = useStep();
  const draftText = () => draftToText(actions.get().draft!);

  const genAspects = () =>
    s1.run(async () => {
      const r = await api.elaborationAspects(draftText(), focus.text);
      setAspects(r.items);
      setSelAspects([]);
      setPoints([]);
      setSelPoints([]);
    });

  useEffect(() => {
    genAspects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const genPoints = () =>
    s2.run(async () => {
      const r = await api.discussionPoints({ argument: focus.text, aspects: selAspects, draft: draftText() });
      setPoints(r.results);
      setSelPoints([]);
    });

  const addToOutline = () => {
    const { outline, draft } = actions.get();
    if (!outline || !draft) return;
    const parentId = matchSpanToNode(draft, focus) ?? outline.id;
    const texts = points.flatMap((ap) => ap.points.filter((p) => selPoints.includes(pointKey(ap.aspect, p))));
    actions.commitOutline(addChildren(outline, parentId, "point", texts).outline);
    setAdded(texts.length);
  };

  if (added)
    return (
      <div>
        <p>
          Added {added} point{added === 1 ? "" : "s"} to the outline under the selected passage. They are marked ● until written into the draft.
        </p>
        <button className="primary" disabled={s3.loading} onClick={() => s3.run(updateDraft)}>
          Write them into the draft now
        </button>
        <Status {...s3} label="Updating draft…" />
      </div>
    );

  return (
    <div>
      <Focus text={focus.text} />
      <Status {...s1} label="Finding aspects to elaborate on…" onRetry={genAspects} />
      {aspects.length > 0 && (
        <>
          <div className="focus-label">Aspects</div>
          <CheckList items={aspects} selected={selAspects} onToggle={(a) => setSelAspects((s) => toggle(s, a))} />
          <div className="row">
            <button className="primary" disabled={!selAspects.length || s2.loading} onClick={genPoints}>
              Suggest points ({selAspects.length})
            </button>
            <button disabled={s1.loading} onClick={genAspects}>Regenerate</button>
          </div>
        </>
      )}
      <Status {...s2} label="Developing points…" onRetry={genPoints} />
      {points.map((ap) => (
        <div key={ap.aspect} className="group">
          <h4>{ap.aspect}</h4>
          <CheckList
            items={ap.points}
            selected={ap.points.filter((p) => selPoints.includes(pointKey(ap.aspect, p)))}
            onToggle={(p) => setSelPoints((s) => toggle(s, pointKey(ap.aspect, p)))}
          />
        </div>
      ))}
      {points.length > 0 && (
        <button className="primary" disabled={!selPoints.length} onClick={addToOutline}>
          Add {selPoints.length || ""} to outline
        </button>
      )}
    </div>
  );
}
