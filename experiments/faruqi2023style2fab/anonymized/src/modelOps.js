// model modify~ : r1_2 + r4 + r6 + r7 -> r1_3
import { callModel } from './model.js';
import { normalizeLayout, rectGap } from './tools.js';
import { OBJECT_KINDS, ZONE_TYPES } from './zoneTypes.js';

const SYSTEM = `You are a spatial layout editor for 2D floor plans.
You receive a room layout (metres, origin top-left, x to the right, y downward; every object is an axis-aligned rectangle x,y,w,h),
the zones of objects it was decomposed into with a zone-type label for each, and an edit instruction from the user.
Return the complete edited layout as JSON. Rules:
- Keep every object the instruction does not ask to change, with the same id and values.
- Keep ids of moved or resized objects; give new objects new unique ids.
- Every object must stay fully inside the room (0 <= x, x+w <= width, 0 <= y, y+h <= height).
- Avoid overlapping objects (a rug may lie under other furniture).
- Use realistic furniture sizes and only the allowed kinds.
- Respect the zone labels: they say what each group of objects is used for.`;

export const MODIFY_SCHEMA = {
  type: 'object',
  properties: {
    objects: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' }, kind: { type: 'string' },
          x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' },
        },
        required: ['id', 'kind', 'x', 'y', 'w', 'h'],
      },
    },
  },
  required: ['objects'],
};

export function buildModifyPrompt(layout, zones, labels, instruction) {
  const typeName = Object.fromEntries(ZONE_TYPES.map((t) => [t.id, t.name]));
  const zoneLines = zones.map((z) => `- ${z.id} [${typeName[labels[z.id]] ?? 'unassigned'}] bbox=${JSON.stringify(z.bbox)} objects=${z.objectIds.join(', ')}`);
  const kinds = [...new Set([...OBJECT_KINDS, ...layout.objects.map((o) => o.kind)])];
  return [
    `Room: ${layout.width} m wide, ${layout.height} m deep.`,
    `Allowed object kinds: ${kinds.join(', ')}.`,
    `<layout>${JSON.stringify(layout)}</layout>`,
    `Zones and their labels:\n${zoneLines.join('\n')}`,
    `<instruction>${instruction}</instruction>`,
    'Return JSON {"objects":[{id,kind,x,y,w,h}, ...]} with the full edited object list.',
  ].join('\n\n');
}

/** Validate a model-proposed layout. Returns {layout, warnings} or throws. */
export function validateModifiedLayout(proposal, base) {
  if (!proposal || !Array.isArray(proposal.objects)) throw new Error('Model output has no objects array');
  const allowed = new Set([...OBJECT_KINDS, ...base.objects.map((o) => o.kind)]);
  const warnings = [];
  const objects = [];
  for (const o of proposal.objects) {
    const kind = String(o.kind ?? '').toLowerCase();
    if (!allowed.has(kind)) { warnings.push(`Dropped object "${o.id}" with unknown kind "${o.kind}"`); continue; }
    if (![o.x, o.y, o.w, o.h].every((v) => Number.isFinite(Number(v)))) { warnings.push(`Dropped object "${o.id}" with invalid geometry`); continue; }
    if (Number(o.x) < -1e-6 || Number(o.y) < -1e-6 || Number(o.x) + Number(o.w) > base.width + 1e-6 || Number(o.y) + Number(o.h) > base.height + 1e-6)
      warnings.push(`Moved "${o.id}" back inside the room`);
    objects.push({ ...o, kind });
  }
  if (!objects.length && base.objects.length) throw new Error('Model returned an empty layout');
  const layout = normalizeLayout({ width: base.width, height: base.height, unit: 'm', objects });
  const soft = new Set(['rug']);
  for (let i = 0; i < layout.objects.length; i++)
    for (let j = i + 1; j < layout.objects.length; j++) {
      const a = layout.objects[i], b = layout.objects[j];
      if (soft.has(a.kind) || soft.has(b.kind)) continue;
      const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (overlapX > 0.05 && overlapY > 0.05 && rectGap(a, b) === 0) warnings.push(`"${a.id}" overlaps "${b.id}"`);
    }
  return { layout, warnings };
}

export async function modifyLayout(layout, zones, labels, instruction) {
  const text = String(instruction ?? '').trim();
  if (!text) throw new Error('Instruction is empty');
  const prompt = buildModifyPrompt(layout, zones, labels, text);
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const out = await callModel({ system: SYSTEM, prompt, schema: MODIFY_SCHEMA });
      return validateModifiedLayout(out, layout);
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}
