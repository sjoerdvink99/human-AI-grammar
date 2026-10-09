import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as M from './processes.js';
import * as T from './tools.js';
import { validateBrief, validateFootprint, validateTypology, TYPOLOGIES, FEATURE_SPEC } from './schemas.js';
import { MODEL_ROLES } from './model.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(root, 'public')));

const route = (url, fn) => app.post(url, async (req, res) => {
  const t0 = Date.now();
  try {
    const out = await fn(req.body || {});
    console.log(`${url} ok ${Date.now() - t0}ms`);
    res.json(out);
  } catch (e) {
    console.error(`${url} failed: ${e.message}`);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/meta', (_req, res) => res.json({ typologies: TYPOLOGIES, features: FEATURE_SPEC, roles: MODEL_ROLES, targets: T.TYPOLOGY_TARGETS }));

const fp = (b) => (b.footprint ? validateFootprint(b.footprint) : undefined);
const brief = (b) => (b.brief ? validateBrief(b.brief) : undefined);

// P1
route('/api/model6/expand-brief', async (b) => ({ brief: await M.expandBrief(validateBrief(b.brief)) }));
// P2
route('/api/model7/mood-images', async (b) => ({ images: await M.generateMoodImages(validateBrief(b.brief)) }));
// P3 / P4 / P10
route('/api/model1/extract', async (b) => ({ features: await M.extractFeatures({ footprint: fp(b), plan: b.plan, brief: brief(b) }) }));
route('/api/model2/assign', async (b) => M.assignTypology({ footprint: fp(b), plan: b.plan, features: b.features, brief: brief(b) }));
// P3 / P6 / P7
route('/api/model3/rooms', async (b) => ({ rooms: await M.generateRooms({ brief: brief(b), footprint: fp(b), features: b.features, typology: b.typology, program: b.program }) }));
route('/api/model4/furnish', async (b) => ({ items: await M.generateFurnishing({ brief: brief(b), footprint: fp(b), rooms: b.rooms, features: b.features, typology: b.typology, program: b.program }) }));
route('/api/tool/compose-plan', async (b) => ({ plan: T.composePlan({ footprint: fp(b), rooms: b.rooms, items: b.items }, { id: b.id, source: b.source }) }));
// P4 / P10
route('/api/tool/translate', async (b) => ({ targets: T.translateTypology(validateTypology(b).typology) }));
route('/api/tool/compose-describe', async (b) => ({ prompt: T.composeDescribePrompt({ plan: b.plan, typology: b.typology, targets: b.targets, brief: brief(b) }) }));
route('/api/model6/describe', async (b) => ({ description: await M.describePlan(b.prompt) }));
// P5
route('/api/tool/compose-program-prompt', async (b) => {
  if (!String(b.idea || '').trim()) throw new Error('idea is empty');
  return { prompt: T.composeProgramPrompt({ brief: validateBrief(b.brief), idea: String(b.idea) }) };
});
route('/api/model6/program', async (b) => ({ program: await M.writeProgram(String(b.prompt)) }));
// P6
route('/api/model5/translate', async (b) => ({ features: await M.encodeProgram(String(b.program)) }));
route('/api/tool/match', async (b) => ({ matches: T.matchPrecedents(b.features, b.k || 3) }));
route('/api/tool/compose-features', async (b) => ({ features: T.composeFeatures(b.matches) }));
route('/api/model6/assign', async (b) => M.assignTypologyFromProgram({ program: b.program, features: b.features, brief: brief(b) }));
// P11
route('/api/tool/execute-report', async (b) => ({ html: T.buildReport({ plan: b.plan, description: String(b.description || ''), title: b.title }) }));

const port = Number(process.env.PORT || 5173);
app.listen(port, () => console.log(`System X plan studio on http://localhost:${port}`));
