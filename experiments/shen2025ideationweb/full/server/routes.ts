import { Router, type Request, type Response } from 'express';
import { isOFBS, type OFBS } from '../shared/types.ts';
import { callModel, embedTexts } from './llm.ts';
import {
  composeAnalogyPrompt,
  composeInitializationPrompt,
  composeNewCreationPrompt,
  validateIdea,
  validateInitialIdeas,
} from './prompts.ts';
import { ideaFieldTexts, weightedAnalogicalDistance } from './distance.ts';
import * as store from './store.ts';

export const router = Router();

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) =>
  fn(req, res).catch((e) => {
    console.error(e);
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  });

const pos = (b: any) => ({ x: Number(b?.x) || 0, y: Number(b?.y) || 0 });
const cleanIdea = (v: unknown): OFBS => {
  if (!isOFBS(v)) throw new Error('all four fields (object, function, behavior, structure) are required');
  return validateIdea(v);
};
/** Discard results of generations that were started before a reset. */
const stale = (epoch: number, res: Response) => {
  if (epoch === store.getEpoch()) return false;
  res.status(409).json({ error: 'design space was reset while generating' });
  return true;
};

router.get('/session', (_req, res) => res.json(store.getSession()));

router.post('/reset', (_req, res) => {
  store.reset();
  res.json(store.getSession());
});

// Process 1 — Initialize design space
router.post('/initialize', wrap(async (req, res) => {
  const design_task = String(req.body?.design_task ?? '').trim();
  if (!design_task) return res.status(400).json({ error: 'design task is required' });
  const epoch = store.getEpoch();
  const initialization_prompt = composeInitializationPrompt(design_task); // [tool_1 compose]
  const initial_ideas = await callModel(initialization_prompt, validateInitialIdeas); // [model_1 generate]~
  if (stale(epoch, res)) return;
  store.composeIdeaMap(design_task, initial_ideas); // [tool_1 compose]
  res.json(store.getSession());
}));

// Process 2 — Create standalone AI idea
router.post('/ideas/standalone-ai', wrap(async (req, res) => {
  const s = store.getSession();
  if (!s.design_task) return res.status(400).json({ error: 'initialize the design space first' });
  const epoch = store.getEpoch();
  const new_creation_prompt = composeNewCreationPrompt(s.design_task, s.idea_map); // [tool_1 compose]
  const standalone_ai_idea = await callModel(new_creation_prompt, validateIdea); // [model_1 generate]~
  if (stale(epoch, res)) return;
  const idea = store.addIdea(standalone_ai_idea, 'ai', pos(req.body)); // [tool_1 modify]
  res.json({ idea, session: store.getSession() });
}));

// Process 3 — Create standalone human idea
router.post('/ideas/standalone-human', wrap(async (req, res) => {
  const standalone_human_idea = cleanIdea(req.body?.idea);
  const idea = store.addIdea(standalone_human_idea, 'human', pos(req.body)); // [tool_1 modify]
  res.json({ idea, session: store.getSession() });
}));

// Process 4 — Extend an idea with AI analogy
router.post('/ideas/derive-ai', wrap(async (req, res) => {
  const s = store.getSession();
  const ai_source = store.getIdea(String(req.body?.source_id));
  if (!ai_source || !s.design_task) return res.status(400).json({ error: 'unknown source idea' });
  const target_distance = Math.max(0, Math.min(1, Number(req.body?.target_distance)));
  if (!Number.isFinite(target_distance)) return res.status(400).json({ error: 'target distance must be a number' });
  const epoch = store.getEpoch();
  const analogy_prompt = composeAnalogyPrompt(s.design_task, ai_source, target_distance); // [tool_1 compose]
  const derived_ai_idea = await callModel(analogy_prompt, validateIdea); // [model_1 generate]~
  if (stale(epoch, res)) return;
  const idea = store.addIdea(derived_ai_idea, 'ai', pos(req.body), {
    source: ai_source.id,
    distance: Math.round(target_distance * 1000) / 1000,
    distanceKind: 'target',
  }); // [tool_1 modify]
  res.json({ idea, session: store.getSession() });
}));

// Process 5 — Extend an idea with human analogy
router.post('/ideas/derive-human', wrap(async (req, res) => {
  const human_source = store.getIdea(String(req.body?.source_id));
  if (!human_source) return res.status(400).json({ error: 'unknown source idea' });
  const derived_human_idea = cleanIdea(req.body?.idea);
  const epoch = store.getEpoch();
  const idea_vectors = await embedTexts([...ideaFieldTexts(human_source), ...ideaFieldTexts(derived_human_idea)]); // [model_2 translate]
  const computed_distance = weightedAnalogicalDistance(idea_vectors); // [tool_2 evaluate]
  if (stale(epoch, res)) return;
  const idea = store.addIdea(derived_human_idea, 'human', pos(req.body), {
    source: human_source.id,
    distance: computed_distance,
    distanceKind: 'computed',
  }); // [tool_1 modify]
  res.json({ idea, computed_distance, session: store.getSession() });
}));

router.patch('/ideas/:id/position', (req, res) => {
  store.moveIdea(req.params.id, Number(req.body?.x) || 0, Number(req.body?.y) || 0);
  res.json({ ok: true });
});

// Process 8 — Choose final concept
router.post('/final', (req, res) => {
  try {
    store.extractFinalSolution(String(req.body?.chosen_idea_id)); // [tool_1 extract]
    res.json(store.getSession());
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

// Process 9 — Refine final concept
router.put('/final', (req, res) => {
  try {
    const ofbs = cleanIdea(req.body);
    store.saveFinalVersion({ ...ofbs, notes: String(req.body?.notes ?? '') }); // [human modify]
    res.json(store.getSession());
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
  }
});
