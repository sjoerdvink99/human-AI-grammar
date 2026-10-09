// Deterministic tool steps of process 1 (tool_1 and tool_2).

const ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** Normalise uploaded watch_history into an array of Takeout-style entries. */
export function normaliseWatchHistory(watchHistory) {
  if (Array.isArray(watchHistory)) return watchHistory;
  if (watchHistory && Array.isArray(watchHistory.items)) return watchHistory.items;
  throw new Error('watch_history must be a Google Takeout watch-history.json array');
}

/**
 * [tool_1 extract] watch_history_1 -> video_urls_1*
 * Each item keeps the URL plus the Takeout context it came with (time, title, channel),
 * which later steps need for weekly grouping and as a metadata fallback.
 */
export function extractVideoUrls(watchHistory) {
  const entries = normaliseWatchHistory(watchHistory);
  const out = [];
  for (const e of entries) {
    if (!e || typeof e.titleUrl !== 'string') continue; // removed/private videos, ads
    if (!/youtube\.com|youtu\.be/.test(e.titleUrl)) continue;
    const time = e.time ? new Date(e.time) : null;
    if (!time || Number.isNaN(time.getTime())) continue;
    out.push({
      url: e.titleUrl,
      watchedAt: time.toISOString(),
      takeoutTitle: typeof e.title === 'string' ? e.title.replace(/^Watched\s+/, '') : '',
      takeoutChannel: Array.isArray(e.subtitles) && e.subtitles[0]?.name ? e.subtitles[0].name : '',
    });
  }
  out.sort((a, b) => b.watchedAt.localeCompare(a.watchedAt));
  return out;
}

/** Parse a YouTube video id out of a URL, or null. */
export function videoIdFromUrl(url) {
  let u;
  try {
    u = new URL(url.replace(/\\u003d/g, '='));
  } catch {
    return null;
  }
  let id = null;
  if (u.hostname.endsWith('youtu.be')) id = u.pathname.slice(1).split('/')[0];
  else if (u.searchParams.get('v')) id = u.searchParams.get('v');
  else {
    const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/);
    if (m) id = m[1];
  }
  return id && ID_RE.test(id) ? id : null;
}

/** [tool_1 extract] video_urls_1* -> video_ids_1* */
export function extractVideoIds(videoUrls) {
  return videoUrls
    .map((v) => ({ ...v, videoId: videoIdFromUrl(v.url) }))
    .filter((v) => v.videoId);
}

/** List the available weeks (7-day windows ending at the newest entry, going back). */
export function listWeeks(videoIds, max = 12) {
  if (!videoIds.length) return [];
  const newest = new Date(videoIds[0].watchedAt);
  const end0 = endOfDay(newest);
  const oldest = new Date(videoIds[videoIds.length - 1].watchedAt);
  const weeks = [];
  for (let i = 0; i < max; i++) {
    const end = new Date(end0.getTime() - i * 7 * 86400000);
    const start = new Date(end.getTime() - 7 * 86400000);
    if (end < oldest) break;
    const count = videoIds.filter((v) => inWindow(v.watchedAt, start, end)).length;
    weeks.push({ index: i, start: start.toISOString(), end: end.toISOString(), count });
  }
  return weeks;
}

function endOfDay(d) {
  const e = new Date(d);
  e.setUTCHours(23, 59, 59, 999);
  return new Date(e.getTime() + 1);
}

function inWindow(iso, start, end) {
  const t = new Date(iso).getTime();
  return t >= start.getTime() && t < end.getTime();
}

/** Restrict video ids to one week window (so tool_2 only fetches what the week needs). */
export function idsInWeek(videoIds, week) {
  return videoIds.filter((v) => inWindow(v.watchedAt, new Date(week.start), new Date(week.end)));
}

/**
 * [tool_2 execute] video_ids_1* -> video_metadata_1*
 * Calls the public YouTube oEmbed endpoint (no API key). Falls back to the Takeout title.
 */
export async function fetchVideoMetadata(videoIds, { fetchImpl = globalThis.fetch, concurrency = 6, cap = 60 } = {}) {
  const items = videoIds.slice(0, cap);
  const cache = new Map();
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      const v = items[i];
      if (!cache.has(v.videoId)) cache.set(v.videoId, oembed(v.videoId, fetchImpl));
      const meta = await cache.get(v.videoId);
      results[i] = {
        videoId: v.videoId,
        url: `https://www.youtube.com/watch?v=${v.videoId}`,
        title: meta?.title || v.takeoutTitle || '(unknown title)',
        channel: meta?.author_name || v.takeoutChannel || '(unknown channel)',
        thumbnailUrl: meta?.thumbnail_url || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
        watchedAt: v.watchedAt,
        source: meta ? 'oembed' : 'takeout',
      };
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

async function oembed(videoId, fetchImpl) {
  try {
    const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * [tool_1 compose] video_metadata_1* -> weekly_metadata_1
 */
export function composeWeeklyMetadata(videoMetadata, week) {
  const days = {};
  const channels = {};
  const hours = { night: 0, morning: 0, afternoon: 0, evening: 0 };
  for (const v of videoMetadata) {
    const d = new Date(v.watchedAt);
    const day = d.toISOString().slice(0, 10);
    days[day] = (days[day] || 0) + 1;
    channels[v.channel] = (channels[v.channel] || 0) + 1;
    const h = d.getUTCHours();
    hours[h < 6 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening']++;
  }
  const topChannels = Object.entries(channels)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([channel, count]) => ({ channel, count }));
  return {
    weekStart: week?.start ?? null,
    weekEnd: week?.end ?? null,
    totalVideos: videoMetadata.length,
    uniqueChannels: Object.keys(channels).length,
    byDay: Object.entries(days).sort().map(([date, count]) => ({ date, count })),
    byTimeOfDay: hours,
    topChannels,
    videos: videoMetadata
      .slice()
      .sort((a, b) => a.watchedAt.localeCompare(b.watchedAt))
      .map(({ title, channel, watchedAt }) => ({ title, channel, watchedAt })),
  };
}
