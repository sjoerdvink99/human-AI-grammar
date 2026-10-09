import { describe, expect, it } from "vitest";
import { CATALOG, DISTRICTS, RIVERS, ROADS, VOCABULARY, loadDataset } from "../server/catalog.ts";
import { buildQuery, runSearch } from "../server/search.ts";
import { extractJson } from "../server/llm.ts";
import {
  composeConceptMap,
  composeSmallMultiples,
  computeStats,
  filterByFacet,
  rowsInRange,
  selectExceedances,
} from "../src/lib/tools.ts";
import { composeLayers, matchRegion } from "../src/lib/spatial.ts";

describe("catalog", () => {
  it("is deterministic and every station lies in a district", () => {
    const a = loadDataset("aq-pm25")!;
    expect(a.rows.length).toBeGreaterThan(1000);
    expect(loadDataset("aq-pm25")!.rows[5]).toEqual(a.rows[5]);
    for (const d of CATALOG) for (const s of d.stations) expect(DISTRICTS.map((x) => x.name)).toContain(s.district);
  });
});

describe("process 2: tool execute", () => {
  const q = buildQuery(
    "All",
    "since 2024",
    [{ term: "particulate", kind: "measure", evidence: "" }],
    [
      { term: "particulate", attribute: "variable:pm25", why: "" },
      { term: "harbour", attribute: "place:Harbour", why: "" },
    ],
    { topic: "air quality", confidence: 0.9, rationale: "" },
  );
  it("builds a query record (r8)", () => {
    expect(q.variables).toEqual(["pm25"]);
    expect(q.places).toEqual(["Harbour"]);
    expect(q.years).toContain(2024);
  });
  it("ranks the matching dataset first (r10*)", () => {
    const r = runSearch(q, "relevance");
    expect(r[0].id).toBe("aq-pm25");
    expect(runSearch({ ...q, collection: "Energy" }, "relevance").every((x) => x.collection === "Energy")).toBe(true);
  });
  it("filters by facet (r11 -> r12*)", () => {
    const r = runSearch(q, "relevance");
    expect(filterByFacet(r, { facet: "collection", value: "Mobility" }).every((x) => x.collection === "Mobility")).toBe(true);
  });
});

describe("process 4-6 tools", () => {
  const ds = loadDataset("aq-no2")!;
  it("selects range stats and exceedances", () => {
    const range: [number, number] = [Date.UTC(2024, 0, 1), Date.UTC(2024, 11, 31)];
    const rows = rowsInRange(ds.rows, range);
    const s = computeStats(rows)!;
    expect(s.from).toBe("2024-01-01");
    const ex = selectExceedances(rows, s.p90, ds);
    expect(ex.total).toBeGreaterThan(0);
    expect(ex.byStation.reduce((a, b) => a + b.count, 0)).toBe(ex.total);
  });
  it("composes small multiples", () => {
    expect(composeSmallMultiples(ds, "weekday")).toHaveLength(7);
    expect(composeSmallMultiples(ds, "station")).toHaveLength(ds.stations.length);
  });
  it("matches a map region", () => {
    const layers = composeLayers(ds, { districts: DISTRICTS, rivers: RIVERS, roads: ROADS });
    const all = matchRegion(ds, layers, { x0: 0, y0: 0, x1: 60, y1: 40 }, null);
    expect(all.stationFilter.size).toBe(ds.stations.length);
    const none = matchRegion(ds, layers, { x0: 0, y0: 0, x1: 0.1, y1: 0.1 }, null);
    expect(none.summary.stats).toBeNull();
  });
});

describe("model plumbing", () => {
  it("extracts JSON from fenced replies", () => {
    expect(extractJson('Sure:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('{"concepts":[]}')).toEqual({ concepts: [] });
  });
  it("vocabulary contains none and variables", () => {
    expect(VOCABULARY).toContain("none");
    expect(VOCABULARY).toContain("variable:pm25");
  });
  it("composes a concept map", () => {
    const m = composeConceptMap(
      [{ term: "PM2.5", kind: "measure", evidence: "" }],
      [{ term: "PM2.5", attribute: "variable:pm25", why: "" }],
      { topic: "air quality", confidence: 0.8, rationale: "" },
    );
    expect(m.nodes).toHaveLength(3);
    expect(m.links).toHaveLength(2);
  });
});
