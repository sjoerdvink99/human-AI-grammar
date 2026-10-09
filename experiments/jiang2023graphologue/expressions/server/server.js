// @ts-check
// HTTP server: serves the UI and one endpoint per [model ...] operation.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel } from './model.js';
import * as P from './prompts.js';
import { splitParagraphs, stripFences, maxEntityNumber, entityGlossary } from '../shared/annotation.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

/** Validate generated annotated text: non-empty and actually annotated. Retry once otherwise. */
async function generateAnnotated(composed, { single = false } = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel(composed);
    const paragraphs = single ? [stripFences(text).replace(/\s*\n\s*/g, ' ').trim()] : splitParagraphs(text);
    if (paragraphs.length && paragraphs[0] && /\[\[[^\]]+\|e\d+\]\]/i.test(paragraphs.join(' '))) return paragraphs;
  }
  throw new Error('The model did not return annotated text. Try again.');
}

const routes = {
  // process 1: [model generate]~ -> annotated_paragraphs_1*
  async '/api/generate'({ question, annotationRules }) {
    if (!question || !String(question).trim()) throw new Error('Question is empty.');
    const annotatedParagraphs = await generateAnnotated(P.composeInitialPrompt({ question, annotationRules }));
    return { annotatedParagraphs };
  },
  // process 2: [model modify]~ correction_prompts* -> corrected_sentences*
  async '/api/correct'({ errors, annotatedParagraphs, annotationRules }) {
    const glossary = entityGlossary(annotatedParagraphs ?? []);
    const corrected = await Promise.all((errors ?? []).map(async (e) => {
      try {
        const out = stripFences(await callModel(P.composeCorrectionPrompt({ ...e, glossary, annotationRules })));
        return { p: e.p, sentence: e.sentence, corrected: out.replace(/\s*\n\s*/g, ' ').trim() };
      } catch { return { p: e.p, sentence: e.sentence, corrected: '' }; }
    }));
    return { corrected };
  },
  // process 3: [model generate]~ summary_prompts* -> annotated_summaries*
  async '/api/summarize'({ annotatedParagraph, annotationRules }) {
    const [annotatedSummary] = await generateAnnotated(P.composeSummaryPrompt({ annotatedParagraph, annotationRules }), { single: true });
    return { annotatedSummary };
  },
  // process 4: [model translate]~ outline_prompts* -> markdown_outlines*
  async '/api/outline'({ paragraph }) {
    const markdownOutline = stripFences(await callModel(P.composeOutlinePrompt({ paragraph })));
    if (!/^\s*(?:[-*+]|\d+[.)]|#)/m.test(markdownOutline)) throw new Error('The model did not return a markdown outline.');
    return { markdownOutline };
  },
  // process 5: [model generate]~ node_prompt -> node_expansion
  async '/api/expand-node'({ question, annotatedParagraphs, nodeId, nodeLabel, request, annotationRules }) {
    if (!P.NODE_REQUEST_OPTIONS.includes(request)) throw new Error(`Unknown node request "${request}".`);
    const nextId = maxEntityNumber(annotatedParagraphs) + 1;
    const [nodeExpansion] = await generateAnnotated(
      P.composeNodePrompt({ question, annotatedParagraphs, nodeId, nodeLabel, request, nextId, annotationRules }), { single: true });
    return { nodeExpansion };
  },
  // process 6: [model expand]~ paragraph_expansion_prompt -> additional_sentences
  async '/api/expand-paragraph'({ question, annotatedParagraphs, index, annotationRules }) {
    const nextId = maxEntityNumber(annotatedParagraphs) + 1;
    const [additionalSentences] = await generateAnnotated(
      P.composeParagraphExpansionPrompt({ question, annotatedParagraphs, index, nextId, annotationRules }), { single: true });
    return { additionalSentences };
  },
  // process 7: [model generate]~ additional_paragraph_prompt -> additional_paragraph
  async '/api/add-paragraph'({ question, annotatedParagraphs, annotationRules }) {
    const nextId = maxEntityNumber(annotatedParagraphs) + 1;
    const [additionalParagraph] = await generateAnnotated(
      P.composeAdditionalParagraphPrompt({ question, annotatedParagraphs, nextId, annotationRules }), { single: true });
    return { additionalParagraph };
  },
};

async function readBody(req) {
  let body = '';
  for await (const chunk of req) body += chunk;
  return body ? JSON.parse(body) : {};
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  try {
    if (req.method === 'GET' && url.pathname === '/api/config') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ annotationRules: P.ANNOTATION_RULES, nodeRequests: P.NODE_REQUEST_OPTIONS }));
    }
    if (req.method === 'POST' && routes[url.pathname]) {
      const t0 = Date.now();
      const result = await routes[url.pathname](await readBody(req));
      console.log(`${url.pathname} ${Date.now() - t0}ms`);
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(result));
    }
    if (req.method === 'GET') {
      let rel = url.pathname === '/' ? '/public/index.html' : url.pathname;
      if (!rel.startsWith('/shared/')) rel = rel.startsWith('/public/') ? rel : `/public${rel}`;
      const file = path.join(ROOT, path.normalize(rel));
      if (!file.startsWith(ROOT)) throw Object.assign(new Error('Forbidden'), { status: 403 });
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
      return res.end(data);
    }
    res.writeHead(404).end();
  } catch (e) {
    const status = e.code === 'ENOENT' ? 404 : e.status ?? 500;
    if (status === 500) console.error(url.pathname, e.message);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
