// P6: r8_3 -> [human specify] r17 -> [tool execute] r18* -> [model_1 generate]~ r19* + r20*
import { useState } from "react";
import * as api from "../api";
import { executeTest, runPool } from "../tools";
import type { Dataset, Example, Labeling, Rubric, TestConfig } from "../types";
import { LabelBadge, Spinner } from "./common";

interface TestItem {
  example: Example & { gold?: string };
  labeling?: Labeling;
  error?: string;
}
export interface TestRunRecord {
  id: number;
  config: TestConfig;
  rubricVersion: number;
  items: TestItem[];
}

export function TestRun({
  dataset,
  rubric,
  runs,
  setRuns,
}: {
  dataset: Dataset;
  rubric: Rubric;
  runs: TestRunRecord[];
  setRuns: (fn: (r: TestRunRecord[]) => TestRunRecord[]) => void;
}) {
  const [config, setConfig] = useState<TestConfig>({ size: 8, source: "gold", seed: 1 }); // r17
  const [running, setRunning] = useState(false);
  const [openId, setOpenId] = useState<number | null>(runs.at(-1)?.id ?? null);

  const pool = dataset.rows.filter((r) =>
    config.source === "gold" ? !!r.gold : config.source === "unlabeled" ? !r.gold : true,
  ).length;

  const run = async () => {
    const examples = executeTest(dataset, config); // tool execute
    if (!examples.length) return;
    const id = Date.now();
    setRuns((rs) => [...rs, { id, config, rubricVersion: rubric.version, items: examples.map((example) => ({ example })) }]);
    setOpenId(id);
    setRunning(true);
    await runPool(
      examples,
      3,
      // Built from r8_3 and r18 only.
      (ex) => api.labelExample({ example: ex, labels: dataset.labels, rubric: rubric.rules }),
      (i, res) =>
        setRuns((rs) =>
          rs.map((r) =>
            r.id === id
              ? {
                  ...r,
                  items: r.items.map((it, j) =>
                    j === i ? (res instanceof Error ? { ...it, error: res.message } : { ...it, labeling: res }) : it,
                  ),
                }
              : r,
          ),
        ),
    );
    setRunning(false);
  };

  const open = runs.find((r) => r.id === openId) ?? null;

  return (
    <div className="test">
      <section className="card">
        <div className="panel-head">
          <h3>Test the rubric</h3>
          <span className="muted small">rubric v{rubric.version}</span>
        </div>
        <p className="muted small">Run the labeler with only the rubric on a sample of the dataset.</p>
        <div className="row gap wrap">
          <label className="small">
            Rows from{" "}
            <select value={config.source} onChange={(e) => setConfig({ ...config, source: e.target.value as TestConfig["source"] })}>
              <option value="gold">confirmed rows</option>
              <option value="unlabeled">unconfirmed rows</option>
              <option value="all">all rows</option>
            </select>
          </label>
          <label className="small">
            Sample size{" "}
            <input type="number" min={1} max={100} value={config.size} onChange={(e) => setConfig({ ...config, size: Math.max(1, Number(e.target.value)) })} />
          </label>
          <label className="small">
            Seed <input type="number" value={config.seed} onChange={(e) => setConfig({ ...config, seed: Number(e.target.value) })} />
          </label>
          <span className="small muted">{pool} rows available</span>
          <button className="btn primary" disabled={running || pool === 0 || rubric.rules.length === 0} onClick={run}>
            Run test
          </button>
          {rubric.rules.length === 0 && <span className="small muted">The rubric is empty.</span>}
        </div>
      </section>

      {runs.length > 0 && (
        <section className="card">
          <h3>Runs</h3>
          <div className="chips">
            {[...runs].reverse().map((r) => {
              const s = score(r);
              return (
                <button key={r.id} className={`chip ${r.id === openId ? "on neutral" : ""}`} onClick={() => setOpenId(r.id)}>
                  v{r.rubricVersion} · {r.items.length} rows{s.total ? ` · ${s.agree}/${s.total} agree` : ""}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {open && (
        <section className="card">
          <div className="panel-head">
            <h3>
              Run on rubric v{open.rubricVersion}{" "}
              <span className="muted small">
                {open.config.source}, n={open.config.size}, seed {open.config.seed}
              </span>
            </h3>
            {running && openId === runs.at(-1)?.id && <Spinner text="Labeling…" />}
          </div>
          <table className="review">
            <thead>
              <tr>
                <th>item</th>
                <th>labeler</th>
                <th>confirmed</th>
              </tr>
            </thead>
            <tbody>
              {open.items.map((it) => (
                <tr key={it.example.id} className={it.labeling && it.example.gold && it.labeling.label !== it.example.gold ? "mismatch" : ""}>
                  <td className="text-cell">
                    <div>{it.example.text}</div>
                    {it.labeling && <div className="rationale small">{it.labeling.rationale}</div>}
                  </td>
                  <td>
                    {it.error ? (
                      <span className="error small">{it.error}</span>
                    ) : it.labeling ? (
                      <LabelBadge label={it.labeling.label} labels={dataset.labels} />
                    ) : (
                      <Spinner text="" />
                    )}
                  </td>
                  <td>{it.example.gold ? <LabelBadge label={it.example.gold} labels={dataset.labels} /> : <span className="muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function score(r: TestRunRecord) {
  const judged = r.items.filter((x) => x.labeling && x.example.gold);
  return { total: judged.length, agree: judged.filter((x) => x.labeling!.label === x.example.gold).length };
}
