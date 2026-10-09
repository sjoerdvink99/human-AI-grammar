// Pure questionnaire operations used by human modify steps. Each returns a new questionnaire version.
import { newId, type Cell, type CellRef, type Questionnaire, type Section } from "../../shared/schemas";

const clone = (q: Questionnaire): Questionnaire => structuredClone(q);

export function setTitle(q: Questionnaire, title: string): Questionnaire {
  return { ...clone(q), title };
}

export function updateSection(q: Questionnaire, sectionId: string, patch: Partial<Section>): Questionnaire {
  const n = clone(q);
  n.sections = n.sections.map((s) => (s.id === sectionId ? { ...s, ...patch } : s));
  return n;
}

export function addSection(q: Questionnaire, title = "New section"): Questionnaire {
  const n = clone(q);
  n.sections.push({ id: newId("s"), title, cells: [] });
  return n;
}

export function deleteSection(q: Questionnaire, sectionId: string): Questionnaire {
  const n = clone(q);
  n.sections = n.sections.filter((s) => s.id !== sectionId);
  return n;
}

export function moveSection(q: Questionnaire, sectionId: string, dir: -1 | 1): Questionnaire {
  const n = clone(q);
  const i = n.sections.findIndex((s) => s.id === sectionId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= n.sections.length) return q;
  [n.sections[i], n.sections[j]] = [n.sections[j], n.sections[i]];
  return n;
}

export function updateCell(q: Questionnaire, ref: CellRef, patch: Partial<Cell>): Questionnaire {
  const n = clone(q);
  const s = n.sections.find((x) => x.id === ref.sectionId);
  if (!s) return q;
  s.cells = s.cells.map((c) => (c.id === ref.cellId ? { ...c, ...patch } : c));
  return n;
}

export function addCell(q: Questionnaire, sectionId: string, cell: Omit<Cell, "id">, afterCellId?: string): { q: Questionnaire; id: string } {
  const n = clone(q);
  const s = n.sections.find((x) => x.id === sectionId);
  const id = newId("c");
  if (!s) return { q, id };
  const at = afterCellId ? s.cells.findIndex((c) => c.id === afterCellId) + 1 : s.cells.length;
  s.cells.splice(at > 0 ? at : s.cells.length, 0, { ...cell, id });
  return { q: n, id };
}

export function deleteCell(q: Questionnaire, ref: CellRef): Questionnaire {
  const n = clone(q);
  const s = n.sections.find((x) => x.id === ref.sectionId);
  if (!s) return q;
  s.cells = s.cells.filter((c) => c.id !== ref.cellId);
  return n;
}

/** Move a cell up/down; at a section edge it moves into the neighbouring section. */
export function moveCell(q: Questionnaire, ref: CellRef, dir: -1 | 1): { q: Questionnaire; ref: CellRef } {
  const n = clone(q);
  const si = n.sections.findIndex((s) => s.id === ref.sectionId);
  if (si < 0) return { q, ref };
  const cells = n.sections[si].cells;
  const ci = cells.findIndex((c) => c.id === ref.cellId);
  const cj = ci + dir;
  if (cj >= 0 && cj < cells.length) {
    [cells[ci], cells[cj]] = [cells[cj], cells[ci]];
    return { q: n, ref };
  }
  const sj = si + dir;
  if (sj < 0 || sj >= n.sections.length) return { q, ref };
  const [cell] = cells.splice(ci, 1);
  if (dir < 0) n.sections[sj].cells.push(cell);
  else n.sections[sj].cells.unshift(cell);
  return { q: n, ref: { sectionId: n.sections[sj].id, cellId: cell.id } };
}
