// Typed representations from design.json. Names follow the design identifiers (without version).
import { z } from "zod";

// ---------- project_context (instruction record) ----------
export const GUIDE_TYPES = ["survey", "interview guide", "conversation guide"] as const;
export const MODES = ["online", "in person", "phone", "mixed"] as const;

export const ProjectContext = z.object({
  title: z.string(),
  guideType: z.enum(GUIDE_TYPES),
  goals: z.string(), // engagement goals
  decisions: z.string(), // decisions the results will inform
  community: z.string(), // who will respond
  mode: z.enum(MODES), // logistics
  targetMinutes: z.number().int().min(1).max(240), // logistics
  logistics: z.string(), // other logistics: timing, setting, languages
});
export type ProjectContext = z.infer<typeof ProjectContext>;

/** Context-setting questions shown on the launch page. Free-text ones can get detail suggestions (process 1). */
export const CONTEXT_QUESTIONS: { key: keyof ProjectContext; label: string; help: string; long: boolean }[] = [
  { key: "title", label: "Project title", help: "A short name for this engagement.", long: false },
  { key: "goals", label: "What are the goals of this engagement?", help: "What do you want to learn and why now?", long: true },
  { key: "decisions", label: "What decisions will the results inform?", help: "Who will use the results, and for what?", long: true },
  { key: "community", label: "Who is the community you want to hear from?", help: "Demographics, neighbourhoods, groups, accessibility needs.", long: true },
  { key: "logistics", label: "Project logistics", help: "Where and when it happens, languages, incentives, who facilitates.", long: true },
];

// ---------- context_suggestions (artifact language)* ----------
export const ContextSuggestions = z.object({
  suggestions: z.array(z.string().min(1)).min(1).max(5),
});

// ---------- questionnaire (artifact record) ----------
export const RESPONSE_FORMATS = ["open", "single choice", "multiple choice", "scale", "yes/no"] as const;
export type ResponseFormat = (typeof RESPONSE_FORMATS)[number];

export const Cell = z.object({
  id: z.string(),
  kind: z.enum(["text", "question"]),
  text: z.string(),
  format: z.enum(RESPONSE_FORMATS).optional(),
  options: z.array(z.string()).optional(),
  timeEstimateSec: z.number().min(0).optional(),
  explanation: z.string().optional(),
});
export type Cell = z.infer<typeof Cell>;

export const Section = z.object({ id: z.string(), title: z.string(), cells: z.array(Cell) });
export type Section = z.infer<typeof Section>;

export const Questionnaire = z.object({ title: z.string(), sections: z.array(Section) });
export type Questionnaire = z.infer<typeof Questionnaire>;

/** Shape the model returns for a draft; ids are assigned in code afterwards. */
export const DraftCell = z.object({
  kind: z.enum(["text", "question"]),
  text: z.string().min(1),
  format: z.enum(RESPONSE_FORMATS).optional(),
  options: z.array(z.string()).optional(),
  timeEstimateSec: z.number().min(0).optional(),
  explanation: z.string().optional(),
});
export const QuestionnaireDraft = z.object({
  title: z.string().min(1),
  sections: z
    .array(z.object({ title: z.string().min(1), cells: z.array(DraftCell).min(1) }))
    .min(1),
});

// ---------- selections ----------
export const CellRef = z.object({ sectionId: z.string(), cellId: z.string() });
export type CellRef = z.infer<typeof CellRef>; // reword_target, custom_reword_target, check_target

// ---------- rewordings / custom_rewordings (artifact language)* ----------
export const Rewordings = z.object({ alternatives: z.array(z.string().min(1)).length(3) });

// ---------- quality checks (process 6) ----------
export const QUALITY_DIMENSIONS = ["readability", "bias", "specificity"] as const;
export type QualityDimension = (typeof QUALITY_DIMENSIONS)[number];

/** Output of one classification prompt. */
export const QualityClassification = z.object({ flagged: z.boolean(), rationale: z.string() });

/** quality_checks (evaluation record) */
export type QualityChecks = Record<QualityDimension, { flagged: boolean }>;

/** Rationale item: raw_rationales / rationales (evaluation language)* — one per flagged dimension. */
export type Rationale = { dimension: QualityDimension; text: string };

export const ExplainedRationales = z.object({
  explanations: z.array(z.object({ dimension: z.enum(QUALITY_DIMENSIONS), explanation: z.string().min(1) })),
});

export type QualityCheckResult = {
  target: CellRef;
  questionText: string;
  quality_checks: QualityChecks;
  raw_rationales: Rationale[];
  rationales: Rationale[];
};

// ---------- check_rewordings (artifact record)* ----------
export const CheckRewording = z.object({
  text: z.string().min(1),
  addresses: z.array(z.enum(QUALITY_DIMENSIONS)).min(1),
  explanation: z.string(),
});
export type CheckRewording = z.infer<typeof CheckRewording>;
export const CheckRewordings = z.object({ alternatives: z.array(CheckRewording).length(3) });

// ---------- topics (label language)* and topic_assignments (label record)* ----------
export const Topics = z.object({ topics: z.array(z.string().min(1)).min(3).max(10) });
export const TopicAssignment = z.object({ cellId: z.string(), topics: z.array(z.string()) });
export type TopicAssignment = z.infer<typeof TopicAssignment>;
export const TopicAssignments = z.object({ assignments: z.array(TopicAssignment) });

// ---------- addition_suggestions (artifact record)* ----------
export const AdditionSuggestion = z.object({
  text: z.string().min(1),
  format: z.enum(RESPONSE_FORMATS),
  options: z.array(z.string()).optional(),
  explanation: z.string(),
  timeEstimateSec: z.number().min(0),
  sectionId: z.string(),
});
export type AdditionSuggestion = z.infer<typeof AdditionSuggestion>;
export const AdditionSuggestions = z.object({ suggestions: z.array(AdditionSuggestion).min(1).max(5) });

// ---------- deletion_suggestions (evaluation record)* ----------
export const DeletionSuggestion = z.object({
  cellId: z.string(),
  reason: z.string(),
  timeSavedSec: z.number().min(0),
});
export type DeletionSuggestion = z.infer<typeof DeletionSuggestion>;
export const DeletionSuggestions = z.object({ suggestions: z.array(DeletionSuggestion) });

// ---------- persisted project ----------
export type Project = {
  id: string;
  createdAt: string;
  updatedAt: string;
  project_context: ProjectContext;
  /** current questionnaire version is the last entry; earlier versions are kept for undo */
  questionnaireHistory: Questionnaire[];
  /** topics_1 from model_1; replaced by topics_2 when the user edits */
  topics: string[];
  topicsEditedByUser: boolean;
  topic_assignments: TopicAssignment[] | null;
  /** signature of the questions + topics the assignments were computed against (to detect staleness) */
  assignmentsSignature: string | null;
};

// ---------- helpers shared by client and server ----------
export function newId(prefix = "c"): string {
  return prefix + "_" + Math.random().toString(36).slice(2, 9);
}

export function questionCells(q: Questionnaire): { section: Section; cell: Cell; index: number }[] {
  const out: { section: Section; cell: Cell; index: number }[] = [];
  for (const section of q.sections)
    section.cells.forEach((cell, index) => {
      if (cell.kind === "question") out.push({ section, cell, index });
    });
  return out;
}

export function totalSeconds(q: Questionnaire): number {
  return q.sections.reduce((s, sec) => s + sec.cells.reduce((t, c) => t + (c.timeEstimateSec ?? 0), 0), 0);
}

export function findCell(q: Questionnaire, ref: CellRef): Cell | undefined {
  return q.sections.find((s) => s.id === ref.sectionId)?.cells.find((c) => c.id === ref.cellId);
}

export function locateCell(q: Questionnaire, cellId: string): CellRef | undefined {
  for (const s of q.sections) if (s.cells.some((c) => c.id === cellId)) return { sectionId: s.id, cellId };
  return undefined;
}

/** Signature of the questions and topics; topic assignments are stale when it changes. */
export function assignmentSignature(q: Questionnaire, topics: string[]): string {
  return JSON.stringify([questionCells(q).map((x) => [x.cell.id, x.cell.text]), [...topics].sort()]);
}
