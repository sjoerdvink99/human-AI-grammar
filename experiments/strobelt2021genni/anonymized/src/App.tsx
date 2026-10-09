import { useCallback, useState } from "react";
import { BatchReview, type BatchRound } from "./components/BatchReview";
import { DatasetSetup } from "./components/DatasetSetup";
import { DatasetView } from "./components/DatasetView";
import { ExamplePanel } from "./components/ExamplePanel";
import { ExportView } from "./components/ExportView";
import { RubricView } from "./components/RubricView";
import { TestRun, type TestRunRecord } from "./components/TestRun";
import { emptyRubric } from "./rubric";
import { usePersistent } from "./store";
import { toExample } from "./tools";
import type { Dataset, Labeling, Rubric } from "./types";

type Tab = "example" | "batch" | "test" | "export";
const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: "example", label: "Build from examples", hint: "inspect an example, write and refine rules" },
  { id: "batch", label: "Review batches", hint: "label rows with the rubric and confirm" },
  { id: "test", label: "Test", hint: "run the rubric on a sample" },
  { id: "export", label: "Export", hint: "rubric as Python code" },
];

export default function App() {
  const [dataset, setDataset] = usePersistent<Dataset | null>("rl.dataset", null); // r1
  const [rubricHistory, setRubricHistory] = usePersistent<Rubric[]>("rl.rubric", [emptyRubric()]); // r8 versions
  const [selectedId, setSelectedId] = usePersistent<string | null>("rl.selected", null); // r2 selection
  const [exampleLabelings, setExampleLabelings] = usePersistent<Record<string, Labeling>>("rl.p1", {}); // r3 + r4 per example
  const [rounds, setRounds] = usePersistent<BatchRound[]>("rl.rounds", []);
  const [testRuns, setTestRuns] = usePersistent<TestRunRecord[]>("rl.tests", []);
  const [tab, setTab] = useState<Tab>("example");
  const [highlight, setHighlight] = useState<string[]>([]);
  const [replacing, setReplacing] = useState(false);

  const rubric = rubricHistory[rubricHistory.length - 1];
  const pushRubric = useCallback((r: Rubric) => setRubricHistory((h) => [...h, r]), [setRubricHistory]);
  const restore = (version: number) => {
    const old = rubricHistory.find((h) => h.version === version);
    if (old) pushRubric({ version: rubric.version + 1, rules: old.rules });
  };

  if (!dataset || replacing)
    return (
      <div className="app">
        <Header />
        <DatasetSetup
          onCancel={dataset ? () => setReplacing(false) : undefined}
          onReady={(ds) => {
            setDataset(ds);
            setRubricHistory([emptyRubric()]);
            setSelectedId(null);
            setExampleLabelings({});
            setRounds([]);
            setTestRuns([]);
            setReplacing(false);
          }}
        />
      </div>
    );

  const row = dataset.rows.find((r) => r.id === selectedId) ?? null;
  const example = row ? toExample(dataset, row) : null;

  return (
    <div className="app">
      <Header>
        <span className="small muted">
          {dataset.name} · labels: {dataset.labels.join(", ")}
        </span>
        <button className="btn small ghost" onClick={() => setReplacing(true)}>
          New dataset…
        </button>
      </Header>
      <div className="layout">
        <aside className="left">
          <DatasetView
            dataset={dataset}
            selectedId={selectedId}
            exampleLabelings={exampleLabelings}
            onSelect={(id) => {
              setSelectedId(id);
              setTab("example");
            }}
          />
        </aside>
        <main className="center">
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)} title={t.hint}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="tab-body">
            {tab === "example" && (
              <ExamplePanel
                dataset={dataset}
                example={example}
                gold={row?.gold}
                labeling={example ? exampleLabelings[example.id] ?? null : null}
                onLabeling={(l) => example && setExampleLabelings((m) => ({ ...m, [example.id]: l }))}
                rubric={rubric}
                onRubric={pushRubric}
                onHighlight={setHighlight}
              />
            )}
            {tab === "batch" && (
              <BatchReview
                dataset={dataset}
                rubric={rubric}
                rounds={rounds}
                setRounds={setRounds}
                onCommit={(labels) =>
                  setDataset((ds) => ds && { ...ds, rows: ds.rows.map((r) => (labels[r.id] ? { ...r, gold: labels[r.id] } : r)) })
                }
              />
            )}
            {tab === "test" && <TestRun dataset={dataset} rubric={rubric} runs={testRuns} setRuns={setTestRuns} />}
            {tab === "export" && <ExportView dataset={dataset} rubric={rubric} />}
          </div>
        </main>
        <aside className="right">
          <RubricView
            rubric={rubric}
            history={rubricHistory}
            labels={dataset.labels}
            highlight={highlight}
            onChange={pushRubric}
            onRestore={restore}
          />
        </aside>
      </div>
    </div>
  );
}

function Header({ children }: { children?: React.ReactNode }) {
  return (
    <header className="top">
      <h1>Rubric Labeler</h1>
      <div className="row gap">{children}</div>
    </header>
  );
}
