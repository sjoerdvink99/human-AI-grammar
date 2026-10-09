// tool_5 execute — r20 search query → r21* paper records, via the public arXiv API.

export async function searchArxiv(query, max = 60) {
  const q = String(query).trim();
  if (!q) throw new Error('Empty query');
  const terms = q.split(/\s+/).map((t) => `all:${encodeURIComponent(t.replace(/[^\p{L}\p{N}-]/gu, ''))}`).filter((t) => t !== 'all:');
  const url = `https://export.arxiv.org/api/query?search_query=${terms.join('+AND+')}&start=0&max_results=${Math.min(200, max)}&sortBy=relevance`;
  const res = await fetch(url, { headers: { 'User-Agent': 'system-x-prototype/0.1' } });
  if (!res.ok) throw new Error(`arXiv API returned ${res.status}`);
  return parseAtom(await res.text());
}

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)); return m ? decode(m[1]).replace(/\s+/g, ' ').trim() : ''; };

export function parseAtom(xml) {
  const entries = xml.split('<entry>').slice(1).map((e) => e.split('</entry>')[0]);
  return entries.map((e) => {
    const id = tag(e, 'id');
    const authors = [...e.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)].map((m) => decode(m[1]).trim());
    const cat = (e.match(/<arxiv:primary_category[^>]*term="([^"]+)"/) || e.match(/<category[^>]*term="([^"]+)"/) || [])[1] || '';
    return {
      id: id.replace(/^https?:\/\/arxiv\.org\/abs\//, ''),
      title: tag(e, 'title'),
      abstract: tag(e, 'summary'),
      authors,
      year: Number(tag(e, 'published').slice(0, 4)) || null,
      category: cat,
      url: id,
    };
  }).filter((r) => r.title && r.abstract);
}
