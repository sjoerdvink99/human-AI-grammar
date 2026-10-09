// [tool execute] : search_keyword -> reference_images*  (process 4), plus the deterministic download that lets
// model_1 look at a chosen reference_image (process 5).
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const UA = 'idea-studio/0.1 (local research prototype)';
const ALLOWED_HOSTS = ['upload.wikimedia.org', 'thumb.wikimedia.org'];

export async function searchReferenceImages(keyword, limit = 12) {
  const q = String(keyword || '').trim();
  if (!q) throw Object.assign(new Error('search_keyword is required'), { status: 400 });
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  Object.entries({
    action: 'query', generator: 'search', gsrsearch: `${q} filetype:bitmap`, gsrnamespace: '6',
    gsrlimit: String(limit), prop: 'imageinfo', iiprop: 'url|mime', iiurlwidth: '400', format: 'json', origin: '*',
  }).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw Object.assign(new Error(`image search failed (${res.status})`), { status: 502 });
  return parseCommonsResponse(await res.json());
}

export function parseCommonsResponse(json) {
  const pages = Object.values(json?.query?.pages || {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return pages
    .map((p) => {
      const info = (p.imageinfo || [])[0] || {};
      if (!/^image\/(jpeg|png|gif|webp)$/.test(info.mime || '') || !info.thumburl) return null;
      return { title: String(p.title || '').replace(/^File:/, '').replace(/\.[a-z]+$/i, ''), thumb: info.thumburl, page: info.descriptionurl || null };
    })
    .filter(Boolean);
}

/** Download a reference image (Wikimedia hosts only) to dir; returns the local path. */
export async function downloadReference(url, dir) {
  let u;
  try { u = new URL(url); } catch { throw Object.assign(new Error('bad reference url'), { status: 400 }); }
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.includes(u.hostname)) throw Object.assign(new Error('reference host not allowed'), { status: 400 });
  const res = await fetch(u, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw Object.assign(new Error(`download failed (${res.status})`), { status: 502 });
  const type = res.headers.get('content-type') || '';
  const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp' }[type.split(';')[0]];
  if (!ext) throw Object.assign(new Error('unsupported reference image type'), { status: 400 });
  const buf = Buffer.from(await res.arrayBuffer());
  const file = path.join(dir, crypto.createHash('sha1').update(url).digest('hex') + ext);
  await writeFile(file, buf);
  return file;
}
