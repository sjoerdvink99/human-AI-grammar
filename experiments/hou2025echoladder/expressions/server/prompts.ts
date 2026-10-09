// One prompt per model operation, built only from the representations in the preceding state.
import type { ActionSet, AddOp, AssetLabel, AssetQuery, ObjectParameters, Suggestion } from '../shared/types.js';

const SCENE_CONVENTIONS = `Scene conventions: metres; y is up; the floor is the plane y=0 spanning x and z from -10 to 10; the default camera looks from +z toward the origin; rotationY is degrees about the vertical axis; objects sit on the floor at their position.`;

// ---- process 1: [model_1 extract]~ thumbnails → asset_labels ----
export const labelAssetSystem = `You label 3D assets for a scene-authoring library. You see only a rendered thumbnail of each asset. Describe what the object is so it can be retrieved later from natural-language requests.`;
export const labelAssetSchema = {
  type: 'object', required: ['labels'],
  properties: {
    labels: {
      type: 'array',
      items: {
        type: 'object', required: ['assetId', 'name', 'category', 'description', 'tags', 'colors'],
        properties: {
          assetId: { type: 'string' }, name: { type: 'string', description: 'short noun phrase, e.g. "wooden dining chair"' },
          category: { type: 'string', description: 'one of furniture, lighting, plants, decor, electronics, outdoor, other' },
          description: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, colors: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
};
export function labelAssetPrompt(items: { assetId: string; file: string }[]): string {
  return `Label each asset from its thumbnail image. Return one label per asset id.\n${items.map((i) => `- asset ${i.assetId}: ${i.file}`).join('\n')}`;
}

// ---- process 2: [model_1 generate]~ request + scene_view + object_parameters → suggestions ----
export const suggestionsSystem = `You are a creative assistant inside a 3D scene editor. The user speaks a request about their scene. Propose distinct, concrete edit suggestions that address the request. Each suggestion must be achievable by adding library objects, or moving, rotating, scaling, recoloring or removing existing objects. ${SCENE_CONVENTIONS}`;
export const suggestionsSchema = {
  type: 'object', required: ['suggestions'],
  properties: {
    suggestions: {
      type: 'array', minItems: 1, maxItems: 5,
      items: { type: 'object', required: ['title', 'description'], properties: { title: { type: 'string', description: 'max 8 words' }, description: { type: 'string', description: 'one or two sentences describing the edit' } } },
    },
  },
};
export function suggestionsPrompt(request: string, objectParameters: ObjectParameters[], labelsSummary: string): string {
  return `User request: "${request}"

Current objects (object_parameters):
${JSON.stringify(objectParameters, null, 1)}

Kinds of objects available in the asset library: ${labelsSummary || 'unknown'}

The attached image is the current view of the scene. Give 3 to 4 alternative suggestions, ordered from most to least likely to satisfy the request.`;
}

// ---- process 2/5: [model_1 translate]~ suggestion + scene_view + object_parameters → actions ----
export const actionsSystem = `You translate one scene-editing suggestion into executable operations for a 3D editor. Allowed ops:
- {"op":"add","description":"<what object to add, in words>","position":[x,0,z],"rotationY":deg,"scale":s}
- {"op":"move","target":"<object id>","position":[x,y,z]}
- {"op":"rotate","target":"<object id>","rotationY":deg}
- {"op":"scale","target":"<object id>","scale":s}
- {"op":"recolor","target":"<object id>","color":"#rrggbb"}
- {"op":"remove","target":"<object id>"}
Targets must be ids from the object list. Avoid placing objects inside each other: use the bboxSize values. ${SCENE_CONVENTIONS}`;
export const actionsSchema = {
  type: 'object', required: ['ops'],
  properties: {
    ops: {
      type: 'array',
      items: {
        type: 'object', required: ['op'],
        properties: {
          op: { type: 'string', enum: ['add', 'move', 'rotate', 'scale', 'recolor', 'remove'] },
          target: { type: 'string' }, description: { type: 'string' },
          position: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
          rotationY: { type: 'number' }, scale: { type: 'number' }, color: { type: 'string' },
        },
      },
    },
  },
};
export function actionsPrompt(suggestion: Suggestion, objectParameters: ObjectParameters[], previous?: ActionSet): string {
  return `Suggestion to implement: "${suggestion.title}" — ${suggestion.description}

Current objects (object_parameters):
${JSON.stringify(objectParameters, null, 1)}
${previous ? `\nA previous translation was rejected by the user; produce a different realisation:\n${JSON.stringify(previous.ops)}\n` : ''}
The attached image is the current view of the scene. Return the ops.`;
}

// ---- process 3: [model_1 generate]~ add_action → asset_query ----
export const assetQuerySystem = `You turn an "add object" operation from a 3D editor into a structured retrieval query for an asset library.`;
export const assetQuerySchema = {
  type: 'object', required: ['category', 'description', 'tags'],
  properties: { category: { type: 'string', description: 'furniture, lighting, plants, decor, electronics, outdoor or other' }, description: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } } },
};
export function assetQueryPrompt(addAction: AddOp, categories: string[]): string {
  return `Add operation: ${JSON.stringify(addAction)}\nCategories present in the library: ${categories.join(', ')}\nReturn the query.`;
}

// ---- process 3: [model_3 match] asset_query + asset_labels → matched_asset ----
export const matchSystem = `You are a retrieval component. Given a query and a list of labelled assets, return the id of the single asset that best matches. Return "none" only if nothing is remotely suitable.`;
export const matchSchema = { type: 'object', required: ['assetId'], properties: { assetId: { type: 'string' } } };
export function matchPrompt(query: AssetQuery, labels: AssetLabel[]): string {
  return `Query: ${JSON.stringify(query)}\n\nAssets:\n${labels.map((l) => `${l.assetId}: ${l.name} [${l.category}] ${l.tags.join(', ')} — ${l.description}`).join('\n')}`;
}
