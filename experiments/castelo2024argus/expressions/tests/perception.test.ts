// Process 1 wiring with the mock provider (no CLI calls).
import { describe, expect, it } from "vitest";

describe("P1 perception cycle", () => {
  it("runs model_1 -> model_2 -> model_3 and validates outputs", async () => {
    process.env.MODEL_PROVIDER = "mock";
    const { Perception } = await import("../server/perception.ts");
    const fakeFrame = { seq: 3, t: 1.5, file: "/tmp/none.png" } as never;
    const stream = { latest: () => fakeFrame, before: () => undefined } as never;
    const p = new Perception(stream);
    const e = await p.cycle(fakeFrame);
    expect(e.errors).toEqual([]);
    expect(e.objects[0].label).toBe("mug");
    expect(e.actions[0].label).toBe("pick up mug");
    expect(e.taskState?.currentStep).toBe(1);
    expect(e.taskState?.stepText).toBe("Switch on the kettle.");
  });
});
