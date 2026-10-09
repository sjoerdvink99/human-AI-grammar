import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as tools from '../server/tools.js';
import { selectStage, STAGES } from '../server/stages.js';
import { sanitizeSvg } from '../server/operations.js';

const history = JSON.parse(fs.readFileSync(new URL('../sample/watch-history.json', import.meta.url)));

test('extractVideoUrls skips entries without a link and sorts newest first', () => {
  const urls = tools.extractVideoUrls(history);
  assert.equal(urls.length, history.length - 1);
  assert.ok(urls[0].watchedAt >= urls[urls.length - 1].watchedAt);
  assert.ok(!urls[0].takeoutTitle.startsWith('Watched '));
});

test('videoIdFromUrl handles watch, short, shorts and escaped urls', () => {
  assert.equal(tools.videoIdFromUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(tools.videoIdFromUrl('https://www.youtube.com/watch?v\\u003ddQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(tools.videoIdFromUrl('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(tools.videoIdFromUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(tools.videoIdFromUrl('https://www.youtube.com/channel/abc'), null);
  assert.equal(tools.videoIdFromUrl('not a url'), null);
});

test('weeks, metadata fallback and weekly composition', async () => {
  const ids = tools.extractVideoIds(tools.extractVideoUrls(history));
  const weeks = tools.listWeeks(ids);
  assert.ok(weeks.length >= 2);
  const inWeek = tools.idsInWeek(ids, weeks[0]);
  assert.equal(inWeek.length, weeks[0].count);
  const fakeFetch = async () => ({ ok: false });
  const meta = await tools.fetchVideoMetadata(inWeek, { fetchImpl: fakeFetch });
  assert.equal(meta.length, Math.min(60, inWeek.length));
  assert.ok(meta.every((m) => m.source === 'takeout' && m.title && m.channel));
  const weekly = tools.composeWeeklyMetadata(meta, weeks[0]);
  assert.equal(weekly.totalVideos, meta.length);
  assert.equal(weekly.byDay.reduce((s, d) => s + d.count, 0), meta.length);
  assert.ok(weekly.byDay.length <= 7);
});

test('selectStage walks the framework and ends with null', () => {
  for (let i = 0; i < STAGES.length; i++) assert.equal(selectStage(i).index, i);
  assert.equal(selectStage(STAGES.length), null);
  assert.throws(() => selectStage(-1));
});

test('sanitizeSvg extracts svg and strips scripts and handlers', () => {
  const svg = sanitizeSvg('Here:\n```svg\n<svg viewBox="0 0 10 10"><script>alert(1)</script><rect onclick="x()" width="5" height="5"/><image href="http://evil/x.png"/></svg>\n```');
  assert.match(svg, /^<svg xmlns=/);
  assert.doesNotMatch(svg, /script|onclick|evil/);
  assert.throws(() => sanitizeSvg('no image here'));
});
