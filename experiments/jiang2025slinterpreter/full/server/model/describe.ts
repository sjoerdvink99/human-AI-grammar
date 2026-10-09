// [model_1 translate]: gene_descriptions_1* -> description_features_1*
// model_1 is a "biomedical language representation model". Realised here by asking
// the LLM (through callModel) to place each description on a fixed set of
// interpretable biological axes, giving a numeric vector per gene.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { callModel, extractJson } from './provider.ts';

export const DESCRIPTION_AXES = [
  'DNA double-strand break repair',
  'single-strand / base excision repair',
  'mismatch repair',
  'DNA damage checkpoint',
  'cell cycle progression',
  'growth factor / RAS signalling',
  'PI3K-AKT-mTOR signalling',
  'chromatin remodelling',
  'transcriptional regulation',
  'apoptosis regulation',
  'metabolism',
  'oxidative stress / hypoxia response',
  'protein kinase activity',
  'nuclear localisation',
  'membrane / cytoplasmic localisation',
  'druggability (known targeting drug)',
] as const;

const SYSTEM = `You are a biomedical language representation model. You convert gene function descriptions into numeric feature vectors.
For each gene you receive, output a score between 0 and 1 for every axis, reflecting how strongly the description supports that axis.
Use only the description text. Respond with JSON only, no prose.`;

function buildPrompt(batch: [string, string][]) {
  return `Axes (in order):
${DESCRIPTION_AXES.map((a, i) => `${i}. ${a}`).join('\n')}

Genes:
${batch.map(([g, d]) => `- ${g}: ${d}`).join('\n')}

Return a JSON object mapping each gene symbol to an array of exactly ${DESCRIPTION_AXES.length} numbers in [0,1], in axis order.
Example: {"GENE1": [0.9, 0.1, ...], "GENE2": [...]}`;
}

function validate(obj: unknown, genes: string[]): Record<string, number[]> {
  if (!obj || typeof obj !== 'object') throw new Error('model_1 reply is not an object');
  const out: Record<string, number[]> = {};
  for (const g of genes) {
    const v = (obj as Record<string, unknown>)[g];
    if (!Array.isArray(v) || v.length !== DESCRIPTION_AXES.length) throw new Error(`model_1 reply missing/invalid vector for ${g}`);
    out[g] = v.map((x) => {
      const n = Number(x);
      if (!Number.isFinite(n)) throw new Error(`non-numeric value for ${g}`);
      return Math.min(1, Math.max(0, n));
    });
  }
  return out;
}

/** Deterministic stand-in used only when the model is unreachable; flagged in the UI. */
function fallbackFeatures(desc: string): number[] {
  const keywords = [
    ['double-strand', 'homologous', 'end joining', 'crosslink'], ['base excision', 'single-strand'], ['mismatch'],
    ['checkpoint', 'genotoxic'], ['cell division', 'cell cycle'], ['RAS', 'growth factor'], ['PI3K', 'mTOR'],
    ['chromatin'], ['transcription', 'gene expression'], ['apoptotic', 'apoptosis'], ['metabolism', 'oxidoreductase'],
    ['hypoxia', 'oxidative'], ['kinase'], ['nucleus', 'chromosome'], ['membrane', 'cytoplasm'], ['targeted by'],
  ];
  const lower = desc.toLowerCase();
  return keywords.map((ks) => (ks.some((k) => lower.includes(k.toLowerCase())) ? 1 : 0));
}

export async function translateDescriptions(
  descriptions: Record<string, string>,
  cacheDir: string,
  log: (m: string) => void = () => {},
): Promise<{ features: Record<string, number[]>; source: 'model' | 'fallback' | 'cache' }> {
  const hash = crypto.createHash('sha1').update(JSON.stringify(descriptions)).update(DESCRIPTION_AXES.join()).digest('hex').slice(0, 12);
  const cacheFile = path.join(cacheDir, `description_features_${hash}.json`);
  if (fs.existsSync(cacheFile)) return { features: JSON.parse(fs.readFileSync(cacheFile, 'utf8')), source: 'cache' };

  const entries = Object.entries(descriptions);
  const batches: [string, string][][] = [];
  for (let i = 0; i < entries.length; i += 25) batches.push(entries.slice(i, i + 25));
  try {
    const results = await Promise.all(
      batches.map(async (batch, bi) => {
        let lastErr: unknown;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const reply = await callModel({ system: SYSTEM, prompt: buildPrompt(batch) });
            const v = validate(extractJson(reply), batch.map(([g]) => g));
            log(`model_1 batch ${bi + 1}/${batches.length} ok`);
            return v;
          } catch (e) {
            lastErr = e;
            log(`model_1 batch ${bi + 1} attempt ${attempt + 1} failed: ${(e as Error).message}`);
          }
        }
        throw lastErr;
      }),
    );
    const features = Object.assign({}, ...results) as Record<string, number[]>;
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(features));
    return { features, source: 'model' };
  } catch (e) {
    log(`model_1 unavailable, using keyword fallback: ${(e as Error).message}`);
    return { features: Object.fromEntries(entries.map(([g, d]) => [g, fallbackFeatures(d)])), source: 'fallback' };
  }
}
