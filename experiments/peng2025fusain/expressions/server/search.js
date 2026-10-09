// Process 1: [tool_3 match] image_query -> source_images*
// Deterministic retrieval from the Openverse public image index (no API key needed).

export async function searchImages(query, { pageSize = 20, fetchImpl = fetch } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=${pageSize}&mature=false`;
  const res = await fetchImpl(url, { headers: { 'User-Agent': 'system-x-local-prototype' } });
  if (!res.ok) throw new Error(`image search failed (${res.status})`);
  return parseOpenverse(await res.json());
}

export function parseOpenverse(json) {
  return (json?.results || [])
    .filter((r) => r && /^https?:\/\//.test(r.url || ''))
    .map((r) => ({
      id: `ov-${r.id}`,
      title: r.title || 'untitled',
      url: r.url,
      thumbnail: r.thumbnail || r.url,
      credit: [r.creator, r.license ? `CC ${String(r.license).toUpperCase()}` : null, r.provider]
        .filter(Boolean)
        .join(' · '),
      landing: r.foreign_landing_url || null,
    }));
}

/** Image proxy so that the browser can read pixels of remote images (CORS-clean canvas). */
export async function proxyImage(url, { fetchImpl = fetch, maxBytes = 15_000_000 } = {}) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw Object.assign(new Error('bad url'), { status: 400 });
  }
  if (!/^https?:$/.test(u.protocol)) throw Object.assign(new Error('bad protocol'), { status: 400 });
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(u.hostname)) {
    throw Object.assign(new Error('blocked host'), { status: 400 });
  }
  const res = await fetchImpl(u, { headers: { 'User-Agent': 'system-x-local-prototype' }, redirect: 'follow' });
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !type.startsWith('image/')) throw Object.assign(new Error('not an image'), { status: 502 });
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw Object.assign(new Error('image too large'), { status: 413 });
  return { type, buf };
}
