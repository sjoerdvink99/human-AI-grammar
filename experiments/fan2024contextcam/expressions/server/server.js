// HTTP server: static frontend + one POST endpoint per design step (/api/<process>/<step>).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as P from './pipeline.js';
import { tool1Extract } from './tools.js';
import * as S from './store.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const IMG_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

const req = (b, k) => { const v = b[k]; if (v === undefined || v === null || v === '') throw Object.assign(new Error(`missing ${k}`), { status: 400 }); return v; };
const photoPath = (f) => { if (!/^[a-f0-9]{16}\.(png|jpe?g|webp|gif)$/.test(f)) throw Object.assign(new Error('bad photo id'), { status: 400 }); return f; };
const photoDataUri = (f) => `data:${IMG_MIME[f.split('.').pop()]};base64,${fs.readFileSync(path.join(S.UPLOAD_DIR, f)).toString('base64')}`;

/** Each handler implements one transformation; names mirror the design. */
export const routes = {
  // ── Process 1
  'p1/tool1_extract': async (b) => { S.logTurn(1, 'user', 'request', req(b, 'request')); return { context: tool1Extract(b.request) }; },
  'p1/model1_assign': async (b) => P.model1Assign({ request: req(b, 'request'), context: req(b, 'context') }),
  'p1/model1_select': async (b) => P.model1Select({ request: b.request, context: req(b, 'context'), standard_vector: req(b, 'standard_vector'), vice_vector: req(b, 'vice_vector') }),
  'p1/model2_generate': async (b) => {
    const themes = await P.model2GenerateThemes({ selected_context: req(b, 'selected_context'), alternate_context: b.alternate_context });
    S.logTurn(1, 'system', 'themes', themes.join(' | '));
    return { themes };
  },
  // ── Process 2
  'p2/model2_expand': async (b) => { S.logTurn(2, 'user', 'chose theme', req(b, 'topic')); return { topic_idea: await P.model2ExpandTopic({ topic: b.topic }) }; },
  'p2/model3_expand': async (b) => ({ image_ideation: await P.model3ExpandIdeation({ topic_idea: req(b, 'topic_idea') }) }),
  'p2/model4_translate': async (b) => {
    if (b.paint_request) S.logTurn(2, 'user', 'paint request', b.paint_request);
    return P.model4TranslatePrompts({ image_ideation: req(b, 'image_ideation'), paint_request: b.paint_request });
  },
  'p2/model6_generate': async (b) => {
    const svg = await P.model6GenerateImage({ positive_prompt: req(b, 'positive_prompt'), negative_prompt: b.negative_prompt });
    const image = S.createImage(crypto.randomBytes(8).toString('hex'), svg, { via: 'model_6 generate', prompt: b.positive_prompt });
    return { image };
  },
  'p2/model8_translate': async (b) => {
    const img = S.getImage(req(b, 'image_id'));
    const latest = img.versions.at(-1);
    const image_caption = await P.model8Caption({ svg: latest.svg });
    S.updateLatest(img.id, { caption: image_caption });
    S.logTurn(2, 'system', 'painted', image_caption);
    return { image_caption };
  },
  // ── Process 3 (edit loop on image_1)
  'p3/model3_expand': async (b) => {
    const latest = S.getImage(req(b, 'image_id')).versions.at(-1);
    S.logTurn(3, 'user', 'edit instruction', req(b, 'edit_instruction'));
    return { revision_idea: await P.model3ExpandRevision({ svg: latest.svg, caption: latest.caption, edit_instruction: b.edit_instruction }) };
  },
  'p3/model4_select': async (b) => P.model4SelectEditor({ revision_idea: req(b, 'revision_idea') }),
  'p3/model4_translate': async (b) => ({ edit_prompt: await P.model4TranslateEdit({ revision_idea: req(b, 'revision_idea'), editing_model: req(b, 'editing_model') }) }),
  'p3/model7_modify': async (b) => {
    const img = S.getImage(req(b, 'image_id'));
    const svg = await P.model7Modify({ svg: img.versions.at(-1).svg, editing_model: req(b, 'editing_model'), edit_prompt: req(b, 'edit_prompt') });
    const prevCaption = img.versions.at(-1).caption;
    return { image: S.addImageVersion(img.id, svg, { via: `model_7 modify (${b.editing_model})`, prompt: b.edit_prompt, caption: prevCaption }) };
  },
  'p3/revert': async (b) => { // keep earlier versions: re-commit an earlier version as the newest
    const img = S.getImage(req(b, 'image_id'));
    const v = img.versions.find((x) => x.version === Number(req(b, 'version')));
    return { image: S.addImageVersion(img.id, v.svg, { via: `revert to v${v.version}`, caption: v.caption }) };
  },
  // ── Process 4
  'p4/model3_generate': async (b) => {
    const latest = S.getImage(req(b, 'image_id')).versions.at(-1);
    S.logTurn(4, 'user', 'advice request', req(b, 'advice_request'));
    const suggestions = await P.model3Advice({ svg: latest.svg, caption: b.image_caption || latest.caption || '', advice_request: b.advice_request });
    return { suggestions };
  },
  // ── Process 5
  'p5/upload': async (b) => {
    const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/.exec(req(b, 'data_url'));
    if (!m) throw Object.assign(new Error('unsupported image'), { status: 400 });
    const file = `${crypto.randomBytes(8).toString('hex')}.${m[1].replace('jpeg', 'jpg')}`;
    fs.writeFileSync(path.join(S.UPLOAD_DIR, file), Buffer.from(m[2], 'base64'));
    return { photo: file };
  },
  'p5/tool1_extract': async (b) => {
    photoPath(req(b, 'photo'));
    S.logTurn(5, 'user', 'photo request', req(b, 'photo_request'));
    return { context: tool1Extract(b.photo_request, { photo: b.photo_stats || {} }) };
  },
  'p5/model8_translate': async (b) => ({ photo_description: await P.model8DescribePhoto({ photoFile: photoPath(req(b, 'photo')), uploadDir: S.UPLOAD_DIR }) }),
  'p5/model1_assign': async (b) => P.model1Assign({ request: req(b, 'photo_request'), context: req(b, 'context'), photo_description: b.photo_description }),
  'p5/model1_select': async (b) => P.model1Select({ request: b.photo_request, context: req(b, 'context'), standard_vector: req(b, 'standard_vector'), vice_vector: req(b, 'vice_vector'), photo_description: b.photo_description, withAlternate: false }),
  'p5/model2_generate': async (b) => {
    const photo_suggestions = await P.model2GenerateThemes({ selected_context: req(b, 'selected_context'), photo_description: req(b, 'photo_description'), mode: 'photo' });
    S.logTurn(5, 'system', 'photo suggestions', photo_suggestions.join(' | '));
    return { photo_suggestions };
  },
  'p5/model3_expand': async (b) => {
    S.logTurn(5, 'user', 'chose photo idea', req(b, 'photo_topic'));
    return { photo_ideation: await P.model3ExpandPhotoIdeation({ photoFile: photoPath(req(b, 'photo')), uploadDir: S.UPLOAD_DIR, photo_topic: b.photo_topic }) };
  },
  'p5/model4_select': async (b) => P.model4SelectEditor({ revision_idea: req(b, 'photo_ideation') }),
  'p5/model4_translate': async (b) => ({ photo_edit_prompt: await P.model4TranslateEdit({ revision_idea: req(b, 'photo_ideation'), editing_model: req(b, 'photo_editing_model') }) }),
  'p5/model7_modify': async (b) => {
    const f = photoPath(req(b, 'photo'));
    const svg = await P.model7ModifyPhoto({ photoFile: f, uploadDir: S.UPLOAD_DIR, width: b.width, height: b.height, editing_model: req(b, 'photo_editing_model'), edit_prompt: req(b, 'photo_edit_prompt') });
    const composed = svg.replace(/(href\s*=\s*)(["'])PHOTO\2/g, `$1$2${photoDataUri(f)}$2`);
    S.logTurn(5, 'system', 'photo edited', b.photo_edit_prompt);
    return { photo_edit: { svg: composed } };
  },
  // ── Process 6
  'p6/history': async () => ({ conversation_history: S.renderHistory(), entries: S.getHistory().length, ...S.getPreferences() }),
  'p6/model5_extract': async () => {
    const conversation_history = S.renderHistory();
    if (!conversation_history) throw Object.assign(new Error('conversation history is empty — use the app first'), { status: 400 });
    const preferences = await P.model5ExtractPreferences({ conversation_history });
    S.setPreferences(preferences);
    return { preferences };
  },
  // ── Process 7
  'p7/tool1_extract': async (b) => {
    const { preferences } = S.getPreferences();
    if (!preferences) throw Object.assign(new Error('no preferences learned yet (Process 6)'), { status: 400 });
    S.logTurn(7, 'user', 'request', req(b, 'future_request'));
    return { preferences, future_context: tool1Extract(b.future_request) };
  },
  'p7/model1_select': async (b) => P.model1SelectWithPreferences({ preferences: req(b, 'preferences'), future_request: req(b, 'future_request'), future_context: req(b, 'future_context') }),
  'p7/model2_generate': async (b) => ({ future_themes: await P.model2GenerateThemes({ selected_context: req(b, 'future_selected_context') }) }),
  'p7/model3_expand': async (b) => {
    S.logTurn(7, 'user', 'chose theme', req(b, 'future_topic'));
    return { future_ideation: await P.model3ExpandFutureIdeation({ preferences: req(b, 'preferences'), future_topic: b.future_topic }) };
  },
};

// Process 6 also triggers automatically: after every 5 new history entries since the last extraction.
async function maybeAutoLearn() {
  const { historyCount, learnedAt } = S.getPreferences();
  if (historyCount - learnedAt >= 5 && !maybeAutoLearn.running) {
    maybeAutoLearn.running = true;
    try { await routes['p6/model5_extract']({}); } catch (e) { console.warn('auto-learn failed:', e.message); } finally { maybeAutoLearn.running = false; }
  }
}

export function createServer() {
  return http.createServer(async (rq, rs) => {
    const url = new URL(rq.url, 'http://x');
    if (url.pathname.startsWith('/api/') && rq.method === 'POST') {
      const name = url.pathname.slice(5);
      const handler = routes[name];
      if (!handler) return send(rs, 404, { error: 'unknown step' });
      let body = '';
      for await (const c of rq) { body += c; if (body.length > 25e6) return send(rs, 413, { error: 'too large' }); }
      try {
        const t0 = Date.now();
        const out = await handler(body ? JSON.parse(body) : {});
        console.log(`${name} ${Date.now() - t0}ms`);
        send(rs, 200, out);
        if (!name.startsWith('p6/')) maybeAutoLearn();
      } catch (e) {
        console.error(name, e.message);
        send(rs, e.status || 500, { error: e.message });
      }
      return;
    }
    const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { rs.writeHead(404); return rs.end('not found'); }
    rs.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(rs);
  });
}

function send(rs, status, obj) { rs.writeHead(status, { 'content-type': 'application/json' }); rs.end(JSON.stringify(obj)); }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 5173);
  createServer().listen(port, () => console.log(`System X running at http://localhost:${port}  (provider: ${process.env.MODEL_PROVIDER || 'claude-cli'})`));
}
