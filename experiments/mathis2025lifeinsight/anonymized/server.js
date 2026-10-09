// System X backend: serves the UI, runs [model generate]~ and [tool_3 translate].
const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { callModel } = require('./model');

const run = promisify(execFile);
const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.join(__dirname, 'public');
const MAX_BODY = 20 * 1024 * 1024;
const MAX_ANSWER_CHARS = 1500;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('Request too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

// Validation of the generative output r5_1 (artifact language): plain spoken-style prose.
function validateAnswer(text) {
  let t = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*|__|\*|`/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\s+\n/g, '\n')
    .trim();
  if (!t) throw new Error('The model returned an empty answer');
  if (t.length > MAX_ANSWER_CHARS) {
    const cut = t.slice(0, MAX_ANSWER_CHARS);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
    t = (end > 200 ? cut.slice(0, end + 1) : cut) + '';
  }
  return t;
}

/**
 * [model generate]~ : (r1_2 visual) + (r2_1 instruction language) + (r4_1 instruction language) -> (r5_1 artifact language)
 * The prompt is built only from these three representations.
 */
async function modelGenerate({ r1_2, r2_1, r4_1 }) {
  const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/s.exec(r1_2 || '');
  if (!m) throw new Error('r1_2 must be an image data URL');
  if (!String(r4_1 || '').trim()) throw new Error('The question (r4_1) is empty');
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'systemx-'));
  const file = `image.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  try {
    await fsp.writeFile(path.join(dir, file), Buffer.from(m[2], 'base64'));
    const prompt = [
      `First, use the Read tool to look at the image file ./${file}. Do not read or use any other file.`,
      '',
      'Instruction from the user (how you should answer):',
      String(r2_1 || '').trim() || '(none)',
      '',
      'Spoken question from the user (transcribed automatically, may contain recognition errors):',
      String(r4_1).trim(),
      '',
      'Answer the question about the image. Your answer will be read aloud by a speech synthesizer, so reply in plain',
      'conversational sentences only: no markdown, no lists, no headings, no emoji. Reply with the answer text and nothing else.',
    ].join('\n');
    const raw = await callModel({ prompt, cwd: dir, allowRead: true });
    return validateAnswer(raw);
  } finally {
    fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** [tool_3 translate] : (r5_1 artifact language) -> (r6_1 artifact audio). Deterministic macOS TTS. */
async function tool3Translate(r5_1, voice) {
  if (process.platform !== 'darwin') throw Object.assign(new Error('Server TTS unavailable'), { code: 'NO_TTS' });
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'systemx-tts-'));
  try {
    const aiff = path.join(dir, 'a.aiff'), wav = path.join(dir, 'a.wav');
    const args = ['-o', aiff];
    if (voice) args.push('-v', voice);
    args.push('--', String(r5_1));
    await run('say', args);
    await run('afconvert', ['-f', 'WAVE', '-d', 'LEI16@22050', aiff, wav]);
    return await fsp.readFile(wav);
  } finally {
    fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && req.url === '/api/generate') {
      const body = await readJson(req);
      const r5_1 = await modelGenerate(body);
      return sendJson(res, 200, { r5_1 });
    }
    if (req.method === 'POST' && req.url === '/api/speak') {
      const { r5_1, voice } = await readJson(req);
      if (!String(r5_1 || '').trim()) return sendJson(res, 400, { error: 'Nothing to speak' });
      try {
        const wav = await tool3Translate(r5_1, voice);
        res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': wav.length });
        return res.end(wav);
      } catch (e) {
        return sendJson(res, 501, { error: e.message, fallback: 'browser' });
      }
    }
    if (req.method === 'GET') {
      const url = new URL(req.url, 'http://x');
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = path.normalize(path.join(PUBLIC, rel));
      if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); return res.end('Not found');
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
      return fs.createReadStream(file).pipe(res);
    }
    res.writeHead(405); res.end();
  } catch (e) {
    console.error(e);
    sendJson(res, 500, { error: e.message || String(e) });
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
}

module.exports = { server, modelGenerate, tool3Translate, validateAnswer };
