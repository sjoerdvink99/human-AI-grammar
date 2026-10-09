import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import GraphEditor, { addStep } from "./GraphEditor";
import type { AppState, AskItem, DebugRound, Graph, NodeRecord } from "./types";
import { Code, PreviewView, Spinner, Table } from "./views";

type Tab = "step" | "ask" | "edit" | "tests" | "probes" | "charts" | "history";
type Bottom = "data" | "outputs" | "charts";

const clone = (g: Graph): Graph => JSON.parse(JSON.stringify(g));
const sameGraph = (a: Graph, b: Graph) => JSON.stringify(a) === JSON.stringify(b);

export default function App() {
  const [st, setSt] = useState<AppState | null>(null);
  const [draft, setDraft] = useState<Graph>({ nodes: [], edges: [] }); // editable r2 (+ r3 specs)
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("step");
  const [bottom, setBottom] = useState<Bottom>("data");

  const accept = useCallback((s: AppState) => {
    setSt(s);
    setDraft(clone(s.graph));
  }, []);

  useEffect(() => {
    api("/api/state").then(accept).catch((e) => setError(String(e)));
  }, [accept]);

  /** Run a sequence of backend steps with a visible progress label for each (handles `~` loading states). */
  const run = async (steps: [string, () => Promise<AppState | void>][]) => {
    setError("");
    try {
      for (const [label, fn] of steps) {
        setBusy(label);
        const s = await fn();
        if (s) accept(s);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      api("/api/state").then(accept).catch(() => {});
    } finally {
      setBusy(null);
    }
  };

  const status = useMemo(() => {
    const m: Record<string, NodeRecord["status"]> = {};
    st?.run?.nodes?.forEach((r) => (m[r.node] = r.status));
    return m;
  }, [st]);

  if (!st) return <div className="boot">{error || "Loading…"}</div>;

  const hasCode = st.graph.nodes.some((n) => n.code);
  const dirty = !sameGraph(draft, st.graph);
  const sel = draft.nodes.find((n) => n.id === selected) ?? null;
  const selRec = st.run?.nodes.find((r) => r.node === selected);

  // ---------------------------------------------------------------- P1 + P2 (+ automatic P3)
  const generatePipeline = () =>
    run([
      ["Saving composed graph (P1 human compose)…", () => api("/api/graph", { graph: draft, mode: "compose" })],
      ["Writing step specifications and stubs (P2 model generate r3, r4)…", () => api("/api/p2/specs", {})],
      ["Writing step code (P2 model generate r5)…", () => api("/api/p2/code", {})],
      ["Running the pipeline (P2 tool execute)…", () => api("/api/p2/execute", {})],
      ...autoDebugSteps(2),
    ]);

  // P3 is triggered automatically after a P2 run with failing steps (at most `rounds` rounds).
  function autoDebugSteps(rounds: number): [string, () => Promise<AppState | void>][] {
    return Array.from({ length: rounds }, (_, i) => [
      `Auto-debugging failing step, round ${i + 1} (P3)…`,
      async () => {
        const cur = await api("/api/state");
        if (!cur.run || cur.run.errors?.length === 0) return cur;
        const r = await api<{ round: DebugRound; state: AppState }>("/api/p3/debug", {});
        return r.state;
      },
    ]);
  }

  // ---------------------------------------------------------------- P6
  const syncDirectEdit = () =>
    run([
      ["Saving your edits (P6 human modify)…", () => api("/api/graph", { graph: draft, mode: "direct_edit" })],
      ["Updating graph and code to match your edits (P6 model modify)…", async () => (await api<{ state: AppState }>("/api/p6/sync", {})).state],
    ]);

  const updateNode = (id: string, patch: Partial<Graph["nodes"][number]>) =>
    setDraft({ ...draft, nodes: draft.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) });

  const onCsv = async (f: File) => {
    const csv = await f.text();
    run([["Loading dataset…", () => api("/api/dataset", { name: f.name, csv })]]);
  };

  return (
    <div className="app">
      <header>
        <div className="brand">System X <span className="muted">· data-analysis pipeline builder</span></div>
        <div className="dataset-ctl">
          {st.dataset ? (
            <span className="pill">r1 · {st.dataset.name} · {st.dataset.shape[0]}×{st.dataset.shape[1]}</span>
          ) : (
            <span className="muted">No dataset</span>
          )}
          <label className="btn">
            Upload CSV
            <input type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && onCsv(e.target.files[0])} />
          </label>
          <button className="btn ghost" onClick={() => run([["Loading sample…", () => api("/api/dataset/sample", {})]])}>
            Use sample data
          </button>
          <button
            className="btn ghost"
            onClick={async () => {
              const data = await api<unknown>("/api/export");
              const a = document.createElement("a");
              a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
              a.download = "system-x-project.json";
              a.click();
            }}
          >
            Export
          </button>
          <label className="btn ghost">
            Import
            <input
              type="file"
              accept=".json"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const body = JSON.parse(await f.text());
                run([["Importing project…", () => api("/api/import", body)]]);
              }}
            />
          </label>
        </div>
      </header>

      {(busy || error) && (
        <div className={`banner ${error ? "err" : ""}`}>
          {busy ? <Spinner label={busy} /> : <span>⚠ {error}</span>}
          {error && <button className="link" onClick={() => setError("")}>dismiss</button>}
        </div>
      )}

      <main>
        <section className="left">
          <div className="toolbar">
            <strong>Pipeline graph (r2)</strong>
            <span className="muted small">
              {hasCode ? "Edits here are direct modifications (P6)." : "Compose the steps of your analysis (P1)."}
            </span>
            <span className="spacer" />
            <button
              className="btn ghost"
              disabled={!!busy}
              onClick={() => {
                const label = window.prompt("Step label (what should this step do?)");
                if (label?.trim()) setDraft(addStep(draft, label.trim()));
              }}
            >
              + Step
            </button>
            {dirty && (
              <button className="btn ghost" disabled={!!busy} onClick={() => setDraft(clone(st.graph))}>
                Discard edits
              </button>
            )}
            {!hasCode ? (
              <button className="btn primary" disabled={!!busy || !st.dataset || draft.nodes.length === 0} onClick={generatePipeline}>
                Generate pipeline
              </button>
            ) : (
              <>
                <button className="btn" disabled={!!busy} onClick={generatePipeline} title="Re-run P2 from the current graph: regenerate specs, stubs and code">
                  Regenerate all
                </button>
                <button className="btn primary" disabled={!!busy || !dirty} onClick={syncDirectEdit}>
                  Sync edits & run
                </button>
              </>
            )}
          </div>
          {!st.dataset && <div className="warn">Upload a CSV (r1) or use the sample data to start.</div>}
          <GraphEditor graph={draft} onChange={setDraft} selected={selected} onSelect={(id) => { setSelected(id); if (id) setTab("step"); }} status={dirty ? {} : status} readOnly={!!busy} />

          <div className="bottom">
            <div className="tabs">
              {(["data", "outputs", "charts"] as Bottom[]).map((b) => (
                <button key={b} className={bottom === b ? "on" : ""} onClick={() => setBottom(b)}>
                  {b === "data" ? "Dataset (r1)" : b === "outputs" ? "Run outputs (r6)" : `Charts (r7) ${st.run?.charts?.length ?? 0}`}
                </button>
              ))}
              <span className="spacer" />
              {hasCode && (
                <>
                  <button className="btn small" disabled={!!busy} onClick={() => run([["Running the pipeline…", () => api("/api/p2/execute", {})]])}>
                    Run
                  </button>
                  <button
                    className="btn small"
                    disabled={!!busy}
                    onClick={() =>
                      run([["Auto-debugging (P3)…", async () => (await api<{ state: AppState }>("/api/p3/debug", {})).state]])
                    }
                  >
                    Auto-debug
                  </button>
                </>
              )}
            </div>
            <div className="bottom-body">
              {bottom === "data" &&
                (st.dataset ? <Table columns={st.dataset.columns} rows={st.dataset.rows} max={50} /> : <div className="muted">No dataset.</div>)}
              {bottom === "outputs" && <Outputs st={st} onPick={(id) => { setSelected(id); setTab("step"); }} />}
              {bottom === "charts" && <Gallery charts={st.run?.charts ?? []} />}
            </div>
          </div>
        </section>

        <aside className="right">
          <div className="tabs">
            {(
              [
                ["step", "Step"],
                ["ask", "Ask"],
                ["edit", "Edit by request"],
                ["tests", "Tests"],
                ["probes", "Probes"],
                ["charts", "Chart check"],
                ["history", "History"],
              ] as [Tab, string][]
            ).map(([t, l]) => (
              <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
                {l}
              </button>
            ))}
          </div>
          <div className="panel">
            {tab === "step" && <StepPanel sel={sel} rec={selRec} hasCode={hasCode} update={updateNode} debug={st.debug_log} />}
            {tab === "ask" && <AskPanel st={st} busy={!!busy} run={run} />}
            {tab === "edit" && <EditPanel st={st} busy={!!busy} run={run} dirty={dirty} />}
            {tab === "tests" && <TestsPanel st={st} busy={!!busy} run={run} />}
            {tab === "probes" && <ProbesPanel st={st} busy={!!busy} run={run} />}
            {tab === "charts" && <ChartCheckPanel st={st} busy={!!busy} run={run} />}
            {tab === "history" && <HistoryPanel st={st} busy={!!busy} run={run} />}
          </div>
        </aside>
      </main>
    </div>
  );
}

type RunFn = (steps: [string, () => Promise<AppState | void>][]) => Promise<void>;
interface PanelProps {
  st: AppState;
  busy: boolean;
  run: RunFn;
}

// ---------------------------------------------------------------- Step inspector (r3, r4, r5, r6 for one node)
function StepPanel({
  sel, rec, hasCode, update, debug,
}: {
  sel: Graph["nodes"][number] | null;
  rec?: NodeRecord;
  hasCode: boolean;
  update: (id: string, p: Partial<Graph["nodes"][number]>) => void;
  debug: DebugRound[];
}) {
  if (!sel) return <div className="muted">Select a step in the graph to see and edit its label, specification and code.</div>;
  const fixes = debug.filter((d) => d.node === sel.id);
  return (
    <div className="stack">
      <label className="field">
        <span>Label</span>
        <input value={sel.label} onChange={(e) => update(sel.id, { label: e.target.value })} />
      </label>
      <div className="muted small">id: <code>{sel.id}</code></div>
      <label className="field">
        <span>Specification (r3){hasCode ? " — edit, then “Sync edits & run”" : " — optional notes; generated if empty"}</span>
        <textarea rows={5} value={sel.spec ?? ""} onChange={(e) => update(sel.id, { spec: e.target.value })} />
      </label>
      {sel.stub && (
        <details>
          <summary>Interface stub (r4)</summary>
          <Code code={sel.stub} />
        </details>
      )}
      {sel.code && (
        <div>
          <div className="h">Code (r5)</div>
          <Code code={sel.code} maxHeight={320} />
        </div>
      )}
      {rec && (
        <div>
          <div className="h">
            Output (r6) <span className={`badge ${rec.status}`}>{rec.status}</span>
          </div>
          {rec.error && <pre className="code err small">{rec.error}</pre>}
          <PreviewView p={rec.output} />
          {rec.stdout && <pre className="code small">{rec.stdout}</pre>}
        </div>
      )}
      {fixes.length > 0 && (
        <div>
          <div className="h">Auto-debug rounds (P3)</div>
          {fixes.map((d) => <DebugView key={d.id} d={d} />)}
        </div>
      )}
    </div>
  );
}

function DebugView({ d }: { d: DebugRound }) {
  return (
    <div className="card">
      <div>
        <span className={`badge ${d.status === "fixed" ? "ok" : "error"}`}>{d.status}</span> step <code>{d.node}</code>
        {d.explanation && <span className="muted"> — {d.explanation}</span>}
      </div>
      <details>
        <summary>Error (r8)</summary>
        <pre className="code err small">{d.error}</pre>
      </details>
      <details>
        <summary>Code before (r9_1) / after (r9_2)</summary>
        <Code code={d.code_before ?? ""} maxHeight={160} />
        <Code code={d.code_after ?? ""} maxHeight={160} />
      </details>
      {d.result && (
        <details>
          <summary>Re-run result (r10)</summary>
          {d.result.error && <pre className="code err small">{d.result.error}</pre>}
          <PreviewView p={d.result.output} />
        </details>
      )}
    </div>
  );
}

function Outputs({ st, onPick }: { st: AppState; onPick: (id: string) => void }) {
  const r = st.run;
  if (!r) return <div className="muted">The pipeline has not been run yet.</div>;
  if (r.fatal) return <pre className="code err">{r.fatal}</pre>;
  return (
    <div className="outputs">
      <div className="muted small">run of v{r.version} · {r.cause}</div>
      {r.nodes.map((n) => (
        <div key={n.node} className="card clickable" onClick={() => onPick(n.node)}>
          <div>
            <strong>{n.label}</strong> <code className="muted">{n.node}</code> <span className={`badge ${n.status}`}>{n.status}</span>
            {n.charts.length > 0 && <span className="muted small"> · {n.charts.length} chart(s)</span>}
          </div>
          {n.error ? <pre className="code err small">{n.error.split("\n").slice(-3).join("\n")}</pre> : <PreviewView p={n.output} />}
        </div>
      ))}
    </div>
  );
}

function Gallery({ charts }: { charts: { node?: string; label?: string; url: string }[] | string[] }) {
  const list = (charts as (string | { url: string; label?: string })[]).map((c) => (typeof c === "string" ? { url: c, label: "" } : c));
  if (!list.length) return <div className="muted">No charts.</div>;
  return (
    <div className="gallery">
      {list.map((c) => (
        <figure key={c.url}>
          <a href={c.url} target="_blank" rel="noreferrer"><img src={c.url} alt={c.label} /></a>
          {c.label && <figcaption>{c.label}</figcaption>}
        </figure>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- P4 Ask
function AskPanel({ st, busy, run }: PanelProps) {
  const [q, setQ] = useState("");
  return (
    <div className="stack">
      <p className="muted small">Ask a question about the pipeline’s results. The model writes query code, runs it on the step outputs, and explains the answer.</p>
      <textarea rows={3} placeholder="e.g. Which region has the highest average revenue per order?" value={q} onChange={(e) => setQ(e.target.value)} />
      <button
        className="btn primary"
        disabled={busy || !q.trim() || !st.run}
        onClick={() => run([["Answering (P4: generate query → execute → explain)…", async () => { const r = await api<{ state: AppState }>("/api/p4/ask", { text: q }); setQ(""); return r.state; }]])}
      >
        Ask
      </button>
      {!st.run && <div className="muted small">Run the pipeline first.</div>}
      {[...st.asks].reverse().map((a) => <AskView key={a.id} a={a} />)}
    </div>
  );
}

function AskView({ a }: { a: AskItem }) {
  return (
    <div className="card">
      <div className="q">Q (r11): {a.question}</div>
      <div className="answer">{a.answer}</div>
      {a.charts.length > 0 && <Gallery charts={a.charts} />}
      <details>
        <summary>Query code (r12) and result (r13)</summary>
        <Code code={a.code} maxHeight={200} />
        {a.execution.error ? <pre className="code err small">{a.execution.error}</pre> : <PreviewView p={a.execution.result} />}
        {a.execution.stdout && <pre className="code small">{a.execution.stdout}</pre>}
      </details>
    </div>
  );
}

// ---------------------------------------------------------------- P5 Edit by request
function EditPanel({ st, busy, run, dirty }: PanelProps & { dirty: boolean }) {
  const [req, setReq] = useState("");
  const [last, setLast] = useState<{ request: string; ops: Record<string, string>[]; log: string[] } | null>(null);
  const hasCode = st.graph.nodes.some((n) => n.code);
  return (
    <div className="stack">
      <p className="muted small">Describe a change to the pipeline. The model turns it into graph edit operations, which are applied; then specifications and code are updated and the pipeline re-runs.</p>
      <textarea rows={3} placeholder="e.g. Add a step that removes revenue outliers before aggregating" value={req} onChange={(e) => setReq(e.target.value)} />
      {dirty && <div className="warn small">You have unsaved direct edits in the graph; they will be discarded.</div>}
      <button
        className="btn primary"
        disabled={busy || !req.trim() || !hasCode}
        onClick={() =>
          run([["Editing pipeline (P5: operations → apply → update specs → update code → run)…", async () => {
            const r = await api<{ result: { request: string; ops: Record<string, string>[]; log: string[] }; state: AppState }>("/api/p5/edit", { text: req });
            setLast(r.result);
            setReq("");
            return r.state;
          }]])
        }
      >
        Apply change
      </button>
      {!hasCode && <div className="muted small">Generate the pipeline first.</div>}
      {last && (
        <div className="card">
          <div className="q">Request (r16): {last.request}</div>
          <div className="h">Edit operations (r17)</div>
          <ul className="ops">
            {last.ops.map((o, i) => (
              <li key={i}><code>{o.op}</code> {Object.entries(o).filter(([k]) => k !== "op").map(([k, v]) => `${k}=${v}`).join(" · ")}</li>
            ))}
          </ul>
          <div className="h">Applied (tool)</div>
          <ul>{last.log.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- P7 Tests
function ListEditor({ items, setItems, placeholder }: { items: string[]; setItems: (x: string[]) => void; placeholder: string }) {
  return (
    <div className="stack tight">
      {items.map((t, i) => (
        <div key={i} className="row">
          <input value={t} placeholder={placeholder} onChange={(e) => setItems(items.map((x, j) => (j === i ? e.target.value : x)))} />
          <button className="btn ghost small" onClick={() => setItems(items.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <button className="btn ghost small" onClick={() => setItems([...items, ""])}>+ add</button>
    </div>
  );
}

function TestsPanel({ st, busy, run }: PanelProps) {
  const [items, setItems] = useState<string[]>(st.tests.length ? st.tests.map((t) => t.text) : [""]);
  const last = st.test_rounds[st.test_rounds.length - 1];
  const failing = last?.results.some((r) => r.status !== "pass");
  const hasCode = st.graph.nodes.some((n) => n.code);
  return (
    <div className="stack">
      <p className="muted small">State what you expect of the pipeline. Expectations are expanded into precise conditions, translated into test code, and run against the latest outputs.</p>
      <ListEditor items={items} setItems={setItems} placeholder="e.g. Revenue totals per region should add up to the overall total" />
      <button
        className="btn primary"
        disabled={busy || !items.some((x) => x.trim()) || !hasCode}
        onClick={() =>
          run([
            ["Expanding expectations (P7 model expand)…", () => api("/api/p7/expand", { items })],
            ["Translating to tests (P7 model translate)…", () => api("/api/p7/translate", {})],
            ["Running tests (P7 tool execute)…", () => api("/api/p7/run", {})],
          ])
        }
      >
        Create & run tests
      </button>
      {st.tests.length > 0 && (
        <button className="btn small" disabled={busy} onClick={() => run([["Re-running tests…", () => api("/api/p7/run", {})]])}>
          Re-run tests on current pipeline
        </button>
      )}
      {st.tests.map((t) => {
        const r = last?.results.find((x) => x.id === t.id);
        return (
          <div key={t.id} className="card">
            <div>
              {r && <span className={`badge ${r.status === "pass" ? "ok" : "error"}`}>{r.status}</span>} <strong>{t.id}</strong> {t.text}
            </div>
            <div className="muted small">expanded (r18_2): {t.expanded}</div>
            {r?.message && <div className="small err-text">{r.message}</div>}
            {t.code && (
              <details>
                <summary>Test code (r19)</summary>
                <Code code={t.code} maxHeight={180} />
              </details>
            )}
          </div>
        );
      })}
      {last && failing && (
        <div className="card">
          <div className="h">Repair strategy (r21)</div>
          <div className="stack tight">
            {Object.entries(st.repair_strategies).map(([k, d]) => (
              <button
                key={k}
                className="btn choice"
                disabled={busy}
                onClick={() => run([["Repairing pipeline, re-running pipeline and tests (P7 model modify → execute → execute)…", () => api("/api/p7/repair", { strategy: k })]])}
              >
                <strong>{k.replace("_", " ")}</strong>
                <span className="muted small">{d}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {st.test_rounds.length > 1 && (
        <div>
          <div className="h">Test rounds (r20)</div>
          <table className="rounds">
            <thead><tr><th>#</th><th>version</th><th>pass</th><th>cause</th></tr></thead>
            <tbody>
              {st.test_rounds.map((r) => (
                <tr key={r.id}>
                  <td>{r.id}</td><td>v{r.version}</td>
                  <td>{r.results.filter((x) => x.status === "pass").length}/{r.results.length}</td>
                  <td className="small">{r.cause}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- P8 Probes
function ProbesPanel({ st, busy, run }: PanelProps) {
  const [items, setItems] = useState<string[]>(st.probes.length ? st.probes.map((t) => t.text) : [""]);
  const last = st.probe_rounds[st.probe_rounds.length - 1];
  const hasCode = st.graph.nodes.some((n) => n.code);
  return (
    <div className="stack">
      <p className="muted small">Name doubts about the analysis. Each is expanded into a concrete robustness probe (perturbing the data or assumptions), turned into code that re-runs the pipeline, and executed.</p>
      <ListEditor items={items} setItems={setItems} placeholder="e.g. Are the regional rankings driven by a few huge orders?" />
      <button
        className="btn primary"
        disabled={busy || !items.some((x) => x.trim()) || !hasCode}
        onClick={() =>
          run([
            ["Expanding concerns into probes (P8 model expand)…", () => api("/api/p8/expand", { items })],
            ["Writing and running probe code (P8 model generate → tool execute)…", () => api("/api/p8/run", {})],
          ])
        }
      >
        Run probes
      </button>
      {st.probes.map((p) => {
        const r = last?.results.find((x) => x.id === p.id);
        return (
          <div key={p.id} className="card">
            <div>
              {r && <span className={`badge v-${r.verdict}`}>{r.verdict}</span>} <strong>{p.id}</strong> {p.text}
            </div>
            <div className="muted small">probe (r22_2): {p.expanded}</div>
            {r?.message && <div className="small">{r.message}</div>}
            {r && Object.keys(r.metrics).length > 0 && (
              <div className="metrics">
                {Object.entries(r.metrics).slice(0, 12).map(([k, v]) => (
                  <span key={k} className="pill">{k}: {typeof v === "number" ? +v.toFixed(4) : String(v)}</span>
                ))}
              </div>
            )}
            {p.code && (
              <details>
                <summary>Probe code (r23)</summary>
                <Code code={p.code} maxHeight={180} />
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- P9 Chart check
function ChartCheckPanel({ st, busy, run }: PanelProps) {
  const [q, setQ] = useState("");
  const charts = st.run?.charts ?? [];
  return (
    <div className="stack">
      <p className="muted small">Ask a yes/no question about the current charts (r7). A vision model inspects the images and returns a verdict.</p>
      <Gallery charts={charts} />
      <textarea rows={2} placeholder="e.g. Do all charts have labelled axes?" value={q} onChange={(e) => setQ(e.target.value)} />
      <button
        className="btn primary"
        disabled={busy || !q.trim() || charts.length === 0}
        onClick={() => run([["Inspecting charts (P9 model evaluate)…", async () => { const r = await api<{ state: AppState }>("/api/p9/check", { text: q }); setQ(""); return r.state; }]])}
      >
        Check charts
      </button>
      {[...st.chart_checks].reverse().map((c) => (
        <div key={c.id} className="card">
          <div className="q">{c.question}</div>
          <div><span className={`verdict v-${c.verdict}`}>{c.verdict.toUpperCase()}</span> <span className="muted small">{c.reason}</span></div>
          <div className="muted small">{c.charts.length} chart(s) inspected</div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- History (versions of r2/r3/r5, runs, debug log)
function HistoryPanel({ st, busy, run }: PanelProps) {
  const [view, setView] = useState<{ version: number; graph: Graph } | null>(null);
  return (
    <div className="stack">
      <div className="h">Versions of the pipeline (r2 / r3 / r5)</div>
      <table className="rounds">
        <tbody>
          {[...st.versions].reverse().map((v) => (
            <tr key={v.version}>
              <td>v{v.version}</td>
              <td className="small">{v.cause}</td>
              <td className="nowrap">
                <button className="link" onClick={async () => setView(await api<{ version: number; graph: Graph }>(`/api/versions/${v.version}`))}>view</button>{" "}
                {v.version !== st.versions.length && (
                  <button className="link" disabled={busy} onClick={() => run([[`Reverting to v${v.version}…`, () => api("/api/revert", { version: v.version })]])}>revert</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {view && (
        <div className="card">
          <div className="h">v{view.version} <button className="link" onClick={() => setView(null)}>close</button></div>
          {view.graph.nodes.map((n) => (
            <details key={n.id}>
              <summary>{n.label} <code className="muted">{n.id}</code></summary>
              <div className="small">{n.spec}</div>
              {n.code && <Code code={n.code} maxHeight={160} />}
            </details>
          ))}
          <div className="small muted">edges: {view.graph.edges.map((e) => `${e.source}→${e.target}`).join(", ") || "none"}</div>
        </div>
      )}
      <div className="h">Runs</div>
      <table className="rounds">
        <tbody>
          {[...st.runs].reverse().map((r) => (
            <tr key={r.job_id}>
              <td>v{r.version}</td>
              <td className="small">{r.cause}</td>
              <td>{r.errors ? <span className="badge error">{r.errors} err</span> : <span className="badge ok">ok</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {st.debug_log.length > 0 && (
        <>
          <div className="h">Auto-debug rounds (P3)</div>
          {[...st.debug_log].reverse().map((d) => (d.status === "no_errors" ? null : <DebugView key={d.id} d={d} />))}
        </>
      )}
    </div>
  );
}
