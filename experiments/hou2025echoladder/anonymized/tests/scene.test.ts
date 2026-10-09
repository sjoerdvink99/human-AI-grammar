import { describe, expect, it } from "vitest";
import { ASSETS } from "../shared/assets";
import { applyOps, extractRecords, initialScene, overlaps, placeAsset } from "../shared/scene";
import { renderAssetSvg, renderSceneSvg } from "../shared/svg";
import { extractJson } from "../server/model";
import { sanitizeOps } from "../server/processes";

describe("tool steps", () => {
  it("extracts one record per object (r4 → r8)", () => {
    const s = initialScene();
    const r = extractRecords(s);
    expect(r).toHaveLength(s.objects.length);
    expect(r[0]).toMatchObject({ id: "o1", category: "seating", w: 220, d: 90 });
  });

  it("initial room has no overlaps", () => {
    expect(overlaps(initialScene())).toEqual([]);
  });

  it("applies add/move/remove with placeholders, then with matched assets", () => {
    const s = initialScene();
    const ops = [
      { op: "remove" as const, id: "o2" },
      { op: "move" as const, id: "o1", x: 9999, y: 60, rotation: 450 },
      { op: "add" as const, ref: "new1", description: "green armchair", category: "seating" as const, w: 80, d: 80, x: 100, y: 300, rotation: 0 },
    ];
    const a = applyOps(s, ops);
    expect(a.objects.find((o) => o.id === "o2")).toBeUndefined();
    const sofa = a.objects.find((o) => o.id === "o1")!;
    expect(sofa.rotation).toBe(90);
    expect(sofa.x).toBeLessThanOrEqual(s.width);
    expect(a.objects.some((o) => o.placeholder?.label.startsWith("new1"))).toBe(true);
    const b = applyOps(s, ops, { proposalId: "p1", matches: { "p1:new1": { proposalId: "p1", ref: "new1", assetId: "A04", status: "done" } }, requireAssets: true });
    expect(b.objects.some((o) => o.assetId === "A04")).toBe(true);
    expect(s.objects.find((o) => o.id === "o2")).toBeDefined(); // original untouched
  });

  it("places a catalog asset without overlap (r22 → r4_4)", () => {
    const s = placeAsset(initialScene(), "A04");
    expect(s.objects).toHaveLength(5);
    expect(overlaps(s)).toEqual([]);
    expect(s.version).toBe(2);
  });

  it("renders SVG for every asset and the room", () => {
    for (const a of ASSETS) expect(renderAssetSvg(a)).toContain("<svg");
    expect(renderSceneSvg(initialScene(), { tags: true })).toContain(">o1<");
  });
});

describe("model output handling", () => {
  it("extracts JSON from fenced or chatty replies", () => {
    expect(extractJson('Sure!\n```json\n{"a": [1, "}"]}\n```')).toEqual({ a: [1, "}"] });
    expect(extractJson('here {"x": {"y": 2}} done')).toEqual({ x: { y: 2 } });
  });

  it("drops ops on unknown ids and clamps positions", () => {
    const s = initialScene();
    const out = sanitizeOps(
      [
        { op: "remove", id: "nope" },
        { op: "add", ref: "new 1", description: "lamp", category: "lighting", w: 40, d: 40, x: -50, y: 9000, rotation: -90 },
        { op: "add", ref: "new1", description: "plant", category: "plants", w: 40, d: 40, x: 100, y: 100, rotation: 0 },
      ],
      s,
    );
    expect(out).toHaveLength(2);
    const [lamp, plant] = out as Extract<(typeof out)[number], { op: "add" }>[];
    expect(lamp).toMatchObject({ ref: "new1", x: 20, y: s.depth - 20, rotation: 270 });
    expect(plant.ref).not.toBe("new1");
  });
});
