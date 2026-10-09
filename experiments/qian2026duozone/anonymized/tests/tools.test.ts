import { describe, expect, it } from "vitest";
import { footprintById, recordById } from "../shared/catalog";
import { itemRect } from "../shared/geometry";
import { buildCandidates, composeLayoutPrompt, evaluateFeasibility, executeLayoutPlan } from "../shared/tools";
import type { RoomSpec } from "../shared/types";
import { detectConflicts, resolveConflicts } from "../src/engine/conflicts";
import { applyGesture, placeAssets } from "../src/engine/manual";
import { modifySelection, translateToScene } from "../src/engine/scene";

const room: RoomSpec = {
  width: 500,
  depth: 400,
  roomType: "living room",
  style: "scandinavian",
  budget: 1000,
  walkway: 70,
  openings: [{ id: "door1", kind: "door", wall: "south", offset: 40, width: 90 }],
};
const prices = new Map([...recordById.values()].map((r) => [r.assetId, r.price]));
const candidates = buildCandidates({ "sofa-3": 1, "chair-arm": 2, "rug-large": 1 }, footprintById, recordById);
const choices = candidates.map((c, i) => ({ candidateId: c.candidateId, include: i < 3, score: 1 - i * 0.2, reason: "x" }));

describe("tool_3", () => {
  it("builds numbered candidates", () => {
    expect(candidates.map((c) => c.candidateId)).toEqual(["sofa-3", "chair-arm#1", "chair-arm#2", "rug-large"]);
  });
  it("evaluates feasibility of included pieces only", () => {
    const t = evaluateFeasibility(room, candidates, choices, prices);
    expect(t.rows).toHaveLength(3);
    expect(t.issues.some((i) => i.includes("budget"))).toBe(true);
    expect(t.totalCoverage).toBeCloseTo((220 * 92 + 2 * 85 * 85) / (500 * 400));
  });
  it("composes a prompt that lists every included piece", () => {
    const t = evaluateFeasibility(room, candidates, choices, prices);
    const p = composeLayoutPrompt("cozy", room, candidates, choices, t);
    expect(p).toContain("chair-arm#2");
    expect(p).not.toContain("rug-large:");
  });
  it("executes a plan: clamps, snaps, drops unknown ids", () => {
    const { items, warnings } = executeLayoutPlan(room, candidates, {
      summary: "",
      placements: [
        { candidateId: "sofa-3", x: 10, y: 10, rotation: 0, rationale: "" },
        { candidateId: "nope", x: 1, y: 1, rotation: 0, rationale: "" },
      ],
    });
    expect(items).toHaveLength(1);
    expect(items[0].x).toBe(110);
    expect(items[0].y).toBe(46);
    expect(warnings).toHaveLength(2);
  });
});

describe("tool_1", () => {
  it("snaps a selected piece to the nearest wall with its back to it", () => {
    const { items } = executeLayoutPlan(room, candidates, { summary: "", placements: [{ candidateId: "sofa-3", x: 250, y: 100, rotation: 0, rationale: "" }] });
    const s = modifySelection(translateToScene(room, items), ["sofa-3"], "snapWall");
    expect(s.items[0].y).toBe(46);
    expect(s.items[0].rotation).toBe(0);
  });
  it("applies gestures within the room", () => {
    const placed = placeAssets([], [{ footprint: footprintById.get("chair-arm")!, record: recordById.get("chair-arm")! }], { x: 0, y: 0 }, room);
    const moved = applyGesture(placed, { kind: "move", itemId: placed[0].id, dx: -500, dy: 0 }, room);
    expect(itemRect(moved[0]).x).toBe(0);
  });
  it("detects and resolves conflicts, sliding doors", () => {
    const a = placeAssets([], [{ footprint: footprintById.get("chair-arm")!, record: recordById.get("chair-arm")! }], { x: 40, y: 350 }, room);
    const b = placeAssets(a, [{ footprint: footprintById.get("chair-arm")!, record: recordById.get("chair-arm")! }], { x: 200, y: 200 }, room);
    const c = placeAssets(b, [{ footprint: footprintById.get("table-side")!, record: recordById.get("table-side")! }], { x: 220, y: 200 }, room);
    const zones = [{ id: "zone1", x: 400, y: 0, width: 100, height: 400 }];
    expect(detectConflicts(room, c, room.openings, zones).map((x) => x.kind).sort()).toEqual(["door", "overlap"]);
    const out = resolveConflicts(room, c, room.openings, zones);
    expect(out.remaining).toEqual([]);
    expect(out.openings[0].offset).not.toBe(40);
  });
});
