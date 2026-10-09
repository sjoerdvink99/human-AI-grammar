// Process 5: notebook_1 -> [human modify] -> notebook_2 ; slide_2 -> [tool modify] -> slide_3
import type { Cell, CellSelection, Notebook, Slide, SlideElement } from "../types";
import { sanitizeTableHtml } from "./notebook";

const cellKey = (c: Cell) => JSON.stringify([c.source, c.outputs]);

export function changedCellIds(before: Notebook, after: Notebook): string[] {
  const prev = new Map(before.cells.map((c) => [c.id, cellKey(c)]));
  return after.cells.filter((c) => prev.get(c.id) !== cellKey(c)).map((c) => c.id);
}

export interface SyncReport { updated: number; staleBullets: number; changedCells: string[] }

/**
 * [tool modify] Deterministically carry notebook changes into a slide: code and output elements
 * that came from changed cells are refreshed; bullets written from changed code are flagged stale
 * (they were model-generated, so they are not rewritten here; process 2 can be run again for that).
 * Only cells in `selection` (cell_selection_1) are considered.
 */
export function syncSlideWithNotebook(
  before: Notebook, after: Notebook, slide: Slide, selection: CellSelection,
): { slide: Slide; report: SyncReport } {
  const sel = new Set(selection.cellIds);
  const changed = new Set(changedCellIds(before, after).filter((id) => sel.has(id) || slide.sourceCellIds.includes(id)));
  const cells = new Map(after.cells.map((c) => [c.id, c]));
  let updated = 0, staleBullets = 0;
  const elements = slide.elements.flatMap((el): SlideElement[] => {
    if (!el.sourceCellIds.some((id) => changed.has(id))) return [el];
    switch (el.kind) {
      case "code": {
        const text = el.sourceCellIds.map((id) => cells.get(id)).filter((c) => c?.type === "code")
          .map((c) => c!.source).join("\n\n").split("\n").filter((l) => l.trim()).slice(0, 12).join("\n");
        if (text !== el.text) updated++;
        return [{ ...el, text }];
      }
      case "image": case "table": case "outputText": {
        const cell = cells.get(el.sourceCellIds[0]);
        if (!cell) { updated++; return []; } // cell deleted
        const want = el.kind === "outputText" ? "text" : el.kind;
        const out = cell.outputs.find((o) => o.kind === want) ?? cell.outputs.find((o) => o.kind !== "error");
        updated++;
        if (!out) return [];
        const base = { id: el.id, x: el.x, y: el.y, w: el.w, h: el.h, sourceCellIds: el.sourceCellIds };
        if (out.kind === "image") return [{ ...base, kind: "image", mime: out.mime, data: out.data }];
        if (out.kind === "table") return [{ ...base, kind: "table", html: sanitizeTableHtml(out.html) }];
        return [{ ...base, kind: "outputText", text: out.text.split("\n").slice(0, 14).join("\n") }];
      }
      case "bullets": {
        const items = el.items.map((it) => {
          const stale = it.cellIds.some((id) => changed.has(id));
          if (stale && !it.stale) staleBullets++;
          return stale ? { ...it, stale: true } : it;
        });
        return [{ ...el, items }];
      }
      default:
        return [el];
    }
  });
  return { slide: { ...slide, elements }, report: { updated, staleBullets, changedCells: [...changed] } };
}
