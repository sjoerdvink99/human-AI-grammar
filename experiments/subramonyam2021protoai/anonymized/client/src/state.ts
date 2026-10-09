// Application state. Each field is named after a design identifier.
import type {
  DataOperation, DictionaryEntry, EvaluationSpec, EvaluatorTemplate, FieldSelection, Layout, Table, TemplateSelection,
} from "../../shared/types.ts";

export interface TableVersion {
  version: number; // r5_<version>
  table: Table;
  source: string; // how this version was produced
  createdAt: string;
}

export interface ReviewNote {
  version: number; // which r5 version it was written against
  text: string;
  createdAt: string;
}

export interface AppState {
  datasetName: string;
  dataset: Table | null; // r2
  dictionary: DictionaryEntry[]; // r12
  templates: EvaluatorTemplate[]; // r1*
  selection: TemplateSelection; // r3
  spec: EvaluationSpec | null; // r4
  evaluated: TableVersion[]; // r5 versions (r5_1, r5_2, ...)
  currentVersion: number; // which r5 version is current
  fieldSelection: FieldSelection; // r6 (draft for the next/edited panel)
  editingPanelId: string | null;
  layout: Layout; // r7
  notes: ReviewNote[]; // r10
  operation: DataOperation; // r11
  preview: Table | null; // r5_2 candidate (result of tool execute, before human modify/commit)
}

export const emptyFieldSelection: FieldSelection = { mark: "bar", x: null, y: null, color: null, aggregate: "count" };
export const emptyOperation: DataOperation = {
  op: "filter", column: "", operator: "==", value: "", direction: "desc", newColumn: "", expression: "",
};

export const initialState: AppState = {
  datasetName: "",
  dataset: null,
  dictionary: [],
  templates: [],
  selection: null,
  spec: null,
  evaluated: [],
  currentVersion: 0,
  fieldSelection: emptyFieldSelection,
  editingPanelId: null,
  layout: { columns: 4, panels: [] },
  notes: [],
  operation: emptyOperation,
  preview: null,
};

export type Action =
  | { type: "loadDataset"; name: string; table: Table }
  | { type: "setDictionary"; dictionary: DictionaryEntry[] }
  | { type: "setTemplates"; templates: EvaluatorTemplate[] }
  | { type: "selectTemplate"; id: string; spec: EvaluationSpec }
  | { type: "setSpec"; spec: EvaluationSpec }
  | { type: "setEvaluated"; table: Table; source: string }
  | { type: "setFieldSelection"; fields: FieldSelection }
  | { type: "editPanel"; id: string | null }
  | { type: "setLayout"; layout: Layout }
  | { type: "addNote"; text: string }
  | { type: "deleteNote"; index: number }
  | { type: "setOperation"; operation: DataOperation }
  | { type: "setPreview"; table: Table | null }
  | { type: "commitPreview"; table: Table; source: string }
  | { type: "revertTo"; version: number }
  | { type: "reset" };

const now = () => new Date().toISOString();

export function currentTable(s: AppState): Table | null {
  return s.evaluated.find((v) => v.version === s.currentVersion)?.table ?? null;
}

export function reducer(s: AppState, a: Action): AppState {
  switch (a.type) {
    case "loadDataset":
      return {
        ...initialState,
        templates: s.templates,
        datasetName: a.name,
        dataset: a.table,
        dictionary: a.table.columns.map((c) => ({ column: c, type: "text", description: "" })),
      };
    case "setDictionary":
      return { ...s, dictionary: a.dictionary };
    case "setTemplates":
      return { ...s, templates: a.templates };
    case "selectTemplate":
      return { ...s, selection: a.id, spec: a.spec };
    case "setSpec":
      return { ...s, spec: a.spec };
    case "setEvaluated":
      // a fresh [model evaluate] produces a new r5_1 and starts a new history
      return {
        ...s,
        evaluated: [{ version: 1, table: a.table, source: a.source, createdAt: now() }],
        currentVersion: 1,
        preview: null,
        notes: [],
      };
    case "setFieldSelection":
      return { ...s, fieldSelection: a.fields };
    case "editPanel": {
      const p = s.layout.panels.find((x) => x.id === a.id);
      return { ...s, editingPanelId: a.id, fieldSelection: p ? p.fields : s.fieldSelection };
    }
    case "setLayout":
      return { ...s, layout: a.layout };
    case "addNote":
      return { ...s, notes: [...s.notes, { version: s.currentVersion, text: a.text, createdAt: now() }] };
    case "deleteNote":
      return { ...s, notes: s.notes.filter((_, i) => i !== a.index) };
    case "setOperation":
      return { ...s, operation: a.operation };
    case "setPreview":
      return { ...s, preview: a.table };
    case "commitPreview": {
      // [human modify] closes the loop: the edited result becomes the current r5, earlier versions kept
      const version = Math.max(0, ...s.evaluated.map((v) => v.version)) + 1;
      return {
        ...s,
        evaluated: [...s.evaluated, { version, table: a.table, source: a.source, createdAt: now() }],
        currentVersion: version,
        preview: null,
        operation: emptyOperation,
      };
    }
    case "revertTo":
      return { ...s, currentVersion: a.version, preview: null };
    case "reset":
      return { ...initialState, templates: s.templates };
  }
}

const KEY = "system-x-state-v1";

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...initialState, ...JSON.parse(raw), templates: [] };
  } catch { /* ignore */ }
  return initialState;
}

export function saveState(s: AppState) {
  try {
    const { templates: _t, ...rest } = s;
    localStorage.setItem(KEY, JSON.stringify(rest));
  } catch { /* quota exceeded: keep in memory only */ }
}
