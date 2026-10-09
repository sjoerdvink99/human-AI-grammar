// Process 1, [model extract]~ : (r1 + r2 + r3 + r4 + r5) → (r6 attribute records + r7 attribute schema).
// Implemented as two prompts of the same operation: schema discovery, then batched per-image extraction.
import path from "node:path";
import type {
  AttrType,
  AttrValue,
  AttributeDef,
  AttributeRecord,
  AttributeSpec,
  ExtractionConfig,
  ImageItem,
  ReferenceImage,
} from "../shared/types.ts";
import { callModel } from "./llm.ts";
import { IMAGE_DIR } from "./store.ts";

const NAME_RE = /^[a-z][a-z0-9_]{0,39}$/;
const FORBIDDEN = new Set(["label", "class", "category", "classification", "target"]);

function toSnake(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "a_$1")
    .slice(0, 40);
}

export function buildSchemaPrompt(
  spec: AttributeSpec,
  cfg: ExtractionConfig,
  vocabulary: string[],
  references: ReferenceImage[],
  sampleCount: number,
): string {
  const refs = references.length
    ? references.map((r, i) => `  reference ${i + 1}: ${r.file}${r.label ? ` (example of "${r.label}")` : ""}`).join("\n")
    : "  (none)";
  return `You are helping build an interpretable, rule-based image labeller.
Images will later be labelled with one of these labels: ${vocabulary.map((l) => JSON.stringify(l)).join(", ") || "(not given)"}.
Rules will be written over visual ATTRIBUTES you define now, e.g. IF shape = "circle" AND count > 2 THEN "label".

User goal: ${spec.goal || "(none given)"}
Attributes the user requires (keep them exactly, you may add a description and, for categorical ones without values, a value list):
${JSON.stringify(spec.attributes, null, 1)}
${cfg.allowNewAttributes ? `Propose additional attributes up to ${cfg.maxAttributes} attributes in total. Prefer attributes that are visible, unambiguous, and help distinguish the labels.` : "Do NOT propose any additional attributes."}
Never define an attribute that is simply the label itself.
Extra instructions from the user: ${cfg.notes || "(none)"}

Reference images:
${refs}
The last ${sampleCount} image(s) in the list below are a sample of the dataset to be labelled.

Return JSON: {"attributes":[{"name":"snake_case_name","type":"categorical"|"boolean"|"number","values":["only for categorical, 2-8 short lowercase values"],"description":"how to judge it from the image"}]}`;
}

/** Validates and repairs the model's schema; enforces r4 (user attributes) and r5 (max count). */
export function validateSchema(raw: unknown, spec: AttributeSpec, cfg: ExtractionConfig, vocabulary: string[]): AttributeDef[] {
  const out: AttributeDef[] = [];
  const seen = new Set<string>();
  const vocab = new Set(vocabulary.map((v) => v.toLowerCase()));
  const modelAttrs = (raw as { attributes?: unknown[] })?.attributes ?? [];
  const modelByName = new Map<string, Record<string, unknown>>();
  for (const a of modelAttrs) {
    if (a && typeof a === "object" && typeof (a as { name?: unknown }).name === "string")
      modelByName.set(toSnake((a as { name: string }).name), a as Record<string, unknown>);
  }
  const normValues = (v: unknown): string[] | undefined =>
    Array.isArray(v)
      ? [...new Set(v.filter((x) => typeof x === "string").map((x) => (x as string).trim().toLowerCase()).filter(Boolean))].slice(0, 12)
      : undefined;

  // User-specified attributes come first and keep their declared type/values.
  for (const ua of spec.attributes) {
    const name = toSnake(ua.name);
    if (!NAME_RE.test(name) || seen.has(name)) continue;
    const m = modelByName.get(name);
    let values = ua.type === "categorical" ? (ua.values?.length ? ua.values.map((v) => v.trim().toLowerCase()) : normValues(m?.values)) : undefined;
    if (ua.type === "categorical" && (!values || values.length < 2)) values = ["yes", "no"];
    out.push({
      name,
      type: ua.type,
      values,
      description: ua.description || (typeof m?.description === "string" ? m.description : ""),
      origin: "user",
    });
    seen.add(name);
  }
  if (cfg.allowNewAttributes) {
    for (const [name, m] of modelByName) {
      if (out.length >= Math.max(cfg.maxAttributes, spec.attributes.length)) break;
      if (!NAME_RE.test(name) || seen.has(name) || FORBIDDEN.has(name)) continue;
      const type = (["categorical", "boolean", "number"] as AttrType[]).includes(m.type as AttrType) ? (m.type as AttrType) : null;
      if (!type) continue;
      const values = type === "categorical" ? normValues(m.values) : undefined;
      if (type === "categorical" && (!values || values.length < 2)) continue;
      // Reject attributes that merely restate the label set.
      if (values && values.length && values.every((v) => vocab.has(v))) continue;
      out.push({ name, type, values, description: typeof m.description === "string" ? m.description : "", origin: "model" });
      seen.add(name);
    }
  }
  if (out.length === 0) throw new Error("model returned no usable attributes");
  return out;
}

export function buildRecordsPrompt(schema: AttributeDef[], batch: ImageItem[], notes: string): string {
  return `Describe each image using EXACTLY these attributes:
${schema
  .map(
    (a) =>
      `- ${a.name} (${a.type}${a.type === "categorical" ? `: one of ${a.values!.map((v) => JSON.stringify(v)).join(", ")}` : a.type === "number" ? ": a number" : ": true or false"}) — ${a.description}`,
  )
  .join("\n")}
Use null only if an attribute truly cannot be judged.
${notes ? `Extra instructions: ${notes}\n` : ""}
Images (refer to them by file name):
${batch.map((b) => `- ${b.file}`).join("\n")}

Return JSON: {"records":[{"file":"<file name>","values":{"<attribute>":<value>}}]} with one record per image, in the same order.`;
}

export function coerce(def: AttributeDef, v: unknown): { value: AttrValue; issue?: string } {
  if (v === null || v === undefined) return { value: null };
  if (def.type === "boolean") {
    if (typeof v === "boolean") return { value: v };
    if (v === "true" || v === "yes") return { value: true };
    if (v === "false" || v === "no") return { value: false };
    return { value: null, issue: `${def.name}: "${String(v)}" is not true/false` };
  }
  if (def.type === "number") {
    const n = typeof v === "number" ? v : Number(v);
    return Number.isFinite(n) ? { value: n } : { value: null, issue: `${def.name}: "${String(v)}" is not a number` };
  }
  const s = String(v).trim().toLowerCase();
  if (def.values!.includes(s)) return { value: s };
  return { value: null, issue: `${def.name}: "${s}" not in (${def.values!.join(", ")})` };
}

export function validateRecords(raw: unknown, schema: AttributeDef[], batch: ImageItem[]): AttributeRecord[] {
  const list = ((raw as { records?: unknown[] })?.records ?? []) as { file?: string; values?: Record<string, unknown> }[];
  const byFile = new Map(list.filter((r) => r && typeof r.file === "string").map((r) => [path.basename(r.file!), r]));
  return batch.map((img, i) => {
    const r = byFile.get(img.file) ?? (list.length === batch.length ? list[i] : undefined);
    const issues: string[] = [];
    const values: Record<string, AttrValue> = {};
    if (!r) issues.push("model returned no record for this image");
    for (const def of schema) {
      const c = coerce(def, r?.values?.[def.name]);
      values[def.name] = c.value;
      if (c.issue) issues.push(c.issue);
    }
    return { imageId: img.id, values, issues: issues.length ? issues : undefined };
  });
}

export interface ExtractInput {
  images: ImageItem[];
  references: ReferenceImage[];
  vocabulary: string[];
  spec: AttributeSpec;
  cfg: ExtractionConfig;
}

export async function extract(
  input: ExtractInput,
  onSchema: (schema: AttributeDef[]) => void,
  onRecords: (records: AttributeRecord[]) => void,
): Promise<void> {
  const { images, references, vocabulary, spec, cfg } = input;
  const sample = images.filter((_, i) => i % Math.max(1, Math.floor(images.length / 6)) === 0).slice(0, 6);
  const rawSchema = await callModel({
    prompt: buildSchemaPrompt(spec, cfg, vocabulary, references, sample.length),
    images: [...references, ...sample].map((r) => path.join(IMAGE_DIR, r.file)),
    readDir: IMAGE_DIR,
  });
  const schema = validateSchema(rawSchema, spec, cfg, vocabulary);
  onSchema(schema);

  const size = Math.min(12, Math.max(1, cfg.batchSize));
  const batches: ImageItem[][] = [];
  for (let i = 0; i < images.length; i += size) batches.push(images.slice(i, i + size));
  const CONCURRENCY = 3;
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const batch = batches[next++];
      let recs: AttributeRecord[];
      try {
        const raw = await callModel({
          prompt: buildRecordsPrompt(schema, batch, cfg.notes),
          images: batch.map((b) => path.join(IMAGE_DIR, b.file)),
          readDir: IMAGE_DIR,
        });
        recs = validateRecords(raw, schema, batch);
      } catch (e) {
        recs = batch.map((b) => ({
          imageId: b.id,
          values: Object.fromEntries(schema.map((a) => [a.name, null])),
          issues: [`extraction failed: ${(e as Error).message.slice(0, 200)}`],
        }));
      }
      onRecords(recs);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}
