// tool execute — image search API (process 4). Wikimedia Commons, keyless; Openverse as fallback.
import type { RefImage, SearchPage } from "../shared/types.ts";

export const BATCH_SIZE = 50;
const UA = "ConceptIdeationPrototype/0.1 (local research prototype)";

export async function searchImages(keyword: string, offset = 0): Promise<SearchPage> {
  try {
    const page = await searchWikimedia(keyword, offset);
    if (page.images.length > 0 || offset > 0) return page;
  } catch (e) {
    console.warn("[search] wikimedia failed:", (e as Error).message);
  }
  return searchOpenverse(keyword, offset);
}

async function searchWikimedia(keyword: string, offset: number): Promise<SearchPage> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: `${keyword} filetype:bitmap`,
    gsrnamespace: "6",
    gsrlimit: String(BATCH_SIZE),
    gsroffset: String(offset),
    prop: "imageinfo",
    iiprop: "url|extmetadata",
    iiextmetadatafilter: "Artist",
    iiurlwidth: "480",
  });
  const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
    headers: { "User-Agent": UA },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data: any = await res.json();
  const pages: any[] = Object.values(data?.query?.pages ?? {});
  pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const images: RefImage[] = pages
    .filter((p) => p.imageinfo?.[0]?.thumburl)
    .map((p) => {
      const info = p.imageinfo[0];
      const artist = String(info.extmetadata?.Artist?.value ?? "").replace(/<[^>]+>/g, "").trim();
      return {
        id: `wm-${p.pageid}`,
        title: String(p.title).replace(/^File:/, "").replace(/\.[a-z]+$/i, ""),
        thumbUrl: info.thumburl,
        fullUrl: info.thumburl,
        sourceUrl: info.descriptionurl ?? info.url,
        credit: artist ? `${artist} / Wikimedia Commons` : "Wikimedia Commons",
      };
    });
  const next = data?.continue?.gsroffset;
  return { images, nextOffset: typeof next === "number" ? next : null };
}

async function searchOpenverse(keyword: string, offset: number): Promise<SearchPage> {
  // Openverse anonymous page size is limited to 20, so fetch several pages for one batch.
  const pageSize = 20;
  const firstPage = Math.floor(offset / pageSize) + 1;
  const images: RefImage[] = [];
  let more = true;
  for (let p = firstPage; images.length < BATCH_SIZE && more; p++) {
    const res = await fetch(
      `https://api.openverse.org/v1/images/?${new URLSearchParams({ q: keyword, page: String(p), page_size: String(pageSize) })}`,
      { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20_000) },
    );
    if (!res.ok) break;
    const data: any = await res.json();
    for (const r of data.results ?? []) {
      images.push({
        id: `ov-${r.id}`,
        title: r.title ?? keyword,
        thumbUrl: r.thumbnail ?? r.url,
        fullUrl: r.url,
        sourceUrl: r.foreign_landing_url ?? r.url,
        credit: r.creator ? `${r.creator} / ${r.provider}` : r.provider,
      });
    }
    more = p < (data.page_count ?? 0);
  }
  return { images, nextOffset: more ? offset + images.length : null };
}
