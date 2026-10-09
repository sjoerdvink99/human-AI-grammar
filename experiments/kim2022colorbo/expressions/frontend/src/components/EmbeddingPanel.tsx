// Process 1: (training_palettes_1: artifact tabular) -> [model train] -> (color_embedding_1: artifact numeric)
import { useState } from "react";
import { api } from "../api";
import type { ColorEmbedding, TrainingPalette } from "../types";

interface Props {
  palettes: TrainingPalette[];
  embedding: ColorEmbedding | null;
  onTrained: (e: ColorEmbedding, p: TrainingPalette[]) => void;
  highlight: string[];
}

export function EmbeddingPanel({ palettes, embedding, onTrained, highlight }: Props) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [file, setFile] = useState<File | undefined>();

  const train = async () => {
    setBusy(true);
    setErr(null);
    try {
      const e = await api.train(file);
      onTrained(e, await api.trainingPalettes());
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };

  const seen = embedding?.tokens.filter((t) => t.count > 0) ?? [];
  const maxCount = Math.max(1, ...seen.map((t) => t.count));
  const hl = new Set(highlight);

  return (
    <section className="panel">
      <h2>Colour embedding <span className="tag">process 1</span></h2>
      <div className="embed-grid">
        <div>
          <h3>training_palettes <span className="muted">({palettes.length} rows)</span></h3>
          <div className="table-scroll">
            <table>
              <tbody>
                {palettes.map((p, i) => (
                  <tr key={i}>
                    <td>{p.name}</td>
                    <td>
                      {p.colors.map((c, j) => (
                        <span key={j} className="chip" style={{ background: c }} title={c} />
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row">
            <input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0])} />
            <button onClick={train} disabled={busy}>{busy ? "Training…" : file ? "Train on uploaded CSV" : "Retrain"}</button>
          </div>
          <p className="muted">CSV: <code>name,c1,c2,…</code> with hex colours.</p>
          {err && <p className="error">{err}</p>}
        </div>
        <div>
          <h3>color_embedding <span className="muted">{embedding ? `${seen.length} colour tokens · ${embedding.dim}-d · 2-D projection` : ""}</span></h3>
          <svg viewBox="-0.05 -0.05 1.1 1.1" className="embed-map">
            {seen.map((t) => (
              <circle key={t.token} cx={t.x} cy={t.y} r={0.012 + 0.025 * Math.sqrt(t.count / maxCount)} fill={t.hex}
                stroke={hl.has(t.hex) ? "#000" : "rgba(0,0,0,.25)"} strokeWidth={hl.has(t.hex) ? 0.008 : 0.002}>
                <title>{`${t.hex} · seen ${t.count}×`}</title>
              </circle>
            ))}
          </svg>
          <p className="muted">Colours that co-occur in palettes sit close together. Outlined: current suggestions.</p>
        </div>
      </div>
    </section>
  );
}
