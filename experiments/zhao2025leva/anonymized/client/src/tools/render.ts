// tool_1 / tool_3 rendering helpers built on Vega.
import * as vega from "vega";
import { compile } from "vega-lite";
import type { Row } from "../../../shared/types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type VL = Record<string, any>;

/** Renders a Vega-Lite spec off-screen and returns a PNG data URL (used for r25 snapshots). */
export async function renderToPng(vl: VL, rows: Row[], width = 420): Promise<string> {
  const spec = { ...vl, width, height: 220, autosize: { type: "fit", contains: "padding" } } as VL;
  if (spec.data?.name === "table") spec.data = { values: rows.map((r) => ({ ...r, __sel: true })) };
  else if (!spec.data) spec.data = { values: rows };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const view = new vega.View(vega.parse(compile(spec as any).spec), { renderer: "none" });
  await view.runAsync();
  const url = await view.toImageURL("png", 2);
  view.finalize();
  return url;
}
