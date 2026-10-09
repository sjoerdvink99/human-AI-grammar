// Model steps of the process, one prompt per operation. Each prompt is built
// only from the representations in the state that precedes the step.
import { z } from 'zod';
import { clampBox } from '../shared/geometry.ts';
import {
  GuidanceSchema,
  IntentSchema,
  ModificationSchema,
  PlanSchema,
  StepSelectionSchema,
  VerdictSchema,
  type DetectedObject,
  type Intent,
  type KnowledgeRecord,
  type Modification,
  type Plan,
  type Point,
  type QueryVector,
  type Referent,
  type Retrieval,
  type StepSelection,
  type Verdict,
} from '../shared/types.ts';
import { MODEL_1, MODEL_2, MODEL_3 } from './models.ts';
import { callModel } from './provider.ts';

const j = (v: unknown) => JSON.stringify(v, null, 2);

// ---------------------------------------------------------------------------
// 1. [model_1 extract]: r1 frame + r2 utterance + r3 points* -> r5 objects*
// ---------------------------------------------------------------------------
const RawDetection = z.object({
  objects: z
    .array(
      z.object({
        label: z.string().min(1),
        description: z.string().default(''),
        box: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
      }),
    )
    .max(30),
});

export async function detectObjects(input: {
  frame: string;
  points: Point[];
  utterance: { durationMs: number } | null;
}): Promise<DetectedObject[]> {
  const pts = input.points.map((p, i) => `#${i + 1} at (x=${p.x.toFixed(3)}, y=${p.y.toFixed(3)})`).join('\n');
  const prompt = `Detect the objects in image "frame".
The person ${input.utterance ? `spoke for ${(input.utterance.durationMs / 1000).toFixed(1)} s while` : 'was'} pointing at these positions (normalised, origin top-left):
${pts || '(no pointing)'}
Make sure whatever lies under each pointing position is detected as its own object, with a tight box.
List at most 15 objects, most task-relevant first.

Return: {"objects":[{"label":"short noun phrase","description":"one sentence: what it is and its visible state","box":{"x":0-1,"y":0-1,"w":0-1,"h":0-1}}]}`;
  const { data } = await callModel({
    config: MODEL_1,
    prompt,
    schema: RawDetection,
    images: [{ name: 'frame', dataUrl: input.frame }],
  });
  return data.objects
    .map((o, i) => ({ id: `obj${i + 1}`, label: o.label, description: o.description, box: clampBox(o.box) }))
    .filter((o) => o.box.w > 0.005 && o.box.h > 0.005);
}

// ---------------------------------------------------------------------------
// 4. [model_2 extract]~: r1 + r5* + r6 transcript + r7 referent -> r8 intent
// ---------------------------------------------------------------------------
export async function extractIntent(input: {
  frame: string;
  objects: DetectedObject[];
  transcript: string;
  referent: Referent;
}): Promise<Intent> {
  const prompt = `Interpret what the person wants.
What they said: "${input.transcript || '(nothing)'}"
Object they are pointing at: ${input.referent.label ? `"${input.referent.label}" (${input.referent.objectId})` : 'none'}
Objects detected in image "frame":
${j(input.objects.map(({ id, label, description }) => ({ id, label, description })))}

Resolve words like "this", "that", "here" to the pointed object. Infer the overall task goal from speech and scene.
Return: {"goal":"the task they want to accomplish","question":"their immediate question restated explicitly","referentLabel":"label of the object it concerns or null","taskType":"how-to|identify|troubleshoot|check|other","keywords":["up to 12 search keywords"],"context":"one sentence on the relevant visible state of the scene"}`;
  const { data } = await callModel({
    config: MODEL_2,
    prompt,
    schema: IntentSchema,
    images: [{ name: 'frame', dataUrl: input.frame }],
  });
  return data;
}

// ---------------------------------------------------------------------------
// 5. [model_3 translate]: r8 intent -> r9 queryVector
// ---------------------------------------------------------------------------
const WeightsSchema = z.object({ weights: z.record(z.string(), z.number().min(0).max(1)) });

export async function embedIntent(intent: Intent, vocabulary: string[]): Promise<QueryVector> {
  const prompt = `Request:
${j(intent)}

Vocabulary terms (use these exact strings as keys):
${vocabulary.join(', ')}

Return: {"weights":{"term":weight,...}} with only relevant terms, weights 0–1.`;
  const { data } = await callModel({ config: MODEL_3, prompt, schema: WeightsSchema });
  // Enforce the fixed dimension space: unknown keys are dropped.
  const values = vocabulary.map((t) => data.weights[t] ?? 0);
  return { vocabulary, values };
}

// ---------------------------------------------------------------------------
// 7. [model_2 compose]~: r8 intent + r10 retrieved -> r11 plan
// ---------------------------------------------------------------------------
export async function composePlan(intent: Intent, retrieved: Retrieval, progress: string | null): Promise<Plan> {
  const prompt = `Compose a step-by-step plan for the person.
Request:
${j(intent)}

Reference knowledge retrieved for this request (cite ids in "sources"):
${retrieved.records.length ? j(retrieved.records) : '(none matched — rely on general knowledge and keep steps conservative)'}
${progress ? `\nProgress from earlier rounds of this task:\n${progress}\nDo not repeat steps already done.` : ''}

Each step is one physical action a person can do and that a camera could verify. 2–8 steps.
"targetLabel" is the object the step acts on (use the request's referentLabel where it fits) or null.
Return: {"goal":"...","steps":[{"id":"s1","instruction":"...","targetLabel":"... or null","expectedOutcome":"what should be visible afterwards","status":"todo"}],"sources":["knowledge ids used"]}`;
  const { data } = await callModel({ config: MODEL_2, prompt, schema: PlanSchema });
  return normalisePlan(data, retrieved.records);
}

export function normalisePlan(plan: Plan, known: KnowledgeRecord[] | null): Plan {
  const seen = new Set<string>();
  const steps = plan.steps.map((s, i) => {
    let id = s.id;
    if (seen.has(id)) id = `s${i + 1}`;
    seen.add(id);
    return { ...s, id };
  });
  const sources = known ? plan.sources.filter((id) => known.some((k) => k.id === id)) : plan.sources;
  return { ...plan, steps, sources };
}

// ---------------------------------------------------------------------------
// 8. [model_2 select]: r11 plan -> r12 currentStep
// ---------------------------------------------------------------------------
export async function selectStep(plan: Plan): Promise<{ plan: Plan; selection: StepSelection }> {
  const prompt = `Plan:
${j(plan)}

Choose the single step the person should do now: the first step that is not done, unless a step marked "retry" must be repeated first or a safety step must come earlier.
Return: {"stepId":"id of the chosen step","reason":"one short sentence"}`;
  const { data } = await callModel({ config: MODEL_2, prompt, schema: StepSelectionSchema });
  let index = plan.steps.findIndex((s) => s.id === data.stepId);
  let reason = data.reason;
  if (index < 0) {
    // Enforce: selection must refer into the plan.
    index = Math.max(0, plan.steps.findIndex((s) => s.status !== 'done'));
    reason = `Model chose unknown step "${data.stepId}"; using first open step.`;
  }
  const steps = plan.steps.map((s, i) => ({
    ...s,
    status: i === index ? ('current' as const) : s.status === 'current' ? ('todo' as const) : s.status,
  }));
  return { plan: { ...plan, steps }, selection: { stepId: steps[index].id, index, reason } };
}

// ---------------------------------------------------------------------------
// 9. [model_2 generate]~: r11 plan + r12 currentStep -> r13 guidance
// ---------------------------------------------------------------------------
export async function generateGuidance(plan: Plan, selection: StepSelection): Promise<string> {
  const step = plan.steps[selection.index];
  const prompt = `Overall goal: ${plan.goal}
Step ${selection.index + 1} of ${plan.steps.length}: ${j(step)}
${step.status === 'retry' ? 'The person tried this step before and it did not succeed; acknowledge that briefly.' : ''}

Write what you will say aloud to the person for this step: one to three short spoken sentences, second person, no lists, no markdown, mention the target object so they can find it, and how they will know it worked.
Return: {"guidance":"..."}`;
  const { data } = await callModel({ config: MODEL_2, prompt, schema: GuidanceSchema });
  return data.guidance.trim();
}

// ---------------------------------------------------------------------------
// 13. [model_2 evaluate]~: r11 plan + r14 speech + r15 overlay + r16 attempt -> r17 verdict
// ---------------------------------------------------------------------------
export async function evaluateAttempt(input: {
  plan: Plan;
  overlay: string;
  guidanceSpoken: string;
  attempt: { frame: string; note: string };
}): Promise<Verdict> {
  const step = input.plan.steps.find((s) => s.status === 'current') ?? input.plan.steps[0];
  const prompt = `The person was asked to do this step (image "instruction" shows what they were shown, with the target highlighted):
${j(step)}
Spoken instruction they heard: "${input.guidanceSpoken}"

Image "attempt" shows the scene after they acted. Their note: "${input.attempt.note || '(none)'}"

Judge from the attempt image whether the expected outcome is visible. Be strict but fair; if the image cannot show it, rely on the note and lower confidence.
Return: {"success":true|false,"confidence":0-1,"observed":"what you see in the attempt image that is relevant","feedback":"one or two sentences to the person"}`;
  const { data } = await callModel({
    config: MODEL_2,
    prompt,
    schema: VerdictSchema,
    images: [
      { name: 'instruction', dataUrl: input.overlay },
      { name: 'attempt', dataUrl: input.attempt.frame },
    ],
  });
  return data;
}

// ---------------------------------------------------------------------------
// 14. [model_2 modify]~: r11 + r16 + r17 -> (loop back to r1 + r2 + r3* + r4*)
// ---------------------------------------------------------------------------
export async function modifyPlan(input: {
  plan: Plan;
  attempt: { note: string };
  verdict: Verdict;
}): Promise<Modification> {
  const prompt = `Plan:
${j(input.plan)}

The current step was attempted. Note from the person: "${input.attempt.note || '(none)'}"
Evaluation: ${j(input.verdict)}

Update the plan: mark the current step "done" if it succeeded, otherwise "retry"; adjust or insert later steps if the evaluation reveals a problem; keep ids of unchanged steps. No step may stay "current".
Set "finished" to true only if every step is done.
Return: {"plan":{...same shape as the input plan...},"summary":"one sentence of progress so far, to carry into the next round","finished":true|false}`;
  const { data } = await callModel({ config: MODEL_2, prompt, schema: ModificationSchema });
  const plan = normalisePlan(data.plan, null);
  plan.steps = plan.steps.map((s) => (s.status === 'current' ? { ...s, status: 'todo' as const } : s));
  return { ...data, plan, finished: data.finished && plan.steps.every((s) => s.status === 'done' || s.status === 'skipped') };
}
