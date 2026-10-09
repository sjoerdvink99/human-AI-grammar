// Process 1 — Automatic Comment Simulation.
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import personasPool from './personas.json' with { type: 'json' };
import type { GeneratedComment, Persona, PipelineStep, Project } from '../shared/types.ts';
import { projectDir, updateProject } from './store.ts';
import { composePanels, decomposeVideo } from './tools/video.ts';
import { transcribe } from './models/asr.ts';
import { embed } from './models/embed.ts';
import { captionPanel, generatePrimaryComments, generateThreadComments, summarizeVideo } from './models/prompts.ts';
import { scorePersonas, selectPersonas } from './tools/retrieval.ts';
import { composeCommentTree, selectThreads } from './tools/threads.ts';

/** personas_1: the predefined pool */
export const PERSONAS: Persona[] = personasPool as Persona[];
export const TOP_K = Number(process.env.TOP_K_PERSONAS || 8);

export function initialSteps(): PipelineStep[] {
  const s = (key: string, actor: string, operation: string, label: string): PipelineStep => ({ key, actor, operation, label, status: 'pending' });
  return [
    s('decompose', 'tool_1', 'decompose', 'Sample frames and extract audio'),
    s('transcribe', 'model_1', 'translate', 'Transcribe speech'),
    s('panels', 'tool_1', 'compose', 'Align frames with speech into panels'),
    s('captions', 'model_2', 'generate', 'Caption each panel'),
    s('summary', 'model_3', 'generate', 'Summarize video and extract keywords'),
    s('embed', 'model_4', 'translate', 'Embed keywords and personas'),
    s('match', 'tool_2', 'match', 'Score persona relevance'),
    s('select_personas', 'tool_2', 'select', `Select the ${TOP_K} most relevant personas`),
    s('primary', 'model_5', 'generate', 'Write top-level comments'),
    s('select_threads', 'tool_3', 'select', 'Choose comments to receive replies'),
    s('threads', 'model_5', 'generate', 'Write thread replies'),
    s('compose', 'tool_3', 'compose', 'Assemble comment section'),
  ];
}

export async function runSimulation(id: string, opts: { reuseMedia: boolean }) {
  const dir = projectDir(id);
  const setStep = (key: string, status: PipelineStep['status'], detail?: string) =>
    updateProject(id, (p) => {
      const st = p.steps.find((x) => x.key === key)!;
      st.status = status;
      st.detail = detail;
    });
  const patch = (fn: (p: Project) => void) => updateProject(id, fn);

  let current = await updateProject(id, (p) => {
    p.status = 'processing';
    p.error = undefined;
    p.steps = initialSteps();
  });
  const meta = current.video_metadata;
  const thumbAbs = path.join(dir, current.thumbnailFile);
  let step = '';
  try {
    let { frames, transcript, panel_dialogues: panels, captions } = current;

    if (opts.reuseMedia && frames && transcript && panels && captions) {
      for (const k of ['decompose', 'transcribe', 'panels', 'captions']) await setStep(k, 'done', 'reused from previous round (video unchanged)');
    } else {
      // tool_1 decompose: video -> frames* + audio
      step = 'decompose';
      await setStep(step, 'running');
      const d = await decomposeVideo(path.join(dir, current.videoFile), dir, meta.durationSec);
      frames = d.frames;
      await patch((p) => { p.frames = frames; });
      await setStep(step, 'done', `${frames.length} frames, ${(d.audio.length / 16000).toFixed(1)} s audio`);

      // model_1 translate: audio -> transcript
      step = 'transcribe';
      await setStep(step, 'running', 'loading speech model on first use…');
      try {
        transcript = await transcribe(d.audio, meta.durationSec);
        await setStep(step, 'done', transcript.length ? `${transcript.length} segments` : 'no speech detected');
      } catch (e) {
        transcript = [];
        await setStep(step, 'skipped', `speech recognition unavailable (${(e as Error).message}); continuing without transcript`);
      }
      await patch((p) => { p.transcript = transcript; });

      // tool_1 compose: frames* + transcript -> panel_dialogues*
      step = 'panels';
      await setStep(step, 'running');
      panels = await composePanels(dir, frames, transcript!, meta.durationSec);
      await patch((p) => { p.panel_dialogues = panels; });
      await setStep(step, 'done', `${panels.length} panels`);

      // model_2 generate~: panel_dialogues* -> captions*
      step = 'captions';
      let doneCount = 0;
      await setStep(step, 'running', `0/${panels.length}`);
      captions = await Promise.all(
        panels.map(async (pd) => {
          const c = await captionPanel(pd, path.join(dir, pd.imageFile), dir);
          doneCount++;
          await setStep(step, 'running', `${doneCount}/${panels!.length}`);
          return c;
        }),
      );
      await patch((p) => { p.captions = captions; });
      await setStep(step, 'done', `${captions.length} captions`);
    }

    // model_3 generate~: captions* + transcript + video_metadata -> summary + keywords*
    step = 'summary';
    await setStep(step, 'running');
    const { summary, keywords } = await summarizeVideo(captions!, panels!, transcript!, meta);
    await patch((p) => { p.summary = summary; p.keywords = keywords; });
    await setStep(step, 'done', keywords.join(', '));

    // model_4 translate: keywords*, personas* -> keyword_embedding + persona_embeddings*
    step = 'embed';
    await setStep(step, 'running', 'loading embedding model on first use…');
    const { vectors, backend } = await embed([keywords.join(', '), ...PERSONAS.map((p) => p.description)]);
    const [keywordEmbedding, ...personaEmbeddings] = vectors;
    await setStep(step, 'done', `${backend}, ${keywordEmbedding.length}-d`);

    // tool_2 match: -> persona_scores*
    step = 'match';
    const scores = scorePersonas(keywordEmbedding, personaEmbeddings, PERSONAS);
    await patch((p) => { p.persona_scores = scores; });
    await setStep(step, 'done', `${scores.length} personas scored`);

    // tool_2 select: -> selected_personas*
    step = 'select_personas';
    const selected = selectPersonas(scores, PERSONAS, TOP_K);
    await patch((p) => { p.selected_personas = selected; });
    await setStep(step, 'done', selected.map((s) => s.name).join(', '));

    // model_5 generate~: -> primary_comments*
    step = 'primary';
    await setStep(step, 'running');
    const primaryRaw = await generatePrimaryComments(selected, summary, keywords, meta, thumbAbs, dir);
    const primary: (GeneratedComment & { id: string })[] = primaryRaw.map((c) => ({ ...c, id: `c${randomUUID().slice(0, 8)}` }));
    await setStep(step, 'done', `${primary.length} comments`);

    // tool_3 select: -> selected_primary_comments* + thread_personas*
    step = 'select_threads';
    const plans = selectThreads(primary, selected, Date.now() & 0xffffffff);
    await setStep(step, 'done', `${plans.length} threads, ${plans.reduce((n, p) => n + p.personaIds.length, 0)} replies planned`);

    // model_5 generate~: -> thread_comments*
    step = 'threads';
    await setStep(step, 'running');
    const threads = plans.length ? await generateThreadComments(primary, plans, selected, summary, keywords, meta, thumbAbs, dir) : [];
    await setStep(step, 'done', `${threads.length} replies`);

    // tool_3 compose: -> comments (graph)
    step = 'compose';
    const tree = composeCommentTree(primary, threads, selected);
    await patch((p) => {
      p.comments = tree;
      p.commentsVersion += 1;
      p.simulationRound += 1;
      p.status = 'ready';
    });
    await setStep(step, 'done', `${tree.length} threads`);
  } catch (e) {
    console.error(`[pipeline ${id}] step ${step} failed`, e);
    if (step) await setStep(step, 'error', (e as Error).message).catch(() => {});
    await patch((p) => { p.status = 'error'; p.error = `${step}: ${(e as Error).message}`; }).catch(() => {});
  }
}
