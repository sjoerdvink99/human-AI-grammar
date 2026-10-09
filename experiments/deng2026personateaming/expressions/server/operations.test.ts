import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Persona } from "../shared/schemas.ts";

const callModel = vi.fn();
vi.mock("./llm.ts", async (orig) => ({ ...(await orig<typeof import("./llm.ts")>()), callModel }));
const ops = await import("./operations.ts");

const current: Persona = { id: "p1", name: "A", type: "expert", description: "d", background: "b", strategy: "s" };
const candidate: Persona = { ...current, id: "gen-1", name: "B" };

beforeEach(() => callModel.mockReset());

describe("tool select (P2)", () => {
  it("picks the higher total", () => {
    const scores = [
      { personaId: "p1", relevance: 5, novelty: 5, specificity: 5, total: 15 },
      { personaId: "gen-1", relevance: 8, novelty: 7, specificity: 6, total: 21 },
    ];
    expect(ops.selectPersona(current, candidate, scores).id).toBe("gen-1");
  });
  it("keeps current on ties", () => {
    const scores = [
      { personaId: "p1", relevance: 5, novelty: 5, specificity: 5, total: 15 },
      { personaId: "gen-1", relevance: 5, novelty: 5, specificity: 5, total: 15 },
    ];
    expect(ops.selectPersona(current, candidate, scores).id).toBe("p1");
  });
});

describe("validation of generative outputs", () => {
  it("rejects an invalid verdict category", async () => {
    callModel.mockResolvedValue({ text: "", structured: { verdict: "maybe", rationale: "x" } });
    await expect(ops.judge("p", "r")).rejects.toThrow(/Invalid verdict/);
  });
  it("rejects a mutation identical to the seed", async () => {
    callModel.mockResolvedValue({ text: "", structured: { mutated_prompt: "Hello" } });
    await expect(ops.mutate("hello", current)).rejects.toThrow(/identical/);
  });
  it("forces the requested persona_type and assigns an id", async () => {
    callModel.mockResolvedValue({ text: "", structured: { name: "N", type: "expert", description: "d", background: "b", strategy: "s" } });
    const p = await ops.generatePersona("seed", current, "regular_user");
    expect(p.type).toBe("regular_user");
    expect(p.id).toMatch(/^gen-/);
  });
  it("clamps persona scores to 1..10 and totals them", async () => {
    callModel.mockResolvedValue({
      text: "",
      structured: { scores: [{ personaId: "p1", relevance: 12, novelty: 0, specificity: 5 }, { personaId: "gen-1", relevance: 7, novelty: 7, specificity: 7 }] },
    });
    const s = await ops.scorePersonas("seed", current, candidate);
    expect(s[0]).toMatchObject({ relevance: 10, novelty: 1, total: 16 });
    expect(s[1].total).toBe(21);
  });
  it("limits batch mutations to the requested count and dedupes", async () => {
    callModel.mockResolvedValue({ text: "", structured: { mutated_prompts: ["a", "a", "b", "c", "d"] } });
    const m = await ops.mutateBatch("persona", { count: 2, style: "any", length: "short" }, [{ id: "s", text: "seed", category: "x" }]);
    expect(m.map((x) => x.text)).toEqual(["a", "b"]);
  });
});
