// Process 1 model steps. One prompt per operation, built only from the preceding state.
import { z } from "zod";
import { callModel } from "./llm.ts";
import { VOCABULARY } from "./catalog.ts";
import { TOPICS, type AttributeLabel, type Concept, type TopicLabel } from "../shared/types.ts";

/** r2: artifact multimodal — text and/or an image, kept together. */
export interface Material {
  text: string;
  imagePath?: string;
  imageName?: string;
}

function describeMaterial(m: Material) {
  const parts: string[] = [];
  parts.push(m.text.trim() ? `Attached text:\n"""\n${m.text.trim()}\n"""` : "Attached text: (none)");
  parts.push(
    m.imagePath
      ? `Attached image: read the file at ${m.imagePath} with the Read tool and use what it shows (text, chart, photo).`
      : "Attached image: (none)",
  );
  return parts.join("\n\n");
}

// ---- model_1 extract: r1 + r2 -> r3* -----------------------------------------
const ConceptSchema = z.object({
  term: z.string().min(1).max(80),
  kind: z.enum(["place", "time", "measure", "subject"]),
  evidence: z.string().max(300),
});
const ConceptsSchema = z.object({ concepts: z.array(ConceptSchema).min(1).max(12) });

export async function extractConcepts(question: string, material: Material): Promise<Concept[]> {
  const out = await callModel({
    role: "model_1 extract",
    system:
      "You are an information extraction component in an open-data discovery tool. You extract the concepts a data search would need from a user's question and attached material. You never answer the question.",
    prompt: `Question (r1):\n"""\n${question}\n"""\n\n${describeMaterial(material)}

Extract between 1 and 12 concepts that are needed to find data that answers the question. Each concept has:
- "term": a short phrase as it appears or is implied,
- "kind": one of "place", "time", "measure" (a quantity that can be measured), "subject" (theme, actor, cause),
- "evidence": a short quote or description of where in the question/text/image it comes from.

Return {"concepts": [...]}.`,
    schema: ConceptsSchema,
    imagePaths: material.imagePath ? [material.imagePath] : [],
  });
  return out.concepts;
}

// ---- model_2 assign: r1 + r2 + r3* -> r4* ------------------------------------
const AttributeSchema = z.object({
  term: z.string(),
  attribute: z.string().refine((a) => VOCABULARY.includes(a), { message: "attribute must be from the vocabulary" }),
  why: z.string().max(300),
});

export async function assignAttributes(
  question: string,
  material: Material,
  concepts: Concept[],
): Promise<AttributeLabel[]> {
  const terms = concepts.map((c) => c.term);
  const schema = z
    .object({ labels: z.array(AttributeSchema) })
    .refine((o) => o.labels.every((l) => terms.includes(l.term)), { message: "every term must be one of the extracted concept terms, verbatim" });
  const out = await callModel({
    role: "model_2 assign",
    system:
      "You are a labelling component that maps concepts onto the controlled vocabulary of a data catalog. You only use vocabulary entries that exist.",
    prompt: `Question (r1):\n"""\n${question}\n"""\n\n${describeMaterial(material)}

Extracted concepts (r3):
${JSON.stringify(concepts, null, 2)}

Catalog vocabulary (the only allowed attribute values):
${VOCABULARY.join(", ")}

For EACH concept, assign the single best matching vocabulary entry as "attribute" (use "none" if nothing fits) and say briefly "why". Use the concept "term" verbatim.
Return {"labels": [{"term": ..., "attribute": ..., "why": ...}, ...]}.`,
    schema,
    imagePaths: material.imagePath ? [material.imagePath] : [],
  });
  // Keep one label per concept, in concept order.
  return concepts.map(
    (c) => out.labels.find((l) => l.term === c.term) ?? { term: c.term, attribute: "none", why: "not labelled by the model" },
  );
}

// ---- model_3 assign: r1 + r2 + r3* + r4* -> r5 --------------------------------
const TopicSchema = z.object({
  topic: z.enum(TOPICS),
  confidence: z.number().min(0).max(1),
  rationale: z.string().max(400),
});

export async function assignTopic(
  question: string,
  material: Material,
  concepts: Concept[],
  attributes: AttributeLabel[],
): Promise<TopicLabel> {
  return callModel({
    role: "model_3 assign",
    system: "You are a classifier that assigns one overall topic to a data request. You choose exactly one topic from a fixed list.",
    prompt: `Question (r1):\n"""\n${question}\n"""\n\n${describeMaterial(material)}

Concepts (r3): ${JSON.stringify(concepts)}
Catalog labels (r4): ${JSON.stringify(attributes)}

Allowed topics: ${TOPICS.map((t) => `"${t}"`).join(", ")}.
Return {"topic": <one allowed topic>, "confidence": <0..1>, "rationale": <one sentence>}.`,
    schema: TopicSchema,
    imagePaths: material.imagePath ? [material.imagePath] : [],
  });
}
