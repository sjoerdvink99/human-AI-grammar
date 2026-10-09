// The design's three processes, step by step. Each function name traces to a transformation.
import { api } from './api.ts';
import { translateSpeech } from './voice.ts';
import { objectFromGenerated, objectFromRetrieved, type Engine } from './scene.ts';
import type { Manipulator } from './manipulation.ts';
import type { GenAIRun, LibraryRun, Run, Store } from './state.ts';
import type { ComposeRequest } from '../shared/types.ts';

export class Processes {
  private runCounter = 0;
  private abort: AbortController | null = null;
  private stopVoice: (() => void) | null = null;

  constructor(readonly store: Store, private engine: Engine, private manipulator: Manipulator) {}

  // ---------------- Process 1: voice prompt input ----------------
  /** [tool_5 translate]: spoken_prompt_1 → prompt_1 */
  toggleVoice() {
    if (this.store.state.voice.listening) {
      this.stopVoice?.();
      return;
    }
    this.store.update((s) => (s.voice = { listening: true, interim: '', error: null }));
    this.stopVoice = translateSpeech({
      interim: (t) => this.store.update((s) => (s.voice.interim = t)),
      final: (t) => this.store.update((s) => (s.prompt = t)),
      error: (m) => this.store.update((s) => (s.voice.error = m)),
      end: () => this.store.update((s) => { s.voice.listening = false; s.voice.interim = ''; }),
    });
  }

  setPrompt(text: string) {
    this.store.update((s) => (s.prompt = text));
  }

  private beginRun(run: Run) {
    this.abort?.abort();
    this.abort = new AbortController();
    this.store.update((s) => {
      if (s.run) s.history.unshift(s.run);
      s.history = s.history.slice(0, 20);
      s.run = run;
    });
    return this.abort.signal;
  }

  cancel() {
    this.abort?.abort();
    this.store.update((s) => {
      if (s.run && s.run.phase !== 'placed') { s.run.phase = 'error'; s.run.error = 'Cancelled'; }
    });
  }

  private composeRequest(): ComposeRequest | null {
    const prompt = this.store.state.prompt.trim();
    if (!prompt) return null;
    return { prompt, environment: this.engine.environment, vrScene: this.engine.summary() };
  }

  private fail(run: Run, e: unknown) {
    if ((e as Error)?.name === 'AbortError') return;
    this.store.updateRun(run, (r) => { r.phase = 'error'; r.error = e instanceof Error ? e.message : String(e); });
  }

  // ---------------- Process 2: context-aware 3D object generation ----------------
  async runGenAI() {
    const req = this.composeRequest();
    if (!req) return;
    const run: GenAIRun = {
      kind: 'genai', id: ++this.runCounter, prompt: req.prompt, environment: req.environment,
      phase: 'composing', images: [0, 1, 2, 3].map(() => ({ status: 'pending' as const })),
    };
    const signal = this.beginRun(run);
    try {
      // [tool_1 compose]: prompt_1 + environment_1 + vr_scene_1 → augmented_prompt_1
      const augmentedPrompt = await api.composeAugmentedPrompt(req, signal);
      if (!this.store.updateRun(run, (r) => { r.augmentedPrompt = augmentedPrompt; r.phase = 'generating'; })) return;
      // [model_1 generate]~: augmented_prompt_1 → images_1*  (four candidates in parallel)
      await Promise.all([0, 1, 2, 3].map((i) => this.generateCandidate(run, i, signal)));
      this.store.updateRun(run, (r) => {
        if (r.phase !== 'generating') return;
        const anyDone = r.images.some((s) => s.status === 'done');
        r.phase = anyDone ? 'selecting' : 'error';
        if (!anyDone) r.error = 'No candidate image could be generated.';
      });
    } catch (e) {
      this.fail(run, e);
    }
  }

  /** One model_1 call; also used to regenerate a single candidate before selection. */
  async generateCandidate(run: GenAIRun, i: number, signal = this.abort?.signal) {
    if (!run.augmentedPrompt) return;
    this.store.updateRun(run, (r) => (r.images[i] = { status: 'pending' }));
    try {
      const img = await api.generateImage(run.augmentedPrompt, i, signal);
      this.store.updateRun(run, (r) => (r.images[i] = { status: 'done', value: img }));
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return;
      this.store.updateRun(run, (r) => (r.images[i] = { status: 'error', error: (e as Error).message }));
    }
  }

  /** [human select]: images_1* → image_1, then the rest of process 2 runs automatically. */
  async selectImage(i: number) {
    const run = this.store.state.run;
    if (!run || run.kind !== 'genai' || run.phase !== 'selecting') return;
    const slot = run.images[i];
    if (slot.status !== 'done') return;
    const signal = this.abort!.signal;
    try {
      this.store.updateRun(run, (r) => { r.image1 = slot.value; r.phase = 'removing_background'; });
      // [tool_2 modify]: image_1 → image_2
      const image2 = await api.removeBackground(slot.value, signal);
      if (!this.store.updateRun(run, (r) => { r.image2 = image2; r.phase = 'reconstructing'; })) return;
      // [model_2 generate]~: image_2 → generated_model_1
      const model = await api.generateModel(image2, signal);
      if (!this.store.updateRun(run, (r) => { r.generatedModel = model; r.phase = 'placing'; })) return;
      // [tool_3 compose]: generated_model_1 + vr_scene_1 → genai_scene_1
      const placed = this.engine.composeIntoScene(objectFromGenerated(model), { name: model.name, origin: 'genai', prompt: run.prompt });
      this.manipulator.select(placed); // ready for [human modify] → genai_scene_2
      this.store.updateRun(run, (r) => { r.placedUid = placed.uid; r.phase = 'placed'; });
    } catch (e) {
      this.fail(run, e);
    }
  }

  // ---------------- Process 3: context-aware 3D asset retrieval ----------------
  async runLibrary() {
    const req = this.composeRequest();
    if (!req) return;
    const run: LibraryRun = { kind: 'library', id: ++this.runCounter, prompt: req.prompt, environment: req.environment, phase: 'composing' };
    const signal = this.beginRun(run);
    try {
      // [tool_1 compose]: prompt_1 + environment_1 + vr_scene_1 → search_query_1
      const searchQuery = await api.composeSearchQuery(req, signal);
      if (!this.store.updateRun(run, (r) => { r.searchQuery = searchQuery; r.phase = 'searching'; })) return;
      // [tool_4 execute]: search_query_1 → thumbnails_1*
      const thumbnails = await api.search(searchQuery, signal);
      this.store.updateRun(run, (r) => {
        r.thumbnails = thumbnails;
        r.phase = thumbnails.length ? 'selecting' : 'error';
        if (!thumbnails.length) r.error = `No library models match "${searchQuery.terms.join(' ')}". Try other words or GenAI mode.`;
      });
    } catch (e) {
      this.fail(run, e);
    }
  }

  /** [human select]: thumbnails_1* → thumbnail_1, then download and placement run automatically. */
  async selectThumbnail(i: number) {
    const run = this.store.state.run;
    if (!run || run.kind !== 'library' || run.phase !== 'selecting' || !run.thumbnails?.[i]) return;
    const thumbnail = run.thumbnails[i];
    const signal = this.abort!.signal;
    try {
      this.store.updateRun(run, (r) => { r.thumbnail = thumbnail; r.phase = 'downloading'; });
      // [tool_4 execute]: thumbnail_1 → retrieved_model_1
      const retrieved = await api.download(thumbnail.id, signal);
      if (!this.store.updateRun(run, (r) => { r.retrievedModel = retrieved; r.phase = 'placing'; })) return;
      // [tool_3 compose]: retrieved_model_1 + vr_scene_1 → sketchfab_scene_1
      const obj = await objectFromRetrieved(retrieved);
      if (this.store.state.run !== run) return;
      const placed = this.engine.composeIntoScene(obj, { name: retrieved.name, origin: 'library', prompt: run.prompt });
      this.manipulator.select(placed); // ready for [human modify] → sketchfab_scene_2
      this.store.updateRun(run, (r) => { r.placedUid = placed.uid; r.phase = 'placed'; });
    } catch (e) {
      this.fail(run, e);
    }
  }
}
