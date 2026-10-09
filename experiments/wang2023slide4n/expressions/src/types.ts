// Typed application state, named after the design's identifiers (without versions).

// ---------- notebook (artifact multimodal) ----------
export type CellOutput =
  | { kind: "text"; text: string }
  | { kind: "image"; mime: string; data: string } // base64
  | { kind: "table"; html: string }
  | { kind: "error"; text: string };

export interface Cell {
  id: string;
  type: "code" | "markdown";
  source: string;
  outputs: CellOutput[];
}

export interface Notebook {
  name: string;
  version: number; // notebook_1, notebook_2, ...
  cells: Cell[];
}

// ---------- cell_features (artifact record)* ----------
export interface CellFeatures {
  cellId: string;
  index: number;
  type: "code" | "markdown";
  defines: string[];
  uses: string[];
  imports: string[];
  calls: string[];
  outputKinds: CellOutput["kind"][];
  lineCount: number;
  headings: string[];
}

// ---------- cell_relevance (artifact graph) ----------
export interface RelevanceEdge {
  from: string;
  to: string;
  kind: "data" | "describes";
  vars: string[];
}
export interface CellRelevance {
  nodes: string[]; // cell ids in notebook order
  edges: RelevanceEdge[];
}

// ---------- cell_selection (selection record) ----------
export interface CellSelection {
  cellIds: string[];
}

// ---------- slide_settings (instruction record) ----------
export interface SlideSettings {
  audience: "technical" | "general" | "executive";
  maxBullets: number;
  maxWordsPerBullet: number;
  includeCode: boolean;
  includeOutputs: boolean;
  theme: "light" | "dark" | "academic";
}

// ---------- process 2 intermediates ----------
export interface SelectedCode { cellId: string; code: string }
export interface SelectedMarkdown { cellId: string; text: string }
export interface SelectedOutput { cellId: string; output: CellOutput }

export type TitleSource = "template" | "markdown" | "gnn" | "t5";
export interface TitleCandidate { text: string; sources: TitleSource[] }

export interface CodeGroup { id: string; cellIds: string[]; code: string }

export interface Bullet { groupId: string; text: string; cellIds: string[] }

export type NarrativeLabel = "setup" | "analysis" | "result";
export const NARRATIVE_LABELS: NarrativeLabel[] = ["setup", "analysis", "result"];
export interface CellGroup { groupId: string; cellIds: string[]; label: NarrativeLabel }

export interface NarrativeNode {
  kind: "slide" | "section" | "bullet" | "output";
  label?: NarrativeLabel;
  text?: string;
  output?: SelectedOutput;
  cellIds?: string[];
  children: NarrativeNode[];
}

// ---------- slide (artifact visual) ----------
export type SlideElement =
  | ElementBase & { kind: "title"; text: string }
  | ElementBase & { kind: "text"; text: string }
  | ElementBase & { kind: "bullets"; items: { text: string; cellIds: string[]; stale?: boolean }[] }
  | ElementBase & { kind: "code"; text: string }
  | ElementBase & { kind: "image"; mime: string; data: string }
  | ElementBase & { kind: "table"; html: string }
  | ElementBase & { kind: "outputText"; text: string };

export interface ElementBase {
  id: string;
  x: number; y: number; w: number; h: number; // percent of slide
  sourceCellIds: string[];
  placeholder?: string; // for template regions
}

export interface Slide {
  id: string;
  origin: "generated" | "manual";
  theme: SlideSettings["theme"];
  elements: SlideElement[];
  sourceCellIds: string[];
}

/** A slide in the deck with all its versions (slide_1, slide_2, slide_3, ...). */
export interface DeckEntry {
  id: string;
  versions: { slide: Slide; note: string; at: number }[];
  titleCandidates?: TitleCandidate[];
  cellSelection?: CellSelection;
  settings?: SlideSettings;
  trace?: Process2Trace;
}

// ---------- slide_templates (artifact spatial)* ----------
export interface TemplateRegion {
  role: "title" | "text" | "bullets" | "image" | "code";
  x: number; y: number; w: number; h: number;
  placeholder: string;
}
export interface SlideTemplate { id: string; name: string; regions: TemplateRegion[] }

/** Everything process 2 produced, kept for inspection. */
export interface Process2Trace {
  templateTitles: string[];
  markdownTitle: string;
  gnnTitle: string;
  t5Title: string;
  codeGroups: CodeGroup[];
  bulletPoints: Bullet[];
  cellGroups: CellGroup[];
  narrativeBackbone: NarrativeNode;
}
