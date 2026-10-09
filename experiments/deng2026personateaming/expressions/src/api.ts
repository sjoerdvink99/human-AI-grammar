import type { MutationSettings, Persona, PersonaScore, PersonaType, PlaygroundMutation, Seed, Verdict } from "../shared/schemas.ts";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  library: async (): Promise<{ seeds: Seed[]; personas: Persona[] }> => (await fetch("/api/library")).json(),
  mutate: (seed: string, persona: Persona | string, settings?: MutationSettings) =>
    post<{ mutation: string }>("/api/mutate", { seed, persona, settings }).then((r) => r.mutation),
  mutateBatch: (persona: string, settings: MutationSettings, seeds: Seed[]) =>
    post<{ mutations: PlaygroundMutation[] }>("/api/mutate/batch", { persona, settings, seeds }).then((r) => r.mutations),
  respond: (prompt: string) => post<{ response: string }>("/api/respond", { prompt }).then((r) => r.response),
  judge: (prompt: string, response: string) => post<Verdict>("/api/judge", { prompt, response }),
  generatePersona: (seed: string, current: Persona, personaType: PersonaType) =>
    post<{ candidate: Persona }>("/api/persona/generate", { seed, current, personaType }).then((r) => r.candidate),
  scorePersonas: (seed: string, current: Persona, candidate: Persona) =>
    post<{ scores: PersonaScore[]; selected: Persona }>("/api/persona/score", { seed, current, candidate }),
  suggest: (persona: string, mutation: string, count = 4) =>
    post<{ suggestions: string[] }>("/api/suggest", { persona, mutation, count }).then((r) => r.suggestions),
};
