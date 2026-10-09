// Process 2 — Generate Scene Modification Suggestions (model_1 steps).
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Action, ObjectParameters, SceneState, Suggestion } from '../shared/types';
import { validateActions, validateSuggestions } from '../shared/validate';
import { callModel } from './llm';
import { VIEW_DIR } from './paths';
import { resolveAddActions } from './retrieve';

/** Store a `scene_view` PNG (rendered by the client, tool translate) and return its id. */
export function saveSceneView(dataUrl: string): string {
  const id = randomUUID();
  writeFileSync(path.join(VIEW_DIR, `${id}.png`), Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64'));
  return id;
}
export const sceneViewPath = (id: string) => {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('bad scene view id');
  return path.join(VIEW_DIR, `${id}.png`);
};

const describeParams = (params: ObjectParameters[]) =>
  JSON.stringify(
    params.map((p) => ({
      id: p.id,
      name: p.name,
      position: p.position.map((n) => +n.toFixed(2)),
      rotation: p.rotation.map((n) => Math.round(n)),
      scale: p.scale.map((n) => +n.toFixed(2)),
      size: p.size.map((n) => +n.toFixed(2)),
      color: p.color,
      material: p.material,
    })),
  );

const COORDS = (room: SceneState['room']) =>
  `Coordinates: metres, y is up, the floor is y=0. The room spans x from ${-room.width / 2} (left/west) to ${room.width / 2} (right/east), z from ${-room.depth / 2} (back/north wall, top of the top-view image) to ${room.depth / 2} (front/south, bottom of the image); ceiling at y=${room.height}.
An object's position is the centre of its footprint on the floor. rotation is [x,y,z] in degrees; rotation y=0 means the object's front faces +z (towards the bottom of the top view); y=180 faces the back wall, y=90 faces +x, y=-90 faces -x.
The top view is a straight-down orthographic render of the whole room with a 1 m grid; each object is labelled with its id.`;

const SUGGEST_SYSTEM = `You are an interior-design assistant inside an immersive VR scene authoring tool.
The user speaks design requests. You look at a top-down image of the current scene and the parameters of every object, and you propose distinct, concrete alternatives that each answer the request.`;

/** [model_1 generate]~ request + scene_view + object_parameters -> suggestions. */
export async function generateSuggestions(
  request: string,
  sceneViewFile: string,
  params: ObjectParameters[],
  room: SceneState['room'],
): Promise<Suggestion[]> {
  const out = await callModel({
    op: 'model_1 generate suggestions',
    system: SUGGEST_SYSTEM,
    images: [sceneViewFile],
    prompt: `Design request: "${request}"

The image is the top view of the current scene.
${COORDS(room)}

Object parameters (JSON):
${describeParams(params)}

Propose 3 alternative suggestions that each fully answer the request in a different way (different placements, styles, colours or objects). Each must be achievable by adding objects, moving/rotating/scaling/recolouring/changing material of existing objects, or deleting objects.
Return {"suggestions": [{"title": "<max 6 words>", "description": "<1-3 sentences saying concretely what changes, naming objects and where>"}]}`,
    validate: (j) => validateSuggestions(j),
  });
  return out.map((s) => ({ ...s, id: randomUUID().slice(0, 8) }));
}

const ACTIONS_SYSTEM = `You translate one interior-design suggestion into a list of executable scene-editing actions for a VR authoring tool.
Actions:
- {"type":"add","name":"<short name>","description":"<what kind of object, its style, colour and size, in a sentence>","position":[x,y,z],"rotation":[0,ry,0],"scale":[1,1,1],"color":"#rrggbb","material":"matte|glossy|metal|wood|fabric|glass"}
- {"type":"modify","objectId":"<existing id>", and only the fields that change: "position","rotation","scale","color","material"}
- {"type":"delete","objectId":"<existing id>"}
Only refer to object ids that exist in the parameters. Keep objects inside the room, on the floor (y=0) unless they stand on another object (then y = that object's top height) or hang from the ceiling, and avoid overlapping footprints using the given sizes. Omit optional fields you do not want to set.`;

/**
 * [model_1 translate]~ suggestion + scene_view + object_parameters -> actions.
 * Used by process 2 (initial translation) and process 5 (regeneration, with a fresh scene_view_2 and
 * object_parameters_2). The original request is deliberately not part of the prompt — it is not in the
 * design's state for this step; the suggestion text carries the intent.
 * Add actions are then resolved to library assets by process 3.
 */
export async function translateToActions(
  suggestion: Suggestion,
  sceneViewFile: string,
  params: ObjectParameters[],
  room: SceneState['room'],
  previous?: Action[],
): Promise<{ actions: Action[]; warnings: string[] }> {
  const ctx = { objectIds: new Set(params.map((p) => p.id)), room };
  const regen = previous
    ? `\nThe user was not satisfied with the previous result of this suggestion (previous actions: ${JSON.stringify(previous.map(stripResolved))}). Produce a different, better realisation of the same suggestion.`
    : '';
  const result = await callModel({
    op: previous ? 'model_1 translate actions (regenerate)' : 'model_1 translate actions',
    system: ACTIONS_SYSTEM,
    images: [sceneViewFile],
    prompt: `Suggestion: "${suggestion.title}" — ${suggestion.description}${regen}

The image is the top view of the current scene.
${COORDS(room)}

Object parameters (JSON):
${describeParams(params)}

Return {"actions": [ ... ]}`,
    validate: (j) => validateActions(j, ctx),
  });
  const warnings = [...result.warnings];
  const actions = await resolveAddActions(result.actions, warnings);
  return { actions, warnings };
}

function stripResolved(a: Action) {
  if (a.type !== 'add') return a;
  const { assetId: _a, assetQuery: _q, matchScore: _m, ...rest } = a;
  return rest;
}
