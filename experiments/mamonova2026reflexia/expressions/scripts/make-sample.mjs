// Generates sample/watch-history.json in Google Takeout format (fictional entries).
import fs from 'node:fs';
const videos = [
  ['Watched Sourdough for beginners: the full process', 'Crumb Lab'],
  ['Watched Why your starter is not rising', 'Crumb Lab'],
  ['Watched 10 minute morning stretch', 'Move Daily'],
  ['Watched Lofi beats to study to - 3 hours', 'Quiet Rooms'],
  ['Watched The history of the shipping container', 'Long Story Short'],
  ['Watched How cities decide where to put bike lanes', 'Urban Lines'],
  ['Watched Speedrun reaction: every world record this month', 'PixelPace'],
  ['Watched I tried living like a monk for a week', 'Curious Sam'],
  ['Watched Learn Spanish while you sleep - lesson 4', 'Hablamos'],
  ['Watched Spanish listening practice: at the market', 'Hablamos'],
  ['Watched Late night comedy: best moments', 'Laugh Track'],
  ['Watched Funniest cat compilation 2026', 'Fur Real'],
  ['Watched Repairing a 1970s radio', 'Fix It Slowly'],
  ['Watched How noise-cancelling headphones work', 'Signal Path'],
  ['Watched Tiny apartment tour: 22 square meters', 'Small Spaces'],
  ['Watched The economics of streaming', 'Long Story Short'],
  ['Watched Ranking every pasta shape', 'Kitchen Takes'],
  ['Watched Desk setup tour 2026', 'Signal Path'],
  ['Watched 20 minute HIIT, no equipment', 'Move Daily'],
  ['Watched Why we doomscroll', 'Mind Matters'],
];
const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const id = () => Array.from({ length: 11 }, () => chars[Math.floor(rand() * chars.length)]).join('');
const ids = videos.map(id);
const end = new Date('2026-11-24T23:00:00Z').getTime();
const out = [];
for (let day = 0; day < 15; day++) {
  const n = 2 + Math.floor(rand() * 5) + (day % 7 === 5 || day % 7 === 6 ? 3 : 0);
  for (let k = 0; k < n; k++) {
    const v = Math.floor(rand() * videos.length);
    const hour = [7, 8, 12, 13, 19, 20, 21, 22, 23, 0, 1][Math.floor(rand() * 11)];
    const t = new Date(end - day * 86400000);
    t.setUTCHours(hour, Math.floor(rand() * 60), Math.floor(rand() * 60));
    out.push({
      header: 'YouTube',
      title: videos[v][0],
      titleUrl: `https://www.youtube.com/watch?v=${ids[v]}`,
      subtitles: [{ name: videos[v][1], url: `https://www.youtube.com/channel/UC${ids[v]}` }],
      time: t.toISOString(),
      products: ['YouTube'],
      activityControls: ['YouTube watch history'],
    });
  }
}
out.push({ header: 'YouTube', title: 'Watched a video that has been removed', time: new Date(end).toISOString(), products: ['YouTube'] });
out.sort((a, b) => b.time.localeCompare(a.time));
fs.mkdirSync('sample', { recursive: true });
fs.writeFileSync('sample/watch-history.json', JSON.stringify(out, null, 2));
console.log(`wrote ${out.length} entries`);
