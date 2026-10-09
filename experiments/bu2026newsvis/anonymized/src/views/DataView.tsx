// Process 5: r7 → [human specify] → r7 + r15 → [tool_2 match] → r16
// Process 6: r7 + r17 → [human specify] → r7 + r17 + r15 → [model_1 select] → r16
import Papa from "papaparse";
import { useEffect, useState } from "react";
import { post } from "../api";
import { Empty, Panel, Status, StepButton } from "../components/Step";
import { DataTable } from "../components/DataTable";
import { useProject, useStep } from "../store";
import { last, type Cell, type DataRequest, type Table } from "../../shared/types";

type CatalogItem = { name: string; source: string; description: string; columns: string[]; rowCount: number };

export function DataView() {
  const { project, update } = useProject();
  const { busy, error, run } = useStep();
  const outline = last(project.outlineVersions);
  const [mode, setMode] = useState<"catalog" | "upload">(project.uploadedTable ? "upload" : "catalog");
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [ranking, setRanking] = useState<{ name: string; score: number }[]>([]);
  const [reason, setReason] = useState("");
  useEffect(() => { fetch("/api/catalog").then((r) => r.json()).then(setCatalog); }, []);

  const defaultQuestion = outline?.sections.map((s) => s.dataNeed).filter(Boolean).join("; ") ?? "";
  const req: DataRequest = project.dataRequest ?? { question: defaultQuestion, keywords: [], columns: [], maxRows: 100 };
  const setReq = (patch: Partial<DataRequest>) => update({ dataRequest: { ...req, ...patch } });
  const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
  const table = last(project.tableVersions);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    const parsed = Papa.parse<Record<string, Cell>>(await file.text(), { header: true, dynamicTyping: true, skipEmptyLines: true });
    const r17: Table = { name: file.name, source: "uploaded", columns: parsed.meta.fields ?? [], rows: parsed.data };
    update({ uploadedTable: r17 });
  };

  return (
    <div className="view">
      <div className="cols">
        <Panel title="Data request" rep="r15">
          <div className="seg">
            <button className={mode === "catalog" ? "on" : ""} onClick={() => setMode("catalog")}>Search built-in catalog (process 5)</button>
            <button className={mode === "upload" ? "on" : ""} onClick={() => setMode("upload")}>Use my own table (process 6)</button>
          </div>
          <label className="field">What should the data show?<textarea rows={2} value={req.question} onChange={(e) => setReq({ question: e.target.value })} /></label>
          <label className="field">Keywords (comma-separated)<input value={req.keywords.join(", ")} onChange={(e) => setReq({ keywords: list(e.target.value) })} /></label>
          <label className="field">Columns to keep (optional, comma-separated)<input value={req.columns.join(", ")} onChange={(e) => setReq({ columns: list(e.target.value) })} /></label>
          <label className="field small">Max rows<input type="number" min={1} max={500} value={req.maxRows} onChange={(e) => setReq({ maxRows: Math.max(1, Math.min(500, Number(e.target.value) || 1)) })} /></label>
          {mode === "upload" && (
            <label className="field">Table (CSV) — r17
              <input type="file" accept=".csv,.tsv,.txt" onChange={(e) => upload(e.target.files?.[0])} />
              {project.uploadedTable && <small>{project.uploadedTable.name}: {project.uploadedTable.rows.length} rows × {project.uploadedTable.columns.length} columns</small>}
            </label>
          )}
          <div className="toolbar">
            {mode === "catalog" ? (
              <StepButton op="tool_2 match" label="Find dataset" busy={busy} onClick={() => run("tool_2 match", async () => {
                const out = await post<{ table: Table; ranking: { name: string; score: number }[] }>("/api/p5/match", { outline, dataRequest: req });
                setRanking(out.ranking);
                update({ dataRequest: req, tableVersions: [out.table] });
              })} />
            ) : (
              <StepButton op="model_1 select" label="Select relevant data" busy={busy} disabled={!project.uploadedTable} onClick={() => run("model_1 select", async () => {
                const out = await post<{ table: Table; reason: string }>("/api/p6/select", { outline, table: project.uploadedTable, dataRequest: req });
                setReason(out.reason);
                update({ dataRequest: req, tableVersions: [out.table] });
              })} />
            )}
          </div>
          <Status busy={busy} error={error} />
        </Panel>
        <Panel title={mode === "catalog" ? "Catalog" : "Uploaded table"} rep={mode === "catalog" ? undefined : "r17"}>
          {mode === "catalog" ? (
            <ul className="catalog">
              {catalog.map((c) => {
                const r = ranking.find((x) => x.name === c.name);
                return <li key={c.name} className={ranking[0]?.name === c.name ? "best" : ""}><b>{c.name}</b> {r ? <span className="chip">score {r.score}</span> : null}<br /><small>{c.description} · {c.columns.join(", ")} · {c.source}</small></li>;
              })}
            </ul>
          ) : project.uploadedTable ? <DataTable table={project.uploadedTable} maxRows={50} /> : <Empty>Upload a CSV file.</Empty>}
        </Panel>
      </div>
      <Panel title="Working dataset" rep={table ? `r16_${project.tableVersions.length}` : "r16"}>
        {reason && <p className="muted">Model: {reason}</p>}
        {table ? <><p><b>{table.name}</b> <small className="muted">({table.source})</small></p><DataTable table={table} /></> : <Empty>No dataset yet.</Empty>}
      </Panel>
    </div>
  );
}
