// End-to-end walk through processes 1, 2, 4, 5, 8/10 against the running server (real model calls).
import fs from "node:fs";
import Papa from "papaparse";
import { JSDOM } from "jsdom";
import createDOMPurify from "dompurify";
import { extractChartContext, extractSummary, makeDataset, normalizeSpec, validateSpec } from "../shared/tools";
import { sanitizeWidget } from "../shared/widgetTools";
import { checkTransform, executeTransforms } from "../shared/transforms";

const BASE = process.env.BASE ?? "http://localhost:8787";
const post = async (name: string, body: unknown) => {
  const r = await fetch(`${BASE}/api/model/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
};
const purify = createDOMPurify(new JSDOM("").window as any);
const csv = fs.readFileSync("web/public/samples/coffee_sales.csv", "utf8");
const ds = makeDataset("coffee_sales", Papa.parse<Record<string, unknown>>(csv, { header: true, skipEmptyLines: true }).data);
const sampleRows = ds.rows.slice(0, 5);

const s1 = extractSummary(ds);
const s2 = await post("expand-summary", { summary: s1, sampleRows });
console.log("P1 expanded:", s2.expanded, s2.description, s2.suggestedPrompts);

const gen = await post("generate-chart", { summary: s2, sampleRows, chartPrompt: "total revenue per month, one line per store" });
const spec1 = normalizeSpec(gen.spec);
console.log("P2 validation:", validateSpec(spec1, s2));

const ctx1 = extractChartContext(spec1, s2);
const mod = await post("modify-chart", { summary: s2, sampleRows, spec: spec1, context: ctx1, editPrompt: "only show one product at a time, chosen from a dropdown" });
const spec2 = normalizeSpec(mod.spec);
const v2 = validateSpec(spec2, s2);
console.log("P4 validation_2:", v2.valid, v2.errors);
const w = await post("generate-widget", { mode: "edit", summary: s2, sampleRows, spec: spec2, context: extractChartContext(spec2, s2), prompt: "only show one product at a time, chosen from a dropdown", validation: v2 });
const clean = sanitizeWidget(w, purify);
console.log("P4 widget html:", clean.html.slice(0, 300));
console.log("P4 callback:", clean.callback);
const fn = new Function("values", "spec", "ctx", clean.callback);
const dom = new JSDOM(`<form>${clean.html}</form>`);
const sel = dom.window.document.querySelector("select[name]") as any;
const values: Record<string, unknown> = {};
if (sel) values[sel.name] = "Latte";
const out = fn(values, structuredClone(spec2), { columns: ctx1.columns });
console.log("P8/P10 callback output:", JSON.stringify(out).slice(0, 400));
if (out.transforms) {
  const bad = out.transforms.map((t: any) => checkTransform(t, ds.columns)).filter(Boolean);
  console.log("transform problems:", bad, "rows after:", executeTransforms(ds.rows, out.transforms).length);
}

const req = await post("generate-widget", { mode: "requested", summary: s2, sampleRows, spec: spec1, context: ctx1, prompt: "a slider for the minimum monthly revenue to include" });
const clean2 = sanitizeWidget(req, purify);
console.log("P5 widget:", clean2.title, clean2.html.slice(0, 200));
console.log("P5 callback:", clean2.callback);
