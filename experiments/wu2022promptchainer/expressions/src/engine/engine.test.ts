import { describe, expect, it } from "vitest";
import { PRESETS } from "../presets";
import { executeChain, runDownstream } from "./execute";
import { applyHandles, extractHandles, fillPrompt } from "./handles";
import { matchCategory, split, type Hooks } from "./steps";
import type { Chain } from "./types";

const preset = (id: string) => structuredClone(PRESETS.find((p) => p.id === id)!.chain) as Chain;

function fakeHooks(answer: (prompt: string) => string, pick = 0): Hooks & { prompts: string[] } {
  const prompts: string[] = [];
  return {
    prompts,
    model: async ({ prompt }) => {
      prompts.push(prompt);
      return answer(prompt);
    },
    youtube: async (q) => [{ title: q, url: `https://yt/${encodeURIComponent(q)}`, source: "offline" }],
    humanSelect: async (_id, items) => items[pick],
  };
}

describe("P2 handles", () => {
  it("extracts unique handles and updates ports, pruning dangling edges (chain_1 -> chain_2)", () => {
    const chain = preset("review-ad");
    expect(extractHandles("gen", "a {{x}} {{ y }} {{x}}").handles).toEqual(["x", "y"]);
    const next = applyHandles(chain, { nodeId: "gen", handles: ["attributes"] });
    expect(next.version).toBe(chain.version + 1);
    expect(next.edges.some((e) => e.target === "gen" && e.targetHandle === "review_class")).toBe(false);
    expect(applyHandles(next, { nodeId: "gen", handles: ["attributes"] })).toBe(next);
  });
  it("fills prompts (tool_1 compose)", () => {
    expect(fillPrompt("Q: {{q}} / {{l}}", { q: "hi", l: ["a", "b"] })).toBe("Q: hi / a\nb");
  });
});

describe("tools", () => {
  it("split strips bullets and numbering", () => {
    expect(split("1. A\n- B\n\n* C")).toEqual(["A", "B", "C"]);
    expect(split("x\n---\ny", "separator", "---")).toEqual(["x", "y"]);
  });
  it("matchCategory validates against the fixed set", () => {
    expect(matchCategory("Music.", ["music", "not_music"])).toBe("music");
    expect(matchCategory("not_music", ["music", "not_music"])).toBe("not_music");
    expect(matchCategory("banana", ["music", "not_music"])).toBe(null);
  });
});

describe("P4 execute presets", () => {
  it("P6 music Q&A routes through classifiers and splits artists", async () => {
    const h = fakeHooks((p) => (p.includes("Answer with exactly") ? (p.includes("about music") ? "music" : "find_artists") : "1. Bill Evans\n2. Herbie Hancock"));
    const trace = await executeChain(preset("music-qa"), { chainInput: "jazz pianists?", hooks: h, onStep: () => {} });
    expect(trace.steps.out.outputs.out).toEqual(["Bill Evans", "Herbie Hancock"]);
  });
  it("P6 gates the branch when the question is not about music", async () => {
    const h = fakeHooks(() => "not_music");
    const trace = await executeChain(preset("music-qa"), { chainInput: "weather?", hooks: h, onStep: () => {} });
    expect(trace.steps.gen.status).toBe("skipped");
    expect(trace.steps.out.status).toBe("skipped");
  });
  it("P7 builds a youtube_query record and composes a reply", async () => {
    const h = fakeHooks((p) =>
      p.includes("Answer with exactly") ? (p.includes("about music") ? "music" : "play") : "Bohemian Rhapsody by Queen\nNina Simone",
    );
    const trace = await executeChain(preset("music-play"), { chainInput: "play...", hooks: h, onStep: () => {} });
    expect(trace.steps.q.outputs.out).toEqual({ queries: ["Bohemian Rhapsody by Queen", "Nina Simone"], maxResults: 1 });
    expect(String(trace.steps.out.outputs.out)).toContain("Here's what I found:\n▶ Nina Simone".slice(0, 20));
  });
  it("P8 replaces a toxic reply with the fallback (tool_1 select)", async () => {
    const h = fakeHooks((p) => (p.includes("Answer with exactly") ? (p.includes("safe to send") ? "toxic" : "relevant") : "rude reply"));
    const trace = await executeChain(preset("safe-chat"), { chainInput: "hi", hooks: h, onStep: () => {} });
    expect(trace.steps.out.outputs.out).toBe("Sorry, I can't help with that.");
  });
  it("P10 labels per activity, keeps summer, maps photos per destination", async () => {
    const h = fakeHooks((p) => {
      if (p.includes("Answer with exactly")) return p.includes("Activity: surf") ? "summer" : "winter";
      if (p.includes("List 8")) return "surf\nski";
      if (p.includes("Suggest 4")) return "Bali\nHawaii";
      return "photo at " + (p.match(/taken at (\w+)/)?.[1] ?? "?");
    });
    const trace = await executeChain(preset("vacation"), { chainInput: "fun", hooks: h, onStep: () => {} });
    expect(trace.steps.f.outputs.out).toEqual(["surf"]);
    expect(trace.steps.out.outputs.out).toEqual(["photo at Bali", "photo at Hawaii"]);
  });
  it("P11 pauses for human select, expands per point and cleans formatting", async () => {
    const h = fakeHooks(
      (p) => (p.includes("story spines") ? "Once A\nOne day B\n---\nOnce C\nOne day D" : "**para** " + p.split("Beat: ")[1]),
      1,
    );
    const trace = await executeChain(preset("story"), { chainInput: "keeper", hooks: h, onStep: () => {} });
    expect(trace.steps.pick.outputs.out).toBe("Once C\nOne day D");
    expect(trace.steps.out.outputs.out).toBe("para Once C\n\npara One day D");
  });
});

describe("P5 downstream re-execution", () => {
  it("re-runs only descendants of the edited node", async () => {
    const h = fakeHooks((p) => (p.includes("Answer with exactly") ? "positive" : "AD"));
    const chain = preset("review-ad");
    const t1 = await executeChain(chain, { chainInput: "attrs", hooks: h, onStep: () => {} });
    const before = h.prompts.length;
    const t2 = await runDownstream(chain, t1, "cls", { label: "negative", "cat:positive": null }, { chainInput: "attrs", hooks: h, onStep: () => {} });
    expect(h.prompts.length - before).toBe(1); // only the generate node ran
    expect(h.prompts.at(-1)).toContain("sentiment is negative");
    expect(t2.steps.in.carried).toBe(true);
    expect(t2.steps.cls.edited).toBe(true);
  });
});
