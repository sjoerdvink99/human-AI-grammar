// Maps recorded generation inputs to the model operation (and tool post-processing) that realises them.
import { clipToMask, composeAsset, strokesToMask, strokesToSvg } from './tools';
import type { Asset, GenInputs, ModelOp, ModelResponse, Svg } from './types';
import { TILE_SIZE } from './types';

export interface BuiltRequest { op: ModelOp; post?: (r: ModelResponse) => Svg }

export function buildRequest(i: GenInputs, assets: Asset[]): BuiltRequest {
  switch (i.kind) {
    case 'text': // P1
      return { op: { op: 'generate-tile', scenePrompt: i.prompt } };
    case 'sketch': // P2
      return { op: { op: 'generate-from-sketch', sketchPrompt: i.prompt, sketchSvg: strokesToSvg(i.sketch ?? [], TILE_SIZE, TILE_SIZE, '#ffffff') } };
    case 'sketch-refine': // P3
      return { op: { op: 'modify-with-sketch', tileSvg: i.baseImage!, scenePrompt: i.prompt, sketchSvg: strokesToSvg(i.sketch ?? []) } };
    case 'regions': { // P4: [tool translate] regions → region_masks, then [model modify]~, then clip to the masks
      const regions = (i.regions ?? []).map((r) => ({ description: r.description, mask: strokesToMask(r.strokes) }));
      const union = strokesToMask((i.regions ?? []).flatMap((r) => r.strokes));
      const base = i.baseImage!;
      return {
        op: { op: 'modify-regions', tileSvg: base, scenePrompt: i.prompt, regions },
        post: (r) => clipToMask(base, r.svg, union, 3),
      };
    }
    case 'branch': // P6
      return { op: { op: 'modify-branch', tileSvg: i.baseImage!, scenePrompt: i.prompt, previousPrompt: i.previousPrompt ?? '' } };
    case 'asset': // P7
      return { op: { op: 'generate-asset', assetPrompt: i.prompt } };
    case 'asset-blend': { // P8: composite_canvas + asset_border → [model modify]~ clipped to the border
      const p = i.placement!;
      const asset = assets.find((a) => a.id === p.assetId);
      if (!asset) throw new Error('The asset used here was removed from the library.');
      const composite = composeAsset(i.baseImage!, asset.svg, p);
      const border = strokesToMask(i.border ?? []);
      return {
        op: { op: 'blend-asset', tileSvg: i.baseImage!, assetSvg: asset.svg, placement: { x: Math.round(p.x), y: Math.round(p.y), w: Math.round(p.w), h: Math.round(p.h) }, border, blendPrompt: i.prompt, scenePrompt: i.scenePrompt ?? '' },
        post: (r) => clipToMask(composite, r.svg, border, 4),
      };
    }
  }
}
