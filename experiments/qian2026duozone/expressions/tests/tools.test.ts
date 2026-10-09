import { describe, expect, it } from "vitest";
import { DEFAULT_CONSTRAINTS, ZONE_TEMPLATES } from "../shared/catalog";
import { composeAssignmentPrompt, computeCostMatrix, executeAssignments, templatesToZones } from "../shared/optimizer";
import { applyDecisions, avoidOcclusions, detectOverlaps, intersect, snapWindowToZone, zonesToWorkspace } from "../shared/windowManager";
import type { WindowRect } from "../shared/types";

const tpl = (id: string) => ZONE_TEMPLATES.find((t) => t.id === id)!;
const recs = [
  { appId: "docs", relevance: 0.95, reason: "writing" },
  { appId: "sheets", relevance: 0.7, reason: "data" },
  { appId: "mail", relevance: 0.3, reason: "send" },
];

describe("templatesToZones", () => {
  it("composes multiple templates side by side", () => {
    const z = templatesToZones([tpl("halves"), tpl("full")]);
    expect(z).toHaveLength(3);
    expect(z[2].x).toBeCloseTo(0.5);
    expect(z[2].w).toBeCloseTo(0.5);
  });
});

describe("tool_3", () => {
  const zones = templatesToZones([tpl("priority")]);
  it("evaluate: cost matrix is apps × zones in [0,1], infeasible below min size", () => {
    const m = computeCostMatrix(recs, zones, { ...DEFAULT_CONSTRAINTS, minZoneHeight: 0.6 }, []);
    expect(m.costs).toHaveLength(3);
    expect(m.costs[0]).toHaveLength(3);
    expect(m.costs[0][1]).toBe(1); // half-height zones infeasible
    expect(m.costs[0][0]).toBeLessThan(1);
  });
  it("compose: prompt contains goal, zones and matrix", () => {
    const m = computeCostMatrix(recs, zones, DEFAULT_CONSTRAINTS, []);
    const p = composeAssignmentPrompt("write report", zones, DEFAULT_CONSTRAINTS, recs, m);
    expect(p).toContain("write report");
    zones.forEach((z) => expect(p).toContain(z.id));
  });
  it("execute: drops duplicates/unknown and merges empty zones into neighbours", () => {
    const halves = templatesToZones([tpl("quad")]);
    const out = executeAssignments(
      [
        { appId: "docs", zoneId: halves[0].id, rationale: "" },
        { appId: "sheets", zoneId: halves[0].id, rationale: "" }, // duplicate zone
        { appId: "mail", zoneId: "nope", rationale: "" }, // unknown zone
        { appId: "sheets", zoneId: halves[1].id, rationale: "" },
      ],
      halves, recs, 0,
    );
    expect(out.dropped).toHaveLength(2);
    expect(out.optimizedZones).toHaveLength(2);
    const area = out.optimizedZones.reduce((s, z) => s + z.w * z.h, 0);
    expect(area).toBeCloseTo(1); // empty bottom quadrants merged
  });
});

describe("tool_1", () => {
  const zones = templatesToZones([tpl("halves")]);
  it("translate + modify: decisions remove rejected apps", () => {
    const ws = zonesToWorkspace([{ ...zones[0], appId: "docs" }, { ...zones[1], appId: "mail" }]);
    const c = applyDecisions(ws, { docs: "accept", mail: "reject" });
    expect(c.windows.map((w) => w.appId)).toEqual(["docs"]);
    expect(c.windows[0].status).toBe("live");
  });
  it("snaps a window to the zone under the drop point", () => {
    const w: WindowRect = { id: "w", appId: "docs", x: 0.1, y: 0.1, w: 0.2, h: 0.2, z: 1, status: "live" };
    const [s] = snapWindowToZone([w], zones, { windowId: "w", dropX: 0.8, dropY: 0.5 }, 0);
    expect(s.x).toBeCloseTo(0.5);
    expect(s.w).toBeCloseTo(0.5);
  });
  it("detects and resolves occlusion overlaps", () => {
    const occ = [{ id: "occ", x: 0.8, y: 0, w: 0.2, h: 0.3 }];
    const w: WindowRect = { id: "w", appId: "docs", x: 0.5, y: 0, w: 0.5, h: 1, z: 1, status: "live" };
    expect(detectOverlaps(zones, [w], occ).regions).toHaveLength(2);
    const r = avoidOcclusions(zones, [w], occ);
    expect(r.zones.every((z) => !intersect(z, occ[0]))).toBe(true);
    expect(intersect(r.windows[0], occ[0])).toBeNull();
  });
});
