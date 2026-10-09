// Deterministic tools: tool_2 (JavaScript helpers) and tool_3 (external service API).
import vm from 'node:vm';
import { splitList, asText } from '../public/shared/chain.mjs';

/** tool_2: run a JavaScript node's function body in a sandbox. */
export function runJs(code, inputs) {
  const sandbox = {
    inputs: structuredClone(inputs),
    helpers: { splitList, asText },
    result: undefined,
  };
  vm.createContext(sandbox);
  vm.runInContext(`result = (function(){ ${code}\n})();`, sandbox, { timeout: 1000 });
  // Copy out of the sandbox realm so the value is plain JSON.
  return sandbox.result === undefined ? null : JSON.parse(JSON.stringify(sandbox.result));
}

/**
 * tool_3: external music search service.
 * youtube_query record { q, terms?, maxResults? } -> youtube_matches records [{ title, artist, url }]
 * Uses the YouTube Data API when YOUTUBE_API_KEY is set, otherwise the keyless iTunes Search API.
 */
export async function musicSearch(query) {
  const q = typeof query === 'string' ? query : query?.q;
  if (!q) throw new Error('tool_3: query record needs a "q" field');
  const max = Math.min(Number(query?.maxResults) || 5, 10);
  const key = process.env.YOUTUBE_API_KEY;
  if (key) {
    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=${max}&q=${encodeURIComponent(q)}&key=${key}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`tool_3: YouTube API ${res.status}`);
    const data = await res.json();
    return (data.items || []).map((it) => ({
      title: it.snippet.title,
      artist: it.snippet.channelTitle,
      url: `https://www.youtube.com/watch?v=${it.id.videoId}`,
    }));
  }
  const res = await fetch(`https://itunes.apple.com/search?media=music&entity=song&limit=${max}&term=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error(`tool_3: iTunes Search API ${res.status}`);
  const data = await res.json();
  return (data.results || []).map((r) => ({
    title: r.trackName,
    artist: r.artistName,
    url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${r.artistName} ${r.trackName}`)}`,
  }));
}
