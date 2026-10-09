// Model operations of process 2, each with its own prompt and typed, validated output.
import { z } from "zod";
import { recordById } from "../shared/catalog";
import type { Candidate, CandidateChoice, LayoutPlan, RoomSpec } from "../shared/types";
import { callModel } from "./model";

const SelectOutput = z.object({
  choices: z.array(
    z.object({
      candidateId: z.string(),
      include: z.boolean(),
      score: z.number(),
      reason: z.string(),
    }),
  ),
});

/**
 * [model select] r2 + r7 + r4 + r5 -> r8 (include) + r9 (score).
 * The model decides which candidate pieces belong in the room and scores their relevance.
 */
export async function selectFurniture(request: string, room: RoomSpec, candidates: Candidate[]): Promise<CandidateChoice[]> {
  const lines = candidates.map((c) => {
    const r = recordById.get(c.assetId); // r4 metadata
    return `- ${c.candidateId}: ${c.name} [${c.category}] ${c.width}×${c.depth} cm; styles: ${r?.styles.join(", ")}; tags: ${r?.tags.join(", ")}; price ${r?.price}`;
  });
  const prompt = `User request: "${request}"

Room specification:
- type: ${room.roomType}; style: ${room.style}
- size: ${room.width} × ${room.depth} cm (${((room.width * room.depth) / 10000).toFixed(1)} m²)
- budget: ${room.budget > 0 ? room.budget : "none"}; minimum walkway: ${room.walkway} cm
- openings: ${room.openings.map((o) => `${o.kind} on ${o.wall} wall`).join(", ") || "none"}

Candidate pieces:
${lines.join("\n")}

For EVERY candidate return include (true/false), a relevance score between 0 and 1, and a one-sentence reason.
Include what serves the request and room type, respects the style and budget, and leaves enough free floor (aim for at most ~40% of floor covered, rugs excluded).`;

  const schema = z.toJSONSchema(SelectOutput);
  const raw = await callModel({
    system: "You are an interior designer choosing furniture for a room. Answer only with the requested JSON.",
    prompt,
    schema,
  });
  const parsed = SelectOutput.parse(raw);
  // Validation: keep only known candidates, one decision each, scores clamped to [0, 1].
  const known = new Set(candidates.map((c) => c.candidateId));
  const out = new Map<string, CandidateChoice>();
  for (const c of parsed.choices) {
    if (!known.has(c.candidateId) || out.has(c.candidateId)) continue;
    out.set(c.candidateId, { ...c, score: Math.min(1, Math.max(0, c.score)) });
  }
  // Candidates the model skipped are recorded as excluded rather than silently dropped.
  for (const id of known)
    if (!out.has(id)) out.set(id, { candidateId: id, include: false, score: 0, reason: "No decision returned by the model." });
  return [...out.values()];
}

const AssignOutput = z.object({
  placements: z.array(
    z.object({
      candidateId: z.string(),
      x: z.number(),
      y: z.number(),
      rotation: z.number(),
      rationale: z.string(),
    }),
  ),
  summary: z.string(),
});

/**
 * [model assign] r11 (+ r7, r9 already embedded in r11) -> r12.
 * The prompt is exactly the composed instruction r11.
 */
export async function assignLayout(prompt: string, candidateIds: string[]): Promise<LayoutPlan> {
  const raw = await callModel({
    system:
      "You are a space planner. You assign a position and rotation to each furniture piece in a floor plan. Answer only with the requested JSON.",
    prompt,
    schema: z.toJSONSchema(AssignOutput),
  });
  const parsed = AssignOutput.parse(raw);
  const known = new Set(candidateIds);
  return {
    summary: parsed.summary,
    placements: parsed.placements
      .filter((p) => known.has(p.candidateId) && Number.isFinite(p.x) && Number.isFinite(p.y))
      .map((p) => ({ ...p, rotation: (((Math.round(p.rotation / 90) * 90) % 360) + 360) % 360 as 0 | 90 | 180 | 270 })),
  };
}
