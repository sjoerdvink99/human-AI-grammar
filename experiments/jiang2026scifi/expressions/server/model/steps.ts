// One function per [model op] in the design. Each prompt is built only from the
// representations in the state preceding that step.
import { callModel, MODEL_1, MODEL_2, type ModelConfig } from './provider.ts';
import type {
  CombinationInspiration,
  CombinationSettings,
  ConsistencyAssessment,
  ConsistencyFrame,
  ConstraintChange,
  ImplicitConstraint,
  MatchedTrope,
  StorylineCandidate,
  StorylineSettings,
  TransformationInspiration,
  TransformationSettings,
  TropeAttributes,
  TropeAttributesPair,
} from '../../shared/types.ts';

// ---------- model configurations (distinct roles) ----------
const model1: ModelConfig = {
  ...MODEL_1,
  systemPrompt:
    'You are model_1, a creative story-development assistant for fiction writers. ' +
    'You work with narrative tropes and the writer\'s own story material. ' +
    'Be concrete and specific, avoid clichés in wording, never mention that you are an AI. ' +
    'Respond only with JSON matching the requested schema.',
};
const model2: ModelConfig = {
  ...MODEL_2,
  systemPrompt:
    'You are model_2, a strict continuity editor. You judge whether proposed storylines are ' +
    'consistent with an established story frame: characters, their traits and relationships, ' +
    'settings, and events that already happened or must still happen. You do not rewrite; you assess. ' +
    'Respond only with JSON matching the requested schema.',
};

// ---------- validation helpers ----------
class ValidationError extends Error {}
const str = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || !v.trim()) throw new ValidationError(`${name} must be a non-empty string`);
  return v.trim();
};
const strArr = (v: unknown, name: string, min = 1): string[] => {
  if (!Array.isArray(v)) throw new ValidationError(`${name} must be an array`);
  const out = v.filter((x) => typeof x === 'string' && x.trim()).map((x: string) => x.trim());
  if (out.length < min) throw new ValidationError(`${name} needs at least ${min} items`);
  return out;
};
const arr = (v: unknown, name: string): unknown[] => {
  if (!Array.isArray(v)) throw new ValidationError(`${name} must be an array`);
  return v;
};

/** Call the model and validate; retry once if the output does not validate. */
async function generateValidated<T>(config: ModelConfig, prompt: string, schema: object, validate: (raw: any) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callModel<any>({ config, prompt, schema });
    try {
      return validate(raw);
    } catch (e) {
      if (!(e instanceof ValidationError)) throw e;
      lastErr = e;
    }
  }
  throw new Error(`Model output failed validation: ${(lastErr as Error).message}`);
}

const S = {
  str: { type: 'string' },
  strArr: { type: 'array', items: { type: 'string' } },
};
const obj = (props: Record<string, object>) => ({
  type: 'object',
  properties: props,
  required: Object.keys(props),
  additionalProperties: false,
});

const tropeBlock = (m: MatchedTrope) =>
  `Name: ${m.trope.name}\nCategory: ${m.trope.category}\nDescription: ${m.trope.description}\nExample: ${m.trope.example}`;

const settingsBlock = (s: { context: string; guidance: string }) =>
  `Story content of the target block:\n${s.context || '(empty)'}\n` + (s.guidance ? `Writer's guidance: ${s.guidance}\n` : '');

// ======================= Process 2: combination =======================

const attributesSchema = obj({
  tropeName: S.str,
  characterRoles: S.strArr,
  setting: S.str,
  conflict: S.str,
  keyElements: S.strArr,
  tone: S.str,
});
const validateAttributes = (r: any, name: string): TropeAttributes => ({
  tropeName: str(r?.tropeName, `${name}.tropeName`),
  characterRoles: strArr(r?.characterRoles, `${name}.characterRoles`),
  setting: str(r?.setting, `${name}.setting`),
  conflict: str(r?.conflict, `${name}.conflict`),
  keyElements: strArr(r?.keyElements, `${name}.keyElements`),
  tone: str(r?.tone, `${name}.tone`),
});

/** P2 [model_1 extract]: seed_trope_1 + additive_trope_1 + combination_settings_1 -> trope_attributes_1 */
export function extractTropeAttributes(
  seed: MatchedTrope,
  additive: MatchedTrope,
  settings: CombinationSettings,
): Promise<TropeAttributesPair> {
  const prompt =
    `Break each of the two tropes below into its narrative attributes: the character roles it requires, ` +
    `its typical setting, its core conflict, its key story elements, and its tone. ` +
    `Describe the trope in general terms, then keep the attributes relevant to the writer's story where possible.\n\n` +
    `SEED TROPE\n${tropeBlock(seed)}\n\nADDITIVE TROPE\n${tropeBlock(additive)}\n\n` +
    settingsBlock(settings);
  return generateValidated(model1, prompt, obj({ seed: attributesSchema, additive: attributesSchema }), (r) => ({
    seed: validateAttributes(r?.seed, 'seed'),
    additive: validateAttributes(r?.additive, 'additive'),
  }));
}

/** P2 [model_1 generate]~: trope_attributes_1 + combination_settings_1 -> combination_inspirations_1* */
export function generateCombinationInspirations(
  attributes: TropeAttributesPair,
  settings: CombinationSettings,
): Promise<CombinationInspiration[]> {
  const prompt =
    `Generate ${settings.count} distinct story inspirations that combine the two tropes described by these attributes ` +
    `into something fresh for the writer's story block. Each should take specific attributes from both tropes ` +
    `(e.g. a character role from one and the conflict of the other) and fuse them.\n\n` +
    `SEED TROPE ATTRIBUTES\n${JSON.stringify(attributes.seed, null, 2)}\n\n` +
    `ADDITIVE TROPE ATTRIBUTES\n${JSON.stringify(attributes.additive, null, 2)}\n\n` +
    settingsBlock(settings) +
    `\nFor each inspiration give: a short title; a one-to-two sentence premise; howTheyCombine, naming which attributes ` +
    `of each trope are used; and blockText, a rewritten version of the target block (2-5 sentences) the writer could put on the canvas.`;
  const item = obj({ title: S.str, premise: S.str, howTheyCombine: S.str, blockText: S.str });
  return generateValidated(model1, prompt, obj({ inspirations: { type: 'array', items: item } }), (r) => {
    const list = arr(r?.inspirations, 'inspirations').map((x: any, i) => ({
      title: str(x?.title, `inspirations[${i}].title`),
      premise: str(x?.premise, `inspirations[${i}].premise`),
      howTheyCombine: str(x?.howTheyCombine, `inspirations[${i}].howTheyCombine`),
      blockText: str(x?.blockText, `inspirations[${i}].blockText`),
    }));
    if (!list.length) throw new ValidationError('no inspirations');
    return list.slice(0, settings.count);
  });
}

// ======================= Process 3: transformation =======================

/** P3 [model_1 extract]: seed_trope_2 + transformation_settings_1 -> implicit_constraints_1* */
export function extractImplicitConstraints(seed: MatchedTrope, settings: TransformationSettings): Promise<ImplicitConstraint[]> {
  const prompt =
    `List the implicit constraints of this trope: the unstated assumptions and conventions that make it recognisable ` +
    `(who the characters are, what they want, where it happens, how it usually resolves, what the audience expects). ` +
    `Give 4 to 6 constraints, each one sentence.\n\n` +
    `TROPE\n${tropeBlock(seed)}\n\n` +
    settingsBlock(settings);
  return generateValidated(model1, prompt, obj({ constraints: S.strArr }), (r) => strArr(r?.constraints, 'constraints', 2).slice(0, 8));
}

const INTENSITY: Record<TransformationSettings['intensity'], string> = {
  subtle: 'Keep the change small: shift a detail while the trope stays recognisable.',
  moderate: 'Make a clear change that surprises a reader familiar with the trope.',
  radical: 'Invert or remove the constraint entirely, subverting the trope.',
};

/** P3 [model_1 expand]~: implicit_constraints_1* + transformation_settings_1 -> constraint_changes_1* */
export function expandConstraintChanges(constraints: ImplicitConstraint[], settings: TransformationSettings): Promise<ConstraintChange[]> {
  const prompt =
    `For each implicit trope constraint below, propose one way to change it. ${INTENSITY[settings.intensity]} ` +
    `Write each change as one sentence of the form "Instead of <constraint>, <change>". Return the changes in the same order.\n\n` +
    `CONSTRAINTS\n${constraints.map((c, i) => `${i + 1}. ${c}`).join('\n')}\n\n` +
    settingsBlock(settings);
  return generateValidated(model1, prompt, obj({ changes: S.strArr }), (r) => strArr(r?.changes, 'changes', 1));
}

/** P3 [model_1 generate]~: constraint_changes_1* + transformation_settings_1 -> transformation_inspirations_1* */
export function generateTransformationInspirations(
  changes: ConstraintChange[],
  settings: TransformationSettings,
): Promise<TransformationInspiration[]> {
  const prompt =
    `Generate ${settings.count} distinct story inspirations for the writer's block. Each applies one or more of the ` +
    `constraint changes below to transform a familiar trope into something unexpected.\n\n` +
    `CONSTRAINT CHANGES\n${changes.map((c, i) => `${i + 1}. ${c}`).join('\n')}\n\n` +
    settingsBlock(settings) +
    `\nFor each inspiration give: a short title; changedConstraint (which change it uses); a one-to-two sentence premise; ` +
    `and blockText, a rewritten version of the target block (2-5 sentences).`;
  const item = obj({ title: S.str, changedConstraint: S.str, premise: S.str, blockText: S.str });
  return generateValidated(model1, prompt, obj({ inspirations: { type: 'array', items: item } }), (r) => {
    const list = arr(r?.inspirations, 'inspirations').map((x: any, i) => ({
      title: str(x?.title, `inspirations[${i}].title`),
      changedConstraint: str(x?.changedConstraint, `inspirations[${i}].changedConstraint`),
      premise: str(x?.premise, `inspirations[${i}].premise`),
      blockText: str(x?.blockText, `inspirations[${i}].blockText`),
    }));
    if (!list.length) throw new ValidationError('no inspirations');
    return list.slice(0, settings.count);
  });
}

// ======================= Process 4: storyline =======================

const frameText = (f: ConsistencyFrame) => {
  const list = (bs: ConsistencyFrame['preceding']) => (bs.length ? bs.map((b, i) => `${i + 1}. ${b.title}: ${b.text}`).join('\n') : '(none)');
  return (
    `CHARACTERS\n${list(f.characters)}\n\nSETTINGS\n${list(f.settings)}\n\n` +
    `EVENTS BEFORE (in order)\n${list(f.preceding)}\n\n` +
    `TARGET BLOCK\n${f.target.title}: ${f.target.text}\n\n` +
    `EVENTS AFTER (in order)\n${list(f.following)}`
  );
};

const DIRECTION: Record<StorylineSettings['direction'], string> = {
  continue: 'Each candidate continues the story directly after the target block.',
  bridge: 'Each candidate fills the gap between the target block and the next event after it, so the story flows into that event.',
  alternative: 'Each candidate is an alternative version of what happens in the target block itself, fitting what comes before and after.',
};

/** P4 [model_1 generate]~: consistency_frame_1 + storyline_settings_1 -> storyline_candidates_1* */
export function generateStorylineCandidates(frame: ConsistencyFrame, settings: StorylineSettings): Promise<StorylineCandidate[]> {
  const prompt =
    `Propose ${settings.count} different storyline candidates of exactly ${settings.beats} beats each. ${DIRECTION[settings.direction]} ` +
    `Stay consistent with the established characters (names, traits, relationships), settings, and events. ` +
    `Make the candidates differ meaningfully from each other.\n\n` +
    frameText(frame) +
    (settings.guidance ? `\n\nWriter's guidance: ${settings.guidance}` : '') +
    `\n\nFor each candidate give a short title, a one-sentence summary, and the beats (one sentence each).`;
  const item = obj({ title: S.str, summary: S.str, beats: S.strArr });
  return generateValidated(model1, prompt, obj({ candidates: { type: 'array', items: item } }), (r) => {
    const list = arr(r?.candidates, 'candidates').map((x: any, i) => ({
      title: str(x?.title, `candidates[${i}].title`),
      summary: str(x?.summary, `candidates[${i}].summary`),
      beats: strArr(x?.beats, `candidates[${i}].beats`),
    }));
    if (!list.length) throw new ValidationError('no candidates');
    return list.slice(0, settings.count);
  });
}

/** P4 [model_2 evaluate]~: consistency_frame_1 + storyline_settings_1 + storyline_candidates_1* -> consistency_assessment_1 */
export function assessConsistency(
  frame: ConsistencyFrame,
  settings: StorylineSettings,
  candidates: StorylineCandidate[],
): Promise<ConsistencyAssessment> {
  const prompt =
    `Assess each storyline candidate for consistency with the story frame. Check: characters behave according to their ` +
    `described traits and relationships; no contradiction with earlier events; later events remain reachable; settings are respected. ` +
    `The intended direction was: ${DIRECTION[settings.direction]}\n\n` +
    frameText(frame) +
    `\n\nCANDIDATES\n` +
    candidates.map((c, i) => `[${i}] ${c.title}: ${c.summary}\n${c.beats.map((b, j) => `  ${j + 1}. ${b}`).join('\n')}`).join('\n\n') +
    `\n\nFor every candidate return candidateIndex, consistent (true if there are no contradictions), a score from 1 (contradicts the frame) ` +
    `to 5 (fully consistent), and issues (specific contradictions; empty if none).`;
  const item = obj({ candidateIndex: { type: 'integer' }, consistent: { type: 'boolean' }, score: { type: 'integer', minimum: 1, maximum: 5 }, issues: S.strArr });
  return generateValidated(model2, prompt, obj({ assessments: { type: 'array', items: item } }), (r) => {
    const assessments = arr(r?.assessments, 'assessments').map((x: any, i) => {
      const idx = Number(x?.candidateIndex);
      const score = Number(x?.score);
      if (!Number.isInteger(idx) || idx < 0 || idx >= candidates.length) throw new ValidationError(`assessments[${i}].candidateIndex out of range`);
      if (!(score >= 1 && score <= 5)) throw new ValidationError(`assessments[${i}].score out of range`);
      return { candidateIndex: idx, consistent: Boolean(x?.consistent), score: Math.round(score), issues: Array.isArray(x?.issues) ? x.issues.map(String) : [] };
    });
    for (let i = 0; i < candidates.length; i++)
      if (!assessments.some((a) => a.candidateIndex === i)) throw new ValidationError(`candidate ${i} was not assessed`);
    return { assessments };
  });
}
