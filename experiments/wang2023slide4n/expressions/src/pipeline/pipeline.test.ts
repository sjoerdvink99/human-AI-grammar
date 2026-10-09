import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { parseIpynb } from "./notebook";
import { extractCellFeatures, matchCellRelevance } from "./process1";
import { composeTitleCandidates, runProcess2, type ModelSteps } from "./process2";
import { syncSlideWithNotebook } from "./process5";
import { slideFromTemplate, SLIDE_TEMPLATES } from "./templates";
import { validateBullets } from "../../server/prompts";
import { DEFAULT_SETTINGS } from "../components/SlideSettingsForm";

const nb = parseIpynb(JSON.parse(fs.readFileSync(new URL("../../public/sample.ipynb", import.meta.url), "utf8")), "sample");
const features = extractCellFeatures(nb);
const relevance = matchCellRelevance(features);
const idx = (n: number) => nb.cells[n - 1].id; // 1-based cell index

const fakeModel: ModelSteps = {
  gnnTitle: async () => "Training a Churn Classifier",
  t5Title: async () => "Train random forest",
  bullets: async ({ codeGroups }) => codeGroups.map((g) => ({ groupId: g.id, text: `does ${g.id}`, cellIds: g.cellIds })),
};

describe("process 1", () => {
  it("extracts defs and uses", () => {
    const f = features.find((x) => x.cellId === idx(4))!;
    expect(f.defines).toContain("df");
    expect(f.uses).toContain("pd");
    expect(f.imports).toEqual([]);
    expect(features[1].imports).toContain("pandas");
  });
  it("links cells through data dependencies", () => {
    const e = relevance.edges.find((x) => x.from === idx(2) && x.to === idx(4));
    expect(e?.vars).toContain("pd");
    const train = relevance.edges.find((x) => x.from === idx(11) && x.to === idx(12));
    expect(train?.vars).toEqual(expect.arrayContaining(["X_train", "y_train"]));
    expect(relevance.edges.some((x) => x.kind === "describes")).toBe(true);
  });
});

describe("process 2", () => {
  it("produces a slide with title candidates", async () => {
    const sel = { cellIds: [idx(10), idx(11), idx(12), idx(13)] };
    const r = await runProcess2(nb, relevance, sel, DEFAULT_SETTINGS, fakeModel);
    expect(r.titleCandidates[0].text).toBe("Training a Churn Classifier");
    expect(r.titleCandidates.map((c) => c.text)).toContain("Training the Model");
    expect(r.titleCandidates.map((c) => c.text)).toContain("Modelling");
    expect(r.slide.elements.find((e) => e.kind === "title")).toBeTruthy();
    expect(r.trace.codeGroups.length).toBe(1);
    expect(r.trace.cellGroups[0].label).toBe("result");
  });
  it("dedupes title candidates", () => {
    const c = composeTitleCandidates({ gnnTitle: "Loading the Data", t5Title: "loading the data", markdownTitle: "", templateTitles: ["Loading the Data"] });
    expect(c).toHaveLength(1);
    expect(c[0].sources).toEqual(["gnn", "t5", "template"]);
  });
  it("enforces bullet settings regardless of the model", () => {
    const groups = [{ id: "g1", cellIds: ["a"], code: "" }];
    const out = validateBullets(
      [{ groupId: "g1", text: "one two three four five six seven eight." }, { groupId: "zz", text: "- b" }, { groupId: "g1", text: "c" }],
      groups, { ...DEFAULT_SETTINGS, maxBullets: 2, maxWordsPerBullet: 5 });
    expect(out).toHaveLength(2);
    expect(out[0].text).toBe("one two three four five…");
    expect(out[1]).toMatchObject({ groupId: "g1", text: "b" });
  });
});

describe("process 4", () => {
  it("translates every template into a slide", () => {
    for (const t of SLIDE_TEMPLATES) expect(slideFromTemplate(t.id).elements).toHaveLength(t.regions.length);
  });
});

describe("process 5", () => {
  it("refreshes outputs and flags stale bullets", async () => {
    const sel = { cellIds: [idx(13)] };
    const { slide } = await runProcess2(nb, relevance, sel, { ...DEFAULT_SETTINGS, includeCode: true }, fakeModel);
    const nb2 = { ...nb, version: 2, cells: nb.cells.map((c) => (c.id === idx(13)
      ? { ...c, source: c.source + "\n# changed", outputs: [{ kind: "text" as const, text: "Accuracy: 0.9" }] } : c)) };
    const { slide: s3, report } = syncSlideWithNotebook(nb, nb2, slide, sel);
    expect(report.changedCells).toEqual([idx(13)]);
    const out = s3.elements.find((e) => e.kind === "outputText");
    expect(out && "text" in out && out.text).toBe("Accuracy: 0.9");
    const bullets = s3.elements.find((e) => e.kind === "bullets");
    expect(bullets?.kind === "bullets" && bullets.items.every((i) => i.stale)).toBe(true);
  });
});
