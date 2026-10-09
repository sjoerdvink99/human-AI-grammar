import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { ConceptDetail } from "./components/ConceptDetail";
import { ConceptForm } from "./components/ConceptForm";
import { MatrixView } from "./components/MatrixView";
import { RefinePanel, type Proposal } from "./components/RefinePanel";
import { SetupPanel } from "./components/SetupPanel";
import { SliceDetail } from "./components/SliceDetail";
import { SliceForm } from "./components/SliceForm";
import type { AppState, ConceptDetailData, ConceptSpec, Job, Normalization, SliceDetailData } from "./types";

type Side =
  | { kind: "none" }
  | { kind: "concept"; id: string; data?: ConceptDetailData }
  | { kind: "slice"; id: string; data?: SliceDetailData }
  | { kind: "add-slice" }
  | { kind: "add-concept" }
  | { kind: "refine"; proposal: Proposal; regenerate: () => void };

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [side, setSide] = useState<Side>({ kind: "none" });
  const [normalization, setNormalization] = useState<Normalization>("none");
  const [checked, setChecked] = useState<string[]>([]);
  const onDone = useRef<((j: Job) => void) | null>(null);
  const busy = job?.status === "running";

  const guard = useCallback(async <T,>(p: Promise<T>): Promise<T | undefined> => {
    try { setError(null); return await p; } catch (e) { setError((e as Error).message); return undefined; }
  }, []);

  const refresh = useCallback(async () => {
    const s = await guard(api.state());
    if (s) { setState(s); setChecked((c) => c.filter((id) => s.concepts.some((x) => x.id === id))); }
    return s;
  }, [guard]);

  useEffect(() => { refresh(); guard(api.job()).then((j) => j && setJob(j)); }, [refresh, guard]);

  // Poll a running generative job (`~` steps) until it finishes.
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(async () => {
      const j = await guard(api.job());
      if (!j) return;
      setJob(j);
      if (j.status !== "running") {
        await refresh();
        if (j.status === "error") setError(`${j.kind} failed: ${j.error}`);
        onDone.current?.(j);
        onDone.current = null;
      }
    }, 1000);
    return () => clearInterval(t);
  }, [busy, guard, refresh]);

  const startJob = async (p: Promise<Job>, done?: (j: Job) => void) => {
    const j = await guard(p);
    if (j) { onDone.current = done ?? null; setJob(j); }
  };

  // ---- process 6 / 7: open detail panels ----
  const openConcept = async (id: string) => {
    setSide((prev) => (prev.kind === "concept" && prev.id === id ? prev : { kind: "concept", id }));
    const data = await guard(api.conceptDetail(id));
    if (data) setSide({ kind: "concept", id, data });
  };
  const openSlice = async (id: string) => {
    setSide((prev) => (prev.kind === "slice" && prev.id === id ? prev : { kind: "slice", id }));
    const data = await guard(api.sliceDetail(id));
    if (data) setSide({ kind: "slice", id, data });
  };

  // Keep an open detail panel in sync with state changes (threshold, rescoring, new slices).
  const sideKey = side.kind === "concept" || side.kind === "slice" ? `${side.kind}:${side.id}` : "";
  useEffect(() => {
    if (!state || !sideKey) return;
    const [kind, id] = sideKey.split(":");
    const exists = kind === "concept" ? state.concepts.some((c) => c.id === id) : state.slices.some((s) => s.id === id);
    if (!exists) { setSide({ kind: "none" }); return; }
    (kind === "concept" ? openConcept(id) : openSlice(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // ---- process 10 / 11 ----
  const runMerge = (ids: string[]) => {
    const sources = state!.concepts.filter((c) => ids.includes(c.id));
    startJob(api.merge(ids), (j) => {
      if (j.status === "done") setSide({ kind: "refine", proposal: { kind: "merge", sources, items: [j.result as ConceptSpec] }, regenerate: () => runMerge(ids) });
    });
  };
  const runSplit = (id: string) => {
    const sources = state!.concepts.filter((c) => c.id === id);
    startJob(api.split(id), (j) => {
      if (j.status === "done") setSide({ kind: "refine", proposal: { kind: "split", sources, items: j.result as ConceptSpec[] }, regenerate: () => runSplit(id) });
    });
  };

  if (!state) return <div className="loading">{error ?? "Connecting to backend…"}</div>;
  const lastMsg = job?.messages[job.messages.length - 1]?.msg;

  return (
    <div className="app">
      <header>
        <h1>Concept Workbench</h1>
        <span className="muted">induce, score, and refine concepts in unstructured text</span>
        <span className="spacer" />
        {state.concepts.length > 0 && <a href="/api/export" target="_blank" rel="noreferrer">Export JSON</a>}
      </header>
      {busy && (
        <div className="status running"><span className="spinner" />{lastMsg ?? `Running ${job?.kind}…`}
          <span className="muted small"> ({job!.messages.length} steps)</span></div>
      )}
      {error && <div className="status error">{error}<button className="link" onClick={() => setError(null)}>dismiss</button></div>}
      <main>
        <SetupPanel state={state} busy={busy}
          onUpload={async (f) => { const s = await guard(api.upload(f)); if (s) { setState(s); setSide({ kind: "none" }); } }}
          onSample={async () => { const s = await guard(api.sample()); if (s) { setState(s); setSide({ kind: "none" }); } }}
          onSaveSettings={async (s) => { const r = await guard(api.settings(s)); if (r) setState(r); }}
          onPrepare={async () => { const r = await guard(api.prepare()); if (r) { setState(r); setSide({ kind: "none" }); } }}
          onInduce={() => startJob(api.induce())}
          onThreshold={async (t) => { const r = await guard(api.threshold(t)); if (r) setState(r); }}
        />
        <MatrixView state={state} normalization={normalization} onNormalization={setNormalization}
          selectedConcept={side.kind === "concept" ? side.id : null}
          selectedSlice={side.kind === "slice" ? side.id : null}
          onSelectConcept={openConcept} onSelectSlice={openSlice}
          checked={checked} onCheck={setChecked} busy={busy}
          onAddSlice={() => setSide({ kind: "add-slice" })}
          onAddConcept={() => setSide({ kind: "add-concept" })}
          onMerge={() => runMerge(checked)}
          onSplit={() => runSplit(checked[0])}
        />
        <aside>
          {side.kind === "none" && <div className="panel detail muted">Select a concept row or a slice column to inspect it.</div>}
          {side.kind === "concept" && !side.data && <div className="panel detail muted">Loading…</div>}
          {side.kind === "concept" && side.data && (
            <ConceptDetail key={side.id} data={side.data} busy={busy}
              onEdit={(s) => startJob(api.editConcept(side.id, s))}
              onDelete={async () => { const r = await guard(api.deleteConcept(side.id)); if (r) { setState(r); setSide({ kind: "none" }); } }}
              onClose={() => setSide({ kind: "none" })} />
          )}
          {side.kind === "slice" && !side.data && <div className="panel detail muted">Loading…</div>}
          {side.kind === "slice" && side.data && (
            <SliceDetail data={side.data} state={state}
              onDelete={async () => { const r = await guard(api.deleteSlice(side.id)); if (r) { setState(r); setSide({ kind: "none" }); } }}
              onClose={() => setSide({ kind: "none" })} />
          )}
          {side.kind === "add-slice" && (
            <SliceForm state={state} onCancel={() => setSide({ kind: "none" })}
              onSubmit={async (name, filters) => {
                const r = await guard(api.addSlice(name, filters));
                if (r) { setState(r); openSlice(r.slices[r.slices.length - 1].id); }
              }} />
          )}
          {side.kind === "add-concept" && (
            <div className="panel detail">
              <ConceptForm title="Add a concept" submitLabel="Add & score" busy={busy}
                onCancel={() => setSide({ kind: "none" })}
                onSubmit={(s) => startJob(api.addConcept(s), (j) => {
                  if (j.status === "done") openConcept((j.result as { id: string }).id);
                })} />
            </div>
          )}
          {side.kind === "refine" && (
            <RefinePanel proposal={side.proposal} busy={busy} onRegenerate={side.regenerate}
              onClose={() => setSide({ kind: "none" })}
              onAccept={(s, origin) => startJob(api.addConcept(s, origin))} />
          )}
        </aside>
      </main>
    </div>
  );
}
