// Types named after the design's representation identifiers (without version suffix).

/** process 1 output: keywords_1* + tones_1* */
export interface Suggestions {
  keywords: string[];
  tones: string[];
}

/** keyword_icons_1* / tone_icons_1* — visual concepts for one expanded keyword or tone */
export type ConceptKind = "keyword" | "tone";

/** Which generation process produced an image (processes 4–7, 11–16). */
export type GenerationSource =
  | "keyword" // process 4
  | "tone" // process 5
  | "keywordIcon" // process 6
  | "toneIcon" // process 7
  | "subjectStyle" // process 11
  | "searchedStyle" // process 12
  | "defaultStyle" // process 13
  | "customSubject" // process 14
  | "customPrompt" // process 15
  | "headline"; // process 16

/** *_prompts_1 — a composed text-to-image prompt */
export interface ImagePrompt {
  subject: string;
  style: string | null;
  text: string;
  source: GenerationSource;
}

/** gallery_1 — one record of the cumulative "Oeuvre" gallery */
export interface GalleryItem extends ImagePrompt {
  id: string;
  status: "pending" | "done" | "error";
  file: string | null; // /images/<id>.svg when done
  error?: string;
  createdAt: number;
}

/** style_knowledge_base_1 — one record per catalogued style */
export interface StyleRecord {
  name: string;
  description: string;
}

/** style_recommendations_1 / subject_style_recommendations_1 */
export interface StyleMatch extends StyleRecord {
  score: number;
}

export interface GenerateRequest {
  source: GenerationSource;
  /** subjects (keywords, tones, icons, a custom subject, the headline, or the custom prompt) */
  subjects: string[];
  /** explicit styles for processes 11–13; omitted → default_generation_styles */
  styles?: string[];
}
