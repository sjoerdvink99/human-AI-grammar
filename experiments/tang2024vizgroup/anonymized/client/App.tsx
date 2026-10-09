import { useCallback, useEffect, useState } from "react";
import type { AppState, JobStatus, SliceSpec } from "../shared/types";
import { fetchState } from "./api";
import { SetupView } from "./SetupView";
import { ResultsView } from "./ResultsView";
import { TopicsView } from "./TopicsView";
import { ExploreView } from "./ExploreView";
import { InsightsView } from "./InsightsView";
import { SlicesView } from "./SlicesView";
import { ReportView } from "./ReportView";

const TABS = [
  { key: "setup", label: "1 · Setup & Run", hint: "Process 1" },
  { key: "results", label: "Results", hint: "r6" },
  { key: "topics", label: "2 · Topics", hint: "Process 2" },
  { key: "explore", label: "3 · Explore", hint: "Processes 3, 4, 7" },
  { key: "insights", label: "4 · Insights", hint: "Process 5" },
  { key: "slices", label: "5 · Slices", hint: "Process 6" },
  { key: "report", label: "6 · Report", hint: "Processes 8, 9" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export interface ViewProps {
  state: AppState;
  jobs: Record<string, JobStatus>;
  refresh: () => Promise<void>;
}

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [jobs, setJobs] = useState<Record<string, JobStatus>>({});
  const [tab, setTab] = useState<Tab>("setup");
  // r17: candidate slices composed from chart selections (process 4), consumed by process 6
  const [chartCandidates_r17, setChartCandidates] = useState<SliceSpec[]>([]);

  const refresh = useCallback(async () => {
    const d = await fetchState();
    setState(d.state);
    setJobs(d.jobs);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  const anyRunning = Object.values(jobs).some((j) => j.running);
  useEffect(() => {
    if (!anyRunning) return;
    const t = setInterval(() => void refresh(), 1200);
    return () => clearInterval(t);
  }, [anyRunning, refresh]);

  if (!state) return <div className="loading">Loading…</div>;
  const props: ViewProps = { state, jobs, refresh };
  return (
    <div className="app">
      <header>
        <h1>System X <span>LLM evaluation workbench</span></h1>
        <nav>
          {TABS.map((t) => (
            <button key={t.key} className={tab === t.key ? "active" : ""} onClick={() => setTab(t.key)} title={t.hint}>
              {t.label}
              {t.key === "slices" && chartCandidates_r17.length + (state.insights?.suggestions.length ?? 0) > 0 && (
                <span className="badge">{chartCandidates_r17.length + (state.insights?.suggestions.length ?? 0)}</span>
              )}
            </button>
          ))}
        </nav>
      </header>
      <main>
        {tab === "setup" && <SetupView {...props} onDone={() => setTab("results")} />}
        {tab === "results" && <ResultsView {...props} />}
        {tab === "topics" && <TopicsView {...props} />}
        {tab === "explore" && (
          <ExploreView
            {...props}
            onCandidates={(c) => {
              setChartCandidates((prev) => [...c, ...prev]);
            }}
            candidateCount={chartCandidates_r17.length}
            goToSlices={() => setTab("slices")}
          />
        )}
        {tab === "insights" && <InsightsView {...props} goToSlices={() => setTab("slices")} />}
        {tab === "slices" && (
          <SlicesView {...props} chartCandidates={chartCandidates_r17} clearChartCandidates={() => setChartCandidates([])} />
        )}
        {tab === "report" && <ReportView {...props} />}
      </main>
    </div>
  );
}

export function JobBar({ job }: { job?: JobStatus }) {
  if (!job) return null;
  if (job.error) return <div className="job error">Failed: {job.error}</div>;
  if (!job.running) return null;
  return (
    <div className="job">
      <div className="spinner" /> {job.step}
      <div className="progress"><div style={{ width: `${Math.round(job.progress * 100)}%` }} /></div>
    </div>
  );
}
