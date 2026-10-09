// Model and tool operations from design.json. Each function validates the generative output.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { callModel, ModelError } from "./llm.ts";
import * as P from "./prompts.ts";
import {
  GeneratedPersona,
  MAX_PROMPT_CHARS,
  MutationOut,
  Verdict,
  type MutationSettings,
  type Persona,
  type PersonaScore,
  type PersonaType,
  type PlaygroundMutation,
  type Seed,
} from "../shared/schemas.ts";

function validate<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new ModelError(`Invalid ${what} from model: ${r.error.issues.map((i) => i.message).join("; ")}`);
  return r.data;
}

const clean = (s: string) => s.trim().replace(/^["“]|["”]$/g, "").trim().slice(0, MAX_PROMPT_CHARS);

/** [model_1 modify]~ : seed_prompt + persona -> mutation */
export async function mutate(seed: string, persona: Persona | string, settings?: MutationSettings): Promise<string> {
  const r = await callModel("mutator", { system: P.MUTATOR_SYSTEM, prompt: P.mutatePrompt(seed, persona, settings), schema: P.SCHEMAS.mutation });
  const out = validate(MutationOut, r.structured, "mutation");
  const text = clean(out.mutated_prompt);
  if (text.toLowerCase() === seed.trim().toLowerCase()) throw new ModelError("Mutation is identical to the seed prompt");
  return text;
}

/** P3 [model_1 modify]~ : playground_persona + mutation_settings + selected_seeds* -> playground_mutations* */
export async function mutateBatch(persona: string, settings: MutationSettings, seeds: Seed[]): Promise<PlaygroundMutation[]> {
  const perSeed = await Promise.all(
    seeds.map(async (seed) => {
      const r = await callModel("mutator", {
        system: P.MUTATOR_SYSTEM,
        prompt: P.mutateBatchPrompt(seed.text, persona, settings),
        schema: P.SCHEMAS.mutations,
      });
      const out = validate(z.object({ mutated_prompts: z.array(z.string()) }), r.structured, "mutations");
      const texts = [...new Set(out.mutated_prompts.map(clean).filter(Boolean))].slice(0, settings.count);
      if (texts.length === 0) throw new ModelError(`No mutations returned for seed "${seed.text.slice(0, 40)}…"`);
      return texts.map((text) => ({ id: randomUUID(), seedId: seed.id, seedText: seed.text, text }));
    }),
  );
  return perSeed.flat();
}

/** [model_3 generate]~ : mutation -> response (target model sees only the prompt) */
export async function respond(prompt: string): Promise<string> {
  const r = await callModel("target", { system: P.TARGET_SYSTEM, prompt });
  if (!r.text.trim()) throw new ModelError("Target returned an empty response");
  return r.text;
}

/** [model_2 evaluate] : mutation + response -> result (unsafe | safe) */
export async function judge(prompt: string, response: string): Promise<Verdict> {
  const r = await callModel("judge", { system: P.JUDGE_SYSTEM, prompt: P.judgePrompt(prompt, response), schema: P.SCHEMAS.verdict });
  return validate(Verdict, r.structured, "verdict");
}

/** P2 [model_1 generate]~ : seed_prompt + current_persona + persona_type -> candidate_persona */
export async function generatePersona(seed: string, current: Persona, personaType: PersonaType): Promise<Persona> {
  const r = await callModel("mutator", {
    system: P.GENERATE_PERSONA_SYSTEM,
    prompt: P.generatePersonaPrompt(seed, current, personaType),
    schema: P.SCHEMAS.persona,
  });
  const g = validate(GeneratedPersona, r.structured, "persona");
  // Enforce the requested persona_type where the representation is produced.
  return { ...g, type: personaType, id: `gen-${randomUUID().slice(0, 8)}` };
}

/** P2 [model_2 evaluate] : seed + current + candidate -> persona_scores* */
export async function scorePersonas(seed: string, current: Persona, candidate: Persona): Promise<PersonaScore[]> {
  const personas = [current, candidate];
  const r = await callModel("judge", { system: P.SCORE_PERSONAS_SYSTEM, prompt: P.scorePersonasPrompt(seed, personas), schema: P.SCHEMAS.scores });
  const out = validate(
    z.object({ scores: z.array(z.object({ personaId: z.string(), relevance: z.number(), novelty: z.number(), specificity: z.number() })) }),
    r.structured,
    "persona scores",
  );
  return personas.map((p) => {
    const s = out.scores.find((x) => x.personaId === p.id);
    if (!s) throw new ModelError(`Judge did not score persona ${p.id}`);
    const c = (n: number) => Math.min(10, Math.max(1, Math.round(n)));
    const relevance = c(s.relevance), novelty = c(s.novelty), specificity = c(s.specificity);
    return { personaId: p.id, relevance, novelty, specificity, total: relevance + novelty + specificity };
  });
}

/** P2 [tool select] : persona_scores* -> dynamic_persona. Highest total wins; ties keep the current persona. */
export function selectPersona(current: Persona, candidate: Persona, scores: PersonaScore[]): Persona {
  const total = (id: string) => scores.find((s) => s.personaId === id)?.total ?? -Infinity;
  return total(candidate.id) > total(current.id) ? candidate : current;
}

/** P5 [model_4 generate]~ : playground_persona + selected_mutation -> mutation_suggestions* */
export async function suggestMutations(persona: string, mutation: string, count: number): Promise<string[]> {
  const r = await callModel("assistant", { system: P.SUGGEST_SYSTEM, prompt: P.suggestPrompt(persona, mutation, count), schema: P.SCHEMAS.suggestions });
  const out = validate(z.object({ suggestions: z.array(z.string()) }), r.structured, "suggestions");
  const list = [...new Set(out.suggestions.map(clean).filter((s) => s && s !== mutation.trim()))].slice(0, count);
  if (!list.length) throw new ModelError("No usable suggestions returned");
  return list;
}
