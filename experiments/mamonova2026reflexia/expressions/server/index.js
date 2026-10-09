import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as tools from './tools.js';
import { selectStage } from './stages.js';
import * as ops from './operations.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const app = express();
app.use(express.json({ limit: '60mb' }));
app.use(express.static(path.join(root, 'public')));
app.use('/sample', express.static(path.join(root, 'sample')));

const route = (fn) => async (req, res) => {
  try {
    res.json(await fn(req.body || {}));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
};

function need(body, ...keys) {
  for (const k of keys) {
    if (body[k] === undefined || body[k] === null || body[k] === '') throw new Error(`missing ${k}`);
  }
}

// ---- process 1: tool steps ----
app.post('/api/extract-urls', route(({ watchHistory }) => {
  const videoUrls = tools.extractVideoUrls(watchHistory); // [tool_1 extract]
  return { videoUrls };
}));
app.post('/api/extract-ids', route(({ videoUrls }) => {
  const videoIds = tools.extractVideoIds(videoUrls || []); // [tool_1 extract]
  return { videoIds, weeks: tools.listWeeks(videoIds) };
}));
app.post('/api/fetch-metadata', route(async ({ videoIds, week }) => {
  need({ week }, 'week');
  const inWeek = tools.idsInWeek(videoIds || [], week);
  const videoMetadata = await tools.fetchVideoMetadata(inWeek); // [tool_2 execute]
  return { videoMetadata, skipped: Math.max(0, inWeek.length - videoMetadata.length) };
}));
app.post('/api/compose-weekly', route(({ videoMetadata, week }) => {
  return { weeklyMetadata: tools.composeWeeklyMetadata(videoMetadata || [], week) }; // [tool_1 compose]
}));

// ---- process 1: model steps ----
app.post('/api/summary', route(async (b) => { need(b, 'weeklyMetadata'); return { summary: await ops.generateSummary(b) }; }));
app.post('/api/image-prompt', route(async (b) => { need(b, 'summary'); return { imagePrompt: await ops.expandImagePrompt(b) }; }));
app.post('/api/image', route(async (b) => { need(b, 'imagePrompt'); return { image: await ops.generateImage(b) }; }));

// ---- process 2 ----
app.post('/api/image/modify', route(async (b) => { need(b, 'image', 'correction'); return { image: await ops.modifyImage(b) }; }));

// ---- process 3 ----
app.post('/api/stage', route(({ index }) => ({ stageGuide: selectStage(index ?? 0) }))); // [tool_1 select]
app.post('/api/followup', route(async (b) => {
  need(b, 'summary', 'image', 'stageGuide', 'reflectionLog');
  return { followup: await ops.generateFollowup(b) };
}));
app.post('/api/session-summary', route(async (b) => {
  need(b, 'summary', 'image', 'reflectionLog');
  return { sessionSummary: await ops.generateSessionSummary(b) };
}));

// ---- process 4 ----
app.post('/api/chat', route(async (b) => {
  need(b, 'sessionSummary', 'chatMessage');
  return { chatReply: await ops.generateChatReply(b) };
}));

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
