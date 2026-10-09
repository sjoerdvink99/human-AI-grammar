import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { ComparePanel } from "./components/ComparePanel";
import { MergedView } from "./components/MergedView";
import { ParagraphCard, type GraphSelection } from "./components/ParagraphCard";
import {
  DEFAULT_ANNOTATION_INSTRUCTIONS, FILTERS, MORE_KINDS, TEXT_MODES,
  type FilterMode, type FollowUpKind, type MoreKind, type TextMode,
} from "./shared/defaults";
import {
  applyRepairs, deleteParagraph, insertParagraphs, moveParagraph, renumberRelations, replaceParagraph, toParagraphs,
} from "./shared/compose";
import { evaluateParagraphs } from "./shared/evaluate";
import { entityLabels, extractAll, maxEntityNumber } from "./shared/extract";
import { buildParagraphGraphs, filterEntities, graphsFromSelectedEntities } from "./shared/graph";
import { extractRelation, matchNode, matchSpan } from "./shared/match";
import type { ExtractedParagraph, Formalization, Highlight, Paragraph, SecondOpinion } from "./shared/types";

type Tab = "response" | "merged" | "compare";
interface Version { label: string; time: number; paragraphs: Paragraph[] }
interface PromptLog { label: string; prompt: string }

const STORE = "system-x-session";
const load = () => { try { return JSON.parse(localStorage.getItem(STORE) ?? "null"); } catch { return null; } };

function knownEntities(extracted: ExtractedParagraph[]): string[] {
  return [...entityLabels(extracted)].map(([id, label]) => `$${id} = ${label}`);
}

export function App() {
  const saved = load();
  const [question, setQuestion] = useState<string>(saved?.question ?? ""); // r1
  const [instructions, setInstructions] = useState<string>(saved?.instructions ?? DEFAULT_ANNOTATION_INSTRUCTIONS); // r2
  const [paragraphs, setParagraphs] = useState<Paragraph[]>(saved?.paragraphs ?? []); // r4 (current version)
  const [history, setHistory] = useState<Version[]>(saved?.history ?? []); // earlier versions of r4
  const [secondOpinions, setSecondOpinions] = useState<Record<string, SecondOpinion>>(saved?.secondOpinions ?? {});
  const [formalizations, setFormalizations] = useState<Record<string, Formalization>>(saved?.formalizations ?? {});
  const [prompts, setPrompts] = useState<PromptLog[]>([]);
  const [tab, setTab] = useState<Tab>("response");
  const [filterMode, setFilterMode] = useState<FilterMode>("all"); // r41
  const [textMode, setTextMode] = useState<TextMode>("marked"); // r47
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    localStorage.setItem(STORE, JSON.stringify({ question, instructions, paragraphs, history, secondOpinions, formalizations }));
  }, [question, instructions, paragraphs, history, secondOpinions, formalizations]);

  // Tool extract (r4* -> r5* + r6* + r7*) and tool translate (-> r8*) run on every version of r4.
  const extracted = useMemo(() => extractAll(paragraphs), [paragraphs]);
  const graphs = useMemo(() => buildParagraphGraphs(extracted), [extracted]);
  const evaluations = useMemo(() => evaluateParagraphs(extracted), [extracted]); // r9* (process 2)
  // Process 10: r41 -> [tool select] r42* -> [tool translate] r43*
  const shownGraphs = useMemo(
    () => (filterMode === "all" ? graphs : graphsFromSelectedEntities(extracted, filterEntities(extracted, filterMode))),
    [filterMode, graphs, extracted],
  );

  const logPrompt = (label: string, prompt: string) => setPrompts((p) => [{ label, prompt }, ...p].slice(0, 50));

  const commit = (next: Paragraph[], label: string) => {
    const normalized = renumberRelations(next);
    setParagraphs(normalized);
    setHistory((h) => [...h, { label, time: Date.now(), paragraphs: normalized }]);
    setHighlight(null);
    return normalized;
  };

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };

  // Process 2: [tool evaluate] -> [tool compose] -> [model modify]~ -> [tool modify] -> extract -> translate.
  const repair = async (current: Paragraph[]) => {
    const ex = extractAll(current);
    const failing = evaluateParagraphs(ex).filter((e) => !e.valid);
    if (failing.length === 0) return current;
    setBusy(`Repairing ${failing.length} paragraph(s)…`);
    const { results } = await api.repair({
      items: failing.map((f) => ({ index: f.paragraph, annotated: current[f.paragraph].annotated, errors: f.errors })),
      knownEntities: knownEntities(ex),
    });
    results.forEach((r) => logPrompt(`repair ¶${r.index + 1}`, r.prompt));
    const ok = results.filter((r) => r.annotated).map((r) => ({ index: r.index, annotated: r.annotated! }));
    if (ok.length === 0) return current;
    return commit(applyRepairs(current, ok), `repair ${ok.map((r) => `¶${r.index + 1}`).join(", ")}`);
  };

  /** Shared tail of processes 1, 5, 6, 7: commit the new r4 version, then run process 2. */
  const commitModelEdit = async (next: Paragraph[], label: string) => repair(commit(next, label));

  // Process 1
  const generate = () => run("Generating response…", async () => {
    const { prompt, paragraphs: texts } = await api.generate({ question, instructions });
    logPrompt("generate (r3)", prompt);
    setSecondOpinions({});
    setFormalizations({});
    setHistory([]);
    await commitModelEdit(toParagraphs(texts), "generate");
  });

  // Process 5 (loops back to the r4…r8 state)
  const followUp = (index: number, sel: GraphSelection, kind: FollowUpKind) => run("Writing follow-up…", async () => {
    const g = graphs[index];
    let selection: string;
    if (sel.kind === "node") {
      const n = g.nodes.find((x) => x.id === sel.id);
      selection = `the entity "${n?.label}" ($${sel.id})`;
    } else {
      const e = g.edges.find((x) => x.id === sel.id)!;
      const lab = (id: string) => g.nodes.find((n) => n.id === id)?.label;
      selection = `the relation "${lab(e.source)}" —${e.label}→ "${lab(e.target)}"`;
    }
    const { prompt, paragraph } = await api.followup({
      question, paragraphs: paragraphs.map((p) => p.annotated), selection, kind,
      nextEntity: maxEntityNumber(extracted) + 1, knownEntities: knownEntities(extracted),
    });
    logPrompt(`follow-up ¶${index + 1}`, prompt);
    await commitModelEdit(insertParagraphs(paragraphs, index, [paragraph]), `follow-up on ¶${index + 1}`);
  });

  // Process 6
  const expand = (index: number) => run("Expanding paragraph…", async () => {
    const { prompt, paragraphs: texts } = await api.expand({
      question, paragraph: paragraphs[index].annotated, nextEntity: maxEntityNumber(extracted) + 1,
    });
    logPrompt(`expand ¶${index + 1}`, prompt);
    await commitModelEdit(replaceParagraph(paragraphs, index, texts), `expand ¶${index + 1}`);
  });

  // Process 7
  const more = (kind: MoreKind) => run(`${MORE_KINDS[kind]}…`, async () => {
    const { prompt, paragraphs: texts } = await api.more({
      question, paragraphs: paragraphs.map((p) => p.annotated), kind,
      nextEntity: maxEntityNumber(extracted) + 1, knownEntities: knownEntities(extracted),
    });
    logPrompt(`more: ${kind}`, prompt);
    await commitModelEdit(insertParagraphs(paragraphs, paragraphs.length - 1, texts), MORE_KINDS[kind].toLowerCase());
  });

  // Process 3
  const secondOpinion = () => run("Getting second opinions…", async () => {
    const todo = paragraphs.filter((p) => secondOpinions[p.uid]?.sourceAnnotated !== p.annotated);
    if (!todo.length) return;
    const { results } = await api.secondOpinion({ question, paragraphs: todo.map((p) => p.annotated) });
    const next = { ...secondOpinions };
    const errs: string[] = [];
    results.forEach((r, i) => {
      if (r.annotated) next[todo[i].uid] = { sourceAnnotated: todo[i].annotated, prompt: r.prompt, annotated: r.annotated };
      else errs.push(r.error ?? "unknown error");
    });
    setSecondOpinions(next);
    if (errs.length) setError(`Second opinion failed for ${errs.length} paragraph(s): ${errs[0]}`);
  });

  // Process 4
  const formalize = () => run("Formalizing claims…", async () => {
    const todo = paragraphs.map((p, i) => ({ p, plain: extracted[i].plain }))
      .filter(({ p, plain }) => formalizations[p.uid]?.sourcePlain !== plain);
    if (!todo.length) return;
    const { results } = await api.formalize({ plains: todo.map((t) => t.plain) });
    const next = { ...formalizations };
    const errs: string[] = [];
    results.forEach((r, i) => {
      if (r.code) next[todo[i].p.uid] = { sourcePlain: todo[i].plain, prompt: r.prompt, code: r.code };
      else errs.push(r.error ?? "unknown error");
    });
    setFormalizations(next);
    if (errs.length) setError(`Formalization failed for ${errs.length} paragraph(s): ${errs[0]}`);
  });

  const manualRepair = () => run("Validating…", async () => { await repair(paragraphs); });

  const invalidCount = evaluations.filter((e) => !e.valid).length;

  return (
    <div className="app">
      <header className="top">
        <h1>System X</h1>
        <form className="ask" onSubmit={(e) => { e.preventDefault(); if (question.trim() && !busy) generate(); }}>
          <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask a question… (r1)" />
          <button type="submit" className="primary" disabled={!!busy || !question.trim()}>Ask</button>
        </form>
        <button className="ghost" onClick={() => setShowSettings((s) => !s)}>Settings</button>
      </header>

      {showSettings && (
        <section className="settings">
          <label>Annotation instructions sent with every question (r2)</label>
          <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={12} />
          <div className="row">
            <button onClick={() => setInstructions(DEFAULT_ANNOTATION_INSTRUCTIONS)}>Reset to default</button>
          </div>
          <details>
            <summary>Recent prompts sent to the model ({prompts.length})</summary>
            {prompts.map((p, i) => <details key={i}><summary>{p.label}</summary><pre className="prompt">{p.prompt}</pre></details>)}
          </details>
        </section>
      )}

      {busy && <div className="status"><span className="spinner" /> {busy}</div>}
      {error && <div className="error" onClick={() => setError(null)}>{error} <span className="muted">(click to dismiss)</span></div>}

      <nav className="tabs">
        {(["response", "merged", "compare"] as Tab[]).map((t) => (
          <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
            {t === "response" ? "Text + diagrams" : t === "merged" ? "Merged diagram" : "Compare sources"}
          </button>
        ))}
      </nav>

      {tab === "response" && (
        <main className="response">
          {paragraphs.length > 0 && (
            <div className="toolbar">
              <div className="seg">
                {(Object.keys(TEXT_MODES) as TextMode[]).map((k) => (
                  <button key={k} className={textMode === k ? "on" : ""} onClick={() => setTextMode(k)}>{TEXT_MODES[k]}</button>
                ))}
              </div>
              <label>Diagram filter{" "}
                <select value={filterMode} onChange={(e) => setFilterMode(e.target.value as FilterMode)}>
                  {(Object.keys(FILTERS) as FilterMode[]).map((k) => <option key={k} value={k}>{FILTERS[k]}</option>)}
                </select>
              </label>
              <span className="spacer" />
              <span className={invalidCount ? "badge bad" : "badge ok"}>{invalidCount ? `${invalidCount} invalid` : "annotations valid"}</span>
              <button disabled={!!busy} onClick={manualRepair}>Validate & repair</button>
              <button onClick={() => setShowHistory((s) => !s)}>History ({history.length})</button>
            </div>
          )}

          {showHistory && (
            <div className="history">
              {history.map((v, i) => (
                <div key={i} className="hist-item">
                  <span>v{i + 1} · {v.label} · {v.paragraphs.length} ¶ · {new Date(v.time).toLocaleTimeString()}</span>
                  {i !== history.length - 1 && <button onClick={() => commit(v.paragraphs, `revert to v${i + 1}`)}>Revert</button>}
                </div>
              )).reverse()}
            </div>
          )}

          {paragraphs.length === 0 && !busy && (
            <div className="empty">
              Ask a question. The answer comes back as paragraphs, each with a diagram of the entities and relations it mentions.
              Click nodes, links or annotated words to link text and diagram; select text to find it in the diagram.
            </div>
          )}

          {paragraphs.map((p, i) => (
            <ParagraphCard key={p.uid} index={i} count={paragraphs.length} paragraph={p} extracted={extracted[i]}
              graph={shownGraphs[i]} evaluation={evaluations[i]} textMode={textMode} highlight={highlight} busy={!!busy}
              onSelectNode={(id) => setHighlight(matchNode(extracted[i], i, id))}
              onSelectEdge={(id) => setHighlight(extractRelation(extracted[i], i, id))}
              onSelectSpan={(s, e) => setHighlight(matchSpan(extracted[i], i, s, e))}
              onClearHighlight={() => setHighlight(null)}
              onFollowUp={(sel, kind) => followUp(i, sel, kind)}
              onExpand={() => expand(i)}
              onDelete={() => commit(deleteParagraph(paragraphs, i), `delete ¶${i + 1}`)}
              onMove={(to) => commit(moveParagraph(paragraphs, i, to), `move ¶${i + 1} → ${to + 1}`)} />
          ))}

          {paragraphs.length > 0 && (
            <div className="more">
              <span className="muted">Add to the answer:</span>
              {(Object.keys(MORE_KINDS) as MoreKind[]).map((k) => (
                <button key={k} disabled={!!busy} onClick={() => more(k)}>{MORE_KINDS[k]}</button>
              ))}
            </div>
          )}
        </main>
      )}

      {tab === "merged" && <MergedView extracted={extracted} graphs={graphs} />}
      {tab === "compare" && (
        <ComparePanel paragraphs={paragraphs} extracted={extracted} graphs={graphs}
          secondOpinions={secondOpinions} formalizations={formalizations} busy={!!busy}
          onSecondOpinion={secondOpinion} onFormalize={formalize} />
      )}
    </div>
  );
}
