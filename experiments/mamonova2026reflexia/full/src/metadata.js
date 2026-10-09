// tool_2: video metadata API. Returns {id, title, channel, category, watchedAt} per video id.
// Uses the YouTube Data API v3 when YOUTUBE_API_KEY is set; otherwise YouTube oEmbed (title, channel)
// plus the public watch page's "category" field. Falls back to Takeout's own title/channel.

const MAX_UNIQUE = Number(process.env.MAX_VIDEOS || 150);
const CONCURRENCY = 8;
const cache = new Map();

async function fetchWithTimeout(url, ms = 8000, init = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctrl.signal }); } finally { clearTimeout(t); }
}

async function viaDataApi(ids, key) {
  const out = new Map();
  const catRes = await fetchWithTimeout(`https://www.googleapis.com/youtube/v3/videoCategories?part=snippet&regionCode=US&key=${key}`);
  const catNames = new Map(((await catRes.json()).items || []).map(c => [c.id, c.snippet.title]));
  for (let i = 0; i < ids.length; i += 50) {
    const r = await fetchWithTimeout(`https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${ids.slice(i, i + 50).join(',')}&key=${key}`);
    for (const it of (await r.json()).items || []) {
      out.set(it.id, { title: it.snippet.title, channel: it.snippet.channelTitle, category: catNames.get(it.snippet.categoryId) || 'Unknown' });
    }
  }
  return out;
}

async function viaPublic(id) {
  const meta = {};
  try {
    const r = await fetchWithTimeout(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`);
    if (r.ok) { const j = await r.json(); meta.title = j.title; meta.channel = j.author_name; }
  } catch { /* unavailable */ }
  try {
    const r = await fetchWithTimeout(`https://www.youtube.com/watch?v=${id}`, 10000, { headers: { 'Accept-Language': 'en-US,en' } });
    if (r.ok) { const m = (await r.text()).match(/"category":"([^"]+)"/); if (m) { try { meta.category = JSON.parse(`"${m[1]}"`); } catch { meta.category = m[1]; } } }
  } catch { /* unavailable */ }
  return meta;
}

/**
 * video_ids_1* -> video_metadata_1*
 * @param {{id:string, watchedAt?:string, title?:string, channel?:string}[]} videoIds
 * @param {(done:number,total:number)=>void} [onProgress]
 */
export async function fetchVideoMetadata(videoIds, onProgress = () => {}) {
  // newest first, cap unique ids
  const sorted = [...videoIds].sort((a, b) => (Date.parse(b.watchedAt) || 0) - (Date.parse(a.watchedAt) || 0));
  const unique = [...new Set(sorted.map(v => v.id))].slice(0, MAX_UNIQUE);
  const keep = new Set(unique);
  const todo = unique.filter(id => !cache.has(id));

  if (process.env.OFFLINE_METADATA === '1') {
    // no network: rely on Takeout fields only
  } else if (process.env.YOUTUBE_API_KEY) {
    try { for (const [id, m] of await viaDataApi(todo, process.env.YOUTUBE_API_KEY)) cache.set(id, m); } catch { /* fallthrough */ }
  } else {
    let i = 0, done = 0;
    const worker = async () => {
      while (i < todo.length) {
        const id = todo[i++];
        cache.set(id, await viaPublic(id));
        onProgress(++done, todo.length);
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  }

  return sorted.filter(v => keep.has(v.id)).map(v => {
    const m = cache.get(v.id) || {};
    return {
      id: v.id,
      title: m.title || v.title || '(unavailable video)',
      channel: m.channel || v.channel || 'Unknown',
      category: m.category || 'Unknown',
      watchedAt: v.watchedAt,
    };
  });
}
