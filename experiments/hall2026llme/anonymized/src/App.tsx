import { useState } from "react";
import { api } from "./api";
import { InputsSchema, type AnalogyRecord } from "./schema";
import { currentRecord, initialState, usePersistentState, type AppState } from "./state";
import { addToKept, composeRefinement, recordToText, renderPoster, selectNextCandidate, toCandidates } from "./tools";

type Busy = "overview" | "candidates" | "refine" | "explainer" | null;

export default function App() {
  const [s, setS] = usePersistentState();
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<AppState>) => setS((prev) => ({ ...prev, ...patch }));

  const inputs = InputsSchema.safeParse({ concept: s.concept, audience: s.audience });
  const inputError = inputs.success ? null : inputs.error.issues[0].message;

  async function run<T>(kind: Busy, fn: () => Promise<T>) {
    setBusy(kind);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // ---- Process 1: [model generate]~ r1 + r2 → r3 ----
  const generateOverview = () =>
    inputs.success &&
    run("overview", async () => {
      const { overview } = await api.overview(inputs.data);
      set({ overview, overviewCritique: "", overviewInstruction: "" });
    });

  // ---- Process 2: [model generate]~ r1 + r2 → r6* + r7* ----
  const generateCandidates = () =>
    inputs.success &&
    run("candidates", async () => {
      const { candidates } = await api.candidates(inputs.data);
      setS((p) => ({ ...p, candidates: [...p.candidates.filter((c) => c.status === "kept"), ...toCandidates(candidates)], review: null }));
    });

  // ---- Process 3: [tool select] r6* + r7* → r8 + r9 + r10 ----
  const reviewNext = () =>
    setS((p) => {
      const sel = selectNextCandidate(p.candidates);
      if (!sel) return p;
      return {
        ...p,
        candidates: p.candidates.map((c) => (c.id === sel.id ? { ...c, status: "reviewing" } : c)),
        review: {
          candidateId: sel.id,
          current: sel.current,
          currentCritique: sel.currentCritique,
          versions: [{ record: sel.record }],
          rating: null,
          instruction: "",
          lastRefinePrompt: null,
          selectedIndex: 0,
        },
      };
    });

  // ---- Process 3: [tool compose] → r10_2 + r13, then [model modify]~ → r10 (loop) ----
  const refine = () => {
    const r = s.review;
    if (!r || r.rating == null || !r.instruction.trim()) return;
    const { annotated, refinePrompt } = composeRefinement({
      record: currentRecord(r),
      rating: r.rating,
      instruction: r.instruction,
      history: r.versions.slice(0, -1),
    });
    return run("refine", async () => {
      const revised: AnalogyRecord = await api.refine({
        concept: s.concept,
        audience: s.audience,
        current: r.current,
        currentCritique: r.currentCritique,
        annotated,
        refinePrompt,
      });
      setS((p) => {
        if (!p.review || p.review.candidateId !== r.candidateId) return p;
        const versions = [...p.review.versions];
        versions[versions.length - 1] = { ...versions[versions.length - 1], rating: r.rating!, instruction: r.instruction.trim() };
        versions.push({ record: revised });
        return {
          ...p,
          review: { ...p.review, versions, rating: null, instruction: "", lastRefinePrompt: refinePrompt, selectedIndex: versions.length - 1 },
        };
      });
    });
  };

  // ---- Process 3: [human select] → r14, [tool compose] r14 → r15* ----
  const keepSelected = () =>
    setS((p) => {
      if (!p.review) return p;
      const chosen = recordToText(p.review.versions[p.review.selectedIndex].record); // r14
      const id = p.review.candidateId;
      return {
        ...p,
        kept: addToKept(p.kept, chosen),
        candidates: p.candidates.map((c) => (c.id === id ? { ...c, status: "kept" } : c)),
        review: null,
      };
    });

  const skipCurrent = () =>
    setS((p) => {
      if (!p.review) return p;
      const id = p.review.candidateId;
      return { ...p, candidates: p.candidates.map((c) => (c.id === id ? { ...c, status: "skipped" } : c)), review: null };
    });

  // ---- Process 4: [model compose]~ r3 + r15* → r16, [tool compose] → r17 ----
  const composeExplainer = () =>
    s.overview &&
    s.kept.length > 0 &&
    run("explainer", async () => {
      const explainer = await api.explainer(s.overview!, s.kept.map((k) => k.text));
      set({ explainer, poster: renderPoster(s.overview!, explainer) });
    });

  const queued = s.candidates.filter((c) => c.status === "queued").length;
  const rv = s.review;

  return (
    <div className="app">
      <header>
        <h1>Analogy Studio</h1>
        <span className="sub">Explain a concept to a specific reader — overview, analogies, review, explainer.</span>
        <div className="spacer" />
        <button className="ghost" onClick={() => download("analogy-studio-session.json", JSON.stringify(s, null, 2), "application/json")}>
          Export session
        </button>
        <button
          className="ghost"
          disabled={busy !== null}
          onClick={() => confirm("Clear everything and start over?") && setS(initialState)}
        >
          Reset
        </button>
      </header>

      {error && (
        <div className="error" role="alert">
          {error} <button className="link" onClick={() => setError(null)}>dismiss</button>
        </div>
      )}

      <main>
        <section className="col">
          <div className="card">
            <h2><Tag id="r1" /> Concept</h2>
            <textarea rows={7} value={s.concept} placeholder="Paste the concept, definition, or passage to explain…" onChange={(e) => set({ concept: e.target.value })} />
            <h2><Tag id="r2" /> Audience</h2>
            <textarea rows={3} value={s.audience} placeholder="Who is the reader? e.g. 'High-school students who play football and cook at home'" onChange={(e) => set({ audience: e.target.value })} />
            {inputError && (s.concept || s.audience) && <p className="hint">{inputError}</p>}
            <div className="row">
              <button disabled={!inputs.success || busy !== null} onClick={generateOverview}>
                {busy === "overview" ? <Spinner text="Writing overview" /> : s.overview ? "Regenerate overview" : "Generate overview"}
              </button>
              <button disabled={!inputs.success || busy !== null} onClick={generateCandidates}>
                {busy === "candidates" ? <Spinner text="Generating analogies" /> : s.candidates.length ? "New analogy candidates" : "Generate analogy candidates"}
              </button>
            </div>
          </div>

          <div className="card">
            <h2><Tag id="r3" /> Overview <small>process 1</small></h2>
            {s.overview ? (
              <>
                <p className="prose">{s.overview}</p>
                <label><Tag id="r4" /> Your critique of the overview</label>
                <textarea rows={3} value={s.overviewCritique} placeholder="What works, what is wrong or unclear?" onChange={(e) => set({ overviewCritique: e.target.value })} />
                <label><Tag id="r5" /> Your instruction / notes</label>
                <textarea rows={2} value={s.overviewInstruction} placeholder="e.g. 'Mention the energy cost'" onChange={(e) => set({ overviewInstruction: e.target.value })} />
              </>
            ) : (
              <p className="empty">No overview yet. Fill in the concept and audience, then generate one.</p>
            )}
          </div>
        </section>

        <section className="col">
          <div className="card">
            <h2><Tag id="r6*" /><Tag id="r7*" /> Analogy candidates <small>process 2</small></h2>
            {s.candidates.length === 0 && <p className="empty">No candidates yet.</p>}
            <ol className="candidates">
              {s.candidates.map((c) => (
                <li key={c.id} className={`cand ${c.status}`}>
                  <div className="cand-head">
                    <strong>{c.record.title}</strong> <span className="pill">{c.record.sourceDomain}</span>
                    <span className={`status ${c.status}`}>{c.status}</span>
                  </div>
                  <div className="cand-body">
                    <p>{c.record.explanation}</p>
                    <p className="critique"><b>Critique:</b> {c.critique}</p>
                  </div>
                </li>
              ))}
            </ol>
            {s.candidates.length > 0 && !rv && (
              <button disabled={queued === 0 || busy !== null} onClick={reviewNext}>
                {queued ? `Review next candidate (${queued} queued)` : "All candidates reviewed"}
              </button>
            )}
          </div>

          {rv && (
            <div className="card review">
              <h2>Reviewing <small>process 3</small></h2>
              <div className="split">
                <div>
                  <h3><Tag id="r8" /> Original candidate</h3>
                  <pre className="prose small">{rv.current}</pre>
                </div>
                <div>
                  <h3><Tag id="r9" /> Model critique</h3>
                  <p className="critique">{rv.currentCritique}</p>
                </div>
              </div>

              <h3><Tag id="r10" /> Analogy record — {rv.versions.length} version{rv.versions.length > 1 ? "s" : ""}</h3>
              <p className="hint">Select the version you want to keep (r14).</p>
              <div className="versions">
                {rv.versions.map((v, i) => (
                  <label key={i} className={`version ${rv.selectedIndex === i ? "sel" : ""}`}>
                    <input type="radio" name="ver" checked={rv.selectedIndex === i} onChange={() => set({ review: { ...rv, selectedIndex: i } })} />
                    <span className="vlabel">
                      v{i + 1}
                      {v.rating != null && <> · rated {v.rating}/5</>}
                      {i === rv.versions.length - 1 && <> · latest</>}
                    </span>
                    <RecordView r={v.record} />
                    {v.instruction && <p className="hint">Instruction given: “{v.instruction}”</p>}
                  </label>
                ))}
              </div>

              <div className="feedback">
                <label><Tag id="r11" /> Rate the latest version</label>
                <div className="stars">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} className={`star ${rv.rating != null && n <= rv.rating ? "on" : ""}`} onClick={() => set({ review: { ...rv, rating: n } })} aria-label={`${n} of 5`}>
                      ★
                    </button>
                  ))}
                  <span className="hint">{rv.rating ? `${rv.rating}/5` : "not rated"}</span>
                </div>
                <label><Tag id="r12" /> Instruction for revision</label>
                <textarea rows={2} value={rv.instruction} placeholder="e.g. 'Use a kitchen example instead; fix the second mapping'" onChange={(e) => set({ review: { ...rv, instruction: e.target.value } })} />
                {rv.lastRefinePrompt && (
                  <details>
                    <summary><Tag id="r13" /> Last composed revision instruction</summary>
                    <pre className="small">{rv.lastRefinePrompt}</pre>
                  </details>
                )}
                <div className="row">
                  <button disabled={busy !== null || rv.rating == null || !rv.instruction.trim()} onClick={refine}>
                    {busy === "refine" ? <Spinner text="Refining" /> : rv.versions.length > 1 ? "Refine again" : "Refine"}
                  </button>
                  <button className="primary" disabled={busy !== null} onClick={keepSelected}>
                    Keep v{rv.selectedIndex + 1}
                  </button>
                  <button className="ghost" disabled={busy !== null} onClick={skipCurrent}>Skip candidate</button>
                </div>
              </div>
            </div>
          )}

          <div className="card">
            <h2><Tag id="r15*" /> Kept analogies</h2>
            {s.kept.length === 0 ? (
              <p className="empty">Nothing kept yet. Review candidates and keep the versions you like.</p>
            ) : (
              <ol className="kept">
                {s.kept.map((k) => (
                  <li key={k.id}>
                    <pre className="small">{k.text}</pre>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="card">
            <h2><Tag id="r16" /><Tag id="r17" /> Explainer & poster <small>process 4</small></h2>
            <button disabled={!s.overview || s.kept.length === 0 || busy !== null} onClick={composeExplainer}>
              {busy === "explainer" ? <Spinner text="Composing explainer" /> : s.explainer ? "Recompose explainer" : "Compose explainer"}
            </button>
            {(!s.overview || s.kept.length === 0) && <p className="hint">Needs an overview (r3) and at least one kept analogy (r15).</p>}
            {s.explainer && (
              <>
                <h3>{s.explainer.headline}</h3>
                {s.explainer.body.split(/\n\s*\n/).map((p, i) => (
                  <p key={i} className="prose">{p}</p>
                ))}
              </>
            )}
            {s.poster && (
              <>
                <div className="poster" dangerouslySetInnerHTML={{ __html: s.poster }} />
                <div className="row">
                  <button className="ghost" onClick={() => download("explainer-poster.svg", s.poster!, "image/svg+xml")}>Download SVG</button>
                  <button className="ghost" onClick={() => downloadPng(s.poster!)}>Download PNG</button>
                </div>
              </>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

function RecordView({ r }: { r: AnalogyRecord }) {
  return (
    <div className="record">
      <div><strong>{r.title}</strong> <span className="pill">{r.sourceDomain}</span></div>
      <p>{r.explanation}</p>
      <table>
        <thead><tr><th>Familiar ({r.sourceDomain})</th><th>Concept</th></tr></thead>
        <tbody>
          {r.mappings.map((m, i) => (
            <tr key={i}><td>{m.source}</td><td>{m.target}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="limit"><b>Breaks down:</b> {r.limitations}</p>
    </div>
  );
}

const Tag = ({ id }: { id: string }) => <span className="tag" title={`design identifier ${id}`}>{id}</span>;
const Spinner = ({ text }: { text: string }) => (
  <span className="spin"><span className="dot" />{text}…</span>
);

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

function downloadPng(svg: string) {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  img.onload = () => {
    const c = document.createElement("canvas");
    c.width = img.width * 2;
    c.height = img.height * 2;
    const g = c.getContext("2d")!;
    g.scale(2, 2);
    g.drawImage(img, 0, 0);
    URL.revokeObjectURL(url);
    c.toBlob((b) => b && saveBlob(b));
  };
  img.src = url;
}

function saveBlob(b: Blob) {
  const url = URL.createObjectURL(b);
  const a = Object.assign(document.createElement("a"), { href: url, download: "explainer-poster.png" });
  a.click();
  URL.revokeObjectURL(url);
}
