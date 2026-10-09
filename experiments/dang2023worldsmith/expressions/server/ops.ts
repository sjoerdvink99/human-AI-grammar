// [model …] operations: typed input → one validated SVG candidate.
import { callModel } from './model.ts';
import { prompts, SYSTEM_PAINTER } from './prompts.ts';
import { sanitizeSvg, parseSvg } from '../src/shared/svg.ts';
import { clipOverlay, placeTiles, layoutBounds } from '../src/shared/tools.ts';
import { TILE, type Mask, type ModelOp, type LayoutCell, type Tile } from '../src/shared/types.ts';

const MAX_CONTEXT_SVG = 40_000;

const str = (v: unknown, name: string, allowEmpty = false): string => {
  if (typeof v !== 'string' || (!allowEmpty && !v.trim())) throw new HttpError(400, `Missing ${name}`);
  return v;
};
const svgIn = (v: unknown, name: string): string => {
  const s = str(v, name);
  parseSvg(s);
  if (s.length > MAX_CONTEXT_SVG) throw new HttpError(413, `${name} is too large (${s.length} chars) to send to the model`);
  return s;
};
const maskIn = (v: unknown, name: string): Mask => {
  const m = v as Mask;
  if (!m || !Array.isArray(m.rects) || !m.rects.length) throw new HttpError(400, `Missing ${name}`);
  return m;
};

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Call the model, validate the SVG, retry once on invalid output. */
async function paint(prompt: string, viewBox = `0 0 ${TILE} ${TILE}`): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({ system: SYSTEM_PAINTER, prompt: attempt ? prompt + '\nIMPORTANT: reply with only the SVG document.' : prompt });
    try {
      return sanitizeSvg(text, viewBox);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

export async function runOp(op: ModelOp, k: number, input: Record<string, unknown>): Promise<string> {
  switch (op) {
    case 'generateTile':
      return paint(prompts.generateTile(str(input.scenePrompt, 'scene prompt'), k));

    case 'generateFromSketch':
      return paint(prompts.generateFromSketch(str(input.sketchPrompt, 'sketch prompt', true), svgIn(input.sketchSvg, 'sketch'), k));

    case 'modifyWithSketch':
      return paint(
        prompts.modifyWithSketch(svgIn(input.tileSvg, 'tile'), str(input.scenePrompt, 'scene prompt', true), svgIn(input.sketchSvg, 'sketch'), k),
      );

    case 'modifyRegions': {
      const tile = svgIn(input.tileSvg, 'tile');
      const masks = input.masks as Mask[];
      if (!Array.isArray(masks) || !masks.length) throw new HttpError(400, 'Select at least one described region');
      const out = await paint(prompts.modifyRegions(tile, str(input.scenePrompt, 'scene prompt', true), masks, k));
      // Enforce the selection: only masked regions may change.
      const union: Mask = { ...masks[0], rects: masks.flatMap((m) => m.rects) };
      return clipOverlay(tile, out, union);
    }

    case 'modifyAlternative':
      return paint(prompts.modifyAlternative(svgIn(input.tileSvg, 'tile'), str(input.scenePrompt, 'scene prompt'), k));

    case 'generateAsset':
      return paint(prompts.generateAsset(str(input.assetPrompt, 'asset prompt'), k));

    case 'blendAsset': {
      const composite = svgIn(input.compositeSvg, 'composite canvas');
      const border = maskIn(input.border, 'asset border');
      const out = await paint(prompts.blendAsset(composite, border, str(input.blendPrompt, 'blend prompt', true), k));
      return clipOverlay(composite, out, border);
    }

    case 'composeWorld': {
      const layout = input.layout as LayoutCell[];
      const tiles = input.tiles as Tile[];
      if (!Array.isArray(layout) || layout.length < 1) throw new HttpError(400, 'Place at least one tile in the layout');
      if (!Array.isArray(tiles)) throw new HttpError(400, 'Missing tiles');
      const mask = input.mask as Mask;
      const base = placeTiles(layout, tiles);
      if (!mask || !mask.rects?.length) return base; // single tile / no neighbours: nothing to blend
      const { minC, minR } = layoutBounds(layout);
      const ctx = layout.map((c) => {
        const t = tiles.find((x) => x.id === c.tileId);
        if (!t) throw new HttpError(400, `Unknown tile ${c.tileId}`);
        const v = t.versions[t.current];
        return { col: c.col - minC, row: c.row - minR, svg: svgIn(v.svg, 'tile'), prompt: v.prompt };
      });
      const out = await paint(
        prompts.composeWorld(ctx, mask.width, mask.height, mask, str(input.blendPrompt, 'blend prompt', true)),
        `0 0 ${mask.width} ${mask.height}`,
      );
      return clipOverlay(base, out, mask);
    }

    default:
      throw new HttpError(400, `Unknown operation ${op as string}`);
  }
}
