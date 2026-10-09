import { describe, expect, it } from "vitest";
import { tool1MatchChunks } from "../server/tools/tfidf";
import { tool2MatchCatalog } from "../server/tools/catalog";
import { tool3Evaluate, tool3Execute, tool3Translate } from "../server/tools/vega";
import { tool5Execute, tool5Match } from "../server/tools/bind";
import { silentWav, wavDuration } from "../server/tools/tts";
import { extractJson } from "../server/model";
import { sanitizeSvg } from "../server/processes";
import { tool7ComposeVideo, wrapText } from "../src/tools/compose";
import type { Frame, Outline, Table } from "../shared/types";

const table: Table = { name: "t", source: "test", columns: ["a", "b"], rows: [{ a: "A", b: 3 }, { a: "B", b: 5 }, { a: "C", b: 2 }] };
const spec = JSON.stringify({ data: { values: table.rows }, mark: "bar", encoding: { x: { field: "a", type: "nominal" }, y: { field: "b", type: "quantitative" } } });

describe("tool_1 match", () => {
  it("ranks chunks by lexical similarity to the questions", () => {
    const chunks = [
      { id: "c1", docId: "d", text: "Solar capacity grew twenty-five-fold." },
      { id: "c2", docId: "d", text: "The bakery provided catering." },
    ];
    const r4 = tool1MatchChunks(chunks, ["How fast has solar capacity grown?"]);
    expect(r4.map((r) => r.chunkId)).toEqual(["c1"]);
  });
});

describe("tool_2 match", () => {
  it("finds the solar dataset and projects requested columns", () => {
    const { table: t } = tool2MatchCatalog(undefined, { question: "solar capacity growth", keywords: ["solar"], columns: ["year", "capacity"], maxRows: 3 });
    expect(t.name).toBe("Solar PV capacity");
    expect(t.columns).toEqual(["year", "capacity_gw"]);
    expect(t.rows).toHaveLength(3);
  });
});

describe("tool_3", () => {
  it("evaluates valid and invalid specs", () => {
    expect(tool3Evaluate(spec).verdict).toBe("valid");
    const bad = tool3Evaluate(JSON.stringify({ data: { values: table.rows }, mark: "bar", encoding: { x: { field: "nope", type: "nominal" } } }));
    expect(bad.verdict).toBe("invalid");
    expect(tool3Evaluate("{not json").verdict).toBe("invalid");
  });
  it("executes to SVG and applies overrides", async () => {
    const svg = await tool3Execute(spec, table, { title: "Hello", mark: "line" });
    expect(svg).toMatch(/^<svg/);
    expect(svg).toContain("Hello");
  });
  it("translates to a scene graph whose bar bounds match the rendered SVG", async () => {
    const g = await tool3Translate(spec, table);
    const bars = g.nodes.filter((n) => n.role === "mark" && n.datum);
    expect(bars).toHaveLength(3);
    const svg = await tool3Execute(spec, table);
    // The first rendered bar path starts at its absolute position after the group transforms.
    const tx = svg.match(/translate\(([-\d.]+),([-\d.]+)\)/)!;
    const barA = bars.find((b) => b.datum!.a === "A")!;
    expect(barA.bounds.x1).toBeGreaterThanOrEqual(Number(tx[1]));
    expect(barA.bounds.x2).toBeLessThanOrEqual(g.width);
    expect(barA.bounds.y2).toBeLessThanOrEqual(g.height);
  });
});

describe("tool_5", () => {
  it("binds segments to marks and builds a timeline", async () => {
    const g = await tool3Translate(spec, table);
    const bound = tool5Match([{ text: "B is highest", animation: "highlight", target: { field: "a", values: ["B"] }, note: "" }], g);
    expect(bound[0].nodeIds).toHaveLength(1);
    expect(bound[0].bounds).not.toBeNull();
    const r28 = tool5Execute("<svg/>", g, bound, [{ index: 0, url: "/audio/x.wav" }], [{ index: 0, start: 0, duration: 2 }]);
    expect(r28.total).toBe(2);
    expect(r28.timeline[0].audioUrl).toBe("/audio/x.wav");
  });
});

describe("tool_4 helpers", () => {
  it("reads WAV duration", () => {
    expect(wavDuration(silentWav(1.5))).toBeCloseTo(1.5, 2);
  });
});

describe("model output handling", () => {
  it("extracts JSON from fenced or prefixed replies", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Sure: {"a":[1,2]} done')).toEqual({ a: [1, 2] });
  });
  it("sanitizes SVG", () => {
    const s = sanitizeSvg('<svg><script>alert(1)</script><rect onclick="x()" width="1"/><image href="http://evil"/></svg>');
    expect(s).not.toContain("script");
    expect(s).not.toContain("onclick");
    expect(s).not.toContain("evil");
    expect(s).toContain("viewBox");
  });
});

describe("tool_7 compose", () => {
  it("wraps text", () => {
    expect(wrapText("a bb ccc dddd", 6)).toEqual(["a bb", "ccc", "dddd"]);
  });
  it("inserts chart frames after the first data section", () => {
    const outline: Outline = { title: "t", summary: "", sections: [
      { id: "s1", role: "hook", heading: "h", text: "x", dataNeed: "" },
      { id: "s2", role: "data", heading: "h", text: "x", dataNeed: "" },
      { id: "s3", role: "conclusion", heading: "h", text: "x", dataNeed: "" },
    ] };
    const f = (id: string, kind: Frame["kind"], sectionId?: string): Frame => ({ id, kind, sectionId, svg: "", duration: 1, caption: "" });
    const v = tool7ComposeVideo([f("i1", "illustration", "s1"), f("i2", "illustration", "s2"), f("i3", "illustration", "s3")], [f("c1", "chart")], outline);
    expect(v.frames.map((x) => x.id)).toEqual(["i1", "i2", "c1", "i3"]);
    expect(v.total).toBe(4);
  });
});

describe("tool_3 translate on line charts", () => {
  it("gives each line vertex its own small bounds", async () => {
    const lineSpec = JSON.stringify({ data: { values: table.rows }, mark: "line", encoding: { x: { field: "a", type: "nominal" }, y: { field: "b", type: "quantitative" } } });
    const g = await tool3Translate(lineSpec, table);
    const pts = g.nodes.filter((n) => n.role === "mark" && n.datum);
    expect(pts).toHaveLength(3);
    for (const p of pts) expect(p.bounds.x2 - p.bounds.x1).toBeLessThan(10);
  });
});
