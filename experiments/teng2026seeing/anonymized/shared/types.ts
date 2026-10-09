// Typed representations of design.json, named after their identifiers (rN).
import { z } from 'zod';

/** Normalised box on the frame, 0–1 in both axes. */
export const BoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
});
export type Box = z.infer<typeof BoxSchema>;

/** r3: (points: artifact spatial)* — one pointing position on the frame. */
export const PointSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), t: z.number() });
export type Point = z.infer<typeof PointSchema>;

/** r4: (knowledge: artifact record)* — knowledge-base entry. */
export const KnowledgeRecordSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  kind: z.enum(['procedure', 'fact', 'safety', 'troubleshooting']),
  text: z.string(),
  steps: z.array(z.string()).default([]),
});
export type KnowledgeRecord = z.infer<typeof KnowledgeRecordSchema>;

/** r5: (objects: artifact record)* — object detected in the frame. */
export const DetectedObjectSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().default(''),
  box: BoxSchema,
});
export type DetectedObject = z.infer<typeof DetectedObjectSchema>;
export const DetectionSchema = z.object({ objects: z.array(DetectedObjectSchema).max(30) });

/** r7: (referent: selection record) — the object the user is pointing at. */
export type Referent = {
  objectId: string | null;
  label: string | null;
  pointIndex: number | null;
  distance: number | null;
  method: 'inside-box' | 'nearest-centre' | 'none';
};

/** r8: (intent: artifact record) — interpreted request. */
export const IntentSchema = z.object({
  goal: z.string().min(1),
  question: z.string(),
  referentLabel: z.string().nullable(),
  taskType: z.enum(['how-to', 'identify', 'troubleshoot', 'check', 'other']),
  keywords: z.array(z.string()).max(20),
  context: z.string(),
});
export type Intent = z.infer<typeof IntentSchema>;

/** r9: (queryVector: artifact numeric) — weights over a fixed vocabulary. */
export type QueryVector = { vocabulary: string[]; values: number[] };

/** r10: (retrieved: artifact record) — knowledge matched to the query. */
export type Retrieval = {
  matches: { id: string; title: string; score: number }[];
  records: KnowledgeRecord[];
};

/** r11: (plan: artifact record) */
export const PlanStepSchema = z.object({
  id: z.string().min(1),
  instruction: z.string().min(1),
  targetLabel: z.string().nullable(),
  expectedOutcome: z.string(),
  status: z.enum(['todo', 'current', 'done', 'retry', 'skipped']),
});
export type PlanStep = z.infer<typeof PlanStepSchema>;
export const PlanSchema = z.object({
  goal: z.string().min(1),
  steps: z.array(PlanStepSchema).min(1).max(15),
  sources: z.array(z.string()),
});
export type Plan = z.infer<typeof PlanSchema>;

/** r12: (currentStep: selection record) */
export const StepSelectionSchema = z.object({
  stepId: z.string().min(1),
  reason: z.string(),
});
export type StepSelection = z.infer<typeof StepSelectionSchema> & { index: number };

/** r13: (guidance: artifact language) */
export const GuidanceSchema = z.object({ guidance: z.string().min(1).max(400) });

/** r17: (verdict: evaluation record) */
export const VerdictSchema = z.object({
  success: z.boolean(),
  confidence: z.number().min(0).max(1),
  observed: z.string(),
  feedback: z.string(),
});
export type Verdict = z.infer<typeof VerdictSchema>;

/** Output of [model_2 modify]: the plan carried into the next round. */
export const ModificationSchema = z.object({
  plan: PlanSchema,
  summary: z.string(),
  finished: z.boolean(),
});
export type Modification = z.infer<typeof ModificationSchema>;
