import { useState } from "react";
import { STYLES, type GenerationConfig, type PromptRow, type RunState, type Style } from "../shared/types";

interface Props {
  prompt: string; // r1
  setPrompt: (p: string) => void;
  config: GenerationConfig; // r2
  setConfig: (c: GenerationConfig) => void;
  database: PromptRow[]; // r3
  setDatabase: (d: PromptRow[]) => void;
  picked: string[]; // r24
  setPicked: (k: string[]) => void;
  onGenerate: () => void;
  busy: boolean;
  runs: RunState[];
  currentId: string | null;
  onSelectRun: (id: string) => void;
}

/** Input view for r1 (prompt), r2 (config) and r3 (prompt database) — the target of [human modify]. */
export default function PromptPanel(p: Props) {
  const [showDb, setShowDb] = useState(false);
  const [filter, setFilter] = useState("");
  const set = <K extends keyof GenerationConfig>(k: K, v: GenerationConfig[K]) => p.setConfig({ ...p.config, [k]: v });

  const addPicked = () => {
    const existing = p.prompt.split(",").map((s) => s.trim().toLowerCase());
    const extra = p.picked.filter((k) => !existing.includes(k.toLowerCase()));
    p.setPrompt([p.prompt.trim(), ...extra].filter(Boolean).join(", "));
    p.setPicked([]);
  };

  const updateRow = (id: string, patch: Partial<PromptRow>) =>
    p.setDatabase(p.database.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const rows = p.database.filter((r) => !filter || r.prompt.toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      <div className="panel">
        <h2>Prompt</h2>
        <textarea
          className="prompt"
          value={p.prompt}
          rows={4}
          onChange={(e) => p.setPrompt(e.target.value)}
          placeholder="Describe the image you want…"
        />
        {p.picked.length > 0 && (
          <div className="picked">
            <div className="label">Picked keywords</div>
            <div className="chips">
              {p.picked.map((k) => (
                <span key={k} className="chip on" onClick={() => p.setPicked(p.picked.filter((x) => x !== k))} title="Remove">
                  {k} ×
                </span>
              ))}
            </div>
            <button onClick={addPicked}>Add to prompt</button>
          </div>
        )}
        <h3>Generation settings</h3>
        <div className="form">
          <label>
            Images <span className="val">{p.config.imageCount}</span>
            <input type="range" min={4} max={24} value={p.config.imageCount} onChange={(e) => set("imageCount", +e.target.value)} />
          </label>
          <label>
            Modifiers per variant <span className="val">{p.config.modifiersPerVariant}</span>
            <input
              type="range"
              min={0}
              max={4}
              value={p.config.modifiersPerVariant}
              onChange={(e) => set("modifiersPerVariant", +e.target.value)}
            />
          </label>
          <div className="label">Style</div>
          <div className="seg">
            {STYLES.map((s) => (
              <button key={s} className={p.config.style === s ? "on" : ""} onClick={() => set("style", s as Style)}>
                {s}
              </button>
            ))}
          </div>
          <label>
            Seed
            <input type="number" value={p.config.seed} onChange={(e) => set("seed", Math.round(+e.target.value) || 1)} />
          </label>
        </div>
        <button className="primary" disabled={p.busy || !p.prompt.trim()} onClick={p.onGenerate}>
          {p.busy ? "Generating…" : p.runs.length ? "Generate again" : "Generate"}
        </button>
      </div>

      <div className="panel">
        <h2 className="toggle" onClick={() => setShowDb(!showDb)}>
          {showDb ? "▾" : "▸"} Prompt database <span className="muted">({p.database.length} rows)</span>
        </h2>
        {showDb && (
          <>
            <input className="filter" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <div className="dbtable">
              <table>
                <thead>
                  <tr>
                    <th>prompt</th>
                    <th>detail</th>
                    <th>palette</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <input value={r.prompt} onChange={(e) => updateRow(r.id, { prompt: e.target.value })} />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={1}
                          max={5}
                          value={r.detail}
                          onChange={(e) => updateRow(r.id, { detail: Math.max(1, Math.min(5, +e.target.value || 1)) })}
                        />
                      </td>
                      <td>
                        <input value={r.palette} onChange={(e) => updateRow(r.id, { palette: e.target.value })} />
                      </td>
                      <td>
                        <button className="x" title="Delete row" onClick={() => p.setDatabase(p.database.filter((x) => x.id !== r.id))}>
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              onClick={() =>
                p.setDatabase([{ id: `u${Date.now()}`, prompt: "new subject, modifier, modifier", detail: 3, palette: "vivid" }, ...p.database])
              }
            >
              + Add row
            </button>
          </>
        )}
      </div>

      {p.runs.length > 0 && (
        <div className="panel">
          <h2>Rounds</h2>
          <ul className="runs">
            {p.runs.map((r) => (
              <li key={r.id} className={r.id === p.currentId ? "on" : ""} onClick={() => p.onSelectRun(r.id)}>
                <b>#{r.round}</b> {r.prompt}
                <div className="muted small">
                  {r.status === "done" ? r.message : r.status === "error" ? `error: ${r.error}` : r.message}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
