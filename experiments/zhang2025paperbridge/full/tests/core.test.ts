import { describe, expect, it } from "vitest";
import { applyLocks } from "../server/steps.ts";
import { scoreCandidates, selectSparks, textsToEmbed } from "../server/tools/ranking.ts";
import { lexicalEmbedding, type Embeddings } from "../server/tools/embed.ts";
import { parseProfileHtml, parseScholarUserId } from "../server/tools/scholar.ts";
import { sanitizeSvg } from "../server/tools/svg.ts";
import { buildDeck, composePerspectiveSlide, composeRationaleSlide } from "../server/tools/slides.ts";
import { frameworkLayout } from "../shared/slideLayout.ts";
import { FRAMEWORKS, type Perspective } from "../shared/types.ts";

const P: Perspective = {
  id: "x",
  source: "topdown",
  framework: "linear",
  contribution: "Original contribution",
  clusters: [
    { id: "a", theme: "Theme A", description: "desc A", paperIds: ["p1", "p2"] },
    { id: "b", theme: "Theme B", description: "desc B", paperIds: ["p3"] },
    { id: "c", theme: "Theme C", description: "desc C", paperIds: ["p4"] },
  ],
  paperTitles: { p1: "Visual ensembles for uncertainty", p2: "Trust in charts", p3: "Notebook provenance", p4: "Gesture tables" },
};

describe("locked_fields are enforced in code", () => {
  it("keeps locked contribution, theme and papers whatever the model returns", () => {
    const out = applyLocks(
      P,
      { contribution: true, clusters: { a: { theme: true, papers: true } } },
      {
        contribution: "NEW",
        clusters: [
          { id: "a", theme: "changed", description: "changed", paperIds: ["p3"] },
          { id: "b", theme: "New B", description: "nb", paperIds: ["p1", "p4"] },
          { id: "c", theme: "New C", description: "nc", paperIds: ["p3"] },
        ],
      },
    );
    expect(out.contribution).toBe("Original contribution");
    expect(out.clusters[0]).toMatchObject({ theme: "Theme A", paperIds: ["p1", "p2"] });
    expect(out.clusters[1].theme).toBe("New B");
    expect(out.clusters[1].paperIds).toEqual(["p4"]); // p1 is locked in a
    expect(out.clusters[2].paperIds).toEqual(["p3"]);
    const all = out.clusters.flatMap((c) => c.paperIds).sort();
    expect(all).toEqual(["p1", "p2", "p3", "p4"]);
  });
});

describe("tool_2 evaluate/select", () => {
  const emb: Embeddings = { axes: [], method: "lexical-fallback", vectors: new Map() };
  const texts = textsToEmbed([P], ["p1", "p2", "p3", "p4"], P.paperTitles);
  texts.forEach((t) => emb.vectors.set(t, lexicalEmbedding(t)));
  it("scores coverage and picks at most k", () => {
    const missing = { ...P, id: "y", clusters: P.clusters.slice(0, 2) };
    const scored = scoreCandidates([P, missing], ["p1", "p2", "p3", "p4"], emb);
    expect(scored[0].score.coverage).toBe(1);
    expect(scored[1].score.coverage).toBe(0.75);
    expect(selectSparks(scored, emb, 1)).toHaveLength(1);
  });
});

describe("tool_1 parsing", () => {
  it("parses scholar ids and rows", () => {
    expect(parseScholarUserId("https://scholar.google.com/citations?user=abc123&hl=en")).toBe("abc123");
    expect(parseScholarUserId("https://example.com")).toBeNull();
    const html = `<table><tr class="gsc_a_tr"><td><a class="gsc_a_at">A Paper</a><div class="gs_gray">X, Y</div><div class="gs_gray">CHI, 2020</div></td><td><a class="gsc_a_ac">12</a></td><td><span class="gsc_a_h">2020</span></td></tr></table>`;
    expect(parseProfileHtml(html, 0)[0]).toMatchObject({ title: "A Paper", authors: "X, Y", venue: "CHI", year: 2020, citations: 12 });
  });
});

describe("illustration validation", () => {
  it("strips scripts and text, rejects non-svg", () => {
    const svg = sanitizeSvg('<svg viewBox="0 0 10 10"><script>alert(1)</script><text>hi</text><rect width="5" height="5" onclick="x()"/></svg>');
    expect(svg).not.toMatch(/script|<text|onclick/);
    expect(() => sanitizeSvg("hello")).toThrow();
  });
});

describe("tool_3 compose", () => {
  it("lays out every framework and builds a pptx", async () => {
    for (const f of FRAMEWORKS) expect(frameworkLayout(f, 4, { x: 0, y: 0, w: 8, h: 4 }).clusters).toHaveLength(4);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><circle cx="200" cy="150" r="80" fill="#2f6fde"/></svg>';
    const deck = await buildDeck([composePerspectiveSlide(P, svg), composeRationaleSlide("Why", "Because it matters.")]);
    expect(deck.subarray(0, 2).toString()).toBe("PK");
  });
});
