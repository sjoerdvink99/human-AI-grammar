// Process 1 (Select Player Group and Representatives), automated part:
//   game_logs_1 + attire_images_1* -[tool_1 extract]-> social_graphs_1* + preference_features_1
//   -[model_1 translate]-> social_embeddings_1* -[model_2 translate]-> avatar_embeddings_1*
//   -[tool_1 compose]-> player_preferences_1 -[tool_2 translate]-> preference_projections_1*
// The two [human select] steps happen in the browser (projection lasso and group table).
import fs from 'node:fs';
import path from 'node:path';
import { extractFromLogs, composePreferences } from './tools/tool1_extract.js';
import { projectPreferences } from './tools/tool2_reduce.js';
import { runModel } from './model/index.js';

function buildCtx(c) {
  return { ...c, byId: new Map(c.prefs.map((p) => [p.id, p])) };
}

export async function runProcess1({ gameLogs, profiles, attireImages, cacheFile, status }) {
  if (fs.existsSync(cacheFile)) {
    const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    status.steps = cached.steps.map((s) => ({ ...s, cached: true }));
    return buildCtx(cached);
  }
  const step = (name, extra = {}) => {
    const s = { name, status: 'running', ...extra };
    status.steps.push(s);
    status.status = `running: ${name}`;
    return s;
  };

  let s = step('tool_1 extract');
  const { socialGraphs, preferenceFeatures, adjacency } = extractFromLogs(gameLogs, profiles);
  s.status = 'done';

  s = step('model_1 translate (graph embedding)');
  const soc = await runModel('graph_embedding', { socialGraphs });
  Object.assign(s, { status: 'done', provider: soc.provider, fallbackReason: soc.fallbackReason });

  s = step('model_2 translate (visual embedding)');
  const ava = await runModel('visual_embedding', { attireImages });
  Object.assign(s, { status: 'done', provider: ava.provider, fallbackReason: ava.fallbackReason });

  s = step('tool_1 compose');
  const prefs = composePreferences(preferenceFeatures, soc.output, ava.output);
  s.status = 'done';

  s = step('tool_2 translate (UMAP)');
  const projections = projectPreferences(prefs);
  s.status = 'done';

  const result = { prefs, projections, adjacency, steps: status.steps };
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(result));
  return buildCtx(result);
}
