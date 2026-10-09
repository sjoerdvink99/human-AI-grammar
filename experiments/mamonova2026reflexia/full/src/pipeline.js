// tool_1: deterministic data-processing steps of process 1.

/**
 * Parse an uploaded Google Takeout watch-history file into watch_history (artifact record).
 * Supports watch-history.json (array of entries) and watch-history.html.
 * @returns {{ format: string, entries: {title?:string, titleUrl?:string, channel?:string, time?:string}[] }}
 */
export function parseWatchHistory(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const data = JSON.parse(trimmed);
    const arr = Array.isArray(data) ? data : (data.items || []);
    return {
      format: 'json',
      entries: arr.map(e => ({
        title: typeof e.title === 'string' ? e.title.replace(/^Watched\s+/, '') : undefined,
        titleUrl: e.titleUrl,
        channel: e.subtitles?.[0]?.name,
        time: e.time,
      })),
    };
  }
  if (/<html|<div/i.test(trimmed)) {
    // Each Takeout HTML entry: <a href="watch?v=..">Title</a><br><a href="channel">Channel</a><br>Date<br>
    const entries = [];
    const re = /Watched\s*(?:&nbsp;|\s)*<a href="([^"]+)">([^<]*)<\/a><br>(?:<a href="[^"]*">([^<]*)<\/a><br>)?([^<]+)<br>/g;
    let m;
    while ((m = re.exec(trimmed))) {
      const d = new Date(m[4].replace(/ /g, ' ').replace(/\s+[A-Z]{2,5}$/, '').trim());
      entries.push({
        titleUrl: decodeHtml(m[1]), title: decodeHtml(m[2]), channel: m[3] ? decodeHtml(m[3]) : undefined,
        time: isNaN(d) ? undefined : d.toISOString(),
      });
    }
    return { format: 'html', entries };
  }
  throw new Error('Unrecognized file. Upload watch-history.json or watch-history.html from Google Takeout.');
}

function decodeHtml(s) {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

/** watch_history_1 -> video_urls_1* */
export function extractVideoUrls(watchHistory) {
  return watchHistory.entries
    .filter(e => typeof e.titleUrl === 'string' && /youtube\.com\/watch|youtu\.be\//.test(e.titleUrl))
    .map(e => ({ url: e.titleUrl, watchedAt: e.time, title: e.title, channel: e.channel }));
}

/** video_urls_1* -> video_ids_1* */
export function extractVideoIds(videoUrls) {
  const out = [];
  for (const v of videoUrls) {
    const m = v.url.match(/[?&]v=([A-Za-z0-9_-]{11})/) || v.url.match(/youtu\.be\/([A-Za-z0-9_-]{11})/);
    if (m) out.push({ id: m[1], watchedAt: v.watchedAt, title: v.title, channel: v.channel });
  }
  return out;
}

/** Keep only watches in the last `weeks` weeks, counted back from the newest watch. */
export function filterWindow(videoIds, weeks) {
  const times = videoIds.map(v => Date.parse(v.watchedAt)).filter(t => !isNaN(t));
  if (!times.length) return videoIds;
  const newest = Math.max(...times);
  const cutoff = newest - weeks * 7 * 86400000;
  return videoIds.filter(v => { const t = Date.parse(v.watchedAt); return isNaN(t) || t > cutoff; });
}

/** Monday (UTC) of the week containing date, as YYYY-MM-DD. */
export function weekStart(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return 'unknown';
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

function top(counts, n) {
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
}

/** video_metadata_1* -> weekly_metadata_1 */
export function composeWeekly(videoMetadata) {
  const byWeek = new Map();
  for (const v of videoMetadata) {
    const w = weekStart(v.watchedAt);
    if (!byWeek.has(w)) byWeek.set(w, []);
    byWeek.get(w).push(v);
  }
  const weeks = [...byWeek.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([w, vids]) => {
    const cats = {}, chans = {};
    for (const v of vids) {
      cats[v.category || 'Unknown'] = (cats[v.category || 'Unknown'] || 0) + 1;
      chans[v.channel || 'Unknown'] = (chans[v.channel || 'Unknown'] || 0) + 1;
    }
    return {
      weekStart: w,
      count: vids.length,
      topCategories: top(cats, 5),
      topChannels: top(chans, 5),
      videos: vids.map(v => ({ title: v.title, channel: v.channel, category: v.category })),
    };
  });
  return { totalVideos: videoMetadata.length, weeks };
}
