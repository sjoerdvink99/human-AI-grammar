export interface YoutubeMatch {
  title: string;
  url: string;
  channel?: string;
  source: "youtube-api" | "offline";
}

/**
 * Deterministic tool: YouTube search. Uses the YouTube Data API when YOUTUBE_API_KEY is set;
 * otherwise returns a search-results link so the chain stays runnable without a key.
 */
export async function youtubeSearch(q: string, maxResults: number): Promise<YoutubeMatch[]> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) {
    return [
      {
        title: q,
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
        source: "offline",
      },
    ];
  }
  const url = new URL("https://www.googleapis.com/youtube/v3/search");
  url.search = new URLSearchParams({
    part: "snippet",
    type: "video",
    q,
    maxResults: String(Math.min(Math.max(maxResults, 1), 10)),
    key,
  }).toString();
  const r = await fetch(url);
  if (!r.ok) throw new Error(`YouTube API ${r.status}`);
  const data = (await r.json()) as {
    items: { id: { videoId: string }; snippet: { title: string; channelTitle: string } }[];
  };
  return data.items.map((it) => ({
    title: it.snippet.title,
    channel: it.snippet.channelTitle,
    url: `https://www.youtube.com/watch?v=${it.id.videoId}`,
    source: "youtube-api",
  }));
}
