import type { Cell, CellOutput, CellSelection, Notebook, Slide, SlideElement } from '../../shared/types';
import { newId } from '../../shared/templates';
import { analyzeCode } from './features';

export const serializeOutput = (o: CellOutput) => JSON.stringify(o);

export function snapshotCells(cells: Cell[], selection: CellSelection) {
  const snapshot: Record<string, string> = {};
  const outputSnapshot: Record<string, string[]> = {};
  for (const id of selection.cellIds) {
    const c = cells.find((x) => x.id === id);
    if (!c) continue;
    snapshot[id] = c.source;
    outputSnapshot[id] = c.outputs.map(serializeOutput);
  }
  return { snapshot, outputSnapshot };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NUM = /-?\d+(?:\.\d+)?%?/g;

/**
 * [tool modify]: notebook_2 + slide_2 + cell_selection_1 -> slide_3
 * Deterministically refreshes a linked slide from changed source cells, keeping the user's layout and edits:
 *  - output elements are replaced with the cell's current output at the same index (removed if gone);
 *  - outputs that are new in a linked cell are added in a free area;
 *  - a one-to-one identifier rename in a linked cell is propagated into slide text;
 *  - numbers that changed in a short text output are propagated into slide text where they were quoted.
 */
export function refreshLinkedSlide(notebook: Notebook, slide: Slide, selection: CellSelection): { slide: Slide; changes: string[] } {
  if (!slide.link) throw new Error('Slide is not linked to notebook cells');
  const changes: string[] = [];
  const cells = new Map(notebook.cells.map((c) => [c.id, c]));
  const replacements: [RegExp, string, string][] = [];
  let elements: SlideElement[] = slide.elements.map((e) => ({ ...e }) as SlideElement);

  for (const cellId of selection.cellIds) {
    const cell = cells.get(cellId);
    const oldSource = slide.link.snapshot[cellId];
    const oldOutputs = slide.link.outputSnapshot[cellId] ?? [];
    if (!cell) {
      const before = elements.length;
      elements = elements.filter((e) => !(e.type === 'output' && e.sourceCellIds?.includes(cellId)));
      if (elements.length < before) changes.push(`Removed outputs of deleted cell ${cellId}`);
      continue;
    }

    // identifier renames
    if (oldSource !== undefined && oldSource !== cell.source && cell.type === 'code') {
      const a = analyzeCode(oldSource);
      const b = analyzeCode(cell.source);
      const removed = a.defined.filter((x) => !b.defined.includes(x));
      const added = b.defined.filter((x) => !a.defined.includes(x));
      if (removed.length === 1 && added.length === 1) {
        replacements.push([new RegExp(`\\b${escapeRe(removed[0])}\\b`, 'g'), added[0], `Renamed ${removed[0]} → ${added[0]}`]);
      }
    }

    // outputs
    const newOutputs = cell.outputs;
    elements = elements.flatMap((e) => {
      if (e.type !== 'output' || !e.outputId?.startsWith(`${cellId}:`)) return [e];
      const idx = Number(e.outputId.split(':').pop());
      const next = newOutputs[idx];
      if (!next) {
        changes.push(`Removed output ${idx + 1} of a linked cell (no longer produced)`);
        return [];
      }
      if (serializeOutput(next) !== serializeOutput(e.output)) {
        changes.push(`Updated output ${idx + 1} of a linked cell`);
        // numbers in short text outputs
        if (e.output.kind === 'text' && next.kind === 'text') pushNumberReplacements(e.output.text, next.text, replacements);
        return [{ ...e, output: next }];
      }
      return [e];
    });
    // text outputs rendered into text elements (conclusions)
    newOutputs.forEach((o, idx) => {
      const old = oldOutputs[idx];
      if (old && old !== serializeOutput(o) && o.kind === 'text') {
        const prev = JSON.parse(old) as CellOutput;
        if (prev.kind === 'text') pushNumberReplacements(prev.text, o.text, replacements);
      }
    });
    // brand-new outputs
    newOutputs.slice(oldOutputs.length).forEach((o, k) => {
      const idx = oldOutputs.length + k;
      if (o.kind === 'text') return;
      elements.push({ id: newId(), type: 'output', output: o, outputId: `${cellId}:${idx}`, sourceCellIds: [cellId], x: 62, y: 55, w: 34, h: 38 });
      changes.push(`Added new output ${idx + 1} of a linked cell`);
    });
  }

  if (replacements.length) {
    const apply = (t: string) => replacements.reduce((acc, [re, to]) => acc.replace(re, to), t);
    elements = elements.map((e) => {
      if (e.type === 'title' || e.type === 'text') return { ...e, text: apply(e.text) };
      if (e.type === 'bullets') return { ...e, bullets: e.bullets.map(apply) };
      return e;
    });
    changes.push(...new Set(replacements.map((r) => r[2])));
  }

  const { snapshot, outputSnapshot } = snapshotCells(notebook.cells, selection);
  return {
    slide: { ...slide, version: slide.version + 1, elements, link: { ...slide.link, snapshot, outputSnapshot } },
    changes: changes.length ? changes : ['Slide already matches the notebook'],
  };
}

function pushNumberReplacements(oldText: string, newText: string, out: [RegExp, string, string][]) {
  const a = oldText.match(NUM) ?? [];
  const b = newText.match(NUM) ?? [];
  if (a.length !== b.length) return;
  a.forEach((x, i) => {
    if (x !== b[i]) out.push([new RegExp(`(?<![\\d.])${escapeRe(x)}(?![\\d])`, 'g'), b[i], `Updated value ${x} → ${b[i]}`]);
  });
}
