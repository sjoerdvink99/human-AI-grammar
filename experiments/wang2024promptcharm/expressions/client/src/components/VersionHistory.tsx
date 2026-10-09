// version_records list. Process 9: human select (selected_versions) → tool_1 extract → tool_1 compose.
import { useState } from "react";
import { svgUrl } from "../api.ts";
import type { AppState } from "../state.ts";
import { VersionComparison } from "./VersionComparison.tsx";

const KIND_LABEL = { generate: "generated", regenerate: "prompt edit", reweight: "attention", inpaint: "inpaint" } as const;

export function VersionHistory({ app }: { app: AppState }) {
  const [selected, setSelected] = useState<string[]>([]); // selected_versions
  const [comparing, setComparing] = useState(false);

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id].slice(-4)));
  const index = new Map(app.versionRecords.map((v, i) => [v.id, i + 1]));

  return (
    <section className="panel history">
      <h2>Versions</h2>
      {!app.versionRecords.length && <p className="hint">Every image you create is kept here.</p>}
      <ol className="versions">
        {[...app.versionRecords].reverse().map((v) => (
          <li key={v.id} className={v.id === app.currentId ? "current" : ""}>
            <input type="checkbox" aria-label={`compare version ${index.get(v.id)}`} checked={selected.includes(v.id)} onChange={() => toggle(v.id)} />
            <button className="thumb" onClick={() => app.setCurrent(v.id)} title="Make this the current image">
              <img src={svgUrl(v.svg)} alt="" />
            </button>
            <div className="meta">
              <strong>#{index.get(v.id)}</strong> <span className="badge">{KIND_LABEL[v.kind]}</span>
              {v.parentId && <span className="from"> from #{index.get(v.parentId)}</span>}
              <p className="prompt-snippet">{v.inpaintingPrompt ? `inpaint: ${v.inpaintingPrompt}` : v.prompt}</p>
            </div>
          </li>
        ))}
      </ol>
      {app.versionRecords.length > 1 && (
        <div className="row">
          <button className="primary" disabled={selected.length < 2} onClick={() => setComparing(true)}>Compare {selected.length || ""}</button>
          {selected.length > 0 && <button className="link" onClick={() => setSelected([])}>clear</button>}
        </div>
      )}
      {app.versionRecords.length > 0 && (
        <button className="link danger" onClick={() => { if (confirm("Delete all versions and start over?")) { app.reset(); setSelected([]); } }}>
          Start over
        </button>
      )}
      {comparing && (
        <VersionComparison
          records={selected.map((id) => app.versionRecords.find((v) => v.id === id)!).filter(Boolean)}
          indexOf={(id) => index.get(id) ?? 0}
          onClose={() => setComparing(false)}
        />
      )}
    </section>
  );
}
