/** Process flows: each function implements one design process (or the automatic tail of one). */
import { api } from './api';
import { withPrompt, type Store } from './state';
import { pca2d, normalizeLayout, spreadLayout } from './tools/layout';
import { assignClusters } from './tools/kmeans';
import type { GenImage, IdeaBoard } from '../shared/types';

// ---------- Process 1: theme -> ideas -> board -> default selection ----------
export async function runIdeation({ get, update }: Store) {
  const theme = get().theme.trim();
  if (!theme) throw new Error('Enter a theme first.');
  const { prompt, ideas } = await api.ideas(theme);            // tool_1 compose + model_1 expand~
  const board: IdeaBoard = { theme, ideas, version: 1 };        // tool_1 compose -> r4
  update(() => ({ ideationPrompt: prompt, ideaBoards: [board], boardIndex: 0, chosenIdea: ideas[0] })); // tool_1 select -> r5
}

// ---------- Process 2: feedback -> revised ideas (loop back, earlier versions kept) ----------
export async function runIdeaRevision({ get, update }: Store) {
  const s = get();
  const board = s.ideaBoards[s.boardIndex];
  if (!board) throw new Error('Generate ideas first.');
  if (!s.ideaFeedback.trim()) throw new Error('Write feedback first.');
  const { ideas } = await api.reviseIdeas(board, s.chosenIdea, s.ideaFeedback);  // compose r7 + model_1 modify~
  update((cur) => {
    const next: IdeaBoard = { theme: board.theme, ideas, version: cur.ideaBoards.length + 1 }; // r4_2
    return {
      ideaBoards: [...cur.ideaBoards, next], boardIndex: cur.ideaBoards.length, ideaFeedback: '',
      chosenIdea: ideas.includes(cur.chosenIdea) ? cur.chosenIdea : ideas[0], // tool_1 select
    };
  });
}

// ---------- Process 5: description -> retrieval -> candidate prompts -> default prompt ----------
export async function runPromptWriting({ get, update }: Store, k = 4) {
  const s = get();
  const { references, prompts } = await api.prompts(s.chosenIdea, s.description, k);
  update((cur) => ({ references, candidates: prompts, ...withPrompt(cur, prompts[0], 'written from idea') }));
}

// ---------- Process 8 (first half): generate images ----------
let seq = 0;
export async function runGeneration(store: Store, onProgress: (pending: number) => void) {
  const s = store.get();
  if (!s.prompt.trim()) throw new Error('Write or choose a prompt first.');
  const { prompt, negative, settings } = s;
  let pending = settings.count;
  onProgress(pending);
  const errors: string[] = [];
  await Promise.all(Array.from({ length: settings.count }, async (_, i) => {
    try {
      const { svg } = await api.generate(prompt, negative, settings, i);
      const img: GenImage = { id: `img_${Date.now().toString(36)}_${seq++}`, svg, prompt, negative, settings, createdAt: Date.now() };
      store.update((cur) => ({ images: [...cur.images, img] }));
    } catch (e) {
      errors.push((e as Error).message);
    } finally {
      onProgress(--pending);
    }
  }));
  if (errors.length === settings.count) throw new Error(`Generation failed: ${errors[0]}`);
}

// ---------- Processes 9, 10, 13: embed -> project -> layout -> cluster -> caption/match ----------
export async function runMapAnalysis(store: Store, setStage: (s: string) => void) {
  const { get, update } = store;
  try {
    // P9 model_4 translate (only images without embeddings: unchanged items are carried forward)
    const missing = get().images.filter((im) => !get().embeddings[im.id]);
    if (missing.length) {
      setStage(`embedding ${missing.length} image(s)`);
      const { vectors } = await api.embedImages(missing.map(({ id, svg }) => ({ id, svg })));
      update((cur) => ({ embeddings: { ...cur.embeddings, ...Object.fromEntries(missing.map((m, i) => [m.id, vectors[i]])) } }));
    }
    recomputeLayout(store);
    // P13 model_5 captions + model_4 matches for images lacking them
    const s = get();
    const needCap = s.images.filter((im) => !s.captions[im.id]);
    if (needCap.length) {
      setStage(`captioning ${needCap.length} image(s)`);
      const { captions } = await api.caption(needCap.map(({ id, svg }) => ({ id, svg })));
      update((cur) => ({ captions: { ...cur.captions, ...Object.fromEntries(needCap.map((m, i) => [m.id, captions[i]])) } }));
    }
    const s2 = get();
    const needKw = s2.images.filter((im) => !s2.keywords[im.id] && s2.captions[im.id]);
    if (needKw.length) {
      setStage(`matching keywords for ${needKw.length} image(s)`);
      const { keywords } = await api.match(needKw.map(({ id, svg }) => ({ id, svg, caption: s2.captions[id] })));
      update((cur) => ({ keywords: { ...cur.keywords, ...Object.fromEntries(needKw.map((m, i) => [m.id, keywords[i]])) } }));
    }
  } finally {
    setStage('');
  }
}

/** P9 tool_3 + tool_1 (r28 -> r29 -> r30) and P10 tool_4 (r32). */
export function recomputeLayout({ get, update }: Store) {
  const s = get();
  const ids = s.images.map((im) => im.id).filter((id) => s.embeddings[id]);
  const vecs = ids.map((id) => s.embeddings[id]);
  const layout = normalizeLayout(ids, pca2d(vecs), s.spacing);
  const labels = assignClusters(vecs);
  update(() => ({ layout, clusters: Object.fromEntries(ids.map((id, i) => [id, labels[i]])), selectedCluster: null, clusterPicks: [] }));
}

/** P12: spacing r34 -> r30_3 */
export function applySpacing({ update }: Store, spacing: number) {
  update((cur) => ({ spacing, layout: spreadLayout(cur.layout, spacing) }));
}

/** P8 inspector: caption (model_5) + keyword match (model_4) for one selected image if not yet known. */
export async function analyzeSelected({ get, update }: Store, id: string) {
  const im = get().images.find((x) => x.id === id);
  if (!im) return;
  let caption = get().captions[id];
  if (!caption) {
    caption = (await api.caption([{ id, svg: im.svg }])).captions[0];
    update((cur) => ({ captions: { ...cur.captions, [id]: caption } }));
  }
  if (!get().keywords[id]) {
    const kw = (await api.match([{ id, svg: im.svg, caption }])).keywords[0];
    update((cur) => ({ keywords: { ...cur.keywords, [id]: kw } }));
  }
}

/** P8 tail: compose r27 from chosen suggestions and rewrite r16 (loop back to generation). */
export async function runImageRefine({ get, update }: Store) {
  const s = get();
  const { prompt } = await api.refineImage(s.prompt, s.suggestionPicks, s.negative);
  update((cur) => ({ suggestionPicks: [], ...withPrompt(cur, prompt, 'refined from image') }));
}

/** P14 tail: compose r44 and rewrite r16 -> r16_4 */
export async function runClusterRefine({ get, update }: Store, direction: 'more' | 'less') {
  const s = get();
  const { prompt } = await api.refineCluster(s.prompt, s.clusterPicks, direction);
  update((cur) => ({ clusterPicks: [], ...withPrompt(cur, prompt, direction === 'more' ? 'toward cluster' : 'away from cluster') }));
}

/** P17: remove marked images r48 -> r21_2, keep remaining positions. */
export function removeMarked({ update }: Store) {
  update((cur) => {
    const drop = new Set(cur.marked);
    const layout = Object.fromEntries(Object.entries(cur.layout).filter(([id]) => !drop.has(id)));
    return {
      images: cur.images.filter((im) => !drop.has(im.id)), layout, marked: [],
      selectedImageId: cur.selectedImageId && drop.has(cur.selectedImageId) ? null : cur.selectedImageId,
    };
  });
}
