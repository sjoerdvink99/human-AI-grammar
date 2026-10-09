import type { Slide, SlideElement, SlideTemplate } from './types';

// slide_templates_1: (artifact spatial)* — five predefined slide layouts.
export const SLIDE_TEMPLATES: SlideTemplate[] = [
  {
    id: 'title-only',
    name: 'Section title',
    regions: [
      { role: 'title', x: 8, y: 34, w: 84, h: 18 },
      { role: 'text', x: 8, y: 54, w: 84, h: 12 },
    ],
  },
  {
    id: 'title-bullets',
    name: 'Title + bullets',
    regions: [
      { role: 'title', x: 5, y: 4, w: 90, h: 13 },
      { role: 'bullets', x: 5, y: 20, w: 90, h: 74 },
    ],
  },
  {
    id: 'title-visual',
    name: 'Title + visual',
    regions: [
      { role: 'title', x: 5, y: 4, w: 90, h: 13 },
      { role: 'output', x: 15, y: 20, w: 70, h: 74 },
    ],
  },
  {
    id: 'bullets-visual',
    name: 'Bullets + visual',
    regions: [
      { role: 'title', x: 5, y: 4, w: 90, h: 13 },
      { role: 'bullets', x: 5, y: 20, w: 42, h: 74 },
      { role: 'output', x: 50, y: 20, w: 45, h: 74 },
    ],
  },
  {
    id: 'two-visuals',
    name: 'Comparison',
    regions: [
      { role: 'title', x: 5, y: 4, w: 90, h: 13 },
      { role: 'output', x: 5, y: 20, w: 43, h: 56 },
      { role: 'output', x: 52, y: 20, w: 43, h: 56 },
      { role: 'text', x: 5, y: 80, w: 90, h: 14 },
    ],
  },
];

let counter = 0;
export function newId(prefix = 'el'): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}-${Math.random().toString(36).slice(2, 6)}`;
}

// [tool translate]: template_choice_1 -> manual_slide_1
export function instantiateTemplate(templateId: string): Slide {
  const t = SLIDE_TEMPLATES.find((x) => x.id === templateId);
  if (!t) throw new Error(`Unknown template ${templateId}`);
  const elements: SlideElement[] = t.regions.map((r) => {
    const base = { id: newId(), x: r.x, y: r.y, w: r.w, h: r.h };
    switch (r.role) {
      case 'title':
        return { ...base, type: 'title', text: 'Click to edit title' };
      case 'bullets':
        return { ...base, type: 'bullets', bullets: ['First point', 'Second point'] };
      case 'text':
        return { ...base, type: 'text', text: 'Click to edit text' };
      case 'output':
        return {
          ...base,
          type: 'output',
          output: { kind: 'text', text: 'Placeholder — insert a plot or table from a selected cell' },
        };
    }
  });
  return { id: newId('slide'), kind: 'manual', version: 1, layout: t.id, elements };
}
