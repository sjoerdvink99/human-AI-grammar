import { useMemo, useState } from "react";
import type { Dataset, Visual } from "./types";
import { SAMPLES } from "./data/samples";
import { loadFile } from "./data/load";
import { defaultSpec, executeChart } from "./tools/execute";
import { SketchPanel } from "./components/SketchPanel";
import { RecommendPanel, type RecState } from "./components/RecommendPanel";
import { BrushPanel } from "./components/BrushPanel";

type Tab = "sketch" | "recommend" | "drill";
const EMPTY_REC: RecState = { intent: null, rounds: [], focus: null, gallery: [] };

export default function App() {
  const [dataset, setDataset] = useState<Dataset>(() => SAMPLES[0].load()); // r1
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("sketch");
  const [matchVersions, setMatchVersions] = useState<Visual[]>([]); // r5_1, r5_2, …
  const [rec, setRec] = useState<RecState>(EMPTY_REC); // r8, r9*, r10, r11*
  const [picked, setPicked] = useState<Visual | null>(null); // r12

  // [tool execute] r1 → r2
  const overview = useMemo<Visual | { error: string }>(() => {
    try {
      return executeChart(defaultSpec(dataset), dataset, "overview");
    } catch (e) {
      return { error: String((e as Error).message) };
    }
  }, [dataset]);

  const switchDataset = (ds: Dataset) => {
    setDataset(ds);
    setMatchVersions([]);
    setRec(EMPTY_REC);
    setPicked(null);
    setLoadError(null);
  };

  const matchChart = matchVersions[matchVersions.length - 1] ?? null;

  return (
    <div className="app">
      <header>
        <h1>SketchLens</h1>
        <div className="dataset">
          <span className="tag">r1</span>
          <select
            value={SAMPLES.find((s) => dataset.name === s.load().name)?.id ?? ""}
            onChange={(e) => {
              const s = SAMPLES.find((x) => x.id === e.target.value);
              if (s) switchDataset(s.load());
            }}
          >
            {SAMPLES.map((s) => (
              <option key={s.id} value={s.id}>{s.load().name}</option>
            ))}
            {!SAMPLES.some((s) => s.load().name === dataset.name) && <option value="">{dataset.name}</option>}
          </select>
          <label className="upload">
            Upload CSV/JSON
            <input
              type="file"
              accept=".csv,.json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  switchDataset(await loadFile(f));
                } catch (err) {
                  setLoadError(String((err as Error).message));
                }
                e.target.value = "";
              }}
            />
          </label>
          <span className="muted">
            {dataset.rows.length} rows · {dataset.fields.map((f) => `${f.name}:${f.type[0]}`).join(" ")}
          </span>
        </div>
      </header>
      {loadError && <p className="error">{loadError}</p>}
      <nav>
        <button className={tab === "sketch" ? "on" : ""} onClick={() => setTab("sketch")}>1 · Sketch search</button>
        <button className={tab === "recommend" ? "on" : ""} onClick={() => setTab("recommend")}>2 · Recommend</button>
        <button className={tab === "drill" ? "on" : ""} onClick={() => setTab("drill")} disabled={!rec.gallery.length}>
          3 · Drill down
        </button>
      </nav>
      <main>
        {"error" in overview ? (
          <p className="error">{overview.error}</p>
        ) : (
          <>
            <div hidden={tab !== "sketch"}>
              <SketchPanel dataset={dataset} overview={overview} matchVersions={matchVersions} setMatchVersions={setMatchVersions} />
            </div>
            <div hidden={tab !== "recommend"}>
              <RecommendPanel
                dataset={dataset}
                overview={overview}
                matchChart={matchChart}
                state={rec}
                setState={setRec}
                onPick={(v) => {
                  setPicked(v);
                  setTab("drill");
                }}
              />
            </div>
            <div hidden={tab !== "drill"}>
              <BrushPanel dataset={dataset} picked={picked} gallery={rec.gallery.map((g) => g.visual)} onPick={setPicked} />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
