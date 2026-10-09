// P8 (labels → assign → theme map), P9 (edit labels), P10 (revise toward a label), P11 (evaluate a label).
import { useEffect, useMemo, useState } from "react";
import { post } from "./api.ts";
import { CandidatePicker, Status, useAsync } from "./common.tsx";
import { ThemeMap } from "./ThemeMap.tsx";
import { translateThemeMap } from "../../shared/tools.ts";
import type { Assignment, Brief, Doc, Label, LabelEvaluation, Revision } from "../../shared/types.ts";

let labelCounter = 0;
const newLabelId = (existing: Label[]) => {
  let n = existing.length + 1 + labelCounter++;
  while (existing.some((l) => l.id === `l${n}`)) n++;
  return `l${n}`;
};

export function ThemesPanel({
  doc,
  brief,
  labels,
  assignments,
  stale,
  selectedLabelId,
  setSelectedLabelId,
  onThemes,
  onLabels,
  onApplyParagraph,
  onFocusParagraph,
}: {
  doc: Doc;
  brief: Brief;
  labels: Label[]; // r19
  assignments: Assignment[]; // r20
  stale: boolean;
  selectedLabelId: string | null; // r22 / r25
  setSelectedLabelId: (id: string | null) => void;
  onThemes: (labels: Label[], assignments: Assignment[]) => void;
  onLabels: (labels: Label[]) => void;
  onApplyParagraph: (paragraphId: string, text: string) => void;
  onFocusParagraph: (id: string) => void;
}) {
  const findJob = useAsync<unknown>();
  const revJob = useAsync<Revision[]>();
  const evalJob = useAsync<LabelEvaluation[]>();
  const [phase, setPhase] = useState("");
  const [revisions, setRevisions] = useState<Revision[] | null>(null); // r23*
  const [evaluations, setEvaluations] = useState<LabelEvaluation[] | null>(null); // r26*
  const [editingLabels, setEditingLabels] = useState(false);
  const [labelDraft, setLabelDraft] = useState<Label[]>([]);

  // [tool_2 translate] r5 + r19 + r20 → r21
  const map = useMemo(() => translateThemeMap(doc, labels, assignments), [doc, labels, assignments]);
  const selectedLabel = labels.find((l) => l.id === selectedLabelId) ?? null;

  useEffect(() => {
    setRevisions(null);
    setEvaluations(null);
  }, [selectedLabelId]);

  async function findThemes() {
    await findJob.run(async () => {
      setPhase("Writer model is identifying themes…");
      const names = await post<string[]>("/api/labels", { brief, doc });
      const ls: Label[] = names.map((name, i) => ({ id: `l${i + 1}`, name }));
      setPhase("Writer model is assigning themes to paragraphs…");
      const as = await post<Assignment[]>("/api/labels/assign", { doc, labels: ls });
      onThemes(ls, as);
      setSelectedLabelId(null);
      return null;
    });
  }

  async function reassign() {
    await findJob.run(async () => {
      setPhase("Writer model is re-assigning themes…");
      const as = await post<Assignment[]>("/api/labels/assign", { doc, labels });
      onThemes(labels, as);
      return null;
    });
  }

  const labelAssignments = assignments.filter((a) => a.labelId === selectedLabelId);

  async function reviseForLabel() {
    if (!selectedLabel) return;
    setEvaluations(null);
    const out = await revJob.run(() => post<Revision[]>("/api/labels/revise", { brief, doc, label: selectedLabel.name, assignments: labelAssignments }));
    if (out) setRevisions(out);
  }
  async function evaluateLabel() {
    if (!selectedLabel) return;
    setRevisions(null);
    const out = await evalJob.run(() => post<LabelEvaluation[]>("/api/labels/evaluate", { brief, doc, label: selectedLabel.name, assignments: labelAssignments }));
    if (out) setEvaluations(out);
  }

  const paraNum = (id: string) => doc.paragraphs.findIndex((p) => p.id === id) + 1;
  const paraText = (id: string) => doc.paragraphs.find((p) => p.id === id)?.text ?? "";

  return (
    <div>
      <div className="row">
        <button onClick={findThemes} disabled={findJob.loading}>{labels.length ? "↻ Find themes again" : "🏷 Find themes"}</button>
        {labels.length > 0 && <button onClick={reassign} disabled={findJob.loading}>Re-assign</button>}
      </div>
      <Status loading={findJob.loading} error={findJob.error} label={phase} />
      {stale && labels.length > 0 && <div className="status warn">The document changed since themes were assigned — click Re-assign to update the map.</div>}

      {labels.length > 0 && (
        <>
          <div className="section-head small muted">
            Themes <span className="rep">r19*</span>
            {!editingLabels ? (
              <button className="small-btn" onClick={() => { setLabelDraft(labels); setEditingLabels(true); }}>✎ Edit</button>
            ) : null}
          </div>
          {editingLabels ? (
            <div className="label-editor">
              {labelDraft.map((l, i) => (
                <div key={l.id} className="row">
                  <input value={l.name} onChange={(e) => setLabelDraft(labelDraft.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  <button className="small-btn" onClick={() => setLabelDraft(labelDraft.filter((_, j) => j !== i))}>✕</button>
                </div>
              ))}
              <div className="row">
                <button className="small-btn" onClick={() => setLabelDraft([...labelDraft, { id: newLabelId(labelDraft), name: "New theme" }])}>+ Add theme</button>
              </div>
              <div className="row">
                <button
                  className="primary"
                  onClick={() => {
                    onLabels(labelDraft.filter((l) => l.name.trim()).map((l) => ({ ...l, name: l.name.trim() })));
                    setEditingLabels(false);
                  }}
                >
                  Save themes
                </button>
                <button onClick={() => setEditingLabels(false)}>Cancel</button>
              </div>
              <div className="small muted">New themes appear in the map after Re-assign.</div>
            </div>
          ) : (
            <div className="chips">
              {labels.map((l) => (
                <button key={l.id} className={`chip ${selectedLabelId === l.id ? "on" : ""}`} onClick={() => setSelectedLabelId(selectedLabelId === l.id ? null : l.id)}>
                  {l.name}
                </button>
              ))}
            </div>
          )}

          <div className="section-head small muted">Theme map <span className="rep">r21</span></div>
          <ThemeMap data={map} selectedLabelId={selectedLabelId} onSelectLabel={(id) => setSelectedLabelId(id)} onFocusParagraph={onFocusParagraph} />

          {selectedLabel && (
            <div className="label-actions">
              <div className="small">Selected theme: <b>{selectedLabel.name}</b></div>
              <div className="row">
                <button onClick={reviseForLabel} disabled={revJob.loading || evalJob.loading}>✍ Strengthen this theme</button>
                <button onClick={evaluateLabel} disabled={revJob.loading || evalJob.loading}>📋 Evaluate this theme</button>
              </div>
              <Status loading={revJob.loading} error={revJob.error} label="Writer model is drafting revisions…" />
              <Status loading={evalJob.loading} error={evalJob.error} label="Writer model is evaluating…" />

              {revisions && (
                <>
                  <div className="section-head small muted">Revisions <span className="rep">r23*</span></div>
                  <CandidatePicker
                    selectionId="r24"
                    items={revisions}
                    render={(r) => (
                      <>
                        <div className="small"><b>¶{paraNum(r.paragraphId)}</b> — {r.rationale}</div>
                        <div>{r.text}</div>
                      </>
                    )}
                    toText={(r) => r.text}
                    onApply={(r, edited) => {
                      onApplyParagraph(r.paragraphId, edited);
                      setRevisions((rs) => rs?.filter((x) => x !== r) ?? null);
                    }}
                    applyLabel="Replace paragraph"
                  />
                </>
              )}

              {evaluations && (
                <>
                  <div className="section-head small muted">Evaluation per paragraph <span className="rep">r26*</span> — pick one to edit that paragraph</div>
                  <CandidatePicker
                    selectionId="r27"
                    items={evaluations}
                    render={(ev) => (
                      <div onClick={() => onFocusParagraph(ev.paragraphId)}>
                        <div className="small">
                          <b>¶{paraNum(ev.paragraphId)}</b> <span className={`pill s${Math.round(ev.score)}`}>{ev.score}/5</span> {ev.comment}
                        </div>
                        <div className="small muted">Suggestion: {ev.suggestion}</div>
                      </div>
                    )}
                    toText={(ev) => paraText(ev.paragraphId)}
                    onApply={(ev, edited) => onApplyParagraph(ev.paragraphId, edited)}
                    applyLabel="Save paragraph"
                  />
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
