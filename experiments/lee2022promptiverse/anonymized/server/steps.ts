// Model steps of the design: one prompt per operation, built only from the preceding state.
import { callModel } from "./model";
import { RELATIONS, isRelation, type ConceptGraph, type ExtractResult, type Relation } from "../src/shared/types";
import { norm, slug } from "../src/shared/tool1";

// ---------- process 1: [model_1 extract]  r1 -> r2*, r3 ----------
const EXTRACT_SYSTEM = `You read a document and extract its key concepts and the relations between them, to seed a concept map.
Rules:
- Concepts are short noun phrases (1-4 words) that are stated in or directly grounded in the document. No sentences.
- List 8 to 25 concepts, most central first. No duplicates.
- Relations connect two listed concepts (use the exact concept strings) and use ONLY these relation labels: ${RELATIONS.join(", ")}.
- Direction matters: "source relation target" must read as a true statement about the document.
- Only include relations the document supports. Prefer specific labels over "related to".`;

const EXTRACT_SCHEMA = {
  type: "object",
  properties: {
    concepts: { type: "array", items: { type: "string" } },
    relations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          source: { type: "string" },
          relation: { type: "string", enum: [...RELATIONS] },
          target: { type: "string" },
        },
        required: ["source", "relation", "target"],
      },
    },
  },
  required: ["concepts", "relations"],
};

export async function extractConcepts(r1: string): Promise<ExtractResult> {
  const raw = await callModel<{ concepts: unknown; relations: unknown }>({
    system: EXTRACT_SYSTEM,
    prompt: `Document:\n"""\n${r1}\n"""\n\nExtract the concepts and relations.`,
    schema: EXTRACT_SCHEMA,
  });
  return validateExtract(raw);
}

/** Enforces r2/r3 constraints regardless of what the model returned. */
export function validateExtract(raw: { concepts: unknown; relations: unknown }): ExtractResult {
  const seen = new Set<string>();
  const concepts: string[] = [];
  for (const c of Array.isArray(raw.concepts) ? raw.concepts : []) {
    if (typeof c !== "string") continue;
    const t = c.trim().replace(/[.;:]+$/, "");
    if (!t || t.split(/\s+/).length > 6 || seen.has(norm(t))) continue;
    seen.add(norm(t));
    concepts.push(t);
  }
  if (concepts.length === 0) throw new Error("Model returned no concepts");
  const nodes: ConceptGraph["nodes"] = [];
  const ids = new Map<string, string>();
  for (const c of concepts) {
    let id = slug(c);
    while (nodes.some((n) => n.id === id)) id += "-x";
    ids.set(norm(c), id);
    nodes.push({ id, label: c });
  }
  const edges: ConceptGraph["edges"] = [];
  for (const r of Array.isArray(raw.relations) ? raw.relations : []) {
    const s = ids.get(norm(String(r?.source ?? "")));
    const t = ids.get(norm(String(r?.target ?? "")));
    if (!s || !t || s === t || !isRelation(r?.relation)) continue;
    if (edges.some((e) => e.source === s && e.target === t)) continue;
    edges.push({ id: `r-${s}-${t}`, source: s, target: t, relation: r.relation });
  }
  return { concepts, graph: { nodes, edges } };
}

// ---------- process 3: [model_2 assign]  r1 + r3 + r10 -> r11* ----------
const ASSIGN_SYSTEM = `You label a link in a concept map. Given a source document, a source concept and a target concept,
choose the relation labels that make "SOURCE <label> TARGET" a true and informative statement according to the document.
Use ONLY these labels: ${RELATIONS.join(", ")}.
Return 1 to 3 labels, best first. Use "related to" only if nothing more specific fits.`;

const ASSIGN_SCHEMA = {
  type: "object",
  properties: {
    labels: { type: "array", items: { type: "string", enum: [...RELATIONS] } },
    rationale: { type: "string" },
  },
  required: ["labels"],
};

export async function assignRelations(input: {
  r1: string;
  source: string;
  target: string;
  referenceRelation?: string;
}): Promise<{ labels: Relation[]; rationale: string }> {
  const hint = input.referenceRelation
    ? `\nThe automatically extracted reference graph links them as: "${input.source} ${input.referenceRelation} ${input.target}".`
    : "";
  const raw = await callModel<{ labels: unknown; rationale?: unknown }>({
    system: ASSIGN_SYSTEM,
    prompt: `Document:\n"""\n${input.r1}\n"""\n\nSOURCE: ${input.source}\nTARGET: ${input.target}${hint}\n\nWhich labels fit? Give a one-sentence rationale.`,
    schema: ASSIGN_SCHEMA,
  });
  const labels = [...new Set((Array.isArray(raw.labels) ? raw.labels : []).filter(isRelation))].slice(0, 3);
  if (labels.length === 0) labels.push("related to");
  return { labels, rationale: typeof raw.rationale === "string" ? raw.rationale : "" };
}
