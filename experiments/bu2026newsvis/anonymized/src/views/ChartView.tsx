// Process 7: r16 + r9 → [model_1 generate]~ → r18 → [tool_3 evaluate] → r18 + r19 → [tool_3 execute] → r20
// Process 8: r16 + r18 → [human modify] → r16_2 + r21 + r18 → [tool_3 execute] → r20_2
import { useEffect, useState } from "react";
import { post, svgUrl } from "../api";
import { Code } from "../components/Code";
import { DataTable } from "../components/DataTable";
import { Empty, Panel, Status, StepButton } from "../components/Step";
import { useProject, useStep } from "../store";
import { last, type ChartConfig, type SpecVerdict, type Table } from "../../shared/types";

export function ChartView() {
  const { project, update } = useProject();
  const { busy, error, run } = useStep();
  const table = last(project.tableVersions);
  const [tableDraft, setTableDraft] = useState<Table | undefined>(table);
  const [config, setConfig] = useState<ChartConfig>(project.chartConfig);
  useEffect(() => setTableDraft(table), [table]);
  useEffect(() => setConfig(project.chartConfig), [project.chartConfig]);

  if (!table) return <div className="view"><Empty>Choose a dataset in “Data” first (process 5 or 6).</Empty></div>;

  const generate = async () => {
    const r18 = await post<string>("/api/p7/spec", { table: project.tableVersions[0], script: project.script });
    update({ chartSpec: r18, specVerdict: null, chartSvgVersions: [], chartConfig: {}, tableVersions: [project.tableVersions[0]] });
    return r18;
  };
  const evaluate = async (r18 = project.chartSpec) => {
    const r19 = await post<SpecVerdict>("/api/p7/evaluate", { spec: r18 });
    update({ specVerdict: r19 });
    return r19;
  };
  const execute = async (r18 = project.chartSpec) => {
    const r20 = await post<string>("/api/p7/execute", { spec: r18, table: project.tableVersions[0], config: {} });
    update({ chartSvgVersions: [r20] });
  };
  const runAll = () => run("process 7", async () => {
    const r18 = await generate();
    const r19 = await evaluate(r18);
    if (r19.verdict === "invalid") throw new Error(`generated spec is invalid: ${r19.messages.join("; ")} — regenerate`);
    await execute(r18);
  });

  // Process 8: execute with the modified table (r16_2) and chart settings (r21); r18 itself is unchanged.
  const rerender = () => run("tool_3 execute", async () => {
    const r20 = await post<string>("/api/p7/execute", { spec: project.chartSpec, table: tableDraft, config });
    const tableChanged = JSON.stringify(tableDraft) !== JSON.stringify(table);
    update((p) => ({
      tableVersions: tableChanged && tableDraft ? [...p.tableVersions, tableDraft] : p.tableVersions,
      chartConfig: config,
      chartSvgVersions: [...p.chartSvgVersions, r20],
    }));
  });

  const verdict = project.specVerdict;
  const svgs = project.chartSvgVersions;
  const columns = table.columns;
  const setC = (patch: Partial<ChartConfig>) => setConfig({ ...config, ...patch });

  return (
    <div className="view">
      <div className="toolbar">
        <button className="primary" disabled={!!busy} onClick={runAll}>▶ Generate chart (process 7)</button>
        <StepButton op="model_1 generate" generative label={project.chartSpec ? "Regenerate spec" : "Spec"} busy={busy} onClick={() => run("model_1 generate", async () => { await generate(); })} />
        <StepButton op="tool_3 evaluate" label="Validate" busy={busy} disabled={!project.chartSpec} onClick={() => run("tool_3 evaluate", async () => { await evaluate(); })} />
        <StepButton op="tool_3 execute" label="Render" busy={busy} disabled={verdict?.verdict !== "valid"} onClick={() => run("tool_3 execute", () => execute())} />
      </div>
      <Status busy={busy} error={error} />
      <div className="cols">
        <Panel title="Chart spec (Vega-Lite)" rep="r18" actions={verdict && <span className={`chip verdict-${verdict.verdict}`} title="r19">{verdict.verdict}</span>}>
          {verdict?.messages.length ? <ul className="error">{verdict.messages.map((m, i) => <li key={i}>{m}</li>)}</ul> : null}
          {project.chartSpec ? <Code source={project.chartSpec} /> : <Empty>No spec yet. The model writes it from the dataset (r16) and narration script (r9).</Empty>}
        </Panel>
        <Panel title="Chart" rep={svgs.length ? `r20_${svgs.length}` : "r20"}>
          {svgs.length ? (
            <div className="chart-compare">
              {svgs.length > 1 && <figure><img src={svgUrl(svgs[0])} alt="r20_1" /><figcaption>r20_1 (original)</figcaption></figure>}
              <figure><img src={svgUrl(svgs[svgs.length - 1])} alt="chart" /><figcaption>r20_{svgs.length} (current)</figcaption></figure>
            </div>
          ) : <Empty>Not rendered yet.</Empty>}
        </Panel>
      </div>
      {svgs.length > 0 && tableDraft && (
        <div className="cols">
          <Panel title="Edit data" rep="r16 → r16_2">
            <DataTable table={tableDraft} onChange={setTableDraft} />
          </Panel>
          <Panel title="Chart settings" rep="r21" actions={<button className="primary" disabled={!!busy} onClick={rerender}>Re-render [tool_3 execute]</button>}>
            <div className="form-grid">
              <label>Mark<select value={config.mark ?? ""} onChange={(e) => setC({ mark: (e.target.value || undefined) as ChartConfig["mark"] })}><option value="">(from spec)</option>{["bar", "line", "area", "point", "arc"].map((m) => <option key={m}>{m}</option>)}</select></label>
              <label>X / category<select value={config.x ?? ""} onChange={(e) => setC({ x: e.target.value || undefined })}><option value="">(from spec)</option>{columns.map((c) => <option key={c}>{c}</option>)}</select></label>
              <label>Y / value<select value={config.y ?? ""} onChange={(e) => setC({ y: e.target.value || undefined })}><option value="">(from spec)</option>{columns.map((c) => <option key={c}>{c}</option>)}</select></label>
              <label>Color<input type="color" value={config.color ?? "#4c78a8"} onChange={(e) => setC({ color: e.target.value })} /></label>
              <label>Title<input value={config.title ?? ""} placeholder="(from spec)" onChange={(e) => setC({ title: e.target.value || undefined })} /></label>
              <label>Sort<select value={config.sort ?? "none"} onChange={(e) => setC({ sort: e.target.value as ChartConfig["sort"] })}>{["none", "ascending", "descending"].map((s) => <option key={s}>{s}</option>)}</select></label>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
