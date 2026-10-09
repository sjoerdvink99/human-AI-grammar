import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import type { Job, Overlay, PatchFilter, ServerState } from "./types";
import ModelSummary from "./components/ModelSummary";
import PatchView, { CLASS_COLORS, scoreColor } from "./components/PatchView";
import ConceptPanel from "./components/ConceptPanel";
import AnalysisView from "./components/AnalysisView";
import CompareView from "./components/CompareView";

type Tab = "concept" | "diagnose" | "compare";

export default function App() {
  const [s, setS] = useState<ServerState | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState("sonnet");
  const [layer, setLayer] = useState("all");
  const [filter, setFilter] = useState<PatchFilter>({ gt: "", pred: "", correctness: "any" }); // patch_filter_1
  const [overlay, setOverlay] = useState<Overlay>("correctness");
  const [selected, setSelected] = useState<Set<string>>(new Set()); // selected_examples_1
  const [activeId, setActiveId] = useState<string | null>(null);
  const [confidence, setConfidence] = useState({ min: 0.8, max: 1 }); // confidence_filter_1
  const [tab, setTab] = useState<Tab>("concept");

  const report = useCallback((e: unknown) => setError(e instanceof Error ? e.message : String(e)), []);
  const refresh = useCallback(async () => {
    try {
      const st = await api.state();
      setS(st);
      setJob(await api.job());
    } catch (e) {
      report(e);
    }
  }, [report]);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (s) { setModel(s.config.model); setLayer(s.config.layer); }
  }, [s?.config.model, s?.config.layer]);

  // poll while a model job is running
  useEffect(() => {
    if (!job?.running) return;
    const t = setInterval(async () => {
      const j = await api.job().catch(() => null);
      if (!j) return;
      setJob(j);
      if (!j.running) {
        if (j.error) setError(`${j.name}: ${j.error}`);
        refresh();
      }
    }, 1500);
    return () => clearInterval(t);
  }, [job?.running, refresh]);

  const concept = s?.concepts.find((c) => c.id === activeId) ?? null;
  useEffect(() => {
    if (concept?.scores) setOverlay("concept");
  }, [concept?.id, concept?.rounds.length]);

  const patchById = useMemo(() => new Map((s?.patches ?? []).map((p) => [p.id, p])), [s?.patches]);
  const imgById = useMemo(() => new Map((s?.images ?? []).map((i) => [i.id, i])), [s?.images]);

  // [tool_2 select]: patch_filter_1 → filtered_patches_1
  const visible = useMemo(() => {
    const out = new Set<string>();
    for (const p of s?.patches ?? []) {
      const img = imgById.get(p.imageId);
      if (!img) continue;
      if (filter.gt && img.gt !== filter.gt) continue;
      if (filter.pred && img.pred !== filter.pred) continue;
      if (filter.correctness === "correct" && img.pred !== img.gt) continue;
      if (filter.correctness === "wrong" && img.pred === img.gt) continue;
      out.add(p.id);
    }
    return out;
  }, [s?.patches, imgById, filter]);

  // [tool_2 select]: confidence_filter_1 → candidate_patches_1
  const candidates = useMemo(() => {
    if (!concept?.scores) return [];
    return Object.entries(concept.scores)
      .filter(([, v]) => v >= confidence.min && v <= confidence.max)
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => id);
  }, [concept?.scores, confidence]);
  const candidateSet = useMemo(() => new Set(tab === "concept" ? candidates : []), [candidates, tab]);
  const labeledMap = useMemo(() => new Map((concept?.labeled ?? []).map((l) => [l.patchId, l.label])), [concept?.labeled]);

  const busy = !!job?.running;
  const ready = !!s && s.patches.length > 0;

  return (
    <div className="app">
      <header>
        <h1>Concept Lab</h1>
        <span className="muted">{s ? `${s.datasetSize} images · ${s.classes.length} classes · ${s.patches.length} patches` : "loading…"}</span>
        <div className="spacer" />
        <label>Task model <select value={model} onChange={(e) => setModel(e.target.value)}>{(s?.comparisonModels ?? ["sonnet"]).map((m) => <option key={m}>{m}</option>)}</select></label>
        <label>Layer <select value={layer} onChange={(e) => setLayer(e.target.value)}>{Object.keys(s?.layers ?? { all: [] }).map((l) => <option key={l} value={l}>{l} ({s?.layers[l].length} dims)</option>)}</select></label>
        <button className="primary" disabled={busy} onClick={() => api.pipeline(model, layer).then(refresh).catch(report)}>
          {ready ? "Reload model & preprocess" : "Load model & preprocess"}
        </button>
      </header>
      {job && (job.running || job.error) && (
        <div className={`jobbar ${job.error ? "err" : ""}`}>
          {job.running && <span className="spinner" />}
          <b>{job.name}</b>: {job.error ?? job.step}
          {job.total > 0 && job.running && (
            <span className="progress"><span style={{ width: `${(job.done / job.total) * 100}%` }} /></span>
          )}
          {job.total > 0 && job.running && <span className="muted">{job.done}/{job.total}</span>}
        </div>
      )}
      {error && <div className="error" onClick={() => setError(null)}>{error} <small>(click to dismiss)</small></div>}

      <main>
        <aside className="left">
          <ModelSummary metrics={s?.metrics ?? null} model={s?.config.model ?? ""} />
        </aside>

        <section className="center panel">
          <h2>Image patches <span className="muted small">t-SNE of model_1 activations ({s?.config.layer} layer), snapped to a grid</span></h2>
          {!ready ? (
            <p className="muted">{s && s.datasetSize === 0 ? "No dataset found — run `npm run gen-data`." : "Press “Load model & preprocess” to classify images, cut patches and extract embeddings."}</p>
          ) : (
            <>
              <div className="filters">
                <label>true class <select value={filter.gt} onChange={(e) => setFilter({ ...filter, gt: e.target.value })}><option value="">any</option>{s!.classes.map((c) => <option key={c}>{c}</option>)}</select></label>
                <label>predicted <select value={filter.pred} onChange={(e) => setFilter({ ...filter, pred: e.target.value })}><option value="">any</option>{s!.classes.map((c) => <option key={c}>{c}</option>)}</select></label>
                <span className="seg">
                  {(["any", "correct", "wrong"] as const).map((v) => (
                    <button key={v} className={filter.correctness === v ? "on" : ""} onClick={() => setFilter({ ...filter, correctness: v })}>{v}</button>
                  ))}
                </span>
                <span className="muted">{visible.size} shown</span>
                <div className="spacer" />
                <label>overlay <select value={overlay} onChange={(e) => setOverlay(e.target.value as Overlay)}>
                  <option value="none">none</option>
                  <option value="correctness">prediction correct?</option>
                  <option value="gt">true class</option>
                  <option value="pred">predicted class</option>
                  <option value="concept" disabled={!concept?.scores}>concept score</option>
                </select></label>
              </div>
              <Legend overlay={overlay} classes={s!.classes} />
              <PatchView
                patches={s!.patches} images={s!.images} layout={s!.layout} grid={s!.grid} classes={s!.classes}
                visible={visible} selected={selected} onSelect={setSelected}
                overlay={overlay} scores={concept?.scores} highlight={candidateSet} labeled={labeledMap}
              />
            </>
          )}
        </section>

        <aside className="right panel">
          <nav className="tabs">
            {(["concept", "diagnose", "compare"] as Tab[]).map((t) => (
              <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
                {t === "concept" ? "1 · Concept" : t === "diagnose" ? "2 · Diagnose" : "3 · Compare"}
              </button>
            ))}
          </nav>
          {!ready ? <p className="muted">Waiting for preprocessing.</p> : tab === "concept" ? (
            <ConceptPanel
              concept={concept} concepts={s!.concepts} setActive={setActiveId} patchById={patchById}
              selected={selected} clearSelection={() => setSelected(new Set())}
              confidence={confidence} setConfidence={setConfidence} candidates={candidates}
              busy={busy} refresh={refresh} report={report}
            />
          ) : tab === "diagnose" ? (
            <AnalysisView concept={concept} images={s!.images} patchById={patchById} refresh={refresh} report={report} />
          ) : (
            <CompareView concept={concept} images={s!.images} models={s!.comparisonModels} taskModel={s!.config.model} busy={busy} refresh={refresh} report={report} />
          )}
        </aside>
      </main>
    </div>
  );
}

function Legend({ overlay, classes }: { overlay: Overlay; classes: string[] }) {
  if (overlay === "none") return null;
  if (overlay === "correctness")
    return <div className="legend"><i style={{ background: "#2f9e44" }} /> image predicted correctly <i style={{ background: "#e03131" }} /> image misclassified</div>;
  if (overlay === "concept")
    return <div className="legend">concept score <i style={{ background: scoreColor(0) }} />0 <i style={{ background: scoreColor(0.5) }} />0.5 <i style={{ background: scoreColor(1) }} />1 · dashed outline = in confidence range</div>;
  return <div className="legend">{classes.map((c, i) => <span key={c}><i style={{ background: CLASS_COLORS[i % CLASS_COLORS.length] }} />{c} </span>)}</div>;
}
