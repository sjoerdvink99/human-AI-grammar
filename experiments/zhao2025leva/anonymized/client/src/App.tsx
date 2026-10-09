import { useMemo, useState } from "react";
import { csvParse } from "d3-dsv";
import type { DashboardSpec, DataSelection, Dataset } from "../../shared/types";
import { coerceRows, initialDashboard, profileData, summarizeSelection } from "../../shared/tools";
import { coffeeOrders } from "../../shared/sample";
import { Dashboard } from "./components/Dashboard";
import { ProfileView } from "./components/ProfileView";
import { DataTable } from "./components/DataTable";
import { SuggestPanel } from "./components/SuggestPanel";
import { SelectionPanel } from "./components/SelectionPanel";
import { AskPanel } from "./components/AskPanel";
import { StoryPanel } from "./components/StoryPanel";

type Tab = "suggest" | "selection" | "ask" | "story";
const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: "suggest", label: "Suggest", hint: "Process 1: chart suggestions from the data profile" },
  { id: "selection", label: "Selection", hint: "Processes 2–3: insights and questions about a brushed selection" },
  { id: "ask", label: "Ask", hint: "Process 4: ask a question; the answer highlights dashboard charts" },
  { id: "story", label: "Story", hint: "Process 5: turn dashboard views into a data story" },
];

function load(name: string, rows: Dataset["rows"]) {
  const r1 = profileData(name, rows);
  return { r6: { name, rows }, r1, r8: initialDashboard(r1) };
}

export default function App() {
  const [data, setData] = useState(() => load("Coffee orders (sample)", coffeeOrders()));
  const { r6, r1 } = data;
  const r8: DashboardSpec = data.r8;
  const [r5, setR5] = useState("Understand what drives customer ratings and revenue across stores.");
  const [r9, setR9] = useState<DataSelection | null>(null);
  const [dashKey, setDashKey] = useState(0);
  const [tab, setTab] = useState<Tab>("suggest");
  const [showData, setShowData] = useState(false);

  // tool_1 execute: r10 summarises r6 under the r9 selection.
  const r10 = useMemo(() => (r9 ? summarizeSelection(r6.rows, r1, r9) : null), [r6, r1, r9]);

  /** tool_1 execute that closes a loop in processes 2 and 3: back to the unfiltered dashboard r7_1. */
  const loopBack = () => {
    setR9(null);
    setDashKey((k) => k + 1);
  };

  const onUpload = async (file: File) => {
    const text = await file.text();
    const rows = coerceRows(csvParse(text) as unknown as Record<string, string>[]);
    if (!rows.length) return alert("The CSV has no rows.");
    setData(load(file.name.replace(/\.csv$/i, ""), rows));
    loopBack();
  };

  return (
    <div className="app">
      <header className="topbar">
        <h1>System X</h1>
        <span className="subtitle">LLM-assisted visual analytics workbench</span>
      </header>
      <aside className="sidebar">
        <section>
          <h2>Dataset <small>r6</small></h2>
          <div className="row">
            <button onClick={() => { setData(load("Coffee orders (sample)", coffeeOrders())); loopBack(); }}>Load sample</button>
            <label className="button">
              Upload CSV
              <input type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} />
            </label>
          </div>
          <p className="muted">{r6.name}: {r1.rowCount} rows × {r1.columns.length} columns</p>
          <button className="link" onClick={() => setShowData((s) => !s)}>{showData ? "Hide" : "Show"} data table</button>
        </section>
        <section>
          <h2>Analysis goal <small>r5</small></h2>
          <textarea value={r5} onChange={(e) => setR5(e.target.value)} rows={3} placeholder="What are you trying to find out?" />
        </section>
        <section>
          <h2>Data profile <small>r1</small></h2>
          <ProfileView r1={r1} />
        </section>
      </aside>
      <main className="main">
        <div className="main-head">
          <h2>{r8.title} <small>r8 → r7</small></h2>
          <span className="muted">
            {r10 ? <>Selection <b>{r10.description}</b>: {r10.count} rows ({Math.round(r10.share * 100)}%) <button className="link" onClick={loopBack}>clear</button></> : "Brush a range or click a bar to select data."}
          </span>
        </div>
        {showData && <DataTable rows={r6.rows} />}
        <Dashboard key={`${dashKey}-${r6.name}`} r1={r1} r6={r6.rows} r8={r8} r9={r9} onSelect={(s) => { setR9(s); if (s) setTab("selection"); }} />
      </main>
      <aside className="panel">
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} title={t.hint} className={tab === t.id ? "active" : ""} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </nav>
        <div hidden={tab !== "suggest"}><SuggestPanel key={r6.name} r1={r1} r6={r6.rows} /></div>
        <div hidden={tab !== "selection"}><SelectionPanel key={r6.name} r1={r1} r5={r5} r6={r6.rows} r8={r8} r9={r9} r10={r10} onLoopBack={loopBack} /></div>
        <div hidden={tab !== "ask"}><AskPanel key={r6.name} r1={r1} r6={r6.rows} r8={r8} /></div>
        <div hidden={tab !== "story"}><StoryPanel key={r6.name} r1={r1} r6={r6.rows} r8={r8} /></div>
      </aside>
    </div>
  );
}
