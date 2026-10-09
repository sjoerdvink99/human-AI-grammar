// Process 1 — Construct financial narrative (model_1 decompose / assign / compose / compose).
import { callLLMJson } from './llm.ts';
import {
  FINANCIAL_ATTRIBUTES,
  type AttributeLabel,
  type FinancialAttribute,
  type KnowledgeEntry,
  type KnowledgeMatch,
  type NarrativeSection,
  type Script,
  type SemanticChunk,
} from '../shared/types.ts';

const SYSTEM = 'You are a financial news editor helping a data journalist turn fragmented corporate-financial news into a data video.';

function isAttr(a: unknown): a is FinancialAttribute {
  return typeof a === 'string' && (FINANCIAL_ATTRIBUTES as readonly string[]).includes(a);
}
function str(v: unknown, field: string): string {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`"${field}" must be a non-empty string`);
  return v.trim();
}

/** [model_1 decompose]: source_fragments + financial_knowledge -> semantic_chunks */
export async function decompose(fragments: string[], knowledge: KnowledgeEntry[]): Promise<SemanticChunk[]> {
  const prompt = `Split the following fragmented financial news into event-related chunks. Each chunk covers one event or fact
(e.g. a revenue result, a guidance change, a stock move, an unrelated quote). Keep the original wording; do not invent facts.
Every sentence of the source must belong to exactly one chunk.

Financial attributes we care about (for orientation only): ${knowledge.map((k) => k.name).join(', ')}.

SOURCE FRAGMENTS:
${fragments.map((f, i) => `[${i + 1}] ${f}`).join('\n\n')}

Return JSON: [{"text": "<verbatim chunk text>", "event": "<3-8 word event summary>"}]`;
  return callLLMJson(
    prompt,
    (v) => {
      if (!Array.isArray(v) || v.length === 0) throw new Error('expected a non-empty array');
      return v.map((c: any, i) => ({ id: `c${i + 1}`, text: str(c.text, 'text'), event: str(c.event, 'event') }));
    },
    { system: SYSTEM },
  );
}

/** [model_1 assign]: semantic_chunks + knowledge_matches -> attribute_labels (fixed set enforced in code) */
export async function assign(chunks: SemanticChunk[], matches: KnowledgeMatch[], knowledge: KnowledgeEntry[]): Promise<AttributeLabel[]> {
  const byId = new Map(knowledge.map((k) => [k.id, k]));
  const blocks = chunks
    .map((c) => {
      const m = matches.find((x) => x.chunkId === c.id);
      const cands = (m?.entries ?? [])
        .map((e) => {
          const k = byId.get(e.id);
          return k ? `   - ${k.attribute}: ${k.definition} Example: "${k.examples[0]}"` : '';
        })
        .join('\n');
      return `${c.id}: "${c.text}"\n  Retrieved definitions:\n${cands}`;
    })
    .join('\n\n');
  const prompt = `Tag each news chunk with exactly one financial attribute. Use the retrieved definitions and examples as guidance.
Allowed attributes: ${FINANCIAL_ATTRIBUTES.join(', ')}.
Use "non-financial" for passages unrelated to the company's finances.

${blocks}

Return JSON: [{"chunkId": "c1", "attribute": "<one allowed attribute>"}] covering every chunk.`;
  return callLLMJson(
    prompt,
    (v) => {
      if (!Array.isArray(v)) throw new Error('expected an array');
      const out = chunks.map((c) => {
        const hit = (v as any[]).find((x) => x?.chunkId === c.id);
        if (!hit) throw new Error(`missing label for ${c.id}`);
        if (!isAttr(hit.attribute)) throw new Error(`invalid attribute "${hit.attribute}" for ${c.id}`);
        return { chunkId: c.id, attribute: hit.attribute };
      });
      return out;
    },
    { system: SYSTEM },
  );
}

/** [model_1 compose]~: semantic_chunks + attribute_labels -> narrative_sections (one per attribute) */
export async function composeSections(chunks: SemanticChunk[], labels: AttributeLabel[]): Promise<NarrativeSection[]> {
  const groups = new Map<FinancialAttribute, string[]>();
  for (const l of labels) {
    if (l.attribute === 'non-financial') continue;
    const c = chunks.find((x) => x.id === l.chunkId);
    if (c) groups.set(l.attribute, [...(groups.get(l.attribute) ?? []), c.text]);
  }
  if (groups.size === 0) throw new Error('No financial content found in the source text.');
  const prompt = `For each financial attribute below, synthesize one coherent story section (2-4 sentences) from its chunks.
Merge duplicates, keep every number exactly as given, do not add facts.

${[...groups].map(([a, t]) => `ATTRIBUTE ${a}:\n${t.map((x) => `- ${x}`).join('\n')}`).join('\n\n')}

Return JSON: [{"attribute": "<attribute>", "text": "<section>"}] with exactly one item per attribute listed.`;
  return callLLMJson(
    prompt,
    (v) => {
      if (!Array.isArray(v)) throw new Error('expected an array');
      const out: NarrativeSection[] = [];
      for (const a of groups.keys()) {
        const hit = (v as any[]).find((x) => x?.attribute === a);
        if (!hit) throw new Error(`missing section for ${a}`);
        out.push({ attribute: a, text: str(hit.text, 'text') });
      }
      return out;
    },
    { system: SYSTEM },
  );
}

/** [model_1 compose]~: narrative_sections -> script (titled, inverted-pyramid ordered JSON) */
export async function composeScript(sections: NarrativeSection[], fragments: string[]): Promise<Script> {
  const prompt = `Write a data-video script from these story sections. Order clips by the inverted-pyramid principle
(most newsworthy, high-impact facts first; background and context last). One clip per section.
For each clip write: a short heading, an on-screen caption (max 14 words), and narration (1-3 sentences, spoken style, keeps numbers exact).
Also give a video title and identify the company and its stock ticker (use "" if unknown).

SECTIONS:
${sections.map((s) => `[${s.attribute}] ${s.text}`).join('\n')}

(First source fragment for company context: "${fragments[0]?.slice(0, 400) ?? ''}")

Return JSON: {"title": "...", "company": "...", "ticker": "...", "clips": [{"attribute": "<attribute>", "heading": "...", "caption": "...", "narration": "..."}]}`;
  return callLLMJson(
    prompt,
    (v: any) => {
      if (!v || !Array.isArray(v.clips) || v.clips.length === 0) throw new Error('clips missing');
      const allowed = new Set(sections.map((s) => s.attribute));
      return {
        title: str(v.title, 'title'),
        company: typeof v.company === 'string' ? v.company : '',
        ticker: typeof v.ticker === 'string' ? v.ticker.toUpperCase() : '',
        clips: v.clips.map((c: any, i: number) => {
          if (!isAttr(c.attribute) || !allowed.has(c.attribute)) throw new Error(`clip ${i} has attribute "${c.attribute}" not among sections`);
          return {
            id: `clip${i + 1}`,
            attribute: c.attribute,
            heading: str(c.heading, 'heading'),
            caption: str(c.caption, 'caption'),
            narration: str(c.narration, 'narration'),
          };
        }),
      };
    },
    { system: SYSTEM },
  );
}
