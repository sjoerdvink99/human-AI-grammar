// Process 3 — Retrieve Assets for Add Actions.
// [tool select] actions -> add_action ; [model_1 generate]~ add_action + asset_labels -> asset_query ;
// [model_3 match] asset_query + asset_labels + assets -> matched_asset
import { ASSET_BY_ID } from '../shared/assets';
import type { Action, AddAction, AssetLabel, AssetQuery } from '../shared/types';
import { validateAssetQueries } from '../shared/validate';
import { loadAssetLabels } from './annotate';
import { callModel } from './llm';
import { cosine, embed } from './local-models';

/** [tool select]: pick the actions that require adding an object. */
export const selectAddActions = (actions: Action[]): AddAction[] => actions.filter((a): a is AddAction => a.type === 'add');

const labelText = (l: AssetLabel) => `${l.name}. ${l.category}. ${l.labels.join(', ')}`;

/** [model_1 generate]~: determine category and description of the desired object for each add action. */
export async function generateAssetQueries(adds: AddAction[], labels: AssetLabel[]): Promise<AssetQuery[]> {
  const categories = [...new Set(labels.map((l) => l.category))].sort();
  return callModel({
    op: 'model_1 generate asset_query',
    system: `You help retrieve 3D models from an annotated library. For each requested object you choose the best library category and write a short retrieval description in the same style as the library's labels (object type, style, colour, material).`,
    prompt: `Library categories: ${categories.join(', ')}
Example library entries: ${labels
      .slice(0, 8)
      .map((l) => JSON.stringify(labelText(l)))
      .join('; ')}

Objects to add (in order):
${adds.map((a, i) => `${i + 1}. ${a.name}: ${a.description}`).join('\n')}

Return {"queries": [{"category": "<one of the library categories>", "description": "<retrieval description>"}]} with exactly ${adds.length} items in the same order.
Start each description with the object type and its usual synonyms (e.g. "armchair, lounge chair"), then shape and size. Do not mention colour or material — those are applied separately.`,
    validate: (j) => validateAssetQueries(j, adds.length, categories),
  });
}

/** [model_3 match]: embed the query and return the most similar annotated asset (within the category when possible). */
export async function matchAsset(query: AssetQuery, labels: AssetLabel[]): Promise<{ assetId: string; score: number }> {
  const inCat = labels.filter((l) => l.category === query.category && ASSET_BY_ID.has(l.assetId));
  const pool = inCat.length ? inCat : labels.filter((l) => ASSET_BY_ID.has(l.assetId));
  if (!pool.length) throw new Error('asset library has no annotated assets');
  // score = mean of similarity to the full label text and to the asset's name (object type dominates)
  const [q, ...vecs] = await embed([`${query.category}. ${query.description}`, ...pool.map(labelText), ...pool.map((l) => l.name)]);
  const full = vecs.slice(0, pool.length);
  const names = vecs.slice(pool.length);
  let best = { assetId: pool[0].assetId, score: -Infinity };
  full.forEach((c, i) => {
    const score = (cosine(q, c) + cosine(q, names[i])) / 2;
    if (score > best.score) best = { assetId: pool[i].assetId, score };
  });
  return best;
}

/** Runs process 3 for every add action of a suggestion; returns actions with assetId filled in. */
export async function resolveAddActions(actions: Action[], warnings: string[]): Promise<Action[]> {
  const adds = selectAddActions(actions);
  if (!adds.length) return actions;
  const labels = loadAssetLabels();
  if (!labels.length) {
    warnings.push('Asset library is not annotated yet (open Asset library admin) — add actions skipped');
    return actions.filter((a) => a.type !== 'add');
  }
  const queries = await generateAssetQueries(adds, labels);
  const matches = await Promise.all(queries.map((q) => matchAsset(q, labels)));
  adds.forEach((a, i) => {
    a.assetQuery = queries[i];
    a.assetId = matches[i].assetId;
    a.matchScore = +matches[i].score.toFixed(3);
  });
  return actions;
}
