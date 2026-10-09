import type {
  Framing,
  GeneratedImage,
  ImagePrompt,
  MatchedSpan,
  NewsInformation,
  Premise,
  ShotDescription,
  Storyboard,
  VisualDetails,
} from "../shared/types";

/** Application state: one field per design identifier (with version where the design versions it). */
export interface Project {
  // process 1
  article: string;
  news_information_1?: NewsInformation;
  framing_1?: Framing;
  premise_1?: Premise;
  premise_2?: Premise;
  script_prompt_1?: string;
  script_1?: string;
  matched_spans_1?: MatchedSpan[];
  script_2?: string;
  matched_spans_2?: MatchedSpan[];
  // process 2
  visual_details_1?: VisualDetails;
  image_prompts_1?: ImagePrompt[];
  character_images_1?: GeneratedImage[];
  background_images_1?: GeneratedImage[];
  visual_details_2?: VisualDetails;
  image_prompts_2?: ImagePrompt[];
  character_images_2?: GeneratedImage[];
  background_images_2?: GeneratedImage[];
  // process 3
  shot_descriptions_1?: ShotDescription[];
  shot_image_prompts_1?: ImagePrompt[];
  shot_images_1?: GeneratedImage[];
  storyboard_1?: Storyboard;
}

export const EMPTY: Project = { article: "" };

/** Order of fields; changing one clears everything after it (downstream invalidation). */
const ORDER: (keyof Project)[] = [
  "article",
  "news_information_1",
  "framing_1",
  "premise_1",
  "premise_2",
  "script_prompt_1",
  "script_1",
  "matched_spans_1",
  "script_2",
  "matched_spans_2",
  "visual_details_1",
  "image_prompts_1",
  "character_images_1",
  "background_images_1",
  "visual_details_2",
  "image_prompts_2",
  "character_images_2",
  "background_images_2",
  "shot_descriptions_1",
  "shot_image_prompts_1",
  "shot_images_1",
  "storyboard_1",
];

/** Returns a copy of p with every field after `from` removed. */
export function clearAfter(p: Project, from: keyof Project): Project {
  const idx = ORDER.indexOf(from);
  const next: Project = { ...p };
  for (const k of ORDER.slice(idx + 1)) delete next[k];
  return next;
}

const KEY = "system-x-project";
export function load(): Project {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Project;
      // images still pending when the page closed cannot resume
      for (const k of ["character_images_1", "background_images_1", "character_images_2", "background_images_2", "shot_images_1"] as const) {
        p[k] = p[k]?.map((i) => (i.status === "pending" ? { ...i, status: "error", error: "Interrupted — regenerate" } : i));
      }
      return p;
    }
  } catch {
    /* ignore */
  }
  return EMPTY;
}
export function save(p: Project) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* quota — ignore */
  }
}
