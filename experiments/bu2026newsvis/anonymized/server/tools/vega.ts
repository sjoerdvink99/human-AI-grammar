// tool_3: evaluate (validate), execute (render) and translate (scene graph) a Vega-Lite spec.
import * as vega from "vega";
import * as vl from "vega-lite";
import type { Bounds, ChartConfig, SceneGraph, SceneNode, SpecVerdict, Table } from "../../shared/types.js";

type AnySpec = Record<string, any>;

function parseSpec(spec: string): AnySpec {
  const obj = JSON.parse(spec);
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("spec must be a JSON object");
  return obj;
}

function fieldType(table: Table | undefined, field: string, mark?: string): string {
  const vals = table?.rows.map((r) => r[field]).filter((v) => v !== null && v !== undefined) ?? [];
  const numeric = vals.length > 0 && vals.every((v) => typeof v === "number" || (typeof v === "string" && v.trim() !== "" && !isNaN(Number(v))));
  if (!numeric) return "nominal";
  if (/year|date|month|time/i.test(field)) return mark === "bar" ? "ordinal" : "quantitative";
  return "quantitative";
}

function coerceRows(table: Table): Record<string, unknown>[] {
  return table.rows.map((r) =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "string" && v.trim() !== "" && !isNaN(Number(v)) ? Number(v) : v])),
  );
}

/** Apply r16 (data) and r21 (overrides) to r18 without changing r18 itself. */
export function prepareSpec(spec: string, table?: Table, config: ChartConfig = {}): AnySpec {
  const s = parseSpec(spec);
  if (table) s.data = { values: coerceRows(table) };
  if (s.width === undefined) s.width = 640;
  if (s.height === undefined) s.height = 360;
  const markType = config.mark ?? (typeof s.mark === "string" ? s.mark : s.mark?.type);
  if (config.mark) s.mark = typeof s.mark === "object" && s.mark ? { ...s.mark, type: config.mark } : config.mark;
  s.encoding = s.encoding ?? {};
  if (config.mark === "arc") {
    const theta = config.y ?? s.encoding.y?.field ?? s.encoding.theta?.field;
    const color = config.x ?? s.encoding.x?.field ?? s.encoding.color?.field;
    s.encoding = { theta: { field: theta, type: "quantitative" }, color: { field: color, type: "nominal" } };
  } else {
    if (config.x) s.encoding.x = { ...(s.encoding.x ?? {}), field: config.x, type: fieldType(table, config.x, markType) };
    if (config.y) s.encoding.y = { ...(s.encoding.y ?? {}), field: config.y, type: fieldType(table, config.y, markType) };
    if (config.sort && config.sort !== "none" && s.encoding.x) {
      s.encoding.x.sort = config.sort === "ascending" ? "y" : "-y";
    }
  }
  if (config.color) {
    const m = typeof s.mark === "string" ? { type: s.mark } : { ...(s.mark ?? {}) };
    s.mark = { ...m, color: config.color };
  }
  if (config.title) s.title = config.title;
  return s;
}

/** r18 → r19 */
export function tool3Evaluate(spec: string, table?: Table): SpecVerdict {
  const messages: string[] = [];
  try {
    const s = prepareSpec(spec, table);
    const values = s.data?.values;
    if (!Array.isArray(values) || values.length === 0) messages.push("spec has no inline data values");
    if (!s.mark && !s.layer) messages.push("spec has no mark");
    const fields = new Set(Array.isArray(values) && values[0] ? Object.keys(values[0]) : []);
    const encs = [s.encoding ?? {}, ...((s.layer ?? []) as AnySpec[]).map((l) => l.encoding ?? {})];
    for (const enc of encs)
      for (const [ch, def] of Object.entries(enc as AnySpec))
        if (def && typeof def === "object" && (def as AnySpec).field && fields.size && !fields.has((def as AnySpec).field))
          messages.push(`encoding.${ch} uses unknown field "${(def as AnySpec).field}"`);
    const compiled = vl.compile(s as any);
    vega.parse(compiled.spec);
  } catch (e) {
    messages.push((e as Error).message);
  }
  return { verdict: messages.length ? "invalid" : "valid", messages };
}

async function makeView(s: AnySpec): Promise<vega.View> {
  const view = new vega.View(vega.parse(vl.compile(s as any).spec), { renderer: "none" });
  await view.runAsync();
  return view;
}

/** r18 (+ r16_2 + r21) → r20 */
export async function tool3Execute(spec: string, table?: Table, config?: ChartConfig): Promise<string> {
  const view = await makeView(prepareSpec(spec, table, config));
  const svg = await view.toSVG();
  view.finalize();
  return svg;
}

/** r18 → r24: a node-link scene graph of rendered marks in absolute SVG coordinates. */
export async function tool3Translate(spec: string, table?: Table, config?: ChartConfig): Promise<SceneGraph> {
  const view = await makeView(prepareSpec(spec, table, config));
  const svg = await view.toSVG();
  const m = svg.match(/<g[^>]*transform="translate\(([-\d.]+),([-\d.]+)\)"/);
  const [ox, oy] = m ? [Number(m[1]), Number(m[2])] : view.origin();
  const wm = svg.match(/width="([\d.]+)" height="([\d.]+)"/);
  const nodes: SceneNode[] = [];
  let n = 0;
  const walk = (mark: any, parent: string | null, dx: number, dy: number) => {
    if (!mark?.marktype) return;
    const markId = `m${n++}`;
    nodes.push({ id: markId, parent, mark: mark.marktype, role: mark.role ?? "", datum: null, bounds: shift(mark.bounds, dx, dy) });
    for (const item of mark.items ?? []) {
      let itemId = markId;
      if (mark.marktype !== "group") {
        itemId = `i${n++}`;
        const datum = item.datum && typeof item.datum === "object" ? plain(item.datum) : null;
        // Line/area items share the bounds of the whole path; use the item's own vertex instead.
        const vertex = (mark.marktype === "line" || mark.marktype === "area") && isFinite(item.x) && isFinite(item.y);
        const b = vertex
          ? { x1: item.x - 4, y1: Math.min(item.y, item.y2 ?? item.y) - 4, x2: item.x + 4, y2: Math.max(item.y, item.y2 ?? item.y) + 4 }
          : item.bounds;
        nodes.push({ id: itemId, parent: markId, mark: mark.marktype, role: mark.role ?? "", datum, bounds: shift(b, dx, dy) });
      }
      for (const child of item.items ?? []) walk(child, itemId, dx + (mark.marktype === "group" ? item.x ?? 0 : 0), dy + (mark.marktype === "group" ? item.y ?? 0 : 0));
    }
  };
  walk((view.scenegraph() as any).root, null, ox, oy);
  view.finalize();
  return { width: wm ? Number(wm[1]) : view.width(), height: wm ? Number(wm[2]) : view.height(), nodes };
}

function shift(b: any, dx: number, dy: number): Bounds {
  if (!b || !isFinite(b.x1)) return { x1: 0, y1: 0, x2: 0, y2: 0 };
  return { x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy };
}

function plain(d: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(d).filter(([k, v]) => !k.startsWith("Symbol") && (typeof v !== "object" || v === null)));
}
