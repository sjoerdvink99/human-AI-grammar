// Typed application state, named after the design's identifiers (without version suffix).

export interface RubricLevel {
  id: string;
  label: string;
  points: number;
  descriptor: string;
}
export interface RubricCriterion {
  id: string;
  name: string;
  description: string;
  maxPoints: number;
  levels: RubricLevel[];
}
/** rubric: the instructor-defined grading rubric with its criteria (record) */
export interface Rubric {
  title: string;
  criteria: RubricCriterion[];
}

/** essays: the uploaded student essays to be graded */
export interface Essay {
  id: string;
  title: string;
  student: string;
  text: string;
  sentences: string[];
}

/** considerations: guiding questions derived from each rubric criterion */
export interface Consideration {
  id: string;
  criterionId: string;
  question: string;
}

/** evidence_spans: essay sentences that address a guiding question */
export interface EvidenceSpan {
  essayId: string;
  considerationId: string;
  sentenceIndex: number;
  text: string;
  rationale: string;
}

/** comparison: strengths and weaknesses of an essay versus the baseline */
export interface Comparison {
  essayId: string;
  baselineId: string;
  summary: string;
  strengths: string[];
  weaknesses: string[];
  createdAt: string;
}

/** similarity_scores */
export interface SimilarityScore {
  essayId: string;
  score: number;
}

/** learning_materials */
export interface Material {
  id: string;
  name: string;
  text: string;
}

/** feedback_request */
export type FeedbackRequest = 'justification' | 'improvement';

/** retrieved_passages */
export interface RetrievedPassage {
  materialName: string;
  text: string;
  score: number;
}

/** recorded_feedback */
export interface RecordedFeedback {
  id: string;
  essayId: string;
  request: FeedbackRequest;
  text: string;
  sourceDraft: string;
  aiSimilarity: number;
  essaySnippets: string[];
  rubricSnippets: string[];
  createdAt: string;
}

export type MappingStatus = 'idle' | 'decomposing' | 'extracting' | 'done' | 'error';

export interface AppState {
  rubric: Rubric | null;
  essays: Essay[];
  materials: Material[];
  considerations: Consideration[];
  evidenceSpans: EvidenceSpan[];
  mapping: { status: MappingStatus; done: number; total: number; error?: string };
  baselineEssayId: string | null;
  similarityScores: SimilarityScore[];
  comparisons: Comparison[];
  /** scores: per essay, per criterion */
  scores: Record<string, Record<string, number>>;
  recordedFeedback: RecordedFeedback[];
}
