/** Application state. Field names follow the design identifiers (without version suffix). */
import type {
  ClusterMemberships,
  ClusterModifiersResponse,
  GenerationSettings,
  ImageItem,
  ImageLayout,
  ImageModifiersResponse,
  SubjectHistory,
} from '../../shared/types';

export interface SubjectRound {
  instruction: string; // atomic_subject (round 0) or steering_instruction
  subjectSuggestions: string[];
}

export interface State {
  atomicSubject: string;
  subjectSuggestions: string[];
  subjectHistory: SubjectHistory;
  subjectRounds: SubjectRound[]; // earlier steering rounds kept for comparison
  roundIndex: number;
  subjectPrompt: string;
  steeringInstruction: string;

  atomicStyle: string;
  retrievedExamples: string[];
  styledPrompts: string[];

  imagePrompt: string;
  imagePromptVersions: string[]; // earlier versions of image_prompt (for undo)
  negativePrompt: string;
  generationSettings: GenerationSettings;

  images: ImageItem[];
  imageLayout: ImageLayout; // base positions
  layoutMode: 'grid' | 'similarity';
  scale: number;
  clusterMemberships: ClusterMemberships | null;
  clusterModifiers: ClusterModifiersResponse | null;

  inspectedImage: string | null;
  imageModifiers: Record<string, ImageModifiersResponse>;
  unwantedImages: string[]; // multi-selection (also used for group drag)
  hiddenPrompts: string[]; // complement of visible_prompts

  busy: Record<string, boolean>;
  error: string | null;
}

export const initialState: State = {
  atomicSubject: '',
  subjectSuggestions: [],
  subjectHistory: [],
  subjectRounds: [],
  roundIndex: 0,
  subjectPrompt: '',
  steeringInstruction: '',
  atomicStyle: '',
  retrievedExamples: [],
  styledPrompts: [],
  imagePrompt: '',
  imagePromptVersions: [],
  negativePrompt: 'text, watermark, blurry, low quality',
  generationSettings: { batchSize: 4, aspect: 'square', variation: 'medium', seed: 1 },
  images: [],
  imageLayout: {},
  layoutMode: 'grid',
  scale: 1,
  clusterMemberships: null,
  clusterModifiers: null,
  inspectedImage: null,
  imageModifiers: {},
  unwantedImages: [],
  hiddenPrompts: [],
  busy: {},
  error: null,
};

export type Action =
  | { type: 'set'; patch: Partial<State> }
  | { type: 'busy'; key: string; value: boolean }
  | { type: 'error'; error: string | null }
  | { type: 'subjectSuggestions'; subjectSuggestions: string[]; subjectHistory: SubjectHistory; instruction: string; reset: boolean }
  | { type: 'selectRound'; index: number }
  | { type: 'selectSubject'; subject: string }
  | { type: 'styledPrompts'; styledPrompts: string[]; retrievedExamples: string[] }
  | { type: 'setImagePrompt'; imagePrompt: string; keepVersion: boolean }
  | { type: 'undoImagePrompt' }
  | { type: 'addImages'; images: ImageItem[] }
  | { type: 'removeImages'; images: ImageItem[] }
  | { type: 'layout'; imageLayout: ImageLayout; mode?: State['layoutMode'] }
  | { type: 'moveImages'; ids: string[]; dx: number; dy: number }
  | { type: 'inspect'; id: string | null }
  | { type: 'toggleUnwanted'; id: string }
  | { type: 'imageModifiers'; id: string; value: ImageModifiersResponse }
  | { type: 'togglePrompt'; prompt: string };

export const THUMB = 128;
const GAP = 24;

/** Grid placement for images that have no position yet (before or after similarity layout). */
export function placeNew(layout: ImageLayout, ids: string[], scale: number): ImageLayout {
  const next = { ...layout };
  const placed = Object.values(layout);
  const cols = 6;
  const step = (THUMB + GAP) / scale;
  const top = placed.length ? Math.max(...placed.map((p) => p.y)) + step * 1.5 : 0;
  const left = placed.length ? Math.min(...placed.map((p) => p.x)) : 0;
  ids.forEach((id, i) => {
    next[id] = { x: left + (i % cols) * step, y: top + Math.floor(i / cols) * step };
  });
  return next;
}

/** The first suggestion is placed into the prompt editor (tool_1 select). */
function withSubjectInEditor(s: State, subject: string): State {
  return {
    ...s,
    subjectPrompt: subject,
    imagePrompt: subject,
    imagePromptVersions: s.imagePrompt && s.imagePrompt !== subject ? [...s.imagePromptVersions, s.imagePrompt] : s.imagePromptVersions,
  };
}

export function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'set':
      return { ...s, ...a.patch };
    case 'busy':
      return { ...s, busy: { ...s.busy, [a.key]: a.value } };
    case 'error':
      return { ...s, error: a.error };
    case 'subjectSuggestions': {
      const rounds = a.reset ? [] : s.subjectRounds;
      const subjectRounds = [...rounds, { instruction: a.instruction, subjectSuggestions: a.subjectSuggestions }];
      return withSubjectInEditor(
        {
          ...s,
          subjectSuggestions: a.subjectSuggestions,
          subjectHistory: a.subjectHistory,
          subjectRounds,
          roundIndex: subjectRounds.length - 1,
          steeringInstruction: '',
          styledPrompts: [],
          retrievedExamples: [],
        },
        a.subjectSuggestions[0],
      );
    }
    case 'selectRound':
      return { ...s, roundIndex: a.index, subjectSuggestions: s.subjectRounds[a.index].subjectSuggestions };
    case 'selectSubject':
      return withSubjectInEditor(s, a.subject);
    case 'styledPrompts':
      return {
        ...s,
        styledPrompts: a.styledPrompts,
        retrievedExamples: a.retrievedExamples,
        imagePrompt: a.styledPrompts[0],
        imagePromptVersions: s.imagePrompt ? [...s.imagePromptVersions, s.imagePrompt] : s.imagePromptVersions,
      };
    case 'setImagePrompt':
      if (a.imagePrompt === s.imagePrompt) return s;
      return {
        ...s,
        imagePrompt: a.imagePrompt,
        imagePromptVersions: a.keepVersion && s.imagePrompt ? [...s.imagePromptVersions, s.imagePrompt] : s.imagePromptVersions,
      };
    case 'undoImagePrompt': {
      const v = [...s.imagePromptVersions];
      const prev = v.pop();
      return prev === undefined ? s : { ...s, imagePrompt: prev, imagePromptVersions: v };
    }
    case 'addImages':
      return {
        ...s,
        images: [...s.images, ...a.images],
        imageLayout: placeNew(s.imageLayout, a.images.map((i) => i.id), s.scale),
      };
    case 'removeImages': {
      const keep = new Set(a.images.map((i) => i.id));
      const imageLayout = Object.fromEntries(Object.entries(s.imageLayout).filter(([id]) => keep.has(id)));
      const clusterMemberships = s.clusterMemberships
        ? Object.fromEntries(Object.entries(s.clusterMemberships).filter(([id]) => keep.has(id)))
        : null;
      return {
        ...s,
        images: a.images,
        imageLayout,
        clusterMemberships,
        unwantedImages: [],
        inspectedImage: s.inspectedImage && keep.has(s.inspectedImage) ? s.inspectedImage : null,
      };
    }
    case 'layout':
      return { ...s, imageLayout: { ...s.imageLayout, ...a.imageLayout }, layoutMode: a.mode ?? s.layoutMode };
    case 'moveImages': {
      const imageLayout = { ...s.imageLayout };
      for (const id of a.ids) {
        const p = imageLayout[id];
        if (p) imageLayout[id] = { x: p.x + a.dx / s.scale, y: p.y + a.dy / s.scale };
      }
      return { ...s, imageLayout };
    }
    case 'inspect':
      return { ...s, inspectedImage: a.id };
    case 'toggleUnwanted':
      return {
        ...s,
        unwantedImages: s.unwantedImages.includes(a.id)
          ? s.unwantedImages.filter((x) => x !== a.id)
          : [...s.unwantedImages, a.id],
      };
    case 'imageModifiers':
      return { ...s, imageModifiers: { ...s.imageModifiers, [a.id]: a.value } };
    case 'togglePrompt':
      return {
        ...s,
        hiddenPrompts: s.hiddenPrompts.includes(a.prompt)
          ? s.hiddenPrompts.filter((p) => p !== a.prompt)
          : [...s.hiddenPrompts, a.prompt],
      };
  }
}

/** prompt_history: distinct prompts used for generation, in order of first use. */
export function promptHistory(images: ImageItem[]): { prompt: string; count: number }[] {
  const m = new Map<string, number>();
  for (const i of images) m.set(i.prompt, (m.get(i.prompt) ?? 0) + 1);
  return [...m.entries()].map(([prompt, count]) => ({ prompt, count }));
}

/** visible_images: images whose prompt is toggled on in the prompt history. */
export function visibleImages(s: State): ImageItem[] {
  return s.images.filter((i) => !s.hiddenPrompts.includes(i.prompt));
}

export const CLUSTER_COLORS = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#9a6324'];
