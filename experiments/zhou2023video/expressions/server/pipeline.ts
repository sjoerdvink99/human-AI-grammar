// Process 2, steps model_1 extract … tool_2 select, run in design order as a background job.
import { ANIMATION_LIBRARY, getAnimation } from '../shared/animations';
import { tool1MatchAnimation, tool2SelectPlacementAndJoints } from '../shared/tools';
import type { Assessment, StepId } from '../shared/types';
import {
  model1ExtractFeatures, model2EvaluateGrade, model2ExtractHeatmap, model3ExtractMask, model4ExtractSurfaces,
  model5ExtractPose,
} from './models';
import { getDb, save } from './store';

async function step(a: Assessment, id: StepId, fn: () => Promise<void> | void) {
  a.steps[id] = { state: 'running', startedAt: new Date().toISOString() };
  save();
  try {
    await fn();
    a.steps[id] = { ...a.steps[id], state: 'done', finishedAt: new Date().toISOString() };
    save();
  } catch (e) {
    a.steps[id] = { ...a.steps[id], state: 'error', error: (e as Error).message, finishedAt: new Date().toISOString() };
    a.status = 'error';
    save();
    throw e;
  }
}

/** Runs from the first step that is not done, so a failed run can be resumed. */
export async function runPipeline(a: Assessment) {
  const db = getDb();
  a.status = 'running';
  const video = a.patientVideo;
  const isDone = (id: StepId) => a.steps[id].state === 'done';
  try {
    if (!isDone('model_1_extract')) await step(a, 'model_1_extract', async () => {
      a.patientFeatures = await model1ExtractFeatures(video, a.cmasAction);
      const exemplars = db.trainingVideos.filter((t) => a.exemplarIds.includes(t.id));
      // exemplar_features: unchanged exemplars keep their cached features (same id, same version)
      await Promise.all(exemplars.map(async (t) => {
        if (!t.features) t.features = await model1ExtractFeatures(t, t.actionId);
      }));
      a.exemplarFeatures = exemplars.map((t) => ({ videoId: t.id, knownGrade: t.knownGrade, features: t.features! }));
    });
    if (!isDone('model_2_evaluate')) await step(a, 'model_2_evaluate', async () => {
      a.machineGrade = await model2EvaluateGrade(a.cmasAction, a.patientFeatures!, a.exemplarFeatures ?? []);
    });
    if (!isDone('tool_1_match')) await step(a, 'tool_1_match', () => {
      a.virtualMotionId = tool1MatchAnimation(a.cmasAction, a.machineGrade!, ANIMATION_LIBRARY).id;
    });
    const virtualMotion = getAnimation(a.virtualMotionId!)!;
    if (!isDone('model_2_extract')) await step(a, 'model_2_extract', async () => {
      a.featureHeatmap = await model2ExtractHeatmap(video, a.machineGrade!, virtualMotion);
    });
    if (!isDone('model_3_extract')) await step(a, 'model_3_extract', async () => {
      a.patientMask = await model3ExtractMask(video);
    });
    if (!isDone('model_4_extract')) await step(a, 'model_4_extract', async () => {
      a.sceneSurfaces = await model4ExtractSurfaces(video);
    });
    if (!isDone('model_5_extract')) await step(a, 'model_5_extract', async () => {
      a.patientPose = await model5ExtractPose(video);
    });
    if (!isDone('tool_2_select')) await step(a, 'tool_2_select', () => {
      const r = tool2SelectPlacementAndJoints({
        cmasAction: a.cmasAction,
        virtualMotion,
        featureHeatmap: a.featureHeatmap!,
        patientMask: a.patientMask!,
        sceneSurfaces: a.sceneSurfaces!,
        patientPose: a.patientPose!,
        aspect: video.width / video.height,
      });
      a.arPlacement = r.arPlacement;
      a.jointHighlights = r.jointHighlights;
    });
    // tool_3 compose happens in the review view (web/src/compose.ts); human_2 evaluate follows.
    a.status = 'review';
    save();
  } catch (e) {
    console.error(`[pipeline] assessment ${a.id} failed:`, (e as Error).message);
  }
}
