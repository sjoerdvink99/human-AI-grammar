// A data layer: shows its current version, earlier versions for comparison, and direct editing
// (Process 2 — human modify of suggestions_1 → suggestions_2).
import { useEffect, useState } from "react";
import type { Layer, Value } from "../chain/types";
import { isEmpty } from "../chain/types";

interface Props {
  layer: Layer;
  downstreamCount: number;
  busy: boolean;
  onSave: (v: Value) => void;
  onSelectVersion: (i: number) => void;
  onRunDownstream: () => void;
}

export function LayerCard({ layer, downstreamCount, busy, onSave, onSelectVersion, onRunDownstream }: Props) {
  const cur = layer.versions[layer.current];
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Value>(cur?.value ?? (layer.kind === "list" ? [] : ""));
  const [compareWith, setCompareWith] = useState<number | null>(null);

  useEffect(() => {
    if (!editing) setDraft(cur?.value ?? (layer.kind === "list" ? [] : ""));
  }, [cur, editing, layer.kind]);

  const empty = layer.versions.length === 0;
  const startEdit = () => { setDraft(cur?.value ?? (layer.kind === "list" ? [] : "")); setEditing(true); };
  const save = () => {
    const v = Array.isArray(draft) ? draft.map((x) => x.trim()).filter(Boolean) : draft;
    if (layer.kind === "code" && typeof v === "string") {
      try { JSON.parse(v); } catch { alert("This layer holds JSON; fix the syntax before saving."); return; }
    }
    onSave(v);
    setEditing(false);
  };

  return (
    <section className={`layer role-${layer.role} ${layer.stale ? "stale" : ""}`} id={`layer-${layer.id}`}>
      <header>
        <span className="kind-icon" title={layer.kind}>{layer.kind === "list" ? "☰" : layer.kind === "code" ? "{ }" : "¶"}</span>
        <strong>{layer.name}</strong>
        <code className="ident">{layer.id}_{layer.current + 1}</code>
        {layer.stale && <span className="badge warn" title="An upstream layer or prompt changed since this was produced">stale</span>}
        <span className="spacer" />
        {layer.versions.length > 1 && (
          <span className="versions">
            {layer.versions.map((v, i) => (
              <button key={i} className={`ver ${i === layer.current ? "on" : ""}`} onClick={() => onSelectVersion(i)}
                title={`${v.source}${v.promptVersion ? ` (prompt v${v.promptVersion})` : ""} · ${new Date(v.at).toLocaleTimeString()}`}>
                v{i + 1}<small>{v.source === "human" ? "✎" : v.source === "model" ? "◆" : ""}</small>
              </button>
            ))}
            <button className={`ver ${compareWith !== null ? "on" : ""}`} onClick={() => setCompareWith(compareWith === null ? Math.max(0, layer.current - 1) : null)}>
              compare
            </button>
          </span>
        )}
        {!editing && <button onClick={startEdit} disabled={busy}>Edit</button>}
      </header>

      {editing ? (
        <div className="editor">
          {layer.kind === "list" ? (
            <ListEditor items={draft as string[]} onChange={setDraft} />
          ) : (
            <textarea className={layer.kind === "code" ? "code" : ""} value={draft as string} rows={layer.kind === "code" ? 16 : 5}
              onChange={(e) => setDraft(e.target.value)} spellCheck={layer.kind !== "code"} />
          )}
          <div className="row">
            <button className="primary" onClick={save}>Save as v{layer.versions.length + 1}</button>
            <button onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : empty ? (
        <p className="placeholder">Not produced yet.</p>
      ) : compareWith !== null ? (
        <div className="compare">
          <div>
            <select value={compareWith} onChange={(e) => setCompareWith(Number(e.target.value))}>
              {layer.versions.map((_, i) => <option key={i} value={i}>v{i + 1}</option>)}
            </select>
            <ValueView layer={layer} value={layer.versions[compareWith].value} other={cur.value} />
          </div>
          <div>
            <div className="cmp-label">v{layer.current + 1} (current)</div>
            <ValueView layer={layer} value={cur.value} other={layer.versions[compareWith].value} />
          </div>
        </div>
      ) : (
        <ValueView layer={layer} value={cur.value} />
      )}

      {!editing && !empty && downstreamCount > 0 && (
        <div className="row right">
          <button onClick={onRunDownstream} disabled={busy || isEmpty(cur?.value)}
            title="Re-run every step that depends on this layer">
            Run {downstreamCount} downstream step{downstreamCount > 1 ? "s" : ""} ▸
          </button>
        </div>
      )}
    </section>
  );
}

function ValueView({ layer, value, other }: { layer: Layer; value: Value; other?: Value }) {
  if (Array.isArray(value)) {
    const otherSet = Array.isArray(other) ? new Set(other) : null;
    return (
      <ol className="items">
        {value.map((x, i) => <li key={i} className={otherSet && !otherSet.has(x) ? "changed" : ""}>{x}</li>)}
      </ol>
    );
  }
  if (layer.kind === "code") return <pre className="code"><Highlight json={value} /></pre>;
  return <p className={`prose ${other !== undefined && other !== value ? "changed" : ""}`}>{value}</p>;
}

/** Minimal JSON syntax highlighting for formal layers. */
export function Highlight({ json }: { json: string }) {
  const parts = json.split(/("(?:\\.|[^"\\])*"(?:\s*:)?|\b-?\d+(?:\.\d+)?\b|\btrue\b|\bfalse\b|\bnull\b)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (i % 2 === 0) return p;
        const cls = p.endsWith(":") ? "tk-key" : p.startsWith('"') ? "tk-str" : /\d/.test(p) ? "tk-num" : "tk-lit";
        return <span key={i} className={cls}>{p}</span>;
      })}
    </>
  );
}

function ListEditor({ items, onChange }: { items: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="list-editor">
      {items.map((x, i) => (
        <div className="list-row" key={i}>
          <span className="num">{i + 1}.</span>
          <textarea rows={Math.max(1, Math.ceil(x.length / 70))} value={x}
            onChange={(e) => onChange(items.map((y, j) => (j === i ? e.target.value : y)))} />
          <button title="Move up" disabled={i === 0}
            onClick={() => { const n = [...items]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; onChange(n); }}>↑</button>
          <button title="Remove item" onClick={() => onChange(items.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <button onClick={() => onChange([...items, ""])}>+ Add item</button>
    </div>
  );
}
