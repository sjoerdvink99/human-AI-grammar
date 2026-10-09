// Process 4: (slide_templates_1: artifact spatial)* -> [human select] -> template_choice_1
//            -> [tool translate] -> manual_slide_1
import type { Slide, SlideElement, SlideSettings, SlideTemplate } from "../types";
import { uid } from "./util";

export const SLIDE_TEMPLATES: SlideTemplate[] = [
  {
    id: "title-only", name: "Section title",
    regions: [
      { role: "title", x: 8, y: 35, w: 84, h: 18, placeholder: "Section title" },
      { role: "text", x: 8, y: 56, w: 84, h: 10, placeholder: "Subtitle" },
    ],
  },
  {
    id: "title-bullets", name: "Title + bullets",
    regions: [
      { role: "title", x: 5, y: 5, w: 90, h: 14, placeholder: "Slide title" },
      { role: "bullets", x: 5, y: 22, w: 90, h: 70, placeholder: "Point" },
    ],
  },
  {
    id: "bullets-image", name: "Bullets + figure",
    regions: [
      { role: "title", x: 5, y: 5, w: 90, h: 14, placeholder: "Slide title" },
      { role: "bullets", x: 5, y: 22, w: 42, h: 70, placeholder: "Point" },
      { role: "image", x: 50, y: 22, w: 45, h: 70, placeholder: "Figure" },
    ],
  },
  {
    id: "two-column", name: "Two columns",
    regions: [
      { role: "title", x: 5, y: 5, w: 90, h: 14, placeholder: "Slide title" },
      { role: "text", x: 5, y: 22, w: 43, h: 70, placeholder: "Left column" },
      { role: "text", x: 52, y: 22, w: 43, h: 70, placeholder: "Right column" },
    ],
  },
  {
    id: "code-explain", name: "Code + explanation",
    regions: [
      { role: "title", x: 5, y: 5, w: 90, h: 14, placeholder: "Slide title" },
      { role: "code", x: 5, y: 22, w: 50, h: 70, placeholder: "# code" },
      { role: "bullets", x: 58, y: 22, w: 37, h: 70, placeholder: "Explanation" },
    ],
  },
];

/** [tool translate] template_choice_1 -> manual_slide_1 */
export function slideFromTemplate(templateId: string, theme: SlideSettings["theme"] = "light"): Slide {
  const t = SLIDE_TEMPLATES.find((x) => x.id === templateId);
  if (!t) throw new Error(`Unknown template ${templateId}`);
  const elements: SlideElement[] = t.regions.map((r) => {
    const base = { id: uid(), x: r.x, y: r.y, w: r.w, h: r.h, sourceCellIds: [], placeholder: r.placeholder };
    switch (r.role) {
      case "title": return { ...base, kind: "title", text: "" };
      case "text": return { ...base, kind: "text", text: "" };
      case "code": return { ...base, kind: "code", text: "" };
      case "bullets": return { ...base, kind: "bullets", items: [{ text: "", cellIds: [] }] };
      case "image": return { ...base, kind: "image", mime: "", data: "" };
    }
  });
  return { id: uid(), origin: "manual", theme, elements, sourceCellIds: [] };
}
