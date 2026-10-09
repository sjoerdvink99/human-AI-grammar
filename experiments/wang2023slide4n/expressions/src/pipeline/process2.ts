// Process 2: selected cells + slide_settings_1 -> slide_1 + title_candidates_1*
import type {
  Bullet, CellGroup, CellRelevance, CellSelection, CodeGroup, NarrativeLabel, NarrativeNode, Notebook,
  Process2Trace, SelectedCode, SelectedMarkdown, SelectedOutput, Slide, SlideElement, SlideSettings,
  TitleCandidate, TitleSource,
} from "../types";
import { NARRATIVE_LABELS } from "../types";
import { TITLE_RULES } from "./titleTemplates";
import { uid, uniq } from "./util";
import { sanitizeTableHtml } from "./notebook";

// ---------- [tool extract] ----------
export function extractSelected(notebook: Notebook, selection: CellSelection) {
  const ids = new Set(selection.cellIds);
  const cells = notebook.cells.filter((c) => ids.has(c.id)); // notebook order
  const selectedCode: SelectedCode[] = cells.filter((c) => c.type === "code" && c.source.trim())
    .map((c) => ({ cellId: c.id, code: c.source }));
  const selectedMarkdown: SelectedMarkdown[] = cells.filter((c) => c.type === "markdown" && c.source.trim())
    .map((c) => ({ cellId: c.id, text: c.source }));
  const selectedOutputs: SelectedOutput[] = cells.flatMap((c) =>
    c.type === "code" ? c.outputs.filter((o) => o.kind !== "error").map((output) => ({ cellId: c.id, output })) : [],
  );
  return { selectedCode, selectedMarkdown, selectedOutputs };
}

// ---------- [tool match] ----------
export function matchTemplateTitles(selectedCode: SelectedCode[]): string[] {
  const all = selectedCode.map((c) => c.code).join("\n");
  return TITLE_RULES.filter((r) => r.pattern.test(all)).map((r) => r.title);
}

// ---------- [tool extract] markdown_title ----------
export function extractMarkdownTitle(selectedMarkdown: SelectedMarkdown[]): string {
  for (const m of selectedMarkdown) {
    const h = m.text.match(/^#{1,6}\s+(.+)$/m);
    if (h) return cleanTitle(h[1]);
  }
  const first = selectedMarkdown[0]?.text.replace(/[#*_`>]/g, "").trim();
  if (!first) return "";
  const sentence = first.split(/(?<=[.!?])\s|\n/)[0];
  return cleanTitle(sentence.split(/\s+/).slice(0, 10).join(" "));
}

export function cleanTitle(s: string): string {
  return s.replace(/[*_`#]/g, "").replace(/^["'\s]+|["'.\s]+$/g, "").replace(/\s+/g, " ").trim();
}

// ---------- [tool compose] title_candidates ----------
export function composeTitleCandidates(parts: {
  gnnTitle: string; t5Title: string; markdownTitle: string; templateTitles: string[];
}): TitleCandidate[] {
  const ordered: [string, TitleSource][] = [
    [parts.gnnTitle, "gnn"], [parts.t5Title, "t5"], [parts.markdownTitle, "markdown"],
    ...parts.templateTitles.map((t) => [t, "template"] as [string, TitleSource]),
  ];
  const out: TitleCandidate[] = [];
  for (const [raw, src] of ordered) {
    const text = cleanTitle(raw ?? "");
    if (!text) continue;
    const existing = out.find((c) => c.text.toLowerCase() === text.toLowerCase());
    if (existing) existing.sources = uniq([...existing.sources, src]);
    else out.push({ text, sources: [src] });
  }
  return out;
}

// ---------- [tool compose] code_groups: connected components of cell_relevance among selected code ----------
export function composeCodeGroups(selectedCode: SelectedCode[], relevance: CellRelevance): CodeGroup[] {
  const ids = selectedCode.map((c) => c.cellId);
  const parent = new Map(ids.map((i) => [i, i]));
  const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
  for (const e of relevance.edges)
    if (e.kind === "data" && parent.has(e.from) && parent.has(e.to)) parent.set(find(e.from), find(e.to));
  const groups = new Map<string, SelectedCode[]>();
  for (const c of selectedCode) groups.set(find(c.cellId), [...(groups.get(find(c.cellId)) ?? []), c]);
  // order groups by first cell position
  return [...groups.values()]
    .sort((a, b) => ids.indexOf(a[0].cellId) - ids.indexOf(b[0].cellId))
    .map((cells, i) => ({ id: `g${i + 1}`, cellIds: cells.map((c) => c.cellId), code: cells.map((c) => c.code).join("\n\n") }));
}

// ---------- [tool assign] cell_groups: narrative label per group ----------
export function assignCellGroups(codeGroups: CodeGroup[], selectedOutputs: SelectedOutput[]): CellGroup[] {
  return codeGroups.map((g) => {
    const outs = selectedOutputs.filter((o) => g.cellIds.includes(o.cellId));
    let label: NarrativeLabel = "analysis";
    const visualOut = outs.some((o) => o.output.kind === "image" || o.output.kind === "table");
    if (visualOut || /\b(score|accuracy|report|confusion_matrix|savefig|plt\.show|print)\s*\(/.test(g.code)) label = "result";
    else if (/^\s*(import|from)\s|\bread_\w+\s*\(|\b(dropna|fillna|train_test_split)\s*\(/m.test(g.code)) label = "setup";
    if (!NARRATIVE_LABELS.includes(label)) label = "analysis"; // keep within the fixed set
    return { groupId: g.id, cellIds: g.cellIds, label };
  });
}

// ---------- [tool compose] narrative_backbone ----------
export function composeNarrativeBackbone(
  bullets: Bullet[], selectedOutputs: SelectedOutput[], cellGroups: CellGroup[],
): NarrativeNode {
  const sections: NarrativeNode[] = NARRATIVE_LABELS.map((label) => {
    const groups = cellGroups.filter((g) => g.label === label);
    const gIds = new Set(groups.map((g) => g.groupId));
    const cellIds = new Set(groups.flatMap((g) => g.cellIds));
    return {
      kind: "section" as const, label, cellIds: [...cellIds],
      children: [
        ...bullets.filter((b) => gIds.has(b.groupId))
          .map((b) => ({ kind: "bullet" as const, text: b.text, cellIds: b.cellIds, children: [] })),
        ...selectedOutputs.filter((o) => cellIds.has(o.cellId))
          .map((o) => ({ kind: "output" as const, output: o, cellIds: [o.cellId], children: [] })),
      ],
    };
  }).filter((s) => s.children.length > 0);
  return { kind: "slide", children: sections };
}

const outputRank = (o: SelectedOutput) => ({ image: 0, table: 1, text: 2, error: 3 })[o.output.kind];

export function outputToElement(o: SelectedOutput, box: { x: number; y: number; w: number; h: number }): SlideElement {
  const base = { id: uid(), ...box, sourceCellIds: [o.cellId] };
  const out = o.output;
  if (out.kind === "image") return { ...base, kind: "image", mime: out.mime, data: out.data };
  if (out.kind === "table") return { ...base, kind: "table", html: sanitizeTableHtml(out.html) };
  return { ...base, kind: "outputText", text: out.text.split("\n").slice(0, 14).join("\n") };
}

// ---------- [tool translate] narrative_backbone -> slide_1 ----------
export function translateToSlide(
  backbone: NarrativeNode, titleCandidates: TitleCandidate[], codeGroups: CodeGroup[], settings: SlideSettings,
): Slide {
  const bulletNodes = backbone.children.flatMap((s) => s.children.filter((c) => c.kind === "bullet"));
  const outputs = settings.includeOutputs
    ? backbone.children.flatMap((s) => s.children.filter((c) => c.kind === "output").map((c) => c.output!))
        .filter((o) => !(o.output.kind === "text" && !o.output.text.trim()))
        .sort((a, b) => outputRank(a) - outputRank(b)).slice(0, 2)
    : [];
  const allCellIds = uniq(codeGroups.flatMap((g) => g.cellIds));
  const elements: SlideElement[] = [
    { id: uid(), kind: "title", text: titleCandidates[0]?.text ?? "Untitled", x: 5, y: 4, w: 90, h: 13, sourceCellIds: allCellIds },
  ];
  const hasSide = outputs.length > 0;
  const leftW = hasSide ? 45 : 90;
  const codeH = settings.includeCode ? 30 : 0;
  elements.push({
    id: uid(), kind: "bullets", x: 5, y: 19, w: leftW, h: 76 - codeH - (codeH ? 2 : 0), sourceCellIds: allCellIds,
    items: bulletNodes.map((b) => ({ text: b.text!, cellIds: b.cellIds ?? [] })),
  });
  if (settings.includeCode) {
    const code = codeGroups.map((g) => g.code).join("\n\n").split("\n").filter((l) => l.trim()).slice(0, 12).join("\n");
    elements.push({ id: uid(), kind: "code", text: code, x: 5, y: 95 - codeH, w: leftW, h: codeH, sourceCellIds: allCellIds });
  }
  outputs.forEach((o, i) => {
    const h = 76 / outputs.length;
    elements.push(outputToElement(o, { x: 52, y: 19 + i * h, w: 43, h: h - (outputs.length > 1 ? 2 : 0) }));
  });
  return { id: uid(), origin: "generated", theme: settings.theme, elements, sourceCellIds: allCellIds };
}

// ---------- model steps are injected so the provider (and tests) can swap them ----------
export interface ModelSteps {
  gnnTitle(input: { code: SelectedCode[]; relevance: CellRelevance; settings: SlideSettings }): Promise<string>;
  t5Title(input: { code: SelectedCode[]; settings: SlideSettings }): Promise<string>;
  bullets(input: { codeGroups: CodeGroup[]; outputs: SelectedOutput[]; settings: SlideSettings }): Promise<Bullet[]>;
}

export type StepName =
  | "extract" | "matchTemplates" | "markdownTitle" | "gnnTitle" | "t5Title" | "composeTitles"
  | "codeGroups" | "bullets" | "assign" | "backbone" | "translate";

/** Run process 2 end-to-end. `onStep` reports progress for the loading UI. */
export async function runProcess2(
  notebook: Notebook, relevance: CellRelevance, selection: CellSelection, settings: SlideSettings,
  model: ModelSteps, onStep: (s: StepName, status: "start" | "done") => void = () => {},
): Promise<{ slide: Slide; titleCandidates: TitleCandidate[]; trace: Process2Trace }> {
  const step = async <T,>(name: StepName, fn: () => T | Promise<T>) => {
    onStep(name, "start"); const r = await fn(); onStep(name, "done"); return r;
  };
  const { selectedCode, selectedMarkdown, selectedOutputs } = await step("extract", () => extractSelected(notebook, selection));
  if (selectedCode.length === 0 && selectedMarkdown.length === 0) throw new Error("The selection has no non-empty cells.");
  const templateTitles = await step("matchTemplates", () => matchTemplateTitles(selectedCode));
  const markdownTitle = await step("markdownTitle", () => extractMarkdownTitle(selectedMarkdown));
  // model_1 and model_2 are independent: run them concurrently.
  const [gnnTitle, t5Title] = selectedCode.length
    ? await Promise.all([
        step("gnnTitle", () => model.gnnTitle({ code: selectedCode, relevance, settings })),
        step("t5Title", () => model.t5Title({ code: selectedCode, settings })),
      ])
    : ["", ""];
  const titleCandidates = await step("composeTitles", () =>
    composeTitleCandidates({ gnnTitle, t5Title, markdownTitle, templateTitles }));
  const codeGroups = await step("codeGroups", () => composeCodeGroups(selectedCode, relevance));
  const bulletPoints = codeGroups.length
    ? await step("bullets", () => model.bullets({ codeGroups, outputs: selectedOutputs, settings }))
    : selectedMarkdown.map((m) => ({ groupId: "md", text: cleanTitle(m.text.split("\n").find((l) => l.trim() && !l.startsWith("#")) ?? m.text), cellIds: [m.cellId] }));
  const cellGroups = await step("assign", () => assignCellGroups(codeGroups, selectedOutputs));
  if (!codeGroups.length) cellGroups.push({ groupId: "md", cellIds: selectedMarkdown.map((m) => m.cellId), label: "analysis" });
  const narrativeBackbone = await step("backbone", () => composeNarrativeBackbone(bulletPoints, selectedOutputs, cellGroups));
  const slide = await step("translate", () => translateToSlide(narrativeBackbone, titleCandidates, codeGroups, settings));
  return {
    slide, titleCandidates,
    trace: { templateTitles, markdownTitle, gnnTitle, t5Title, codeGroups, bulletPoints, cellGroups, narrativeBackbone },
  };
}
