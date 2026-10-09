import { useState } from "react";
import { Workbench } from "./components/Workbench";
import { DatasetView } from "./components/DatasetView";
import { ValidateView } from "./components/ValidateView";
import { ExperimentView } from "./components/ExperimentView";
import { ImportView } from "./components/ImportView";

const TABS = [
  { key: "workbench", label: "Workbench" },
  { key: "dataset", label: "Dataset" },
  { key: "validate", label: "Validate judge" },
  { key: "experiment", label: "Experiment" },
  { key: "import", label: "Evaluate logs" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export function App() {
  const [tab, setTab] = useState<Tab>("workbench");
  return (
    <div className="app">
      <nav className="topbar">
        <span className="brand">◆ Prompt Evaluation Workbench</span>
        {TABS.map((t) => (
          <button key={t.key} className={`tab ${tab === t.key ? "active" : ""}`} onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </nav>
      <main>
        {tab === "workbench" && <Workbench openDataset={() => setTab("dataset")} />}
        {tab === "dataset" && <DatasetView done={() => setTab("workbench")} />}
        {tab === "validate" && <ValidateView />}
        {tab === "experiment" && <ExperimentView openDataset={() => setTab("dataset")} />}
        {tab === "import" && <ImportView />}
      </main>
    </div>
  );
}
