// Typed representations from design.json. Names follow the design identifiers (without version).

/** (article: artifact language) */
export type Article = string;

/** (news_information: artifact record) */
export interface NewsInformation {
  headline: string;
  summary: string;
  who: string;
  what: string;
  when: string;
  where: string;
  why: string;
  how: string;
  key_facts: string[];
  quotes: { speaker: string; quote: string }[];
  stakeholders: string[];
}

/** (framing: selection categorical) — fixed set */
export const FRAMINGS = [
  { id: "human_interest", label: "Human interest", hint: "Tell it through the people affected and their emotions." },
  { id: "conflict", label: "Conflict", hint: "Focus on disagreement between people, groups or institutions." },
  { id: "economic_consequences", label: "Economic consequences", hint: "What it costs or gains individuals, businesses and the country." },
  { id: "responsibility", label: "Responsibility", hint: "Who caused the issue and who should solve it." },
  { id: "morality", label: "Morality", hint: "The values, ethics and right-or-wrong questions at stake." },
  { id: "explanatory", label: "Explanatory", hint: "Explain how and why it happened, step by step." },
] as const;
export type Framing = (typeof FRAMINGS)[number]["id"];
export const isFraming = (v: unknown): v is Framing => FRAMINGS.some((f) => f.id === v);

export interface Character {
  name: string;
  role: string;
  description: string;
}

/** (premise: artifact record) */
export interface Premise {
  title: string;
  logline: string;
  framing: Framing;
  angle: string;
  target_audience: string;
  tone: string;
  duration_seconds: number;
  key_messages: string[];
  characters: Character[];
  setting: string;
}

/** (matched_spans: selection language)* — a span of the script matched to a premise element */
export type PremiseElementKind = "key_message" | "character" | "setting" | "angle";
export interface MatchedSpan {
  text: string; // exact substring of the script
  element_kind: PremiseElementKind;
  element: string; // the premise element it realizes (e.g. the key message text or character name)
  start: number; // offset in the script, computed by code (validation)
  end: number;
}

/** (visual_details: artifact record) */
export interface VisualDetails {
  style: string;
  color_palette: string[];
  characters: { name: string; appearance: string; clothing: string }[];
  backgrounds: { name: string; description: string; lighting: string }[];
}

/** (image_prompts / shot_image_prompts: instruction language)* */
export interface ImagePrompt {
  key: string; // e.g. "character:Maria", "background:Harbor", "shot:3"
  kind: "character" | "background" | "shot";
  name: string;
  prompt: string;
  references?: { name: string; svg: string }[];
}

/** (character_images / background_images / shot_images: artifact visual)* */
export interface GeneratedImage {
  key: string;
  name: string;
  prompt: string; // prompt it was generated from, used to decide whether to regenerate
  svg?: string;
  error?: string;
  status: "pending" | "done" | "error";
}

/** (shot_descriptions: artifact record)* */
export interface ShotDescription {
  shot_number: number;
  background: string;
  characters: string[];
  camera: string;
  action: string;
  narration: string;
  duration_seconds: number;
}

/** (storyboard: artifact multimodal) */
export interface Storyboard {
  title: string;
  logline?: string;
  style: string;
  shots: (ShotDescription & { svg?: string })[];
  script: string;
}
