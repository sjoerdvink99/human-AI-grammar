// Application state. Each field is named after a design identifier (without version).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_SETTINGS, type GeneratedImage, type GenerationSettings, type Point, type SubjectHistory, type SubjectRound } from '../shared/types';

export interface PromptVersion {
  text: string;
  source: 'styled' | 'selected' | 'edited' | 'image-modifier' | 'cluster-modifier' | 'revert';
  note?: string;
  at: number;
}

interface State {
  // P1–P3
  atomicSubject: string;
  subjectSuggestions: string[];
  subjectHistory: SubjectHistory;
  subjectPrompt: string;
  // P5–P6
  atomicStyle: string;
  retrievedExamples: { prompt: string; score: number }[];
  styledPrompts: string[];
  // P6–P8, P14, P15
  imagePrompt: string;
  promptVersions: PromptVersion[];
  negativePrompt: string;
  generationSettings: GenerationSettings;
  // P8–P17
  images: GeneratedImage[];
  imageCaptions: Record<string, string>;
  imageKeywords: Record<string, string[]>;
  imageEmbeddings: Record<string, number[]>;
  layoutOverrides: Record<string, Point>; // human modify (P11), in un-scaled layout coordinates
  scale: number; // P12
  selectedImageId: string | null; // selected_image / inspected_image
  unwantedImages: string[]; // P17
  hiddenPrompts: string[]; // P16: complement of visible_prompts
  canvasSize: { w: number; h: number }; // size of the canvas viewport; image_layout is fitted into it

  set: (patch: Partial<State>) => void;
  /** P1/P2 tool_1 compose + tool_1 select */
  addSubjectRound: (round: SubjectRound) => void;
  /** Every change of image_prompt keeps the earlier version. */
  setImagePrompt: (text: string, source: PromptVersion['source'], note?: string) => void;
  addImages: (images: GeneratedImage[]) => void;
  /** P17 tool_1 modify: images_1 → images_2 */
  removeUnwanted: () => void;
  reset: () => void;
}

const initial = {
  atomicSubject: '',
  subjectSuggestions: [],
  subjectHistory: { rounds: [] },
  subjectPrompt: '',
  atomicStyle: '',
  retrievedExamples: [],
  styledPrompts: [],
  imagePrompt: '',
  promptVersions: [],
  negativePrompt: '',
  generationSettings: DEFAULT_SETTINGS,
  images: [],
  imageCaptions: {},
  imageKeywords: {},
  imageEmbeddings: {},
  layoutOverrides: {},
  scale: 1,
  selectedImageId: null,
  unwantedImages: [],
  hiddenPrompts: [],
  canvasSize: { w: 900, h: 700 },
} satisfies Partial<State>;

const omit = <T,>(obj: Record<string, T>, ids: Set<string>): Record<string, T> =>
  Object.fromEntries(Object.entries(obj).filter(([k]) => !ids.has(k)));

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      ...initial,
      set: (patch) => set(patch),
      addSubjectRound: (round) =>
        set((s) => ({
          subjectSuggestions: round.suggestions,
          subjectHistory: { rounds: [...s.subjectHistory.rounds, round] },
          subjectPrompt: round.suggestions[0] ?? s.subjectPrompt, // tool_1 select: default to the first suggestion
        })),
      setImagePrompt: (text, source, note) => {
        const s = get();
        if (text === s.imagePrompt) return;
        const last = s.promptVersions[s.promptVersions.length - 1];
        // Coalesce consecutive keystroke edits into one version.
        if (source === 'edited' && last?.source === 'edited' && Date.now() - last.at < 4000) {
          set({ imagePrompt: text, promptVersions: [...s.promptVersions.slice(0, -1), { text, source, at: Date.now() }] });
        } else {
          set({ imagePrompt: text, promptVersions: [...s.promptVersions, { text, source, note, at: Date.now() }] });
        }
      },
      addImages: (images) => set((s) => ({ images: [...s.images, ...images] })),
      removeUnwanted: () =>
        set((s) => {
          const ids = new Set(s.unwantedImages);
          return {
            images: s.images.filter((im) => !ids.has(im.id)),
            imageCaptions: omit(s.imageCaptions, ids),
            imageKeywords: omit(s.imageKeywords, ids),
            imageEmbeddings: omit(s.imageEmbeddings, ids),
            layoutOverrides: omit(s.layoutOverrides, ids),
            unwantedImages: [],
            selectedImageId: s.selectedImageId && ids.has(s.selectedImageId) ? null : s.selectedImageId,
          };
        }),
      reset: () => set({ ...initial }),
    }),
    { name: 'system-x-session', version: 1, partialize: ({ set: _s, addSubjectRound: _a, setImagePrompt: _p, addImages: _i, removeUnwanted: _r, reset: _x, ...rest }) => rest },
  ),
);

/** P16 prompt_history*: distinct prompts that produced the current images, oldest first. */
export function promptHistory(images: GeneratedImage[]): { prompt: string; count: number }[] {
  const m = new Map<string, number>();
  for (const im of images) m.set(im.prompt, (m.get(im.prompt) ?? 0) + 1);
  return [...m.entries()].map(([prompt, count]) => ({ prompt, count }));
}
