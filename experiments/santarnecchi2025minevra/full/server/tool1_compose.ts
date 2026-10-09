// tool_1 compose — prompt augmentation and request orchestration (deterministic).
// prompt_1 + environment_1 + vr_scene_1 → augmented_prompt_1   (GenAI mode)
// prompt_1 + environment_1 + vr_scene_1 → search_query_1       (library retrieval mode)
import { ENVIRONMENTS, type ComposeRequest, type SearchQuery } from '../shared/types.ts';

const STOPWORDS = new Set(
  ('a an the of with and or for to in on at by from into some any me my i want please make create ' +
    'generate give add put place get need would like could can you show build spawn one new that this ' +
    'is be it its which who very really big small large little nice cool').split(/\s+/),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/** Crude singularisation so "chairs" matches "chair". */
export function stem(t: string): string {
  if (t.endsWith('ies') && t.length > 4) return t.slice(0, -3) + 'y';
  if (t.endsWith('es') && /(s|x|z|ch|sh)es$/.test(t)) return t.slice(0, -2);
  if (t.endsWith('s') && !t.endsWith('ss') && t.length > 3) return t.slice(0, -1);
  return t;
}

function sceneContext(req: ComposeRequest): string {
  const names = [...new Set(req.vrScene.objects.map((o) => o.name))].slice(0, 8);
  return names.length ? ` It will stand next to: ${names.join(', ')}.` : '';
}

export function composeAugmentedPrompt(req: ComposeRequest): string {
  const env = ENVIRONMENTS[req.environment];
  return (
    `${req.prompt.trim()}, designed to fit a ${env.style} (${env.label.toLowerCase()} environment).` +
    sceneContext(req) +
    ' A single object, whole and fully visible, centered, three-quarter front view, ' +
    'clear silhouette, consistent lighting, isolated on a plain background.'
  );
}

export function composeSearchQuery(req: ComposeRequest): SearchQuery {
  const terms = [...new Set(tokenize(req.prompt).map(stem))];
  const boosts = [...ENVIRONMENTS[req.environment].libraryBoost];
  return {
    text: `${terms.join(' ')} [${ENVIRONMENTS[req.environment].label}]`,
    terms,
    boosts,
  };
}
