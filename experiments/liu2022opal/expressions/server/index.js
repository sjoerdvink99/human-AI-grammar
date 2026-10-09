import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { limiter } from './llm.js';
import {
  extractKeywordsAndTones, expandToIcons, generateStyleDescriptions, embedTexts, generateImage,
} from './models.js';
import { composeStyleDescriptionPrompts, composeStyleKnowledgeBase, matchStyles } from './tools.js';
import { STYLE_CATALOG, DEFAULT_GENERATION_STYLES, DEFAULT_EXPLORER_STYLES } from './styles.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const KB_FILE = path.join(root, 'data', 'style_kb.json');
const PORT = Number(process.env.PORT || 3000);
const imageQueue = limiter(Number(process.env.IMAGE_CONCURRENCY || 3));

// ---------- Process 8: build the style knowledge base (once, cached on disk) ----------
const kb = { status: 'building', error: null, knowledgeBase: [], embeddings: [] };

async function buildStyleKnowledgeBase() {
  try {
    const cached = JSON.parse(await fs.readFile(KB_FILE, 'utf8'));
    if (cached.catalog?.join('|') === STYLE_CATALOG.join('|')) {
      Object.assign(kb, { status: 'ready', knowledgeBase: cached.knowledgeBase, embeddings: cached.embeddings });
      console.log(`style knowledge base loaded from cache (${kb.knowledgeBase.length} styles)`);
      return;
    }
  } catch { /* no cache */ }
  try {
    console.log('building style knowledge base …');
    const styleCatalog = STYLE_CATALOG;
    const styleDescriptionPrompts = composeStyleDescriptionPrompts(styleCatalog); // tool_1 compose
    const styleDescriptions = await generateStyleDescriptions(styleCatalog, styleDescriptionPrompts); // model_1 generate
    const styleKnowledgeBase = composeStyleKnowledgeBase(styleCatalog, styleDescriptions); // tool_1 compose
    const styleEmbeddings = await embedTexts(styleKnowledgeBase.map((r) => `${r.name}: ${r.description}`)); // model_2 translate
    Object.assign(kb, { status: 'ready', knowledgeBase: styleKnowledgeBase, embeddings: styleEmbeddings });
    await fs.mkdir(path.dirname(KB_FILE), { recursive: true });
    await fs.writeFile(KB_FILE, JSON.stringify({ catalog: STYLE_CATALOG, ...kb }, null, 1));
    console.log('style knowledge base ready');
  } catch (e) {
    Object.assign(kb, { status: 'error', error: e.message });
    console.error('style knowledge base failed:', e.message);
  }
}

// ---------- HTTP ----------
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(root, 'public')));

const wrap = (fn) => async (req, res) => {
  try {
    res.json(await fn(req.body || {}));
  } catch (e) {
    console.error(req.path, e.message);
    res.status(e.status || 500).json({ error: e.message });
  }
};
const need = (cond, msg) => {
  if (!cond) throw Object.assign(new Error(msg), { status: 400 });
};

app.get('/api/config', (_req, res) => res.json({
  defaultGenerationStyles: DEFAULT_GENERATION_STYLES,
  defaultExplorerStyles: DEFAULT_EXPLORER_STYLES,
  styleKnowledgeBase: { status: kb.status, error: kb.error, size: kb.knowledgeBase.length },
}));

// P1 — model_1 generate
app.post('/api/analyze', wrap(async ({ article }) => {
  need(typeof article === 'string' && article.trim().length >= 40, 'Paste an article of at least 40 characters.');
  return extractKeywordsAndTones(article.slice(0, 20000));
}));

// P2 / P3 — model_1 expand
app.post('/api/expand', wrap(async ({ item, kind }) => {
  need(typeof item === 'string' && item.trim(), 'Missing item.');
  need(kind === 'keyword' || kind === 'tone', 'kind must be keyword or tone');
  return { icons: await expandToIcons(item.trim(), kind) };
}));

// P4–7, P11–16 — model_3 generate (one prompt per request so results stream in)
app.post('/api/image', wrap(async ({ prompt }) => {
  need(typeof prompt === 'string' && prompt.trim(), 'Missing prompt.');
  return { svg: await imageQueue(() => generateImage(prompt.trim().slice(0, 1000))) };
}));

function requireKb() {
  need(kb.status === 'ready', `Style knowledge base is ${kb.status}${kb.error ? `: ${kb.error}` : ''}.`);
}

// P9 — human specify → model_2 translate → tool_2 match
app.post('/api/styles/search', wrap(async ({ query }) => {
  requireKb();
  need(typeof query === 'string' && query.trim(), 'Type a style query.');
  const [styleQueryEmbedding] = await embedTexts([query.trim()]);
  return { recommendations: matchStyles(kb.knowledgeBase, kb.embeddings, styleQueryEmbedding) };
}));

// P10 — human select subject → model_2 translate → tool_2 match
app.post('/api/styles/for-subject', wrap(async ({ subject }) => {
  requireKb();
  need(typeof subject === 'string' && subject.trim(), 'Pick a subject.');
  const [subjectEmbedding] = await embedTexts([`an illustration of ${subject.trim()}`]);
  return { recommendations: matchStyles(kb.knowledgeBase, kb.embeddings, subjectEmbedding) };
}));

app.listen(PORT, () => {
  console.log(`System X running at http://localhost:${PORT}`);
  buildStyleKnowledgeBase();
});
