// Process 11: r11* + r7 → [model_3 extract] → r29* → [tool_6 extract] → r30* → [tool_6 select] → r31* → [tool_7 compose] → r32*
// Process 12: r20 + r28 + r25* → [model_3 extract] → r33 → [tool_6 select] → r34* → [tool_7 compose] → r35*
// Process 13: r32* + r35* → [tool_7 compose] → r36
import { post, svgUrl } from "../api";
import { Empty, Panel, Status, StepButton } from "../components/Step";
import { VideoPlayer } from "../components/VideoPlayer";
import { useProject, useStep } from "../store";
import { tool6ExtractBoxes, tool6SelectChartRegions, tool6SelectPlacements } from "../tools/layout";
import { tool7ComposeChartFrames, tool7ComposeIllustrationFrames, tool7ComposeVideo } from "../tools/compose";
import { last, type Frame, type Project } from "../../shared/types";

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } }));
  return out;
}

export function ComposeView() {
  const { project, update } = useProject();
  const { busy, error, run } = useStep();
  const outline = last(project.outlineVersions);
  const chart = last(project.animatedVersions); // r28
  const chartSvg = last(project.chartSvgVersions); // r20

  const process11 = async (p: Project = project) => {
    if (!outline) throw new Error("no outline");
    const r29 = await pool(p.illustrations, 3, (ill) => post<string>("/api/p11/extract", { svg: ill.svg, kind: "illustration" }));
    update({ cutouts: r29 });
    const r30 = tool6ExtractBoxes(r29);
    update({ boxes: r30 });
    const r31 = tool6SelectPlacements(r30);
    update({ placements: r31 });
    const r32 = tool7ComposeIllustrationFrames(p.illustrations, r29, r31, outline);
    update({ illustrationFrames: r32 });
    return r32;
  };
  const process12 = async () => {
    if (!chart || !chartSvg) throw new Error("no animated chart");
    const r33 = await post<string>("/api/p11/extract", { svg: chartSvg, kind: "chart" });
    update({ chartForeground: r33 });
    const r34 = tool6SelectChartRegions(chart);
    update({ chartRegions: r34 });
    const r35 = tool7ComposeChartFrames(r33, r34, chart);
    update({ chartFrames: r35 });
    return r35;
  };
  const process13 = (r32: Frame[] = project.illustrationFrames, r35: Frame[] = project.chartFrames) => {
    if (!outline) throw new Error("no outline");
    update({ video: tool7ComposeVideo(r32, r35, outline) });
  };

  const canIll = !!outline && project.illustrations.length > 0;
  const canChart = !!chart && !!chartSvg;

  const runAll = () => run("compose all", async () => {
    const [r32, r35] = await Promise.all([canIll ? process11() : Promise.resolve([]), canChart ? process12() : Promise.resolve([])]);
    process13(r32, r35);
  });

  return (
    <div className="view">
      <div className="toolbar">
        <button className="primary" disabled={!!busy || (!canIll && !canChart)} onClick={runAll}>▶ Compose video (processes 11 + 12 + 13)</button>
        <StepButton op="model_3 extract" label="Illustration frames (P11)" busy={busy} disabled={!canIll} onClick={() => run("model_3 extract", async () => { await process11(); })} />
        <StepButton op="model_3 extract" label="Chart frames (P12)" busy={busy} disabled={!canChart} onClick={() => run("model_3 extract", async () => { await process12(); })} />
        <StepButton op="tool_7 compose" label="Assemble (P13)" busy={busy} disabled={!project.illustrationFrames.length && !project.chartFrames.length} onClick={() => run("tool_7 compose", async () => process13())} />
      </div>
      {!canIll && <p className="muted">Illustrations (process 3) are needed for illustration frames.</p>}
      {!canChart && <p className="muted">An animated chart (process 9) is needed for chart frames.</p>}
      <Status busy={busy} error={error} />

      <Panel title="Final video" rep="r36">
        {project.video ? <VideoPlayer key={project.video.frames.map((f) => f.id).join()} video={project.video} /> : <Empty>Not composed yet.</Empty>}
      </Panel>

      <div className="cols">
        <Panel title="Cut-outs and placements" rep="r29* r30* r31*">
          {project.cutouts.length === 0 ? <Empty>None yet.</Empty> : (
            <div className="gallery small">
              {project.cutouts.map((c, i) => (
                <figure key={i} className="card checker">
                  <div className="thumb"><img src={svgUrl(c)} alt="cut-out" /></div>
                  <figcaption><small>box {fmt(project.boxes[i])} · at ({Math.round(project.placements[i]?.x ?? 0)}, {Math.round(project.placements[i]?.y ?? 0)}) ×{project.placements[i]?.scale.toFixed(2)}</small></figcaption>
                </figure>
              ))}
            </div>
          )}
        </Panel>
        <Panel title="Chart foreground" rep="r33 + r34*">
          {project.chartForeground ? <div className="checker"><img src={svgUrl(project.chartForeground)} alt="chart foreground" style={{ maxWidth: "100%" }} /></div> : <Empty>None yet.</Empty>}
          {project.chartRegions.length > 0 && <small className="muted">{project.chartRegions.length} regions: {project.chartRegions.map((r) => `[${Math.round(r.viewBox.x)},${Math.round(r.viewBox.y)} ${Math.round(r.viewBox.width)}×${Math.round(r.viewBox.height)}]`).join(" ")}</small>}
        </Panel>
      </div>
      <Panel title="Frames" rep="r32* + r35*">
        {project.illustrationFrames.length + project.chartFrames.length === 0 ? <Empty>None yet.</Empty> : (
          <div className="gallery frames">
            {[...project.illustrationFrames, ...project.chartFrames].map((f) => (
              <figure key={f.id} className="card"><div className="thumb wide"><img src={svgUrl(f.svg)} alt={f.caption} /></div><figcaption><small>{f.kind} · {f.duration.toFixed(1)} s</small></figcaption></figure>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

const fmt = (b?: { x: number; y: number; width: number; height: number }) => (b ? `${Math.round(b.width)}×${Math.round(b.height)}` : "—");
