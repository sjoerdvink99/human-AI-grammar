// Processes 4 (rewordings), 5 (custom rewordings), 6 (quality check) and 7 (improvement suggestions)
// for the question selected in the main view.
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { useAsync } from "../useAsync";
import * as Q from "../qops";
import type { EditorApi } from "./Editor";
import {
  QUALITY_DIMENSIONS,
  findCell,
  locateCell,
  type CellRef,
  type CheckRewording,
  type QualityCheckResult,
} from "../../../shared/schemas";

export type AssistMode = "reword" | "custom" | "check";
export type AssistRequest = { mode: AssistMode; nonce: number; cellId: string };
/** each button press is handled once, even when the panel remounts */
const handledRequests = new Set<number>();

const DIM_LABEL = { readability: "Readability", bias: "Bias", specificity: "Specificity" } as const;

export function AssistPanel({ ed, target, request }: { ed: EditorApi; target: CellRef | null; request: AssistRequest | null }) {
  // resolve by cell id: the question may have been moved to another section since it was selected
  const ref = target ? locateCell(ed.questionnaire, target.cellId) : undefined;
  const cell = ref ? findCell(ed.questionnaire, ref) : undefined;
  if (!ref || !cell || cell.kind !== "question")
    return (
      <div className="empty small">
        <p>Select a question in the questionnaire, then choose <b>Reword</b>, <b>Custom reword</b>, or <b>Check</b>.</p>
      </div>
    );
  // remount per question so earlier results never apply to a different question
  return <AssistForQuestion key={ref.cellId} ed={ed} target={ref} request={request} />;
}

function AssistForQuestion({ ed, target, request }: { ed: EditorApi; target: CellRef; request: AssistRequest | null }) {
  const cell = findCell(ed.questionnaire, target)!;
  const ctx = ed.project.project_context;
  const customRef = useRef<HTMLTextAreaElement>(null);

  // ---- process 4: reword_target_1 -> rewordings_1
  const [rewordings, setRewordings] = useState<string[] | null>(null);
  const reword = useAsync(() =>
    api<{ rewordings: string[] }>("/api/ai/rewordings", { project_context: ctx, questionnaire: ed.questionnaire, reword_target: target })
  );
  const runReword = async () => {
    const out = await reword.run();
    if (out) setRewordings(out.rewordings);
  };

  // ---- process 5: custom_reword_target_1 + reword_request_1 -> custom_rewordings_1
  const [rewordRequest, setRewordRequest] = useState("");
  const [customRewordings, setCustomRewordings] = useState<string[] | null>(null);
  const custom = useAsync((req: string) =>
    api<{ custom_rewordings: string[] }>("/api/ai/custom-rewordings", {
      project_context: ctx,
      questionnaire: ed.questionnaire,
      custom_reword_target: target,
      reword_request: req,
    })
  );
  const runCustom = async () => {
    const out = await custom.run(rewordRequest);
    if (out) setCustomRewordings(out.custom_rewordings);
  };

  // ---- process 6: check_target_1 -> quality_checks_1 + raw_rationales_1 -> rationales_1
  const [check, setCheck] = useState<QualityCheckResult | null>(null);
  const checkReq = useAsync(() => api<QualityCheckResult>("/api/ai/quality-checks", { questionnaire: ed.questionnaire, check_target: target }));
  // ---- process 7: ... -> check_rewordings_1 (triggered when a check flags an issue)
  const [checkRewordings, setCheckRewordings] = useState<CheckRewording[] | null>(null);
  const improve = useAsync((r: QualityCheckResult) =>
    api<{ check_rewordings: CheckRewording[] }>("/api/ai/check-rewordings", {
      questionnaire: ed.questionnaire,
      check_target: r.target,
      rationales: r.rationales,
    })
  );
  const runImprove = async (r: QualityCheckResult) => {
    setCheckRewordings(null);
    const out = await improve.run(r);
    if (out) setCheckRewordings(out.check_rewordings);
  };
  const runCheck = async () => {
    setCheck(null);
    setCheckRewordings(null);
    improve.cancel();
    const out = await checkReq.run();
    if (!out) return;
    setCheck(out);
    if (out.rationales.length) runImprove(out);
  };

  // requests from the main view's buttons
  useEffect(() => {
    if (!request || request.cellId !== target.cellId || handledRequests.has(request.nonce)) return;
    handledRequests.add(request.nonce);
    document.getElementById(`assist-${request.mode}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
    if (request.mode === "reword") runReword();
    else if (request.mode === "check") runCheck();
    else customRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  /** [human modify]: replace the original question with the chosen (possibly edited) alternative. */
  const replace = (text: string) => {
    const current = findCell(ed.questionnaire, target);
    if (!current) return;
    ed.commit(Q.updateCell(ed.questionnaire, target, { text }));
  };

  const checkStale = check && check.questionText !== cell.text;

  return (
    <div className="assist">
      <div className="assist-target">
        <span className="muted small">Selected question</span>
        <p>“{cell.text}”</p>
      </div>

      {/* ---------------- Process 4 ---------------- */}
      <div className="panel-block" id="assist-reword">
        <div className="block-head">
          <h3>Reword</h3>
          <button className="small" disabled={reword.loading} onClick={runReword}>
            {reword.loading ? "Generating…" : rewordings ? "↻ Regenerate" : "✦ Suggest 3 wordings"}
          </button>
        </div>
        <p className="muted small">Alternatives consider your project context and neighbouring questions.</p>
        {reword.loading && <Skeleton n={3} />}
        {reword.error && <p className="error small">{reword.error}</p>}
        {rewordings && !reword.loading && (
          <Alternatives items={rewordings.map((text) => ({ text }))} original={cell.text} onApply={replace} />
        )}
      </div>

      {/* ---------------- Process 5 ---------------- */}
      <div className="panel-block" id="assist-custom">
        <div className="block-head">
          <h3>Custom reword</h3>
        </div>
        <textarea
          ref={customRef}
          rows={2}
          placeholder="Describe the change, e.g. “make it about the last 6 months” or “less formal”"
          value={rewordRequest}
          onChange={(e) => setRewordRequest(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && rewordRequest.trim()) runCustom();
          }}
        />
        <div className="row gap">
          <button className="small" disabled={!rewordRequest.trim() || custom.loading} onClick={runCustom}>
            {custom.loading ? "Generating…" : customRewordings ? "↻ Regenerate" : "✦ Generate"}
          </button>
        </div>
        {custom.loading && <Skeleton n={3} />}
        {custom.error && <p className="error small">{custom.error}</p>}
        {customRewordings && !custom.loading && (
          <Alternatives items={customRewordings.map((text) => ({ text }))} original={cell.text} onApply={replace} />
        )}
      </div>

      {/* ---------------- Process 6 + 7 ---------------- */}
      <div className="panel-block" id="assist-check">
        <div className="block-head">
          <h3>Check question</h3>
          <button className="small" disabled={checkReq.loading} onClick={runCheck}>
            {checkReq.loading ? "Checking…" : check ? "↻ Re-check" : "✓ Run check"}
          </button>
        </div>
        <p className="muted small">Checks readability, bias, and specificity.</p>
        {checkReq.loading && <Skeleton n={3} />}
        {checkReq.error && <p className="error small">{checkReq.error}</p>}
        {check && !checkReq.loading && (
          <>
            {checkStale && <p className="note small">The question changed since this check. Re-check to update.</p>}
            <ul className="checks">
              {QUALITY_DIMENSIONS.map((d) => {
                const flagged = check.quality_checks[d].flagged;
                const rationale = check.rationales.find((r) => r.dimension === d);
                const raw = check.raw_rationales.find((r) => r.dimension === d);
                return (
                  <li key={d} className={flagged ? "flag" : "ok"}>
                    <div className="check-row">
                      <span className="check-icon" aria-hidden>{flagged ? "⚠" : "✓"}</span>
                      <b>{DIM_LABEL[d]}</b>
                      <span className="check-status">{flagged ? "Possible issue" : "No issue found"}</span>
                    </div>
                    {rationale && <p className="small">{rationale.text}</p>}
                    {raw && (
                      <details className="small muted">
                        <summary>Model's original rationale</summary>
                        {raw.text}
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
            {check.rationales.length > 0 && (
              <div className="improve">
                <div className="block-head">
                  <h4>Suggested improvements</h4>
                  <button className="small ghost" disabled={improve.loading} onClick={() => runImprove(check)}>
                    {improve.loading ? "Generating…" : "↻ Regenerate"}
                  </button>
                </div>
                {improve.loading && <Skeleton n={3} />}
                {improve.error && <p className="error small">{improve.error}</p>}
                {checkRewordings && !improve.loading && (
                  <Alternatives
                    items={checkRewordings.map((r) => ({
                      text: r.text,
                      note: r.explanation,
                      tags: r.addresses.map((a) => "fixes " + DIM_LABEL[a].toLowerCase()),
                    }))}
                    original={cell.text}
                    onApply={replace}
                    keepOriginal={() => setCheckRewordings(null)}
                  />
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** [human select] one alternative, then [human modify]: edit it and replace the original question. */
function Alternatives(props: {
  items: { text: string; note?: string; tags?: string[] }[];
  original: string;
  onApply: (text: string) => void;
  keepOriginal?: () => void;
}) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [applied, setApplied] = useState(false);
  return (
    <div className="alternatives">
      {props.items.map((it, i) => (
        <button
          key={i}
          className={"alt" + (chosen === i ? " chosen" : "")}
          onClick={() => {
            setChosen(i);
            setDraft(it.text);
            setApplied(false);
          }}
        >
          <span className="alt-text">{it.text}</span>
          {it.tags?.length ? (
            <span className="tags">{it.tags.map((t) => <span key={t} className="tag">{t}</span>)}</span>
          ) : null}
          {it.note && <span className="alt-note">{it.note}</span>}
        </button>
      ))}
      {chosen !== null && (
        <div className="apply-box">
          <span className="muted small">Edit before replacing if you like:</span>
          <textarea rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="row gap">
            <button
              className="primary small"
              disabled={!draft.trim() || draft.trim() === props.original.trim()}
              onClick={() => {
                props.onApply(draft.trim());
                setApplied(true);
              }}
            >
              Replace question
            </button>
            <button className="ghost small" onClick={() => setChosen(null)}>Cancel</button>
            {applied && <span className="ok-text small">✓ Replaced (Undo is available)</span>}
          </div>
        </div>
      )}
      {props.keepOriginal && chosen === null && (
        <button className="ghost small" onClick={props.keepOriginal}>Keep original question</button>
      )}
    </div>
  );
}

function Skeleton({ n }: { n: number }) {
  return (
    <div className="skeletons" aria-busy>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="skeleton" />
      ))}
    </div>
  );
}
