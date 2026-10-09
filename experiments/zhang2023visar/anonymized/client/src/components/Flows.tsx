import { useEffect, useState } from "react";
import { useStore, type Flow } from "../store";
import { api } from "../api";
import { Candidates, Status, useGen } from "./Candidates";
import { draftSections } from "../drafting";
import {
  addChildren,
  addSiblingsAfter,
  extractRelated,
  findNode,
  findParent,
  replaceSectionText,
  replaceSpan,
  sectionIdOf,
  updateNode,
} from "../../../shared/outline";
import type { Draft, DraftSpan, NodeRef } from "../../../shared/types";

export function FlowPanel() {
  const { ui, closeFlow } = useStore();
  const f = ui.flow;
  if (!f) return null;
  const titles: Record<Flow["kind"], string> = {
    brainstorm: "Brainstorm",
    expand: "Expand with sub-points",
    siblings: "Suggest items next to this",
    critique: "Critique & revise",
    consistency: "Edit & fix related items",
    alternatives: "Alternative section texts",
    rewrite: "Rewrite with instruction",
  };
  return (
    <aside className="panel flow" key={f.key}>
      <header>
        <h2>{titles[f.kind]}</h2>
        <button className="ghost" onClick={closeFlow}>
          ✕
        </button>
      </header>
      <div className="flow-body">
        {f.kind === "brainstorm" && <Brainstorm f={f} />}
        {f.kind === "expand" && <Grow f={f} mode="children" />}
        {f.kind === "siblings" && <Grow f={f} mode="siblings" />}
        {f.kind === "critique" && <Critique f={f} />}
        {f.kind === "consistency" && <Consistency f={f} />}
        {f.kind === "alternatives" && <Alternatives f={f} />}
        {f.kind === "rewrite" && <Rewrite f={f} />}
      </div>
    </aside>
  );
}

/** Find the span again if the draft was edited after it was selected. */
function locate(draft: Draft, span: DraftSpan): DraftSpan | null {
  const s = draft.find((d) => d.nodeId === span.nodeId);
  if (!s) return null;
  if (s.text.slice(span.start, span.end) === span.text) return span;
  const i = s.text.indexOf(span.text);
  return i < 0 ? null : { ...span, start: i, end: i + span.text.length };
}

function Quote({ text }: { text: string }) {
  return <blockquote className="quote">{text.length > 300 ? text.slice(0, 300) + "…" : text}</blockquote>;
}

// ---------------------------------------------------------------- P6
/** P6: focus r16 → angles r18* → pick r19* → ideas r21* → pick r22* → composed summary; nothing is committed (loop). */
function Brainstorm({ f }: { f: Flow }) {
  const { ws } = useStore();
  const focus = f.focus ?? "";
  const angles = useGen<string[]>();
  const [pickedAngles, setPickedAngles] = useState<string[]>([]);
  const ideas = useGen<{ angle: string; ideas: string[] }[]>();
  const [picked, setPicked] = useState<string[]>([]);
  const [summary, setSummary] = useState<string | null>(null);

  const genAngles = () => angles.run(async () => (await api<{ angles: string[] }>("brainstorm/angles", { outline: ws.outline, draft: ws.draft, focus })).angles);
  useEffect(() => {
    genAngles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const genIdeas = () => {
    setPicked([]);
    setSummary(null);
    return ideas.run(async () => (await api<{ groups: { angle: string; ideas: string[] }[] }>("brainstorm/ideas", { outline: ws.outline, focus, angles: pickedAngles })).groups);
  };
  const again = () => {
    setPickedAngles([]);
    ideas.setData(null);
    setPicked([]);
    setSummary(null);
    genAngles();
  };

  return (
    <>
      <div className="eyebrow">Focus</div>
      <Quote text={focus} />
      <h3>Angles</h3>
      <Status loading={angles.loading} error={angles.error} onRetry={genAngles} />
      {angles.data && (
        <>
          <Candidates items={angles.data} selected={pickedAngles} onChange={setPickedAngles} />
          <button className="primary" disabled={!pickedAngles.length || ideas.loading} onClick={genIdeas}>
            Ideas for {pickedAngles.length} angle(s) →
          </button>
        </>
      )}
      <Status loading={ideas.loading} error={ideas.error} onRetry={genIdeas} />
      {ideas.data && (
        <>
          <h3>Ideas</h3>
          {ideas.data.map((g) => (
            <div className="group" key={g.angle}>
              <div className="group-title">{g.angle}</div>
              <Candidates items={g.ideas} selected={picked} onChange={setPicked} />
            </div>
          ))}
          <button className="primary" disabled={!picked.length} onClick={() => setSummary(picked.map((p) => `• ${p}`).join("\n"))}>
            Collect {picked.length} idea(s)
          </button>
        </>
      )}
      {summary && (
        <div className="summary">
          <pre>{summary}</pre>
          <div className="row">
            <button onClick={() => navigator.clipboard?.writeText(summary)}>Copy</button>
            <button onClick={again}>↻ Brainstorm again</button>
          </div>
          <div className="hint">Brainstorming does not change the outline or draft; use the ideas as you see fit.</div>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- P7 / P9
/**
 * P7 (children): node r23 → model r25* → pick r26* → tool compose r9_6 → section prompts r27* → model r28* → compose r13_2.
 * P9 (siblings): node r36 → model r38* → pick r39* → tool compose r9_7 → section prompts r40* → model r41* → compose r13_4.
 */
function Grow({ f, mode }: { f: Flow; mode: "children" | "siblings" }) {
  const { ws, commitOutline, commitDraft } = useStore();
  const [added, setAdded] = useState(0);
  const n = ws.outline && f.nodeId ? findNode(ws.outline, f.nodeId) : undefined;
  const cands = useGen<string[]>();
  const [picked, setPicked] = useState<string[]>([]);
  const redraft = useGen<boolean>();
  const gen = () => cands.run(async () => (await api<{ candidates: string[] }>(mode, { outline: ws.outline, nodeId: f.nodeId })).candidates);
  useEffect(() => {
    gen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!n || !ws.outline) return <div className="hint">The selected item no longer exists.</div>;

  const apply = async () => {
    const outline = ws.outline!;
    let next;
    let sectionIds: string[];
    if (mode === "children") {
      next = addChildren(outline, n.id, picked);
      const sid = n.id === outline.id ? undefined : sectionIdOf(next, n.id);
      // children of the root are new sections
      sectionIds = sid ? [sid] : next.children.filter((c) => !outline.children.some((o) => o.id === c.id)).map((c) => c.id);
    } else {
      const r = addSiblingsAfter(outline, n.id, picked);
      next = r.outline;
      const parent = findParent(outline, n.id);
      sectionIds = parent?.id === outline.id ? r.ids : [sectionIdOf(next, n.id)!].filter(Boolean);
    }
    commitOutline(next);
    setAdded(picked.length);
    setPicked([]);
    cands.setData(null);
    if (!ws.draft.length) return; // nothing drafted yet: P4 will draft everything later
    await redraft.run(async () => {
      const reason = mode === "children" ? "New sub-points were added to this section; write it anew to include them." : "This section is new; write its first draft.";
      const d = await draftSections(next, ws.draft, sectionIds, reason);
      commitDraft(d, { outline: next, ids: sectionIds });
      return true;
    });
  };

  return (
    <>
      <div className="eyebrow">{mode === "children" ? "Sub-points for" : "New items next to"}</div>
      <Quote text={n.text} />
      <Status loading={cands.loading} error={cands.error} onRetry={gen} />
      {cands.data && (
        <>
          <Candidates items={cands.data} selected={picked} onChange={setPicked} />
          <div className="row">
            <button onClick={gen}>↻ Others</button>
            <button className="primary" disabled={!picked.length} onClick={apply}>
              Add {picked.length} to outline{ws.draft.length ? " & update draft" : ""}
            </button>
          </div>
        </>
      )}
      <Status loading={redraft.loading} error={redraft.error} label="Updating the draft…" />
      {added > 0 && !redraft.loading && !cands.data && !cands.loading && (
        <div className="done">
          ✓ Added {added} item(s) to the outline{redraft.data ? " and updated the draft" : ""}. <button onClick={gen}>Suggest more</button>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- P8
/** P8: span r29 → model evaluate r31* → pick r32* → model modify r34* → pick r35 → tool modify r13_3. */
function Critique({ f }: { f: Flow }) {
  const { ws, commitDraft, closeFlow, setUi } = useStore();
  const span = f.span!;
  const crit = useGen<string[]>();
  const [picked, setPicked] = useState<string[]>([]);
  const revs = useGen<string[]>();
  const [choice, setChoice] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const genCrit = () => crit.run(async () => (await api<{ critiques: string[] }>("critique", { draft: ws.draft, span })).critiques);
  useEffect(() => {
    genCrit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const genRevs = () => {
    setChoice([]);
    return revs.run(async () => (await api<{ revisions: string[] }>("revise", { draft: ws.draft, span, critiques: picked })).revisions);
  };
  const apply = () => {
    const at = locate(ws.draft, span);
    if (!at) return setErr("The passage was changed in the meantime; select it again.");
    commitDraft(replaceSpan(ws.draft, at, choice[0]));
    setUi({ draftSpan: null, matchedNode: null });
    closeFlow();
  };
  return (
    <>
      <div className="eyebrow">Passage</div>
      <Quote text={span.text} />
      <h3>Critiques</h3>
      <Status loading={crit.loading} error={crit.error} label="Reading critically…" onRetry={genCrit} />
      {crit.data && (
        <>
          <Candidates items={crit.data} selected={picked} onChange={setPicked} />
          <div className="row">
            <button onClick={genCrit}>↻ Re-critique</button>
            <button className="primary" disabled={!picked.length || revs.loading} onClick={genRevs}>
              Revise for {picked.length} critique(s) →
            </button>
          </div>
        </>
      )}
      <Status loading={revs.loading} error={revs.error} label="Revising…" onRetry={genRevs} />
      {revs.data && (
        <>
          <h3>Revisions</h3>
          <Candidates items={revs.data} selected={choice} onChange={setChoice} multi={false} />
          <div className="row">
            <button onClick={genRevs}>↻ Other revisions</button>
            <button className="primary" disabled={!choice.length} onClick={apply}>
              Replace passage
            </button>
          </div>
        </>
      )}
      {err && <div className="status error">{err}</div>}
    </>
  );
}

// ---------------------------------------------------------------- P10
/**
 * P10: select r42 → human modify r9_8 → tool extract r43* → pick r44 → model r46* → pick r47 → tool modify r9_9
 * → model r49 (change note) → tool modify (attach note) → back to the list r43* for the next related item.
 */
function Consistency({ f }: { f: Flow }) {
  const { ws, commitOutline } = useStore();
  const original = ws.outline && f.nodeId ? findNode(ws.outline, f.nodeId) : undefined;
  const [before] = useState(original?.text ?? "");
  const [text, setText] = useState(original?.text ?? "");
  const [related, setRelated] = useState<NodeRef[] | null>(null); // r43*
  const [done, setDone] = useState<string[]>([]);
  const [target, setTarget] = useState<NodeRef | null>(null); // r44
  const revs = useGen<string[]>(); // r46*
  const [choice, setChoice] = useState<string[]>([]); // r47
  const note = useGen<string>(); // r49
  if (!original || !ws.outline) return <div className="hint">The selected item no longer exists.</div>;
  const edited = { before, after: text.trim() };

  const applyEdit = () => {
    const next = updateNode(ws.outline!, original.id, (n) => ({ ...n, text: text.trim() }));
    commitOutline(next);
    setRelated(extractRelated(next, original.id));
  };
  const pick = (r: NodeRef) => {
    setTarget(r);
    setChoice([]);
    revs.run(async () => (await api<{ revisions: string[] }>("node-revisions", { outline: ws.outline, edited, target: r })).revisions);
  };
  const applyRevision = async () => {
    if (!target) return;
    const after = choice[0];
    const next = updateNode(ws.outline!, target.nodeId, (n) => ({ ...n, text: after }));
    commitOutline(next);
    const t = target;
    const r = await note.run(async () => (await api<{ note: string }>("change-note", { edited, target: { before: t.text, after } })).note);
    if (r) commitOutline(updateNode(next, t.nodeId, (n) => ({ ...n, note: r })));
    setDone((d) => [...d, t.nodeId]);
    setTarget(null);
    revs.setData(null);
  };

  return (
    <>
      <div className="eyebrow">1 · Edit the item</div>
      <textarea className="small" value={text} onChange={(e) => setText(e.target.value)} disabled={!!related} rows={3} />
      {!related && (
        <button className="primary" disabled={!text.trim() || text.trim() === before} onClick={applyEdit}>
          Apply edit & find related items
        </button>
      )}
      {related && (
        <>
          <h3>2 · Related items to check</h3>
          {!related.length && <div className="hint">No related items.</div>}
          <ul className="related">
            {related.map((r) => {
              const cur = findNode(ws.outline!, r.nodeId);
              return (
                <li key={r.nodeId} className={`${done.includes(r.nodeId) ? "done" : ""} ${target?.nodeId === r.nodeId ? "on" : ""}`}>
                  <span className="tag">{r.relation}</span> <span className="cand-text">{cur?.text ?? r.text}</span>
                  {!done.includes(r.nodeId) ? (
                    <button className="mini" disabled={revs.loading || note.loading} onClick={() => pick({ ...r, text: cur?.text ?? r.text })}>
                      Fix
                    </button>
                  ) : (
                    <span className="ok">✓</span>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {target && (
        <>
          <h3>3 · Revisions for “{target.text.slice(0, 50)}”</h3>
          <Status loading={revs.loading} error={revs.error} onRetry={() => pick(target)} />
          {revs.data && (
            <>
              <Candidates items={revs.data} selected={choice} onChange={setChoice} multi={false} />
              <div className="row">
                <button onClick={() => setTarget(null)}>Skip</button>
                <button onClick={() => pick(target)}>↻ Others</button>
                <button className="primary" disabled={!choice.length || note.loading} onClick={applyRevision}>
                  Apply revision
                </button>
              </div>
            </>
          )}
        </>
      )}
      <Status loading={note.loading} error={note.error} label="Writing a change note…" />
      {related && ws.draft.length > 0 && <div className="hint">Use “Update draft” in the outline to carry these changes into the text.</div>}
    </>
  );
}

// ---------------------------------------------------------------- P12
/** P12: node r51 → model r53* → pick r54 → tool modify r13_6 (outline unchanged). */
function Alternatives({ f }: { f: Flow }) {
  const { ws, commitDraft, closeFlow } = useStore();
  const alts = useGen<string[]>();
  const [choice, setChoice] = useState<string[]>([]);
  const sid = ws.outline && f.nodeId ? sectionIdOf(ws.outline, f.nodeId) : undefined;
  const sec = ws.draft.find((d) => d.nodeId === sid);
  const gen = () => alts.run(async () => (await api<{ alternatives: string[] }>("alternatives", { outline: ws.outline, draft: ws.draft, nodeId: f.nodeId })).alternatives);
  useEffect(() => {
    gen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!sid) return <div className="hint">Select an item inside a section.</div>;
  return (
    <>
      <div className="eyebrow">Section</div>
      <div className="topic">{sec?.heading}</div>
      <Status loading={alts.loading} error={alts.error} label="Writing alternatives…" onRetry={gen} />
      {alts.data && (
        <>
          <Candidates items={alts.data} selected={choice} onChange={setChoice} multi={false} render={(t) => <span className="pre">{t}</span>} />
          <div className="row">
            <button onClick={gen}>↻ Others</button>
            <button
              className="primary"
              disabled={!choice.length}
              onClick={() => {
                commitDraft(replaceSectionText(ws.draft, sid, choice[0]));
                closeFlow();
              }}
            >
              Use this version
            </button>
          </div>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------- P13 / P14
/**
 * P13: span r55 → tool extract r56 → human specify r57 → model modify r56 (repeat; each version kept).
 * P14: pick a version r59 → tool modify r13_7.
 */
function Rewrite({ f }: { f: Flow }) {
  const { ws, commitDraft, closeFlow, setUi } = useStore();
  const span = f.span!;
  const [versions, setVersions] = useState<{ text: string; instruction?: string }[]>([{ text: span.text }]); // r56 versions
  const [instruction, setInstruction] = useState(""); // r57
  const [choice, setChoice] = useState<number>(0); // r59
  const gen = useGen<string>();
  const [err, setErr] = useState<string | null>(null);
  const current = versions[versions.length - 1].text;

  const rewrite = async () => {
    const instr = instruction.trim();
    if (!instr) return;
    const t = await gen.run(async () => (await api<{ text: string }>("rewrite", { draft: ws.draft, span, excerpt: current, instruction: instr })).text);
    if (t) {
      setVersions((v) => [...v, { text: t, instruction: instr }]);
      setChoice(versions.length);
      setInstruction("");
    }
  };
  const apply = () => {
    const at = locate(ws.draft, span);
    if (!at) return setErr("The passage was changed in the meantime; select it again.");
    commitDraft(replaceSpan(ws.draft, at, versions[choice].text));
    setUi({ draftSpan: null, matchedNode: null });
    closeFlow();
  };

  return (
    <>
      <div className="eyebrow">Versions of the excerpt</div>
      <ul className="candidates">
        {versions.map((v, i) => (
          <li key={i} className={choice === i ? "on" : ""} onClick={() => setChoice(i)}>
            <input type="radio" readOnly checked={choice === i} />
            <span className="cand-text">
              <span className="tag">{i === 0 ? "original" : `v${i}: ${v.instruction}`}</span>
              <br />
              {v.text}
            </span>
          </li>
        ))}
      </ul>
      <div className="eyebrow">Instruction (applies to the latest version)</div>
      <textarea
        className="small"
        rows={2}
        placeholder="e.g. make it more concrete, shorter, more formal…"
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) rewrite();
        }}
      />
      <div className="row">
        <button className="primary" disabled={!instruction.trim() || gen.loading} onClick={rewrite}>
          Rewrite
        </button>
        <button disabled={choice === 0} onClick={apply} title="P14">
          Apply selected version to draft
        </button>
      </div>
      <Status loading={gen.loading} error={gen.error} label="Rewriting…" onRetry={rewrite} />
      {err && <div className="status error">{err}</div>}
    </>
  );
}
