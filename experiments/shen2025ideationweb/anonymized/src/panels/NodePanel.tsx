// Operations on the current selection (r10 / r14 / r21 / r24):
//   Process 4: select → specify count r11 → compose r12 → model_1 generate r13 → tool_1 modify
//   Process 5: select → specify relation r15 → human generate r16 → model_2 translate r17* → tool_2 evaluate r18 → tool_1 modify
//   Process 7: select → tool_1 extract r22 → tool_1 translate r23
//   Process 8: select → tool_1 extract r25
import { useState } from "react";
import { RELATION_TYPES, type NoteRecord, type RelationType, type Vectors } from "../../shared/types";
import { applyChildren, attachScoredNode, cosine, descendants, extractNodeRecord, extractSubgraph, findNode, parentOf } from "../../shared/tools";
import { api } from "../api";
import type { Shared } from "../App";
import { KIND_COLORS, renderGraphImage } from "../GraphView";
import { ImagePreview } from "./ImagePreview";

interface ScoreResult {
  title: string;
  against: string;
  vectors: Vectors; // r17*
  score: number; // r18
}

export function NodePanel({ s, onPrompt, onExtract }: { s: Shared; onPrompt(p: string): void; onExtract(n: NoteRecord): void }) {
  const [count, setCount] = useState(3); // r11
  const [relation, setRelation] = useState<RelationType>("elaborates"); // r15
  const [title, setTitle] = useState(""); // r16.title
  const [description, setDescription] = useState(""); // r16.description
  const [lastScore, setLastScore] = useState<ScoreResult | null>(null);
  const [subImage, setSubImage] = useState<string | null>(null); // r23

  const sel = s.selection;
  const node = sel.length ? findNode(s.graph, sel[0]) : undefined;

  if (!node) {
    return (
      <section className="panel">
        <h3>Selection</h3>
        <p className="hint">Select a node on the map to grow it, attach your own idea to it, export it, or extract it to your notes.</p>
      </section>
    );
  }

  const parent = parentOf(s.graph, node.id);
  const selection = { nodeIds: sel };

  const generateChildren = () =>
    s.run(`Generating ${count} children`, async () => {
      const { prompt, output } = await api.children(s.graph, { nodeIds: [node.id] }, count);
      onPrompt(prompt);
      s.setGraph(applyChildren(s.graph, output));
    });

  const attach = () =>
    s.run("Scoring relevance", async () => {
      const selectedText = `${node.title}. ${node.description}`.trim();
      const newText = `${title}. ${description}`.trim();
      const { prompt, output } = await api.vectors(selectedText, newText); // r17*
      onPrompt(prompt);
      const score = cosine(output.vectors[1], output.vectors[0]); // r18
      s.setGraph(attachScoredNode(s.graph, { nodeIds: [node.id] }, relation, { title, description }, score));
      setLastScore({ title, against: node.title, vectors: output, score });
      setTitle("");
      setDescription("");
    });

  const exportSelection = () =>
    s.run("Rendering selection", () => {
      const sub = extractSubgraph(s.graph, selection); // r22
      setSubImage(renderGraphImage(sub, "png")); // r23
    });

  return (
    <>
      <section className="panel">
        <h3>Selection {sel.length > 1 && <span className="count">{sel.length} nodes</span>}</h3>
        <div className="node-card" style={{ borderLeftColor: KIND_COLORS[node.kind] }}>
          <div className="kind">{node.kind}{node.origin === "human" ? " · yours" : ""}{node.score !== undefined ? ` · relevance ${Math.round(node.score * 100)}%` : ""}</div>
          <div className="title">{node.title}</div>
          {node.description && node.kind !== "root" && <div className="desc">{node.description}</div>}
          {parent && <div className="meta">under “{parent.title}”</div>}
        </div>
        {sel.length > 1 && <p className="hint">Single-node actions use the first selected node.</p>}
        <div className="row wrap">
          <button onClick={() => s.setSelection(descendants(s.graph, node.id))}>Select branch</button>
          <button disabled={!!s.busy} onClick={exportSelection}>Selection → image</button>
          <button
            disabled={!!s.busy}
            onClick={() => s.run("Extracting", () => onExtract(extractNodeRecord(s.graph, { nodeIds: [node.id] })))}
          >
            Extract to notes
          </button>
        </div>
      </section>

      <section className="panel">
        <h3>Grow this node</h3>
        <div className="row">
          <label className="field inline">
            Children
            <input type="number" min={1} max={8} value={count} onChange={(e) => setCount(Math.max(1, Math.min(8, Number(e.target.value) || 1)))} />
          </label>
          <input type="range" min={1} max={8} value={count} onChange={(e) => setCount(Number(e.target.value))} />
        </div>
        <button className="primary" disabled={!!s.busy} onClick={generateChildren}>Generate {count} {count === 1 ? "child" : "children"}</button>
      </section>

      <section className="panel">
        <h3>Attach your own idea</h3>
        <div className="segmented small wrap" role="radiogroup" aria-label="Relation">
          {RELATION_TYPES.map((r) => (
            <button key={r} role="radio" aria-checked={relation === r} className={relation === r ? "on" : ""} onClick={() => setRelation(r)}>
              {r}
            </button>
          ))}
        </div>
        <input placeholder="Your idea (title)" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        <textarea rows={2} placeholder="Description (optional)" value={description} maxLength={400} onChange={(e) => setDescription(e.target.value)} />
        <button className="primary" disabled={!!s.busy || !title.trim()} onClick={attach}>Score & attach</button>
        {lastScore && <ScoreView r={lastScore} />}
      </section>

      {subImage && <ImagePreview src={subImage} filename="idea-map-selection.png" title={`Selection (${sel.length} nodes)`} onClose={() => setSubImage(null)} />}
    </>
  );
}

function ScoreView({ r }: { r: ScoreResult }) {
  const pct = Math.round(r.score * 100);
  return (
    <div className="score">
      <div className="score-head">
        “{r.title}” vs “{r.against}”: <strong>{pct}% relevant</strong>
      </div>
      <div className="bar"><span style={{ width: `${pct}%`, background: pct > 66 ? "#059669" : pct > 33 ? "#ca8a04" : "#dc2626" }} /></div>
      <details>
        <summary>Semantic profiles</summary>
        <table className="vectors">
          <thead><tr><th>dimension</th><th>existing</th><th>yours</th></tr></thead>
          <tbody>
            {r.vectors.dimensions.map((d, i) => (
              <tr key={i}>
                <td>{d}</td>
                <td><div className="mini"><span style={{ width: `${r.vectors.vectors[0][i] * 100}%` }} /></div></td>
                <td><div className="mini alt"><span style={{ width: `${r.vectors.vectors[1][i] * 100}%` }} /></div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
