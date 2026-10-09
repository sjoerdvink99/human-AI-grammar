// Processes 1 and 2: concept induction loop, plus the model steps reused by P8–P11.
import { callModel, embed } from './model.ts';
import { clusterVectors } from './cluster.ts';
import { assignMatches, judgmentsToScores } from './scoring.ts';
import type { Bullet, Concept, Doc, Judgment, Session, Settings } from './types.ts';

// ---------- helpers ----------

export async function pMap<T, R>(items: T[], limit: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
/** True when `quote` occurs verbatim (modulo whitespace/case) in `text`. */
export const isVerbatim = (quote: string, text: string) => quote.trim().length > 0 && norm(text).includes(norm(quote));

let idCounter = Date.now();
export const newId = (prefix: string) => `${prefix}${(idCounter++).toString(36)}`;

const CONCURRENCY = 6;
const DOC_BATCH = 8;
const focus = (s: Settings) => (s.seed.trim() ? `\nAnalysis focus: ${s.seed.trim()}. Prioritise content relevant to this focus.` : '');

type Log = (msg: string) => void;

// ---------- P1 / P2 end: tool_1 select ----------

/**
 * tool_1 select: chooses the induction examples for the next round. Round 1 samples from
 * the whole dataset; later rounds sample only documents no concept matches yet.
 * Returns [] when nothing is left to induce from.
 */
export function selectInductionExamples(session: Session, round: number): string[] {
  const { dataset, settings, matches, concepts } = session;
  const covered = (d: Doc) => concepts.some((c) => matches[c.id]?.[d.id] === 1);
  const pool = round === 1 ? dataset : dataset.filter((d) => !covered(d));
  const rand = rng(settings.randomSeed + round);
  const shuffled = [...pool].sort(() => rand() - 0.5);
  return shuffled.slice(0, settings.maxInductionExamples).map((d) => d.id);
}

// ---------- P2: model_1 extract ----------

const QUOTES_SCHEMA = {
  type: 'object',
  properties: {
    items: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, quotes: { type: 'array', items: { type: 'string' } } }, required: ['id', 'quotes'] } },
  },
  required: ['items'],
};

/** model_1 extract: pulls verbatim quotes from each induction example. */
export async function distillExtract(docs: Doc[], settings: Settings): Promise<Record<string, string[]>> {
  const quotes: Record<string, string[]> = {};
  await pMap(chunk(docs, DOC_BATCH), CONCURRENCY, async (batch) => {
    const res = await callModel<{ items: { id: string; quotes: string[] }[] }>({
      role: 'model_1',
      model: settings.models.model_1,
      system: 'You are a careful qualitative analyst. You output only JSON matching the given schema.',
      prompt:
        `For each document below, extract up to 3 short verbatim quotes (exact substrings, copied character for character) that carry the document's most important ideas.${focus(settings)}\n` +
        `Return one item per document id.\n\n` +
        batch.map((d) => `<doc id="${d.id}">\n${d.text}\n</doc>`).join('\n'),
      schema: QUOTES_SCHEMA,
    });
    for (const d of batch) {
      const item = res.items.find((x) => String(x.id) === d.id);
      // Validation: keep only quotes that really occur in the document.
      const valid = (item?.quotes ?? []).filter((q) => isVerbatim(q, d.text)).slice(0, 3);
      quotes[d.id] = valid.length ? valid : [d.text.slice(0, 300)];
    }
  });
  return quotes;
}

// ---------- P2: model_1 generate (bullets) ----------

const BULLETS_SCHEMA = {
  type: 'object',
  properties: {
    items: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, bullets: { type: 'array', items: { type: 'string' } } }, required: ['id', 'bullets'] } },
  },
  required: ['items'],
};

/** model_1 generate~: summarises each document's quotes into short bullet points. */
export async function distillSummarize(docs: Doc[], quotes: Record<string, string[]>, settings: Settings): Promise<Record<string, string[]>> {
  const bullets: Record<string, string[]> = {};
  await pMap(chunk(docs, DOC_BATCH), CONCURRENCY, async (batch) => {
    const res = await callModel<{ items: { id: string; bullets: string[] }[] }>({
      role: 'model_1',
      model: settings.models.model_1,
      system: 'You are a careful qualitative analyst. You output only JSON matching the given schema.',
      prompt:
        `For each document's quotes below, write 1 to ${settings.bulletsPerDoc} bullet points. Each bullet is a short (under 15 words), general, ` +
        `self-contained statement of one idea, phrased so it could apply to other documents too.${focus(settings)}\n\n` +
        batch.map((d) => `<doc id="${d.id}">\n${quotes[d.id].map((q) => `- "${q}"`).join('\n')}\n</doc>`).join('\n'),
      schema: BULLETS_SCHEMA,
    });
    for (const d of batch) {
      const item = res.items.find((x) => String(x.id) === d.id);
      bullets[d.id] = (item?.bullets ?? []).map((b) => b.trim()).filter(Boolean).slice(0, settings.bulletsPerDoc);
    }
  });
  return bullets;
}

/** tool_1 compose: pools all bullets across documents. */
export function poolBullets(bullets: Record<string, string[]>): Bullet[] {
  return Object.entries(bullets).flatMap(([docId, bs]) => bs.map((text) => ({ docId, text })));
}

// ---------- P2: model_2 generate (synthesize concepts) ----------

const CONCEPTS_SCHEMA = {
  type: 'object',
  properties: {
    concepts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          prompt: { type: 'string' },
          example_bullets: { type: 'array', items: { type: 'integer' } },
        },
        required: ['name', 'prompt', 'example_bullets'],
      },
    },
  },
  required: ['concepts'],
};

/** model_2 generate~: proposes concepts from each cluster of bullets. */
export async function synthesize(
  pooled: Bullet[],
  memberships: number[],
  existing: Concept[],
  settings: Settings,
  round: number,
): Promise<Concept[]> {
  const clusterIds = [...new Set(memberships.filter((m) => m >= 0))];
  const results = await pMap(clusterIds, CONCURRENCY, async (cid) => {
    const members = pooled.filter((_, i) => memberships[i] === cid);
    const res = await callModel<{ concepts: { name: string; prompt: string; example_bullets: number[] }[] }>({
      role: 'model_2',
      model: settings.models.model_2,
      system: 'You synthesise high-level concepts from groups of related statements. You output only JSON matching the given schema.',
      prompt:
        `The numbered statements below were grouped together because they are similar.${focus(settings)}\n` +
        `Propose up to ${settings.conceptsPerCluster} high-level concept(s) that capture what these statements have in common. For each concept give:\n` +
        `- name: 2–5 words\n- prompt: one yes/no question that decides whether a single document exhibits the concept, e.g. "Does the text express ...?"\n` +
        `- example_bullets: numbers of 1–3 statements that best illustrate it.\n` +
        (existing.length ? `Do not repeat these existing concepts: ${existing.map((c) => c.name).join('; ')}.\n` : '') +
        `\nStatements:\n` +
        members.map((b, i) => `${i + 1}. ${b.text}`).join('\n'),
      schema: CONCEPTS_SCHEMA,
    });
    return res.concepts
      .filter((c) => c.name?.trim() && c.prompt?.trim())
      .slice(0, settings.conceptsPerCluster)
      .map<Concept>((c) => {
        const ex = c.example_bullets.map((n) => members[n - 1]).filter(Boolean);
        return {
          id: newId('c'),
          name: c.name.trim(),
          prompt: c.prompt.trim(),
          exampleIds: [...new Set(ex.map((b) => b.docId))],
          sourceBullets: members.map((b) => b.text),
          source: 'induced',
          round,
          version: 1,
        };
      });
  });
  return results.flat();
}

/** tool_1 compose: merges proposed concepts into the concept set, dropping name duplicates. */
export function composeConcepts(existing: Concept[], proposed: Concept[]): Concept[] {
  const seen = new Set(existing.map((c) => norm(c.name)));
  const out = [...existing];
  for (const c of proposed) {
    if (seen.has(norm(c.name))) continue;
    seen.add(norm(c.name));
    out.push(c);
  }
  return out;
}

// ---------- model_1 evaluate (P2, P8, P9) ----------

const JUDGE_SCHEMA = {
  type: 'object',
  properties: {
    judgments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          answer: { type: 'string', enum: ['A', 'B', 'C', 'D', 'E'] },
          rationale: { type: 'string' },
          highlight: { type: 'string' },
        },
        required: ['id', 'answer', 'rationale', 'highlight'],
      },
    },
  },
  required: ['judgments'],
};

/** model_1 evaluate~: judges every document against a concept's inclusion criterion. */
export async function scoreConcept(concept: Pick<Concept, 'id' | 'name' | 'prompt'>, docs: Doc[], settings: Settings): Promise<Judgment[]> {
  const batches = chunk(docs, DOC_BATCH);
  const out = await pMap(batches, CONCURRENCY, async (batch) => {
    let res: { judgments: { id: string; answer: Judgment['answer']; rationale: string; highlight: string }[] } = { judgments: [] };
    try {
      res = await callModel({
        role: 'model_1',
        model: settings.models.model_1,
        system: 'You are a careful annotator. You output only JSON matching the given schema.',
        prompt:
          `Concept: ${concept.name}\nCriterion: ${concept.prompt}\n\n` +
          `For each document below, answer how well it satisfies the criterion: A = strongly agree, B = agree, C = neither, D = disagree, E = strongly disagree. ` +
          `Give a one-sentence rationale and a highlight: the shortest verbatim excerpt of the document that supports your answer (empty string if none).\n\n` +
          batch.map((d) => `<doc id="${d.id}">\n${d.text}\n</doc>`).join('\n'),
        schema: JUDGE_SCHEMA,
      });
    } catch (e) {
      console.warn(`[model_1 evaluate] batch failed for ${concept.name}:`, (e as Error).message);
    }
    return batch.map<Judgment>((d) => {
      const j = res.judgments.find((x) => String(x.id) === d.id);
      const valid = j && ['A', 'B', 'C', 'D', 'E'].includes(j.answer);
      return {
        conceptId: concept.id,
        docId: d.id,
        answer: valid ? j!.answer : 'E',
        rationale: valid ? j!.rationale : '(no valid judgment returned; treated as no match)',
        highlight: valid && isVerbatim(j!.highlight, d.text) ? j!.highlight : '',
      };
    });
  });
  return out.flat();
}

// ---------- P2 full loop ----------

/** Runs process 2 for `settings.iterations` rounds, looping through tool_1 select. */
export async function runInduction(session: Session, log: Log, save: () => void) {
  const { settings } = session;
  const docById = new Map(session.dataset.map((d) => [d.id, d]));
  for (let round = 1; round <= settings.iterations; round++) {
    const ids = round === 1 && session.inductionExamples.length ? session.inductionExamples : selectInductionExamples(session, round);
    session.inductionExamples = ids;
    if (!ids.length) {
      log(`Round ${round}: every document is covered by a concept — stopping.`);
      break;
    }
    const docs = ids.map((id) => docById.get(id)!);
    log(`Round ${round}: model_1 extract — quotes from ${docs.length} induction examples`);
    const quotes = await distillExtract(docs, settings);
    Object.assign(session.quotes, quotes);

    log(`Round ${round}: model_1 generate — bullet summaries`);
    const bullets = await distillSummarize(docs, quotes, settings);
    const pooled = poolBullets(bullets);
    if (!pooled.length) {
      log(`Round ${round}: no bullets produced — stopping.`);
      break;
    }

    log(`Round ${round}: model_3 translate — embedding ${pooled.length} bullets`);
    const { vectors, backend } = await embed(pooled.map((b) => b.text));
    log(`Round ${round}: tool_2 assign — clustering (${backend} embeddings)`);
    const memberships = clusterVectors(vectors);

    log(`Round ${round}: model_2 generate — synthesising concepts from ${new Set(memberships.filter((m) => m >= 0)).size} clusters`);
    const proposed = await synthesize(pooled, memberships, session.concepts, settings, round);
    const before = session.concepts.length;
    session.concepts = composeConcepts(session.concepts, proposed);
    const added = session.concepts.slice(before);
    session.rounds.push({ round, inductionExamples: ids, pooledBullets: pooled, clusterMemberships: memberships, proposedConcepts: proposed });
    log(`Round ${round}: tool_1 compose — ${added.length} new concept(s): ${added.map((c) => c.name).join(', ')}`);

    let done = 0;
    log(`Round ${round}: model_1 evaluate — scoring ${added.length} concepts on ${session.dataset.length} docs`);
    await pMap(added, 2, async (c) => {
      const js = await scoreConcept(c, session.dataset, settings);
      session.judgments.push(...js);
      session.scores = judgmentsToScores(session.judgments);
      session.matches = assignMatches(session.scores, settings.threshold);
      log(`Round ${round}: model_1 evaluate — scored "${c.name}" (${++done}/${added.length})`);
      save();
    });
    log(`Round ${round}: tool_1 translate + assign — scores and matches updated`);
    save();
  }
  session.inductionExamples = selectInductionExamples(session, settings.iterations + 1);
}

// ---------- P10 / P11: model_4 ----------

const ONE_CONCEPT = { type: 'object', properties: { name: { type: 'string' }, prompt: { type: 'string' } }, required: ['name', 'prompt'] };

/** model_4 compose~: merges selected concepts into one. */
export async function mergeConcepts(selected: Concept[], settings: Settings): Promise<Concept> {
  const res = await callModel<{ name: string; prompt: string }>({
    role: 'model_4',
    model: settings.models.model_4,
    system: 'You edit concept definitions used for qualitative text analysis. You output only JSON matching the given schema.',
    prompt:
      `Merge the following concepts into a single broader concept that covers all of them. Give a 2–5 word name and one yes/no question that decides whether a document exhibits it.\n\n` +
      selected.map((c) => `- ${c.name}: ${c.prompt}`).join('\n'),
    schema: ONE_CONCEPT,
  });
  return { id: newId('c'), name: res.name.trim(), prompt: res.prompt.trim(), exampleIds: [...new Set(selected.flatMap((c) => c.exampleIds))], sourceBullets: [...new Set(selected.flatMap((c) => c.sourceBullets))], source: 'merged', round: 0, version: 1 };
}

/** model_4 decompose~: splits a concept into narrower subconcepts. */
export async function splitConcept(concept: Concept, settings: Settings): Promise<Concept[]> {
  const res = await callModel<{ subconcepts: { name: string; prompt: string }[] }>({
    role: 'model_4',
    model: settings.models.model_4,
    system: 'You edit concept definitions used for qualitative text analysis. You output only JSON matching the given schema.',
    prompt:
      `Split this concept into 2–4 narrower, non-overlapping subconcepts. For each give a 2–5 word name and one yes/no question that decides whether a document exhibits it.\n\n` +
      `- ${concept.name}: ${concept.prompt}`,
    schema: { type: 'object', properties: { subconcepts: { type: 'array', items: ONE_CONCEPT } }, required: ['subconcepts'] },
  });
  return res.subconcepts
    .filter((s) => s.name?.trim() && s.prompt?.trim())
    .slice(0, 4)
    .map((s) => ({ id: newId('c'), name: s.name.trim(), prompt: s.prompt.trim(), exampleIds: [], sourceBullets: concept.sourceBullets, source: 'split', round: 0, version: 1 }));
}
