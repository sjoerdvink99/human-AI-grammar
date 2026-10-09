import { useEffect, useState } from "react";
import type { DatasetInfo, InsightText, R2Settings } from "../shared/types";
import { get } from "./api";
import { P1Generate } from "./P1Generate";
import { P2Rank } from "./P2Rank";
import { P3Comic } from "./P3Comic";

type Tab = "p1" | "p2" | "p3";

export function App() {
  const [tab, setTab] = useState<Tab>("p1");
  const [datasets, setDatasets] = useState<DatasetInfo[]>([]);
  // Shared state across processes (connections in the design).
  const [r9_1, setR9_1] = useState<InsightText[] | null>(null); // P1 → P2
  const [r11_2, setR11_2] = useState<string | null>(null); // P2 → P3
  const [r2, setR2] = useState<R2Settings>({ datasetId: "cafe_sales", audience: "café owners", tone: "punchy", numCandidates: 6, focusColumns: [] });

  useEffect(() => { get<DatasetInfo[]>("/api/datasets").then(setDatasets).catch(() => {}); }, []);

  const tabs: { id: Tab; label: string; enabled: boolean }[] = [
    { id: "p1", label: "1 · Generate insights", enabled: true },
    { id: "p2", label: "2 · Rank & choose", enabled: !!r9_1 },
    { id: "p3", label: "3 · Data comic", enabled: !!r11_2 },
  ];

  return (
    <div className="app">
      <header>
        <h1>Insight-to-Comic</h1>
        <nav>
          {tabs.map((t) => (
            <button key={t.id} className={tab === t.id ? "tab active" : "tab"} disabled={!t.enabled} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
      </header>
      <main>
        <div hidden={tab !== "p1"}>
          <P1Generate
            datasets={datasets}
            setDatasets={setDatasets}
            r2={r2}
            setR2={setR2}
            onRanked={(r9) => { setR9_1(r9); }}
            goNext={() => setTab("p2")}
          />
        </div>
        <div hidden={tab !== "p2"}>
          {r9_1 && <P2Rank key={r9_1.map((t) => t.id + t.text).join("|")} r9_1={r9_1} onChosen={(t) => { setR11_2(t); setTab("p3"); }} />}
        </div>
        <div hidden={tab !== "p3"}>{r11_2 && <P3Comic key={r11_2} r11_2={r11_2} />}</div>
      </main>
    </div>
  );
}
