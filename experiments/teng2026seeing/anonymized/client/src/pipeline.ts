// Process 1 of design.json as an ordered pipeline. Each step reads only the
// representations of the state before it and writes the next ones.
import { selectReferent } from '../../shared/geometry.ts';
import type {
  DetectedObject,
  Intent,
  Modification,
  Plan,
  Point,
  QueryVector,
  Referent,
  Retrieval,
  StepSelection,
  Verdict,
} from '../../shared/types.ts';
import { api } from './api.ts';
import { renderStepCard } from './card.ts';
import type { Recording } from './media.ts';

export type Round = {
  frame: string | null; // r1 (artifact visual)
  utterance: Recording | null; // r2 (artifact audio)
  typedUtterance: string; // fallback when no microphone / recogniser
  points: Point[]; // r3* (artifact spatial)
  objects?: DetectedObject[]; // r5* (artifact record)
  transcript?: string; // r6 (instruction language)
  referent?: Referent; // r7 (selection record)
  intent?: Intent; // r8 (artifact record)
  queryVector?: QueryVector; // r9 (artifact numeric)
  retrieved?: Retrieval; // r10 (artifact record)
  plan?: Plan; // r11 (artifact record)
  currentStep?: StepSelection; // r12 (selection record)
  guidance?: string; // r13 (artifact language)
  speech?: { dataUrl: string | null; engine: string }; // r14 (artifact audio)
  card?: string; // r15 (artifact visual)
  attempt?: { frame: string; note: string }; // r16 (artifact multimodal)
  verdict?: Verdict; // r17 (evaluation record)
  modification?: Modification; // output of [model_2 modify], carried into the next round
};

export const emptyRound = (): Round => ({ frame: null, utterance: null, typedUtterance: '', points: [] });

export type StepKey =
  | 'model_1 extract'
  | 'tool_1 translate'
  | 'tool_2 select'
  | 'model_2 extract'
  | 'model_3 translate'
  | 'tool_3 match'
  | 'model_2 compose'
  | 'model_2 select'
  | 'model_2 generate'
  | 'model_4 translate'
  | 'tool_4 translate'
  | 'human act'
  | 'model_2 evaluate'
  | 'model_2 modify';

export type StepDef = {
  key: StepKey;
  title: string;
  produces: (keyof Round)[];
  generative: boolean;
  run?: (r: Round, ctx: { progress: string | null }) => Promise<Partial<Round>>;
};

/** Steps 1–11 run automatically; 12 is the human; 13–14 run when the human submits. */
export const STEPS: StepDef[] = [
  {
    key: 'model_1 extract',
    title: 'Detect objects in the frame',
    produces: ['objects'],
    generative: false,
    run: async (r) => ({
      objects: await api.extractObjects({
        frame: r.frame!,
        points: r.points,
        utterance: r.utterance ? { durationMs: r.utterance.durationMs } : null,
      }),
    }),
  },
  {
    key: 'tool_1 translate',
    title: 'Transcribe speech',
    produces: ['transcript'],
    generative: false,
    run: async (r) => ({ transcript: (r.utterance?.recognized || r.typedUtterance).trim() }),
  },
  {
    key: 'tool_2 select',
    title: 'Resolve what is pointed at',
    produces: ['referent'],
    generative: false,
    run: async (r) => ({ referent: selectReferent(r.points, r.objects ?? []) }),
  },
  {
    key: 'model_2 extract',
    title: 'Interpret the request',
    produces: ['intent'],
    generative: true,
    run: async (r) => ({
      intent: await api.extractIntent({
        frame: r.frame!,
        objects: r.objects!,
        transcript: r.transcript!,
        referent: r.referent!,
      }),
    }),
  },
  {
    key: 'model_3 translate',
    title: 'Encode request as a query vector',
    produces: ['queryVector'],
    generative: false,
    run: async (r) => ({ queryVector: await api.embed(r.intent!) }),
  },
  {
    key: 'tool_3 match',
    title: 'Retrieve matching knowledge',
    produces: ['retrieved'],
    generative: false,
    run: async (r) => ({ retrieved: await api.match(r.queryVector!) }),
  },
  {
    key: 'model_2 compose',
    title: 'Compose a plan',
    produces: ['plan'],
    generative: true,
    run: async (r, ctx) => ({ plan: await api.compose(r.intent!, r.retrieved!, ctx.progress) }),
  },
  {
    key: 'model_2 select',
    title: 'Choose the current step',
    produces: ['currentStep'],
    generative: false,
    run: async (r) => {
      const { plan, selection } = await api.selectStep(r.plan!);
      return { plan, currentStep: selection };
    },
  },
  {
    key: 'model_2 generate',
    title: 'Write spoken guidance',
    produces: ['guidance'],
    generative: true,
    run: async (r) => ({ guidance: (await api.guidance(r.plan!, r.currentStep!)).guidance }),
  },
  {
    key: 'model_4 translate',
    title: 'Synthesise speech',
    produces: ['speech'],
    generative: false,
    run: async (r) => ({ speech: await api.speech(r.guidance!) }),
  },
  {
    key: 'tool_4 translate',
    title: 'Render instruction card',
    produces: ['card'],
    generative: false,
    run: async (r) => ({ card: renderStepCard(r.plan!, r.currentStep!, r.guidance!) }),
  },
  { key: 'human act', title: 'You do the step', produces: ['attempt'], generative: false },
  {
    key: 'model_2 evaluate',
    title: 'Check the attempt',
    produces: ['verdict'],
    generative: true,
    run: async (r) => ({
      verdict: await api.evaluate({
        plan: r.plan!,
        overlay: r.card!,
        guidanceSpoken: r.guidance!,
        attempt: r.attempt!,
      }),
    }),
  },
  {
    key: 'model_2 modify',
    title: 'Update the plan',
    produces: ['modification'],
    generative: true,
    run: async (r) => ({
      modification: await api.modify({ plan: r.plan!, attempt: { note: r.attempt!.note }, verdict: r.verdict! }),
    }),
  },
];

export const AUTO_LAST = STEPS.findIndex((s) => s.key === 'tool_4 translate');
export const HUMAN = STEPS.findIndex((s) => s.key === 'human act');

/** Remove every output of steps from index `from` onwards. */
export function clearFrom(r: Round, from: number): Round {
  const next = { ...r };
  for (const s of STEPS.slice(from)) for (const k of s.produces) delete next[k];
  return next;
}

/** Text summary of earlier rounds that the next round's plan composition receives. */
export function progressText(m: Modification | null): string | null {
  if (!m) return null;
  const lines = m.plan.steps.map((s, i) => `${i + 1}. [${s.status}] ${s.instruction}`);
  return `${m.summary}\nGoal: ${m.plan.goal}\n${lines.join('\n')}`;
}
