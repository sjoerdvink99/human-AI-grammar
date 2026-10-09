/** Typed state, one type per representation identifier in design.json (version suffix dropped). */

export const EMOTIONS = [
  'fear',
  'panic',
  'sadness',
  'anger',
  'shame',
  'guilt',
  'disgust',
  'helplessness',
  'loneliness',
  'confusion',
  'calm',
  'safety',
  'hope',
  'relief',
] as const;
export type Emotion = (typeof EMOTIONS)[number];

export interface Suggestion {
  id: string;
  /** The dream element this change addresses. */
  element: string;
  /** The proposed positive change. */
  change: string;
}

export interface DreamImage {
  id: string;
  /** Sanitized SVG markup. */
  svg: string;
  /** The image_prompt version that produced it. */
  prompt: string;
  /** Refinement round (process 3 loop); 1 = first generation. */
  round: number;
}

export interface TextReview {
  approved: boolean;
  notes: string;
}

export interface BookPage {
  segment: string; // scene_segments_1[i]
  imagePrompt?: string; // book_image_prompts_1[i]
  image?: string; // book_images_1[i] (SVG)
}

export interface Session {
  // process 1
  nightmareText: string; // nightmare_text_1
  dreamScene?: string; // dream_scene_1
  dreamElements?: string[]; // dream_elements_1*
  selectedElements: string[]; // selected_elements_1*
  initialEmotions: Emotion[]; // initial_emotions_1*
  associations: string; // associations_1
  wakingTriggers: string; // waking_triggers_1
  // process 2
  positiveSuggestions?: Suggestion[]; // positive_suggestions_1*
  selectedChanges: string[]; // selected_changes_1* (ids into positiveSuggestions)
  reprocessInstruction: string; // reprocess_instruction_1
  reprocessedEnding?: string; // reprocessed_ending_1
  imagePrompts: string[]; // image_prompt_1, image_prompt_2, … (all versions kept)
  dreamImages: DreamImage[]; // dream_images_1* across all rounds
  // process 3
  imageFeedback: string[]; // image_feedback_1 per round
  // process 4
  chosenDreamImageId?: string; // chosen_dream_image_1
  meditationText?: string; // meditation_text_1
  textReview?: TextReview; // text_review_1
  reviewEmotions: Emotion[]; // review_emotions_1*
  // process 5
  bookPages?: BookPage[]; // scene_segments_1*, book_image_prompts_1*, book_images_1*
  pictureBook?: string; // picture_book_1 (HTML)
}

export const emptySession = (): Session => ({
  nightmareText: '',
  selectedElements: [],
  initialEmotions: [],
  associations: '',
  wakingTriggers: '',
  selectedChanges: [],
  reprocessInstruction: '',
  imagePrompts: [],
  dreamImages: [],
  imageFeedback: [],
  reviewEmotions: [],
});
