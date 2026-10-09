/**
 * Process 1 — [tool_3 match]: image_query_1 -> source_images_1*.
 * tool_3 = image search engine. Uses the public Openverse API (no key needed).
 * Images are served through /api/proxy so the browser can read their pixels on a canvas.
 */
export interface SearchResult {
  id: string;
  title: string;
  thumb: string; // proxied URL
  full: string; // proxied URL
  credit: string;
}

const allowed = new Set<string>();

/** Openverse first; Wikimedia Commons as a fallback when Openverse is unavailable or rate-limited. */
export async function searchImages(query: string, page = 1): Promise<SearchResult[]> {
  try {
    return await searchOpenverse(query, page);
  } catch (e) {
    console.warn(`Openverse failed (${(e as Error).message}); falling back to Wikimedia Commons`);
    return searchCommons(query, page);
  }
}

async function searchCommons(query: string, page: number): Promise<SearchResult[]> {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  const params: Record<string, string> = {
    action: 'query',
    format: 'json',
    generator: 'search',
    gsrsearch: `${query} filetype:bitmap`,
    gsrnamespace: '6',
    gsrlimit: '24',
    gsroffset: String((page - 1) * 24),
    prop: 'imageinfo',
    iiprop: 'url|extmetadata',
    iiurlwidth: '800',
    iiextmetadatafilter: 'Artist|LicenseShortName',
  };
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { 'User-Agent': 'system-x-prototype/0.1' } });
  if (!res.ok) throw new Error(`Image search failed (${res.status})`);
  type Page = {
    pageid: number;
    index: number;
    title: string;
    imageinfo?: { thumburl?: string; url: string; extmetadata?: Record<string, { value: string }> }[];
  };
  const json = (await res.json()) as { query?: { pages: Record<string, Page> } };
  const pages = Object.values(json.query?.pages ?? {}).sort((a, b) => a.index - b.index);
  return pages
    .filter((p) => p.imageinfo?.[0])
    .map((p) => {
      const ii = p.imageinfo![0];
      const img = ii.thumburl || ii.url;
      allowed.add(img);
      const artist = ii.extmetadata?.Artist?.value.replace(/<[^>]+>/g, '').trim();
      const lic = ii.extmetadata?.LicenseShortName?.value;
      return {
        id: `commons-${p.pageid}`,
        title: p.title.replace(/^File:/, '').replace(/\.\w+$/, ''),
        thumb: `/api/proxy?url=${encodeURIComponent(img)}`,
        full: `/api/proxy?url=${encodeURIComponent(img)}`,
        credit: [artist, lic, 'Wikimedia Commons'].filter(Boolean).join(' · '),
      };
    });
}

async function searchOpenverse(query: string, page: number): Promise<SearchResult[]> {
  const url = new URL('https://api.openverse.org/v1/images/');
  url.searchParams.set('q', query);
  url.searchParams.set('page_size', '24');
  url.searchParams.set('page', String(page));
  url.searchParams.set('mature', 'false');
  const res = await fetch(url, { headers: { 'User-Agent': 'system-x-prototype/0.1' } });
  if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json'))
    throw new Error(`Openverse responded ${res.status}`);
  const json = (await res.json()) as {
    results: { id: string; title?: string; url: string; thumbnail?: string; creator?: string; license?: string }[];
  };
  return json.results.map((r) => {
    const thumb = r.thumbnail || r.url;
    allowed.add(thumb);
    allowed.add(r.url);
    return {
      id: r.id,
      title: r.title || 'Untitled',
      thumb: `/api/proxy?url=${encodeURIComponent(thumb)}`,
      full: `/api/proxy?url=${encodeURIComponent(r.url)}`,
      credit: [r.creator, r.license && `CC ${r.license.toUpperCase()}`].filter(Boolean).join(' · '),
    };
  });
}

/** Only URLs previously returned by a search may be proxied (prevents an open proxy). */
export function isProxyAllowed(url: string): boolean {
  return allowed.has(url);
}
