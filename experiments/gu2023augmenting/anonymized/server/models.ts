// The three distinct model roles of process 1. One prompt per operation, built only from the
// representations present in the preceding state.
import path from 'node:path';
import { z } from 'zod';
import { callModel } from './model.ts';
import { tileStats } from './tools/image.ts';
import { FEATURE_NAMES, Tile, TileFeatures, TilePriority, TileScore } from '../shared/types.ts';

const unit = z.coerce.number().transform((v) => Math.min(1, Math.max(0, v)));

function requireAllTiles<T extends { tileId: string }>(items: T[], tiles: Tile[], role: string): T[] {
  const byId = new Map(items.map((i) => [i.tileId, i]));
  const missing = tiles.filter((t) => !byId.has(t.id)).map((t) => t.id);
  if (missing.length) throw new Error(`${role}: missing tiles ${missing.join(', ')}`);
  return tiles.map((t) => byId.get(t.id)!);
}

function tileList(tiles: Tile[], dir: string) {
  return tiles.map((t) => `- ${t.id} (row ${t.row + 1}, col ${t.col + 1}): ${path.join(dir, 'tiles', `${t.id}.png`)}`).join('\n');
}

const featuresSchema = z.object({
  tiles: z.array(
    z.object({
      id: z.string(),
      ...Object.fromEntries(FEATURE_NAMES.map((f) => [f, unit])) as Record<(typeof FEATURE_NAMES)[number], typeof unit>,
    }),
  ),
});

/** [model_1 extract]~ : r2* -> r3* (numeric feature vectors per tile). */
export async function extractFeatures(tiles: Tile[], dir: string): Promise<TileFeatures[]> {
  const prompt = `You are a visual feature extractor (model_1). An image has been cut into a ${Math.sqrt(tiles.length)}x${Math.sqrt(tiles.length)} grid of tiles.
Use the Read tool to look at EVERY tile image below, then rate each tile on these features, each a number from 0 to 1:
- content_density: how much of the tile is filled with objects/structure rather than empty background
- structural_detail: amount of fine detail, edges, texture
- color_variation: diversity of colors and contrast
- irregularity: how unusual, atypical or anomalous the content looks compared with the other tiles
- clarity: how sharp and readable the content is (1 = crisp, 0 = blurred or empty)

Tiles:
${tileList(tiles, dir)}

Reply with ONLY a JSON object, no prose:
{"tiles":[{"id":"t_0_0","content_density":0.0,"structural_detail":0.0,"color_variation":0.0,"irregularity":0.0,"clarity":0.0}, ...]}
Include every tile id exactly once.`;
  const out = await callModel({
    role: 'model_1 extract',
    prompt,
    imageDir: dir,
    schema: featuresSchema,
    mock: async () => {
      const stats = await Promise.all(tiles.map((t) => tileStats(path.join(dir, 'tiles', `${t.id}.png`))));
      const meanEdges = stats.reduce((a, s) => a + s.edges, 0) / stats.length;
      return {
        tiles: tiles.map((t, i) => {
          const s = stats[i];
          return {
            id: t.id,
            content_density: Math.min(1, s.std * 3.5),
            structural_detail: Math.min(1, s.edges * 8),
            color_variation: Math.min(1, s.saturation * 2),
            irregularity: Math.min(1, Math.max(0, (s.edges - meanEdges) * 12 + 0.3)),
            clarity: Math.min(1, 0.4 + s.std * 2),
          };
        }),
      };
    },
  });
  return requireAllTiles(
    out.tiles.map((t) => ({ tileId: t.id, values: Object.fromEntries(FEATURE_NAMES.map((f) => [f, t[f]])) as TileFeatures['values'] })),
    tiles,
    'model_1',
  );
}

const scoresSchema = z.object({
  tiles: z.array(z.object({ id: z.string(), interest: unit, reason: z.string().max(400) })),
});

/** [model_2 evaluate]~ : r2* + r3* -> r4* (interest score per tile, with a short reason). */
export async function evaluateTiles(tiles: Tile[], features: TileFeatures[], dir: string): Promise<TileScore[]> {
  const fmap = new Map(features.map((f) => [f.tileId, f.values]));
  const prompt = `You are a tile evaluator (model_2). Decide which tiles of a large image most deserve a human reviewer's close attention:
tiles with notable, unusual, dense or informative content score high; empty, uniform or redundant background scores low.
Use the Read tool to look at every tile image. Extracted features (0-1) are given for reference.

Tiles:
${tiles
  .map((t) => {
    const v = fmap.get(t.id)!;
    return `- ${t.id} (row ${t.row + 1}, col ${t.col + 1}): ${path.join(dir, 'tiles', `${t.id}.png`)}  features ${FEATURE_NAMES.map((f) => `${f}=${v[f].toFixed(2)}`).join(' ')}`;
  })
  .join('\n')}

Reply with ONLY a JSON object, no prose:
{"tiles":[{"id":"t_0_0","interest":0.0,"reason":"one short sentence on what is in the tile and why it matters"}, ...]}
Include every tile id exactly once. interest is a number from 0 to 1.`;
  const out = await callModel({
    role: 'model_2 evaluate',
    prompt,
    imageDir: dir,
    schema: scoresSchema,
    mock: () => ({
      tiles: tiles.map((t) => {
        const v = fmap.get(t.id)!;
        const interest = 0.35 * v.irregularity + 0.25 * v.content_density + 0.25 * v.structural_detail + 0.15 * v.color_variation;
        return { id: t.id, interest, reason: interest > 0.5 ? 'Dense, irregular content (mock).' : 'Mostly background (mock).' };
      }),
    }),
  });
  return requireAllTiles(out.tiles.map((t) => ({ tileId: t.id, interest: t.interest, reason: t.reason })), tiles, 'model_2');
}

const prioritySchema = z.object({ tiles: z.array(z.object({ id: z.string(), priority: unit })) });

/**
 * [model_3 evaluate]~ : r3* + r4* (on the tile grid) -> r5* (calibrated priority).
 * A second, text-only judge that calibrates model_2's scores across the whole grid and its neighbourhoods.
 */
export async function prioritizeTiles(tiles: Tile[], features: TileFeatures[], scores: TileScore[]): Promise<TilePriority[]> {
  const fmap = new Map(features.map((f) => [f.tileId, f.values]));
  const smap = new Map(scores.map((s) => [s.tileId, s]));
  const grid = Math.sqrt(tiles.length);
  const prompt = `You are a calibration judge (model_3). A large image was split into a ${grid}x${grid} grid. For each tile you get extracted
features and a first reviewer's interest score with its reason. Produce a final review priority in [0,1] for each tile:
- spread the scores so that the full range is used (the most important tile near 1, plain background near 0)
- correct the first reviewer where its reason and the features disagree
- slightly raise tiles that neighbour high-priority tiles when they plausibly continue the same structure

Tiles (row and col are 1-based):
${tiles
  .map((t) => {
    const v = fmap.get(t.id)!;
    const s = smap.get(t.id)!;
    return `${t.id} row=${t.row + 1} col=${t.col + 1} ${FEATURE_NAMES.map((f) => `${f}=${v[f].toFixed(2)}`).join(' ')} interest=${s.interest.toFixed(2)} reason="${s.reason.replace(/"/g, "'")}"`;
  })
  .join('\n')}

Reply with ONLY a JSON object, no prose: {"tiles":[{"id":"t_0_0","priority":0.0}, ...]} with every tile id exactly once.`;
  const out = await callModel({
    role: 'model_3 evaluate',
    prompt,
    schema: prioritySchema,
    mock: () => {
      const vals = tiles.map((t) => smap.get(t.id)!.interest);
      const lo = Math.min(...vals), hi = Math.max(...vals);
      return { tiles: tiles.map((t, i) => ({ id: t.id, priority: hi > lo ? (vals[i] - lo) / (hi - lo) : 0.5 })) };
    },
  });
  return requireAllTiles(out.tiles.map((t) => ({ tileId: t.id, priority: t.priority })), tiles, 'model_3');
}
