// Deterministic [tool …] steps of the design.
import {
  SCENE_H, SCENE_W,
  type ArrangeOp, type LayoutRecord, type LayoutRegion, type ObjectRequest, type Rect, type RegionInstruction,
  type RegionRequest, type SceneObject, type SceneObjectRecord, type Style, type Visual, type ObjectRecord,
} from '../shared/types.ts';

let counter = 0;
export const uid = (p = 'id') => `${p}_${Date.now().toString(36)}_${(counter++).toString(36)}`;

export const normRect = (a: { x: number; y: number }, b: { x: number; y: number }): Rect => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y),
});

/** P1 tool translate: r6 records -> r7 visuals (rendering itself is ShapeSvg). */
export const recordsToVisuals = (records: ObjectRecord[]): Visual[] => records.map((r) => ({ ...r, id: uid('vis') }));

/** P1 tool compose: r1 + r8 + r3 -> r1 (visual placed into the selected region). */
export function composeIntoScene(scene: SceneObject[], visual: Visual, region: Rect): SceneObject[] {
  return [...scene, { id: uid('obj'), name: visual.name, category: visual.category, shapes: visual.shapes, ...region }];
}

/** P2 human compose: place a library visual at a drop point. */
export function placeVisualAt(scene: SceneObject[], visual: Visual, cx: number, cy: number, size = 160): SceneObject[] {
  return composeIntoScene(scene, visual, { x: cx - size / 2, y: cy - size / 2, w: size, h: size });
}

/** P3 / P6 tool translate: r15 records -> scene (r16 / r33). */
export const recordsToScene = (records: SceneObjectRecord[]): SceneObject[] =>
  records.map((r) => ({ ...r, id: uid('obj') }));

/** P4 tool translate: r20 records -> r21 regions + r22 labels. */
export const recordsToLayout = (records: LayoutRecord[]): LayoutRegion[] =>
  records.map((r) => ({ ...r, id: uid('reg') }));

/** P5 tool translate: r23 drawn region + r26 request -> r27 region + r28 label. */
export const requestToRegion = (rect: Rect, req: RegionRequest): LayoutRegion => ({ ...rect, id: uid('reg'), label: req.label, description: req.description });

/** P5 tool compose: r21* + r22* + r27 + r28 -> r29* + r30*. */
export const addRegion = (layout: LayoutRegion[], region: LayoutRegion): LayoutRegion[] => [...layout, region];

/** P6 tool compose: r29* + r30* + r31 -> r32 (instruction record)*. */
export const composeRegionInstructions = (layout: LayoutRegion[], style: Style): RegionInstruction[] =>
  layout.map((r) => ({ regionId: r.id, label: r.label, description: r.description, style, x: r.x, y: r.y, w: r.w, h: r.h }));

/** P6 closing tool translate: edited scene r33_2 -> layout r29 + r30 (boxes follow the edited objects). */
export function sceneToLayout(scene: SceneObject[], layout: LayoutRegion[]): LayoutRegion[] {
  const byRegion = new Map(scene.filter((o) => o.regionId).map((o) => [o.regionId!, o]));
  return layout.map((r) => {
    const o = byRegion.get(r.id);
    return o ? { ...r, x: o.x, y: o.y, w: o.w, h: o.h } : r;
  });
}

/** P7 tool translate: r5 record -> r34 read-back sentence. */
export function describeObjectRequest(r: ObjectRequest): string {
  const attrs = r.attributes.length ? `, ${r.attributes.join(', ')}` : '';
  return `Drawing ${r.count} ${r.count === 1 ? 'option' : 'options'} of ${r.subject}${attrs}, in a ${r.style} style.`;
}

/** P8 human compose: apply arrange op r37 to selected objects r38 in r36 -> r36_2. */
export function arrange(scene: SceneObject[], op: ArrangeOp, ids: string[]): SceneObject[] {
  const sel = scene.filter((o) => ids.includes(o.id));
  if (!sel.length) return scene;
  const minX = Math.min(...sel.map((o) => o.x)), maxX = Math.max(...sel.map((o) => o.x + o.w));
  const minY = Math.min(...sel.map((o) => o.y)), maxY = Math.max(...sel.map((o) => o.y + o.h));
  const upd = new Map<string, Partial<SceneObject>>();
  switch (op) {
    case 'align-left': sel.forEach((o) => upd.set(o.id, { x: minX })); break;
    case 'align-right': sel.forEach((o) => upd.set(o.id, { x: maxX - o.w })); break;
    case 'align-center': sel.forEach((o) => upd.set(o.id, { x: (minX + maxX) / 2 - o.w / 2 })); break;
    case 'align-top': sel.forEach((o) => upd.set(o.id, { y: minY })); break;
    case 'align-bottom': sel.forEach((o) => upd.set(o.id, { y: maxY - o.h })); break;
    case 'align-middle': sel.forEach((o) => upd.set(o.id, { y: (minY + maxY) / 2 - o.h / 2 })); break;
    case 'distribute-horizontal': {
      const s = [...sel].sort((a, b) => a.x - b.x);
      const gap = (maxX - minX - s.reduce((t, o) => t + o.w, 0)) / Math.max(1, s.length - 1);
      let x = minX;
      s.forEach((o) => { upd.set(o.id, { x }); x += o.w + gap; });
      break;
    }
    case 'distribute-vertical': {
      const s = [...sel].sort((a, b) => a.y - b.y);
      const gap = (maxY - minY - s.reduce((t, o) => t + o.h, 0)) / Math.max(1, s.length - 1);
      let y = minY;
      s.forEach((o) => { upd.set(o.id, { y }); y += o.h + gap; });
      break;
    }
    case 'same-size': {
      const { w, h } = sel[0];
      sel.forEach((o) => upd.set(o.id, { w, h }));
      break;
    }
    case 'bring-to-front':
      return [...scene.filter((o) => !ids.includes(o.id)), ...sel];
    case 'send-to-back':
      return [...sel, ...scene.filter((o) => !ids.includes(o.id))];
  }
  return scene.map((o) => (upd.has(o.id) ? { ...o, ...upd.get(o.id) } : o));
}

export const clampToScene = (r: Rect): Rect => ({
  ...r,
  x: Math.min(SCENE_W - 5, Math.max(-r.w + 5, r.x)),
  y: Math.min(SCENE_H - 5, Math.max(-r.h + 5, r.y)),
});
