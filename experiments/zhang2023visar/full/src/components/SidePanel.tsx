// Right-hand panel: one component per human-in-the-loop flow in design.json.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { Actions, Panel } from "../state";
import type { DiscussionPoint, Draft, EvidenceSuggestion, Fallacy, Outline } from "../shared/types";
import { addNode, attachRecommendations, composeFromRecommendations, descendants, updateNodeText } from "../shared/outline";
import { draftToPlainText } from "../shared/draft";

interface Props {
  panel: Panel;
  notes: string;
  outline: Outline;
  draft: Draft;
  pending: Set<string>;
  actions: Actions;
}

export function SidePanel(props: Props) {
  const { panel } = props;
  if (!panel)
    return (
      <div className="panel empty">
        <h2>Assistant</h2>
        <ul className="hint help">
          <li><b>Plan:</b> select an argument in the text → ✦ Recommend goals.</li>
          <li><b>Own goals:</b> select your own sentence → + Add as my goal, then drag it onto a goal in the outline.</li>
          <li><b>Draft:</b> generated after each outline change (or with Generate draft in Lazy mode).</li>
          <li><b>Revise:</b> click a paragraph for Direct edit, See alternatives, Refine with instruction, or ⚡ Argumentative Sparks.</li>
          <li><b>Elaborate:</b> select a goal in the outline → ✦ Elaborate.</li>
        </ul>
      </div>
    );
  const key = JSON.stringify(panel);
  switch (panel.type) {
    case "recommend":
      return <RecommendPanel key={key} {...props} panel={panel} />;
    case "counterarguments":
      return <CounterargumentPanel key={key} {...props} nodeId={panel.nodeId} />;
    case "evidence":
      return <EvidencePanel key={key} {...props} nodeId={panel.nodeId} />;
    case "fallacies":
      return <FallacyPanel key={key} {...props} nodeId={panel.nodeId} />;
    case "alternatives":
      return <AlternativesPanel key={key} {...props} nodeId={panel.nodeId} />;
    case "refine":
      return <RefinePanel key={key} {...props} nodeId={panel.nodeId} />;
    case "dependents":
      return <DependentsPanel key={key} {...props} parentId={panel.parentId} />;
  }
}

/** Loading / error handling for one generative call (~). */
function useGen<T>(fn: () => Promise<T>, auto = true) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const run = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fnRef.current());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  const started = useRef(false);
  useEffect(() => {
    if (auto && !started.current) {
      started.current = true;
      run();
    }
  }, [auto, run]);
  return { data, loading, error, run, setData };
}

function Head({ title, sub, onClose }: { title: string; sub?: string; onClose: () => void }) {
  return (
    <div className="panel-head">
      <div>
        <h2>{title}</h2>
        {sub && <div className="panel-sub">{sub}</div>}
      </div>
      <button className="close" onClick={onClose} title="Close">×</button>
    </div>
  );
}

function Status({ loading, error, onRetry, what }: { loading: boolean; error: string | null; onRetry: () => void; what: string }) {
  if (loading) return <div className="loading"><span className="spinner" /> {what}…</div>;
  if (error)
    return (
      <div className="error">
        {error} <button onClick={onRetry}>Try again</button>
      </div>
    );
  return null;
}

function toggle<T>(list: T[], item: T, eq: (a: T, b: T) => boolean = (a, b) => a === b): T[] {
  return list.some((x) => eq(x, item)) ? list.filter((x) => !eq(x, item)) : [...list, item];
}

const short = (s: string, n = 70) => (s.length > n ? s.slice(0, n) + "…" : s);

// ---------------------------------------------------------------------------------------------
// Processes 1 and 6: hierarchical goal recommendation / recursive elaboration
function RecommendPanel({ panel, notes, outline, actions }: Props & { panel: Extract<Panel, { type: "recommend" }> }) {
  const isArg = panel.mode === "argument";
  const nodeId = panel.mode === "elaborate" ? panel.nodeId : "";
  const focusText = isArg ? panel.argument : outline.nodes[nodeId]?.text ?? "";
  const ctx = () => ({ ...actions.getLatest(), nodeId });

  // [model generate]~ aspects_1 / elaboration_aspects_1
  const aspects = useGen(() => (isArg ? api.aspects(notes, panel.argument) : api.elaborateAspects(ctx())).then((r) => r.aspects));
  const [selAspects, setSelAspects] = useState<string[]>([]); // selected_aspects_1
  // [model generate]~ discussion_points_1 / elaboration_discussion_points_1
  const points = useGen(
    () => (isArg ? api.discussionPoints(notes, panel.argument, selAspects) : api.elaboratePoints(ctx(), selAspects)).then((r) => r.points),
    false,
  );
  const [selPoints, setSelPoints] = useState<DiscussionPoint[]>([]); // selected_discussion_points_1
  const step = points.data || points.loading || points.error ? 2 : 1;
  const eqP = (a: DiscussionPoint, b: DiscussionPoint) => a.aspect === b.aspect && a.point === b.point;

  // [tool compose] -> outline
  const addToOutline = () => {
    actions.setOutline(
      (o) => (isArg ? composeFromRecommendations(o, panel.argument, selAspects, selPoints).outline : attachRecommendations(o, nodeId, selAspects, selPoints).outline),
      isArg ? "Added recommended goals" : "Elaborated goal",
    );
    actions.closePanel();
  };

  if (!isArg && !outline.nodes[nodeId]) return <div className="panel"><Head title="Elaborate" onClose={actions.closePanel} /><p>That goal no longer exists.</p></div>;

  return (
    <div className="panel">
      <Head title={isArg ? "Recommend writing goals" : "Elaborate goal"} sub={`“${short(focusText, 120)}”`} onClose={actions.closePanel} />
      <div className="steps">
        <span className={step === 1 ? "on" : ""}>1 · Aspects</span>
        <span className={step === 2 ? "on" : ""}>2 · Discussion points</span>
      </div>
      {step === 1 && (
        <>
          <Status loading={aspects.loading} error={aspects.error} onRetry={aspects.run} what="Recommending aspects" />
          {aspects.data && (
            <>
              <p className="hint">Choose the aspects you want to pursue.</p>
              <ul className="choices">
                {aspects.data.map((a) => (
                  <li key={a}>
                    <label>
                      <input type="checkbox" checked={selAspects.includes(a)} onChange={() => setSelAspects(toggle(selAspects, a))} /> {a}
                    </label>
                  </li>
                ))}
              </ul>
              <div className="row">
                <button onClick={() => { setSelAspects([]); aspects.run(); }}>↻ Regenerate</button>
                <button className="primary" disabled={!selAspects.length} onClick={points.run}>Next: discussion points →</button>
              </div>
            </>
          )}
        </>
      )}
      {step === 2 && (
        <>
          <Status loading={points.loading} error={points.error} onRetry={points.run} what="Recommending discussion points" />
          {points.data && (
            <>
              <p className="hint">Choose the discussion points to add to the outline.</p>
              {selAspects.map((a) => (
                <div key={a} className="group">
                  <div className="group-title">{a}</div>
                  <ul className="choices">
                    {points.data!.filter((p) => p.aspect === a).map((p) => (
                      <li key={p.point}>
                        <label>
                          <input type="checkbox" checked={selPoints.some((x) => eqP(x, p))} onChange={() => setSelPoints(toggle(selPoints, p, eqP))} /> {p.point}
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <div className="row">
                <button onClick={() => { points.setData(null); setSelPoints([]); }}>← Aspects</button>
                <button onClick={() => { setSelPoints([]); points.run(); }}>↻ Regenerate</button>
                <button className="primary" onClick={addToOutline}>Add to outline</button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Process 7: counterargument recommendation
function CounterargumentPanel({ nodeId, outline, actions }: Props & { nodeId: string }) {
  const gen = useGen(() => api.counterarguments({ ...actions.getLatest(), nodeId }).then((r) => r.counterarguments));
  const [sel, setSel] = useState<string[]>([]); // selected_counterarguments_1
  const [busy, setBusy] = useState(false);
  const node = outline.nodes[nodeId];

  const include = async () => {
    // [tool compose] outline_6, then [tool compose] prompts, [model generate]~ drafts, [tool compose] draft_2
    const ids: string[] = [];
    actions.setOutline((o) => {
      let out = o;
      for (const c of sel) {
        const r = addNode(out, c, "counterargument", nodeId);
        out = r.outline;
        ids.push(r.id);
      }
      return out;
    }, "Added counterarguments");
    setBusy(true);
    await actions.generate(ids, { label: "Drafted counterarguments" });
    setBusy(false);
    actions.closePanel();
  };

  return (
    <div className="panel">
      <Head title="⚡ Counterarguments" sub={node ? `For: “${short(node.text)}”` : ""} onClose={actions.closePanel} />
      <Status loading={gen.loading} error={gen.error} onRetry={gen.run} what="Finding counterarguments" />
      {gen.data && (
        <>
          <p className="hint">Select counterarguments to add to the outline. A rebuttal paragraph is drafted for each.</p>
          <ul className="choices">
            {gen.data.map((c) => (
              <li key={c}>
                <label>
                  <input type="checkbox" checked={sel.includes(c)} onChange={() => setSel(toggle(sel, c))} /> {c}
                </label>
              </li>
            ))}
          </ul>
          <div className="row">
            <button onClick={() => { setSel([]); gen.run(); }} disabled={busy}>↻ Regenerate</button>
            <button className="primary" disabled={!sel.length || busy} onClick={include}>
              {busy ? "Drafting…" : "Add to outline & draft"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Process 9: supporting evidence recommendation
function EvidencePanel({ nodeId, outline, actions }: Props & { nodeId: string }) {
  const gen = useGen(() => api.evidence({ ...actions.getLatest(), nodeId }).then((r) => r.evidence));
  const [sel, setSel] = useState<EvidenceSuggestion[]>([]); // selected_evidence_1
  const [busy, setBusy] = useState(false);
  const node = outline.nodes[nodeId];
  const eq = (a: EvidenceSuggestion, b: EvidenceSuggestion) => a.text === b.text;

  const include = async () => {
    const ids: string[] = [];
    actions.setOutline((o) => {
      let out = o;
      for (const e of sel) {
        const r = addNode(out, e.text, "evidence", nodeId, { evidenceType: e.type });
        out = r.outline;
        ids.push(r.id);
      }
      return out;
    }, "Added evidence");
    setBusy(true);
    await actions.generate(ids, { label: "Drafted evidence" });
    setBusy(false);
    actions.closePanel();
  };

  return (
    <div className="panel">
      <Head title="⚡ Supporting evidence" sub={node ? `For: “${short(node.text)}”` : ""} onClose={actions.closePanel} />
      <Status loading={gen.loading} error={gen.error} onRetry={gen.run} what="Recommending evidence" />
      {gen.data && (
        <>
          <p className="hint">Select evidence to add to the outline. A paragraph is drafted for each.</p>
          <ul className="choices">
            {gen.data.map((e) => (
              <li key={e.text}>
                <label>
                  <input type="checkbox" checked={sel.some((x) => eq(x, e))} onChange={() => setSel(toggle(sel, e, eq))} />{" "}
                  <span className={`tag ev-${e.type}`}>{e.type}</span> {e.text}
                </label>
              </li>
            ))}
          </ul>
          <div className="row">
            <button onClick={() => { setSel([]); gen.run(); }} disabled={busy}>↻ Regenerate</button>
            <button className="primary" disabled={!sel.length || busy} onClick={include}>
              {busy ? "Drafting…" : "Add to outline & draft"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Process 8: logical fallacy identification and revision
function FallacyPanel({ nodeId, draft, actions }: Props & { nodeId: string }) {
  const block = draft.blocks[nodeId]?.text ?? "";
  const context = () => {
    const { draft: d, outline: o } = actions.getLatest();
    return draftToPlainText(d, o);
  };
  // [model evaluate]~ logical_fallacies_1
  const evalGen = useGen(() => api.fallacies(context(), block).then((r) => r.fallacies));
  const [sel, setSel] = useState<Fallacy[]>([]); // selected_fallacies_1
  // [model modify]~ fallacy_revisions_1
  const revGen = useGen(() => api.fallacyRevisions(context(), block, sel).then((r) => r.revisions), false);
  const [choice, setChoice] = useState<number | null>(null); // selected_fallacy_revision_1
  const eq = (a: Fallacy, b: Fallacy) => a.name === b.name && a.explanation === b.explanation;

  return (
    <div className="panel">
      <Head title="⚡ Logical weaknesses" sub={`In: “${short(block)}”`} onClose={actions.closePanel} />
      {!revGen.data && !revGen.loading && !revGen.error && (
        <>
          <Status loading={evalGen.loading} error={evalGen.error} onRetry={evalGen.run} what="Checking reasoning" />
          {evalGen.data && evalGen.data.length === 0 && (
            <div className="ok-note">No logical weaknesses found in this paragraph. <button onClick={evalGen.run}>Check again</button></div>
          )}
          {evalGen.data && evalGen.data.length > 0 && (
            <>
              <p className="hint">Select the weaknesses you want to address.</p>
              <ul className="choices">
                {evalGen.data.map((f) => (
                  <li key={f.name + f.explanation} className="evaluation">
                    <label>
                      <input type="checkbox" checked={sel.some((x) => eq(x, f))} onChange={() => setSel(toggle(sel, f, eq))} /> <b>{f.name}</b>
                      <div className="explain">{f.explanation}</div>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="row">
                <button onClick={() => { setSel([]); evalGen.run(); }}>↻ Re-check</button>
                <button className="primary" disabled={!sel.length} onClick={revGen.run}>Suggest revisions →</button>
              </div>
            </>
          )}
        </>
      )}
      <Status loading={revGen.loading} error={revGen.error} onRetry={revGen.run} what="Writing revisions" />
      {revGen.data && (
        <>
          <p className="hint">Addressing: {sel.map((f) => f.name).join(", ")}. Choose a replacement.</p>
          <div className="compare current"><div className="label">Current</div>{block}</div>
          {revGen.data.map((r, i) => (
            <label key={i} className={`option ${choice === i ? "chosen" : ""}`}>
              <input type="radio" name="rev" checked={choice === i} onChange={() => setChoice(i)} /> {r}
            </label>
          ))}
          <div className="row">
            <button onClick={() => { revGen.setData(null); setChoice(null); }}>← Weaknesses</button>
            <button onClick={() => { setChoice(null); revGen.run(); }}>↻ Regenerate</button>
            <button
              className="primary"
              disabled={choice === null}
              onClick={() => {
                actions.replaceBlock(nodeId, revGen.data![choice!], "Fixed logical weakness"); // [tool modify] draft_3
                actions.closePanel();
              }}
            >
              Replace paragraph
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Process 12: alternative draft generation
function AlternativesPanel({ nodeId, draft, actions }: Props & { nodeId: string }) {
  const block = draft.blocks[nodeId]?.text ?? "";
  const gen = useGen(() => api.alternatives({ ...actions.getLatest(), nodeId }).then((r) => r.alternatives));
  const [choice, setChoice] = useState<number | null>(null); // selected_alternative_1
  return (
    <div className="panel">
      <Head title="⇄ Alternatives" onClose={actions.closePanel} />
      <div className="compare current"><div className="label">Current</div>{block}</div>
      <Status loading={gen.loading} error={gen.error} onRetry={gen.run} what="Writing alternatives" />
      {gen.data && (
        <>
          {gen.data.map((a, i) => (
            <label key={i} className={`option ${choice === i ? "chosen" : ""}`}>
              <input type="radio" name="alt" checked={choice === i} onChange={() => setChoice(i)} /> {a}
            </label>
          ))}
          <div className="row">
            <button onClick={() => { setChoice(null); gen.run(); }}>↻ More alternatives</button>
            <button
              className="primary"
              disabled={choice === null}
              onClick={() => {
                actions.replaceBlock(nodeId, gen.data![choice!], "Chose alternative"); // [tool modify] draft_6
                actions.closePanel();
              }}
            >
              Replace paragraph
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Processes 13 and 14: conversational refinement and applying it
function RefinePanel({ nodeId, draft, actions }: Props & { nodeId: string }) {
  // [tool extract] refinement_block_1 from the draft; each round produces a new version.
  const [rounds, setRounds] = useState<{ instruction: string | null; text: string }[]>(() => [
    { instruction: null, text: draft.blocks[nodeId]?.text ?? "" },
  ]);
  const [instruction, setInstruction] = useState(""); // refinement_instruction
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);

  const send = async () => {
    const ins = instruction.trim();
    if (!ins) return;
    setLoading(true);
    setError(null);
    try {
      const current = rounds[rounds.length - 1].text;
      const history = rounds.slice(1).map((r) => ({ instruction: r.instruction!, text: r.text }));
      const { text } = await api.refine(current, ins, history); // [model modify]~
      setRounds((r) => [...r, { instruction: ins, text }]);
      setChosen(rounds.length);
      setInstruction("");
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="panel refine">
      <Head title="💬 Refine with instruction" sub="Each round revises the paragraph; pick any version to apply." onClose={actions.closePanel} />
      <div className="conversation">
        {rounds.map((r, i) => (
          <div key={i}>
            {r.instruction && <div className="msg user">{r.instruction}</div>}
            <label className={`msg model ${chosen === i ? "chosen" : ""}`}>
              <input type="radio" name="round" checked={chosen === i} onChange={() => setChosen(i)} />
              <span className="label">{i === 0 ? "Original" : `Version ${i}`}</span>
              <div>{r.text}</div>
            </label>
          </div>
        ))}
        {loading && <div className="loading"><span className="spinner" /> Revising…</div>}
        {error && <div className="error">{error}</div>}
        <div ref={endRef} />
      </div>
      <div className="composer">
        <textarea
          placeholder="e.g. Make it more concise and add a rhetorical question"
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          rows={2}
        />
        <div className="row">
          <button disabled={loading || !instruction.trim()} onClick={send}>Send</button>
          <button
            className="primary"
            disabled={chosen === 0 || loading}
            onClick={() => {
              actions.replaceBlock(nodeId, rounds[chosen].text, "Applied refinement"); // process 14: [tool modify] draft_7
              actions.closePanel();
            }}
          >
            Accept version {chosen || ""}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Process 10: dependent writing component revision
function DependentsPanel({ parentId, outline, pending, actions }: Props & { parentId: string }) {
  // [tool extract] dependent_nodes_1, taken once when the parent changed
  const [deps] = useState(() => descendants(actions.getLatest().outline, parentId));
  const [done, setDone] = useState<Record<string, "kept" | "revised">>({});
  const [current, setCurrent] = useState<string | null>(null); // dependent_node_1
  const parent = outline.nodes[parentId];
  const live = deps.filter((d) => outline.nodes[d.id]);

  return (
    <div className="panel">
      <Head title="Dependent goals" sub={parent ? `You changed “${short(parent.text)}”. These goals sit under it and may need revision.` : ""} onClose={actions.closePanel} />
      {!current && (
        <>
          <ul className="deps">
            {live.map((d) => (
              <li key={d.id} style={{ paddingLeft: (d.depth - 1) * 14 }} className={done[d.id] ? "done" : ""}>
                <button className="linklike" onClick={() => { setCurrent(d.id); actions.focus(d.id, "outline"); }}>
                  {outline.nodes[d.id].text}
                </button>
                {pending.has(d.id) && <span className="tag">drafting…</span>}
                {done[d.id] && <span className="tag">{done[d.id]}</span>}
              </li>
            ))}
          </ul>
          <p className="hint">{live.filter((d) => !done[d.id]).length} of {live.length} not yet addressed. Click one to get replacement topics.</p>
          <div className="row"><button className="primary" onClick={actions.closePanel}>Done</button></div>
        </>
      )}
      {current && (
        <DependentTopic
          key={current}
          nodeId={current}
          actions={actions}
          onBack={() => setCurrent(null)}
          onKeep={() => { setDone({ ...done, [current]: "kept" }); setCurrent(null); }}
          onRevised={() => { setDone({ ...done, [current]: "revised" }); setCurrent(null); }}
        />
      )}
    </div>
  );
}

function DependentTopic({ nodeId, actions, onBack, onKeep, onRevised }: { nodeId: string; actions: Actions; onBack: () => void; onKeep: () => void; onRevised: () => void }) {
  const gen = useGen(() => api.replacementTopics({ ...actions.getLatest(), nodeId }).then((r) => r.topics));
  const [choice, setChoice] = useState<number | null>(null); // replacement_topic_1
  const node = actions.getLatest().outline.nodes[nodeId];

  const apply = () => {
    const topic = gen.data![choice!];
    actions.setOutline((o) => updateNodeText(o, nodeId, topic), "Replaced dependent topic"); // [tool modify] outline_9
    actions.generate([nodeId], { dependency: true, label: "Redrafted dependent goal" }); // dependency_draft_prompt -> dependent_draft -> [tool modify]
    onRevised();
  };

  return (
    <>
      <div className="compare current"><div className="label">Current goal</div>{node?.text}</div>
      <Status loading={gen.loading} error={gen.error} onRetry={gen.run} what="Suggesting replacement topics" />
      {gen.data && (
        <>
          {gen.data.map((t, i) => (
            <label key={i} className={`option ${choice === i ? "chosen" : ""}`}>
              <input type="radio" name="topic" checked={choice === i} onChange={() => setChoice(i)} /> {t}
            </label>
          ))}
          <div className="row">
            <button onClick={onBack}>← List</button>
            <button onClick={onKeep}>Keep as is</button>
            <button onClick={() => { setChoice(null); gen.run(); }}>↻</button>
            <button className="primary" disabled={choice === null} onClick={apply}>Replace & redraft</button>
          </div>
        </>
      )}
    </>
  );
}
