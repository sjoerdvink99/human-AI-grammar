// Model operations of the design, each with typed input/output and validation of the generated result.
import { z } from "zod";
import { callModel } from "./model.js";
import * as P from "./prompts.js";
import {
  ANIMATION_TYPES, NARRATIVE_ROLES, OutlineSchema, SegmentSchema, StyleSpec,
  type AnimationType, type Chunk, type ChunkLabel, type DataRequest, type Document, type Outline,
  type RelevantChunk, type Segment, type SectionDraft, type Table,
} from "../shared/types.js";

/** P1 [model_1 decompose] r1 → r3 */
export async function decomposeDocuments(docs: Document[]): Promise<Chunk[]> {
  const out = await callModel("model_1", P.decomposePrompt(docs), z.object({ chunks: z.array(z.object({ docId: z.string(), text: z.string() })).min(1) }));
  const ids = new Set(docs.map((d) => d.id));
  return out.chunks
    .filter((c) => c.text.trim())
    .map((c, i) => ({ id: `c${i + 1}`, docId: ids.has(c.docId) ? c.docId : docs[0].id, text: c.text.trim() }));
}

/** P1 [model_1 assign] r3 + r4 → r5 (every chunk gets exactly one role from the fixed set) */
export async function assignLabels(chunks: Chunk[], relevant: RelevantChunk[]): Promise<ChunkLabel[]> {
  const out = await callModel("model_1", P.assignPrompt(chunks, relevant),
    z.object({ labels: z.array(z.object({ chunkId: z.string(), role: z.string() })) }));
  const got = new Map(out.labels.map((l) => [l.chunkId, l.role]));
  return chunks.map((c) => {
    const r = got.get(c.id);
    return { chunkId: c.id, role: (NARRATIVE_ROLES as readonly string[]).includes(r ?? "") ? (r as ChunkLabel["role"]) : "omit" };
  });
}

/** P1 [model_1 compose]~ r3 + r5 → r6 */
export async function composeSections(chunks: Chunk[], labels: ChunkLabel[]): Promise<SectionDraft[]> {
  const roles = NARRATIVE_ROLES.filter((r) => r !== "omit");
  const groups = roles
    .map((role) => ({ role, chunks: labels.filter((l) => l.role === role).map((l) => chunks.find((c) => c.id === l.chunkId)?.text ?? "").filter(Boolean) }))
    .filter((g) => g.chunks.length);
  if (!groups.length) throw new Error("All chunks are labelled omit — relabel some chunks first.");
  const out = await callModel("model_1", P.composeSectionsPrompt(groups),
    z.object({ sections: z.array(z.object({ role: z.enum(NARRATIVE_ROLES), text: z.string().min(1) })).min(1) }));
  const present = new Set(groups.map((g) => g.role));
  return out.sections.filter((s) => present.has(s.role as (typeof roles)[number]));
}

/** P1 [model_1 compose]~ r6 → r7 */
export async function composeOutline(drafts: SectionDraft[]): Promise<Outline> {
  const out = await callModel("model_1", P.composeOutlinePrompt(drafts),
    OutlineSchema.extend({ sections: z.array(OutlineSchema.shape.sections.element.omit({ id: true })).min(1) }));
  return { ...out, sections: out.sections.map((s, i) => ({ ...s, id: `s${i + 1}` })) };
}

/** P3 [model_1 generate]~ r7 + r8 → r9 */
export async function generateScript(outline: Outline, style: StyleSpec): Promise<string> {
  return (await callModel("model_1", P.scriptPrompt(outline, style), z.object({ script: z.string().min(20) }))).script;
}

/** P3 [model_1 expand]~ r9 + r7 + r8 → r10 (exactly one prompt per outline section) */
export async function expandImagePrompts(script: string, outline: Outline, style: StyleSpec): Promise<{ sectionId: string; prompt: string }[]> {
  const out = await callModel("model_1", P.expandPrompt(script, outline, style),
    z.object({ prompts: z.array(z.object({ sectionId: z.string(), prompt: z.string().min(5) })) }));
  return outline.sections.map((s, i) => {
    const p = out.prompts.find((x) => x.sectionId === s.id) ?? out.prompts[i];
    return { sectionId: s.id, prompt: p?.prompt ?? `${s.heading}, ${style.visualStyle} illustration, palette ${style.palette}` };
  });
}

/** Keep generated SVG self-contained and inert. */
export function sanitizeSvg(svg: string): string {
  const m = svg.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error("output is not an SVG");
  let s = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son\w+="[^"]*"/gi, "")
    .replace(/(href|xlink:href)="(?!#)[^"]*"/gi, "");
  if (!/viewBox=/.test(s.slice(0, 300))) s = s.replace(/<svg/i, '<svg viewBox="0 0 800 600"');
  if (!/xmlns=/.test(s.slice(0, 300))) s = s.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}

const SvgOut = z.object({ svg: z.string().refine((s) => /<svg[\s\S]*<\/svg>/i.test(s), "svg must contain <svg>…</svg>") });

/** P3/P4 [model_2 generate]~ r10 → r11, r13_2 → r14 */
export async function generateIllustration(prompt: string): Promise<string> {
  return sanitizeSvg((await callModel("model_2", P.illustrationPrompt(prompt), SvgOut)).svg);
}

/** P6 [model_1 select] r7 + r17 + r15 → r16 */
export async function selectFromTable(outline: Outline | undefined, table: Table, req: DataRequest): Promise<{ table: Table; reason: string }> {
  const out = await callModel("model_1", P.selectTablePrompt(outline, table, req),
    z.object({ columns: z.array(z.string()).min(1), rowIndices: z.array(z.number().int()), reason: z.string().default("") }));
  const columns = out.columns.filter((c) => table.columns.includes(c));
  if (!columns.length) throw new Error("model selected no existing columns");
  const idx = out.rowIndices.filter((i) => i >= 0 && i < table.rows.length).slice(0, req.maxRows);
  const rows = (idx.length ? idx.map((i) => table.rows[i]) : table.rows.slice(0, req.maxRows)).map((r) => Object.fromEntries(columns.map((c) => [c, r[c]])));
  return { table: { name: `${table.name} (selection)`, source: table.source, columns, rows }, reason: out.reason };
}

/** P7 [model_1 generate]~ r16 + r9 → r18 */
export async function generateChartSpec(table: Table, script: string): Promise<string> {
  const out = await callModel("model_1", P.chartSpecPrompt(table, script), z.object({ spec: z.record(z.string(), z.any()) }));
  const spec = { ...out.spec, data: { values: table.rows } };
  delete (spec as Record<string, unknown>).$schema;
  return JSON.stringify({ $schema: "https://vega.github.io/schema/vega-lite/v5.json", ...spec }, null, 2);
}

/** P9 [model_1 generate]~ r18 + r7 + r2 + r22 → r23 (animations restricted to the enabled set r22) */
export async function generateSegments(spec: string, outline: Outline, questions: string[], types: AnimationType[]): Promise<Segment[]> {
  const enabled = types.length ? types : [...ANIMATION_TYPES];
  const parsed = JSON.parse(spec);
  const rows: Record<string, unknown>[] = parsed?.data?.values ?? [];
  const fields: Record<string, unknown[]> = {};
  for (const k of Object.keys(rows[0] ?? {})) fields[k] = [...new Set(rows.map((r) => r[k]))].slice(0, 40);
  const slimSpec = JSON.stringify({ ...parsed, data: { name: "table" } });
  const out = await callModel("model_1", P.segmentsPrompt(slimSpec, outline, questions, enabled, fields),
    z.object({ segments: z.array(SegmentSchema.extend({ animation: z.string() })).min(1) }));
  return out.segments.map((s) => ({
    ...s,
    animation: (enabled as string[]).includes(s.animation) ? (s.animation as AnimationType) : enabled[0],
    target: fields[s.target.field] ? s.target : { field: Object.keys(fields)[0] ?? "", values: [] },
  }));
}

/** P11/P12 [model_3 extract] r11 → r29, r20 → r33 */
export async function extractForeground(svg: string, kind: "illustration" | "chart"): Promise<string> {
  if (kind === "illustration") {
    return sanitizeSvg((await callModel("model_3", P.extractPrompt(svg, kind), SvgOut)).svg);
  }
  const flags = await callModel("model_3", P.extractPrompt(svg.slice(0, 12000), kind),
    z.object({ removeBackgroundRect: z.boolean() }));
  let out = svg;
  if (flags.removeBackgroundRect) out = out.replace(/(<svg[^>]*>)\s*<rect[^>]*fill="(white|#fff|#ffffff)"[^>]*\/>/i, "$1");
  return out;
}
