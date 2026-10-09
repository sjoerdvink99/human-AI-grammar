import { useEffect, useMemo, useState } from "react";
import type { Codebook, Dataset, Filter, JobStatus, ModelChoice, Run } from "../shared/types";
import { filterRows, matchRows } from "../shared/tool1";
import { SetupPanel } from "./components/SetupPanel";
import { FilterPanel, SearchBox } from "./components/AnalysisControls";
import { ExportPanel } from "./components/ExportPanel";
import { ResultsTable } from "./components/ResultsTable";
import { DistributionChart } from "./charts/DistributionChart";
import { TermChart } from "./charts/TermChart";
import { MapChart, type Region } from "./charts/MapChart";
import { SAMPLE_CODEBOOK, SAMPLE_DATASET } from "./sample";

const NO_FILTER: Filter = { labels: [], agreements: [], minConfidence: 0, maxConfidence: 1 };

export default function App() {
  // Process 1 instructions
  const [dataset, setDataset] = useState<Dataset>(SAMPLE_DATASET); // r1
  const [model, setModel] = useState<ModelChoice>("haiku"); // r2
  const [codebook, setCodebook] = useState<Codebook>(SAMPLE_CODEBOOK); // r3

  // Process 1 outputs — every round is kept (loop), one is active.
  const [runs, setRuns] = useState<Run[]>([]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const run = runs.find((r) => r.id === activeRunId) ?? null;
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Analysis state
  const [focusLabel, setFocusLabel] = useState(""); // r10
  const [excludedTerms, setExcludedTerms] = useState<string[]>([]); // r11
  const [region, setRegion] = useState<Region | null>(null); // r12
  const [filter, setFilterState] = useState<Filter>(NO_FILTER); // r13
  const [query, setQuery] = useState(""); // r15

  function setFilter(f: Filter) {
    setFilterState(f);
    setRegion(null); // process 4 re-translates the map (r9_3), so the old zoom no longer applies
  }

  useEffect(() => {
    setRegion(null);
    setFilterState(NO_FILTER);
    setFocusLabel("");
  }, [activeRunId]);

  async function startRun() {
    setError(null);
    setRunning(true);
    setProgress({ done: 0, total: dataset.rows.length });
    try {
      const res = await fetch("/api/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataset, model, codebook }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Request failed");
      for (;;) {
        await new Promise((r) => setTimeout(r, 800));
        const job: JobStatus = await (await fetch(`/api/jobs/${body.id}`)).json();
        setProgress({ done: job.done, total: job.total });
        if (job.finished) {
          if (job.error || !job.run) throw new Error(job.error ?? "Run failed");
          const newRun = job.run;
          setRuns((rs) => [...rs, newRun]);
          setActiveRunId(newRun.id);
          const failed = newRun.predictions.filter((p) => p.error).length;
          if (failed) setError(`${failed} row(s) failed after a retry; they are marked “failed”.`);
          break;
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  const labelOrder = useMemo(() => {
    if (!run) return [];
    const names = run.codebook.labels.map((l) => l.name);
    if (run.predictions.some((p) => p.error)) names.push("(failed)");
    return names;
  }, [run]);

  // Process 4: [tool_1 select] r5 + r6 + r13 -> r14
  const filtered = useMemo(() => (run ? filterRows(run.predictions, run.assessments, filter) : []), [run, filter]);
  // Process 5: [tool_1 match] r5 + r15 -> r16
  const matches = useMemo(() => (run && query.trim() ? matchRows(run.predictions, query) : null), [run, query]);

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">LLM annotation with linked visual analysis</span>
        {runs.length > 0 && (
          <label className="runpicker">
            Round
            <select value={activeRunId ?? ""} onChange={(e) => setActiveRunId(e.target.value)}>
              {runs.map((r, i) => (
                <option key={r.id} value={r.id}>
                  #{i + 1} · {r.model} · {new Date(r.createdAt).toLocaleTimeString()} · {agreementRate(r)}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      <main>
        <SetupPanel
          dataset={dataset}
          setDataset={setDataset}
          model={model}
          setModel={setModel}
          codebook={codebook}
          setCodebook={setCodebook}
          onRun={startRun}
          running={running}
          progress={progress}
          hasRun={runs.length > 0}
          error={error}
        />
        <section className="analysis">
          {!run ? (
            <div className="placeholder">
              <p>Load or upload a dataset, write a codebook, pick a model and press <b>Annotate with model</b>.</p>
              <p className="muted">Each row becomes one prompt; predictions appear here as a label chart, a term chart and a text map.</p>
            </div>
          ) : (
            <>
              <div className="controls">
                <FilterPanel filter={filter} setFilter={setFilter} labelOrder={labelOrder} shown={filtered.length} total={run.predictions.length} />
                <SearchBox query={query} setQuery={setQuery} matchCount={matches ? matches.size : null} />
              </div>
              <div className="charts">
                <DistributionChart predictions={filtered} assessments={run.assessments} labelOrder={labelOrder} matches={matches} />
                <TermChart
                  predictions={filtered}
                  labelOrder={labelOrder}
                  focusLabel={focusLabel}
                  setFocusLabel={setFocusLabel}
                  excludedTerms={excludedTerms}
                  setExcludedTerms={setExcludedTerms}
                  matches={matches}
                />
                <MapChart predictions={filtered} labelOrder={labelOrder} region={region} setRegion={setRegion} matches={matches} />
              </div>
              <ResultsTable predictions={filtered} assessments={run.assessments} labelOrder={labelOrder} matches={matches} />
              <ExportPanel predictions={run.predictions} assessments={run.assessments} />
            </>
          )}
        </section>
      </main>
    </div>
  );
}

function agreementRate(run: Run): string {
  const judged = run.assessments.filter((a) => a.agreement === "agree" || a.agreement === "disagree");
  if (!judged.length) return `${run.predictions.length} rows`;
  const agree = judged.filter((a) => a.agreement === "agree").length;
  return `${Math.round((100 * agree) / judged.length)}% agree`;
}
