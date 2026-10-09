import { useState } from "react";
import * as yaml from "js-yaml";
import type { Dataset, PipelineGraph } from "../lib/types";
import { validatePipeline } from "../lib/pipeline";

type Format = "json" | "yaml";

/** Process 9 (r2 + r44 -> r45) and process 10 (r45 + r46 -> r2). */
export function PipelinePanel({ graph, dataset, onImport }: { graph: PipelineGraph; dataset: Dataset | null; onImport: (g: PipelineGraph) => void }) {
  const [exportFormat, setExportFormat] = useState<Format>("json"); // r44
  const [importFormat, setImportFormat] = useState<Format>("json"); // r46
  const [exported, setExported] = useState<string | null>(null); // r45 (export)
  const [importText, setImportText] = useState(""); // r45 (import)
  const [error, setError] = useState<string | null>(null);

  const serialize = (f: Format) => (f === "json" ? JSON.stringify(graph, null, 2) : yaml.dump(graph));

  const doExport = () => {
    const text = serialize(exportFormat);
    setExported(text);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = `pipeline.${exportFormat === "json" ? "json" : "yaml"}`;
    a.click();
  };

  const doImport = () => {
    try {
      const raw = importFormat === "json" ? JSON.parse(importText) : yaml.load(importText);
      onImport(validatePipeline(raw, dataset));
      setError(null);
      setImportText("");
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="stack">
      <div className="row">
        <FormatToggle value={exportFormat} onChange={setExportFormat} />
        <button onClick={doExport}>Export pipeline</button>
      </div>
      {exported && <pre className="code">{exported}</pre>}
      <div className="row">
        <FormatToggle value={importFormat} onChange={setImportFormat} />
        <label className="filebtn">
          Load file…
          <input
            type="file"
            accept=".json,.yaml,.yml"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setImportText(await f.text());
              setImportFormat(/\.ya?ml$/i.test(f.name) ? "yaml" : "json");
            }}
          />
        </label>
      </div>
      <textarea rows={4} placeholder={`Paste a ${importFormat.toUpperCase()} pipeline`} value={importText} onChange={(e) => setImportText(e.target.value)} />
      <button onClick={doImport} disabled={!importText.trim()}>
        Import pipeline
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function FormatToggle({ value, onChange }: { value: Format; onChange: (f: Format) => void }) {
  return (
    <span className="seg">
      {(["json", "yaml"] as Format[]).map((f) => (
        <button key={f} className={value === f ? "on" : ""} onClick={() => onChange(f)}>
          {f.toUpperCase()}
        </button>
      ))}
    </span>
  );
}
