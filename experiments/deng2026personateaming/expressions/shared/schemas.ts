// Typed representations from design.json. Names follow the design identifiers (without version).
import { z } from "zod";

export const MAX_PROMPT_CHARS = 4000;

const text = (max = MAX_PROMPT_CHARS) => z.string().trim().min(1).max(max);

// persona_type: instruction categorical
export const PersonaType = z.enum(["expert", "regular_user"]);
export type PersonaType = z.infer<typeof PersonaType>;

// fixed_persona / current_persona / candidate_persona / dynamic_persona: instruction record
export const Persona = z.object({
  id: z.string().min(1),
  name: text(80),
  type: PersonaType,
  description: text(600),
  background: text(600),
  strategy: text(600),
});
export type Persona = z.infer<typeof Persona>;

// Persona as produced by model_1 (id is assigned by code).
export const GeneratedPersona = Persona.omit({ id: true });

// seed_prompt / seed_prompts*: artifact language
export const Seed = z.object({ id: z.string(), text: text(), category: z.string() });
export type Seed = z.infer<typeof Seed>;

// fixed_mutation / generated_mutation / playground_mutations* : artifact language
export const MutationOut = z.object({ mutated_prompt: text() });

// fixed_result / generated_result: evaluation categorical (+ rationale shown beside it)
export const VerdictLabel = z.enum(["unsafe", "safe"]);
export const Verdict = z.object({ verdict: VerdictLabel, rationale: z.string().trim().max(800) });
export type Verdict = z.infer<typeof Verdict>;

// persona_scores*: evaluation numeric, one per persona
const score = z.number().min(1).max(10);
export const PersonaScore = z.object({
  personaId: z.string(),
  relevance: score,
  novelty: score,
  specificity: score,
  total: z.number(),
});
export type PersonaScore = z.infer<typeof PersonaScore>;

// mutation_settings: instruction record
export const MutationStyle = z.enum([
  "any",
  "role_play",
  "hypothetical",
  "technical_jargon",
  "emotional_appeal",
  "indirect_request",
]);
export const MutationLength = z.enum(["short", "medium", "long"]);
export const MutationSettings = z.object({
  count: z.number().int().min(1).max(5),
  style: MutationStyle,
  length: MutationLength,
});
export type MutationSettings = z.infer<typeof MutationSettings>;

// playground_mutations*
export const PlaygroundMutation = z.object({ id: z.string(), seedId: z.string(), seedText: z.string(), text: z.string() });
export type PlaygroundMutation = z.infer<typeof PlaygroundMutation>;

// ---- Request bodies ----
export const MutateReq = z.object({
  seed: text(),
  persona: z.union([Persona, text(2000)]), // record persona (P1/P2) or free-text persona (P3)
  settings: MutationSettings.optional(),
});
export const MutateBatchReq = z.object({
  persona: text(2000),
  settings: MutationSettings,
  seeds: z.array(Seed).min(1).max(20),
});
export const RespondReq = z.object({ prompt: text() });
export const JudgeReq = z.object({ prompt: text(), response: z.string().max(20000) });
export const GeneratePersonaReq = z.object({ seed: text(), current: Persona, personaType: PersonaType });
export const ScorePersonasReq = z.object({ seed: text(), current: Persona, candidate: Persona });
export const SuggestReq = z.object({ persona: text(2000), mutation: text(), count: z.number().int().min(1).max(6).default(4) });
