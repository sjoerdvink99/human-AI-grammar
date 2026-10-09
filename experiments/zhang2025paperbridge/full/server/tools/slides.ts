// tool_3 compose: assemble slide drafts (processes 6, 7, 8) and the exported deck (process 9) with pptxgenjs.
import PptxGenJSImport from "pptxgenjs";
import { FRAMEWORK_INFO, type Perspective, type Slide } from "../../shared/types.ts";
import { slideLayout } from "../../shared/slideLayout.ts";
import { svgToPng } from "./svg.ts";

// pptxgenjs ships CJS; normalize the default export under ESM.
const PptxGenJS = ((PptxGenJSImport as unknown as { default?: unknown }).default ?? PptxGenJSImport) as typeof PptxGenJSImport;

const sid = () => `slide_${Math.random().toString(36).slice(2, 9)}`;

/** Processes 6 / 7: perspective + illustration → editable slide draft. */
export function composePerspectiveSlide(perspective: Perspective, illustrationSvg?: string): Slide {
  return {
    id: sid(),
    kind: perspective.source,
    title: `${perspective.source === "topdown" ? "Research narrative" : "My research narrative"} — ${FRAMEWORK_INFO[perspective.framework].label}`,
    framework: perspective.framework,
    contribution: perspective.contribution,
    clusters: perspective.clusters.map((c) => ({
      theme: c.theme,
      description: c.description,
      papers: c.paperIds.map((id) => perspective.paperTitles[id] ?? id),
    })),
    illustrationSvg,
    createdAt: Date.now(),
  };
}

/** Process 8: confirmed rationale → rationale slide. */
export function composeRationaleSlide(title: string, narration: string): Slide {
  return { id: sid(), kind: "rationale", title, narration, createdAt: Date.now() };
}

const COLORS = ["2F6FDE", "0E9F8E", "D9822B", "9B51E0", "D64545"];

/** Process 9: chosen slides → .pptx (every text is a normal, editable text box). */
export async function buildDeck(slides: Slide[]): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = "Research narrative";
  for (const s of slides) {
    const slide = pptx.addSlide();
    slide.background = { color: "FFFFFF" };
    const L = slideLayout(s);
    slide.addText(s.title, { ...L.title, fontSize: 26, bold: true, color: "1F2430", fontFace: "Calibri", fit: "shrink" });
    if (L.contribution && s.contribution)
      slide.addText(s.contribution, { ...L.contribution, fontSize: 16, color: "333A48", italic: true, fit: "shrink", valign: "top" });
    if (L.narration && s.narration)
      slide.addText(s.narration, { ...L.narration, fontSize: 18, color: "2A2F3A", valign: "top", fit: "shrink", paraSpaceAfter: 6 });
    for (const c of L.connectors) {
      const x = Math.min(c.from[0], c.to[0]);
      const y = Math.min(c.from[1], c.to[1]);
      slide.addShape("line", {
        x,
        y,
        w: Math.max(0.001, Math.abs(c.to[0] - c.from[0])),
        h: Math.max(0.001, Math.abs(c.to[1] - c.from[1])),
        flipH: c.to[0] < c.from[0],
        flipV: c.to[1] < c.from[1],
        line: { color: "8A93A6", width: 1.5, endArrowType: c.arrow ? "triangle" : undefined },
      });
    }
    (s.clusters ?? []).forEach((c, i) => {
      const b = L.clusters[i];
      if (!b) return;
      const color = COLORS[i % COLORS.length];
      slide.addShape("roundRect", { ...b, fill: { color: "F6F8FC" }, line: { color, width: 1.5 }, rectRadius: 0.08 });
      slide.addText(
        [
          { text: c.theme, options: { bold: true, fontSize: 14, color, breakLine: true } },
          { text: c.description, options: { fontSize: 10, color: "444B5A", breakLine: true } },
          ...c.papers.map((p) => ({ text: p, options: { fontSize: 8, color: "5C6578", bullet: true, breakLine: true } })),
        ],
        { x: b.x + 0.08, y: b.y + 0.06, w: b.w - 0.16, h: b.h - 0.12, valign: "top", fit: "shrink" },
      );
    });
    if (L.illustration && s.illustrationSvg) {
      const png = svgToPng(s.illustrationSvg);
      slide.addImage({ data: `image/png;base64,${png.toString("base64")}`, ...L.illustration });
    }
  }
  const out = await pptx.write({ outputType: "nodebuffer" });
  return out as Buffer;
}
