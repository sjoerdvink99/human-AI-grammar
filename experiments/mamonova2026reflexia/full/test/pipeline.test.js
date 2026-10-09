import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseWatchHistory, extractVideoUrls, extractVideoIds, filterWindow, composeWeekly, weekStart } from '../src/pipeline.js';
import { sanitizeSvg } from '../src/models.js';
import { selectStage, STAGES } from '../src/stageGuide.js';

const sample = fs.readFileSync(new URL('../samples/watch-history.json', import.meta.url), 'utf8');

test('process 1 tool steps: history -> urls -> ids -> weekly', () => {
  const h = parseWatchHistory(sample);
  assert.equal(h.entries.length, 60);
  const urls = extractVideoUrls(h);
  const ids = extractVideoIds(urls);
  assert.equal(ids[0].id, 'dQw4w9WgXcQ');
  const windowed = filterWindow(ids, 1);
  assert.ok(windowed.length < ids.length && windowed.length > 0);
  const meta = ids.map(v => ({ ...v, category: 'Music' }));
  const weekly = composeWeekly(meta);
  assert.equal(weekly.totalVideos, 60);
  assert.equal(weekly.weeks.reduce((s, w) => s + w.count, 0), 60);
  assert.equal(weekly.weeks[0].topCategories[0].name, 'Music');
});

test('parses Takeout HTML', () => {
  const html = '<html><div class="content-cell">Watched&nbsp;<a href="https://www.youtube.com/watch?v=jNQXAC9IVRw">Me at the zoo</a><br><a href="https://www.youtube.com/channel/abc">jawed</a><br>Nov 3, 2026, 9:15:02 PM CET<br></div></html>';
  const h = parseWatchHistory(html);
  assert.equal(h.entries[0].channel, 'jawed');
  assert.equal(extractVideoIds(extractVideoUrls(h))[0].id, 'jNQXAC9IVRw');
  assert.ok(h.entries[0].time);
});

test('weekStart is Monday', () => assert.equal(weekStart('2026-11-26T10:00:00Z'), '2026-11-23'));

test('sanitizeSvg strips scripts and handlers, rejects non-svg', () => {
  const s = sanitizeSvg('x<svg viewBox="0 0 1 1"><script>alert(1)</script><rect onclick="x()" href="http://e"/></svg>y');
  assert.ok(!s.includes('script') && !s.includes('onclick') && !s.includes('http://e'));
  assert.throws(() => sanitizeSvg('no image'));
});

test('stage guide covers the six Gibbs stages in order', () => {
  assert.deepEqual(STAGES.map(s => s.title), ['Description', 'Feelings', 'Evaluation', 'Analysis', 'Conclusion', 'Action Plan']);
  assert.equal(selectStage(6), null);
});
