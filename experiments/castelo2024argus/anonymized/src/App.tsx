import { useEffect, useMemo, useState } from "react";
import * as api from "./api.ts";
import type {
  AttributeLabel,
  Collection,
  Concept,
  Dataset,
  FacetSelection,
  Query,
  Ranking,
  SearchResult,
  TopicLabel,
} from "../shared/types.ts";
import { AskPanel, type AskValue } from "./components/AskPanel.tsx";
import { ConceptMap } from "./components/ConceptMap.tsx";
import { SearchPanel } from "./components/SearchPanel.tsx";
import { ResultsPanel } from "./components/ResultsPanel.tsx";
import { TimeExplorer } from "./components/TimeExplorer.tsx";
import { CompareGroups } from "./components/CompareGroups.tsx";
import { MapView } from "./components/MapView.tsx";
import { composeLayers, matchRegion, type Geography, type RegionSelection } from "./lib/spatial.ts";
import type { TimeRange } from "./lib/tools.ts";

type StepStatus = "idle" | "running" | "done" | "error";

export default function App() {
  // ---- Process 1 state
  const [ask, setAsk] = useState<AskValue | null>(null); // r1 + r2
  const [session, setSession] = useState<string | null>(null);
  const [concepts, setConcepts] = useState<Concept[] | null>(null); // r3*
  const [attributes, setAttributes] = useState<AttributeLabel[] | null>(null); // r4*
  const [topic, setTopic] = useState<TopicLabel | null>(null); // r5
  const [steps, setSteps] = useState<Record<"extract" | "assignAttr" | "assignTopic", StepStatus>>({
    extract: "idle",
    assignAttr: "idle",
    assignTopic: "idle",
  });
  const [error, setError] = useState<string | null>(null);

  // ---- Process 2 state
  const [collection, setCollection] = useState<Collection | null>(null); // r7
  const [query, setQuery] = useState<Query | null>(null); // r8
  const [ranking, setRanking] = useState<Ranking | null>(null); // r9
  const [results, setResults] = useState<SearchResult[] | null>(null); // r10*
  const [searching, setSearching] = useState(false);

  // ---- Process 3 state
  const [facet, setFacet] = useState<FacetSelection | null>(null); // r11
  const [dataset, setDataset] = useState<Dataset | null>(null); // r13
  const [loadingDs, setLoadingDs] = useState(false);

  // ---- Process 4 / 6 shared state
  const [timeRange, setTimeRange] = useState<TimeRange | null>(null); // r16
  const [region, setRegion] = useState<RegionSelection | null>(null); // r30
  const [geo, setGeo] = useState<Geography | null>(null);
  const [tab, setTab] = useState<"time" | "compare" | "map">("time");

  useEffect(() => {
    api.getGeography().then(setGeo);
  }, []);

  const interpreting = Object.values(steps).includes("running");

  /** Process 1: model_1 extract → model_2 assign → model_3 assign → (tool compose in ConceptMap). */
  async function interpret(v: AskValue) {
    setAsk(v);
    setError(null);
    setConcepts(null);
    setAttributes(null);
    setTopic(null);
    setCollection(null);
    setQuery(null);
    setRanking(null);
    setResults(null);
    setFacet(null);
    setSteps({ extract: "running", assignAttr: "idle", assignTopic: "idle" });
    let current: keyof typeof steps = "extract";
    try {
      const s = await api.startInterpretation(v.question, v.text, v.image);
      setSession(s);
      const { concepts: c } = await api.extract(s);
      setConcepts(c);
      current = "assignAttr";
      setSteps({ extract: "done", assignAttr: "running", assignTopic: "idle" });
      const { attributes: a } = await api.assignAttributes(s, c);
      setAttributes(a);
      current = "assignTopic";
      setSteps({ extract: "done", assignAttr: "done", assignTopic: "running" });
      const { topic: t } = await api.assignTopic(s, c, a);
      setTopic(t);
      setSteps({ extract: "done", assignAttr: "done", assignTopic: "done" });
    } catch (e) {
      setError((e as Error).message);
      setSteps((st) => ({ ...st, [current]: "error" }));
    }
  }

  /** Process 2: human specify r7 → tool execute → r8 (then re-runs the search if a ranking is chosen). */
  async function chooseCollection(c: Collection) {
    if (!session || !concepts || !attributes) return;
    setCollection(c);
    setSearching(true);
    setError(null);
    try {
      const { query: q } = await api.buildQuery(session, c, concepts, attributes, topic);
      setQuery(q);
      setResults(null);
      setFacet(null);
      if (ranking) await runSearch(q, ranking);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  }
  /** Process 2: human specify r9 → tool execute → r10*. */
  async function runSearch(q: Query, r: Ranking) {
    setRanking(r);
    setSearching(true);
    try {
      const { results: res } = await api.search(q, r);
      setResults(res);
      if (facet && !res.length) setFacet(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  }

  /** Process 3: human select → r13. */
  async function openDataset(r: SearchResult) {
    setLoadingDs(true);
    try {
      const d = await api.getDataset(r.id);
      setDataset(d);
      setTimeRange(null);
      setRegion(null);
      setTimeout(() => document.getElementById("explore")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingDs(false);
    }
  }

  // Process 6 tool match: r30 → r17_2 (station filter) + r31
  const match = useMemo(() => {
    if (!dataset || !geo || !region) return null;
    return matchRegion(dataset, composeLayers(dataset, geo), region, timeRange);
  }, [dataset, geo, region, timeRange]);

  return (
    <div className="app">
      <header className="top">
        <h1>System X</h1>
        <p>Ask a question, attach what prompted it, find open data about the Merrow Valley and explore it.</p>
      </header>

      <section className="card">
        <h2>
          <span className="num">1</span> Ask
        </h2>
        <AskPanel busy={interpreting} onSubmit={interpret} />
      </section>

      {ask && (
        <section className="card">
          <h2>
            <span className="num">2</span> Interpretation
            {steps.assignTopic === "done" && (
              <button className="link" onClick={() => interpret(ask)} disabled={interpreting}>
                Re-interpret
              </button>
            )}
          </h2>
          <ol className="steps">
            <StepLine status={steps.extract} label="Extracting concepts from question and material" />
            <StepLine status={steps.assignAttr} label="Assigning catalog labels to each concept" />
            <StepLine status={steps.assignTopic} label="Assigning an overall topic" />
          </ol>
          {error && <div className="error">{error}</div>}
          <div className="grid-2-1">
            <div>
              {concepts && topic && attributes ? (
                <ConceptMap concepts={concepts} attributes={attributes} topic={topic} />
              ) : (
                <div className="placeholder">{interpreting ? "The concept map appears once all labels are assigned…" : ""}</div>
              )}
            </div>
            <div>
              {concepts && (
                <table className="labels">
                  <thead>
                    <tr>
                      <th>concept</th>
                      <th>kind</th>
                      <th>catalog label</th>
                    </tr>
                  </thead>
                  <tbody>
                    {concepts.map((c) => {
                      const a = attributes?.find((l) => l.term === c.term);
                      return (
                        <tr key={c.term}>
                          <td title={c.evidence}>{c.term}</td>
                          <td>
                            <span className={`kind kind-${c.kind}`}>{c.kind}</span>
                          </td>
                          <td title={a?.why}>{a ? <code className={a.attribute === "none" ? "none" : ""}>{a.attribute}</code> : "…"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              {topic && (
                <p className="topic">
                  <strong>Topic:</strong> {topic.topic} <span className="muted">({Math.round(topic.confidence * 100)}%)</span> — {topic.rationale}
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {topic && (
        <section className="card">
          <h2>
            <span className="num">3</span> Find data
          </h2>
          <SearchPanel
            collection={collection}
            onCollection={chooseCollection}
            query={query}
            ranking={ranking}
            onRanking={(r) => query && runSearch(query, r)}
            busy={searching}
          />
          {results && (
            <ResultsPanel
              results={results}
              facet={facet}
              onFacet={setFacet}
              selectedId={dataset?.id ?? null}
              onOpen={openDataset}
            />
          )}
          {loadingDs && <div className="muted">Loading dataset…</div>}
        </section>
      )}

      {dataset && geo && (
        <section className="card" id="explore">
          <h2>
            <span className="num">4</span> Explore: {dataset.title}
            <span className="muted small">
              {" "}
              {dataset.variable} in {dataset.unit} · {dataset.stations.length} stations · {dataset.start} → {dataset.end}
            </span>
          </h2>
          <nav className="tabs">
            <button className={tab === "time" ? "on" : ""} onClick={() => setTab("time")}>
              Over time
            </button>
            <button className={tab === "compare" ? "on" : ""} onClick={() => setTab("compare")}>
              Compare groups
            </button>
            <button className={tab === "map" ? "on" : ""} onClick={() => setTab("map")}>
              Map
            </button>
          </nav>
          {/* The map and the time explorer are shown together on the map tab so the effect of the region (r17_2) is visible. */}
          {tab === "time" && (
            <TimeExplorer
              ds={dataset}
              timeRange={timeRange}
              onTimeRange={setTimeRange}
              stationFilter={match?.stationFilter ?? null}
              detailVersion={match ? 2 : 1}
              onClearRegion={() => setRegion(null)}
            />
          )}
          {tab === "compare" && <CompareGroups ds={dataset} />}
          {tab === "map" && (
            <>
              <MapView ds={dataset} geo={geo} summary={match?.summary ?? null} onRegion={setRegion} />
              <TimeExplorer
                ds={dataset}
                timeRange={timeRange}
                onTimeRange={setTimeRange}
                stationFilter={match?.stationFilter ?? null}
                detailVersion={match ? 2 : 1}
                onClearRegion={() => setRegion(null)}
              />
            </>
          )}
        </section>
      )}
    </div>
  );
}

function StepLine({ status, label }: { status: StepStatus; label: string }) {
  const icon = { idle: "○", running: "◌", done: "●", error: "✕" }[status];
  return (
    <li className={`step ${status}`}>
      <span className="icon">{icon}</span> {label}
      {status === "running" && <span className="spinner" />}
    </li>
  );
}
