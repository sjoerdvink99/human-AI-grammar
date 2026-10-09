import type {
  BulletGroup,
  CellGroupLabel,
  CellOutputRecord,
  NarrativeBackbone,
  SlideElement,
  TitleCandidate,
} from '../../shared/types';
import { newId } from '../../shared/templates';

const isVisual = (o: CellOutputRecord) => o.output.kind === 'image' || o.output.kind === 'table';
const SHORT_TEXT = 300;

// [tool assign]: bullet_points_1* + selected_outputs_1* + code_groups_1* -> cell_groups_1*
// Labels each piece of content with its group and the part of the slide it belongs to.
export function assignCellGroups(bullets: BulletGroup[], outputs: CellOutputRecord[]): CellGroupLabel[] {
  const labels: CellGroupLabel[] = [];
  for (const b of bullets) labels.push({ itemId: b.groupId, itemKind: 'bullets', groupId: b.groupId, part: 'explanation' });
  for (const o of outputs) {
    const group = bullets.find((b) => b.cellIds.includes(o.cellId));
    if (!group) continue;
    if (isVisual(o)) labels.push({ itemId: o.id, itemKind: 'output', groupId: group.groupId, part: 'evidence' });
    else if (o.output.kind === 'text' && o.output.text.trim().length > 0 && o.output.text.length <= SHORT_TEXT)
      labels.push({ itemId: o.id, itemKind: 'output', groupId: group.groupId, part: 'conclusion' });
    else labels.push({ itemId: o.id, itemKind: 'output', groupId: group.groupId, part: 'evidence' });
  }
  return labels;
}

// [tool compose]: cell_groups_1* -> narrative_backbone_1
// Groups appear in notebook order; each group's bullets are illustrated by its outputs; conclusions close the story.
export function composeNarrativeBackbone(bullets: BulletGroup[], labels: CellGroupLabel[]): NarrativeBackbone {
  const nodes: NarrativeBackbone['nodes'] = [];
  const edges: NarrativeBackbone['edges'] = [];
  let order = 0;
  let prevBullets: string | null = null;
  for (const b of bullets) {
    const bid = `bullets:${b.groupId}`;
    nodes.push({ id: bid, kind: 'bullets', groupId: b.groupId, part: 'explanation', order: order++ });
    if (prevBullets) edges.push({ from: prevBullets, to: bid, relation: 'next' });
    prevBullets = bid;
    for (const l of labels.filter((x) => x.groupId === b.groupId && x.part === 'evidence')) {
      const oid = `output:${l.itemId}`;
      nodes.push({ id: oid, kind: 'output', groupId: b.groupId, part: 'evidence', order: order++ });
      edges.push({ from: bid, to: oid, relation: 'illustrates' });
    }
  }
  for (const l of labels.filter((x) => x.part === 'conclusion')) {
    const oid = `output:${l.itemId}`;
    nodes.push({ id: oid, kind: 'output', groupId: l.groupId, part: 'conclusion', order: order++ });
    if (prevBullets) edges.push({ from: prevBullets, to: oid, relation: 'next' });
  }
  return { nodes, edges };
}

// [tool translate]: narrative_backbone_1 + bullet_points_1* + selected_outputs_1* -> slide_1
// Picks a layout from the amount of explanation and evidence, then positions elements (percent units).
export function renderSlide(
  backbone: NarrativeBackbone,
  bullets: BulletGroup[],
  outputs: CellOutputRecord[],
  titles: TitleCandidate[],
): { layout: string; elements: SlideElement[] } {
  const byId = new Map(outputs.map((o) => [o.id, o]));
  const ordered = [...backbone.nodes].sort((a, b) => a.order - b.order);
  const groupsInOrder = ordered.filter((n) => n.kind === 'bullets').map((n) => bullets.find((b) => b.groupId === n.groupId)!);
  const evidence = ordered.filter((n) => n.part === 'evidence').map((n) => byId.get(n.id.replace(/^output:/, ''))!);
  let visuals = evidence.filter(isVisual);
  // Long text outputs are only used when there is no visual evidence.
  if (!visuals.length) visuals = evidence.slice(0, 1);
  visuals = visuals.slice(0, 4);
  const conclusions = ordered.filter((n) => n.part === 'conclusion').map((n) => byId.get(n.id.replace(/^output:/, ''))!);

  const elements: SlideElement[] = [];
  elements.push({ id: newId(), type: 'title', text: titles[0]?.text ?? 'Untitled slide', x: 4, y: 3, w: 92, h: 12 });

  const bottom = conclusions.length ? 82 : 96;
  const bulletsEl = (g: BulletGroup[], x: number, y: number, w: number, h: number): SlideElement => ({
    id: newId(),
    type: 'bullets',
    bullets: g.flatMap((b) => b.bullets),
    sourceCellIds: g.flatMap((b) => b.cellIds),
    x,
    y,
    w,
    h,
  });
  const outEl = (o: CellOutputRecord, x: number, y: number, w: number, h: number): SlideElement => ({
    id: newId(),
    type: 'output',
    output: o.output,
    outputId: o.id,
    sourceCellIds: [o.cellId],
    x,
    y,
    w,
    h,
  });

  const top = 17;
  const avail = bottom - top;
  let layout: string;
  const groupVisuals = groupsInOrder.map((g) => visuals.filter((v) => g.cellIds.includes(v.cellId)));

  if (groupsInOrder.length === 2 && groupVisuals.every((v) => v.length >= 1) && visuals.length === 2) {
    layout = 'two-column-story';
    groupsInOrder.forEach((g, i) => {
      const x = i === 0 ? 4 : 52;
      elements.push(bulletsEl([g], x, top, 44, avail * 0.38));
      elements.push(outEl(groupVisuals[i][0], x, top + avail * 0.4, 44, avail * 0.6));
    });
  } else if (visuals.length === 0) {
    layout = 'bullets-only';
    elements.push(bulletsEl(groupsInOrder, 6, top, 88, avail));
  } else if (visuals.length === 1) {
    layout = 'bullets-visual';
    elements.push(bulletsEl(groupsInOrder, 4, top, 42, avail));
    elements.push(outEl(visuals[0], 49, top, 47, avail));
  } else if (visuals.length === 2) {
    layout = 'bullets-two-visuals';
    elements.push(bulletsEl(groupsInOrder, 4, top, 38, avail));
    elements.push(outEl(visuals[0], 45, top, 51, avail / 2 - 1));
    elements.push(outEl(visuals[1], 45, top + avail / 2 + 1, 51, avail / 2 - 1));
  } else {
    layout = 'bullets-visual-grid';
    elements.push(bulletsEl(groupsInOrder, 4, top, 92, avail * 0.32));
    const w = 92 / visuals.length;
    visuals.forEach((v, i) => elements.push(outEl(v, 4 + i * w, top + avail * 0.35, w - 1.5, avail * 0.65)));
  }

  if (conclusions.length) {
    elements.push({
      id: newId(),
      type: 'text',
      text: conclusions.map((c) => (c.output.kind === 'text' ? c.output.text.trim() : '')).join('  ·  '),
      sourceCellIds: conclusions.map((c) => c.cellId),
      x: 4,
      y: 84,
      w: 92,
      h: 12,
    });
  }
  return { layout, elements };
}
