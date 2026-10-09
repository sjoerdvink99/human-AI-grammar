// Process 7 (moment options → selection → blog), process 8 (spoken revisions, repeated), process 9 (travel document).
import { useEffect, useMemo, useState } from 'react';
import { Marked } from 'marked';
import { api, type VoiceResult } from '../api.ts';
import type { BlogState, MomentRecord } from '../../shared/types.ts';
import { emptyBlog } from '../../shared/types.ts';
import { VoiceInput } from '../components/VoiceInput.tsx';
import { useAsync } from '../components/useAsync.ts';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const md = new Marked({ renderer: { html: ({ text }) => esc(text) } }); // model output: no raw HTML

export function BlogView({ records }: { records: MomentRecord[] }) {
  const [blog, setBlog] = useState<BlogState>(emptyBlog());
  const [viewing, setViewing] = useState<number>(-1);
  const { busy, error, run } = useAsync();
  const byId = useMemo(() => new Map(records.map((r) => [r.id, r])), [records]);

  useEffect(() => {
    api.blog().then((b) => { setBlog(b); setViewing(b.current); }).catch(() => {});
  }, []);
  const update = (b: BlogState) => { setBlog(b); setViewing(b.current); };

  const toggle = (id: string) => {
    const sel = blog.selectedMoments.includes(id) ? blog.selectedMoments.filter((x) => x !== id) : [...blog.selectedMoments, id];
    setBlog({ ...blog, selectedMoments: sel });
    void api.blogSelect(sel).then(setBlog);
  };

  const shown = blog.versions[viewing];
  const html = useMemo(() => {
    if (!shown) return '';
    const withPhotos = shown.markdown.replace(/!\[([^\]]*)\]\(moment:([^)\s]+)\)/g, (_a, alt, id) => {
      const r = byId.get(id);
      return r ? `![${alt}](${r.photoUrl})` : '';
    });
    return md.parse(withPhotos, { async: false }) as string;
  }, [shown, byId]);

  const revise = async (v: VoiceResult) => {
    await run('rev', async () => update(await api.blogRevise(v)));
  };

  return (
    <div className="blog">
      <section className="card blog-select">
        <h2>Moments for the blog</h2>
        <p className="muted small">{records.length} moments in your journal.</p>
        <button className="primary" disabled={!!busy || !records.length} onClick={() => run('opt', async () => update(await api.blogOptions()))}>
          {busy === 'opt' ? 'Finding the best moments…' : blog.options.length ? 'Suggest again' : 'Suggest moments'}
        </button>
        <ul className="options">
          {blog.options.map((o) => {
            const r = byId.get(o.momentId);
            return (
              <li key={o.momentId} className={blog.selectedMoments.includes(o.momentId) ? 'on' : ''}>
                <label>
                  <input type="checkbox" checked={blog.selectedMoments.includes(o.momentId)} onChange={() => toggle(o.momentId)} />
                  {r && <img src={r.photoUrl} alt="" />}
                  <span>{o.text}{r && <small className="muted"><br />{r.context.timeText}</small>}</span>
                </label>
              </li>
            );
          })}
        </ul>
        {blog.options.length > 0 && (
          <button className="primary" disabled={!!busy || !blog.selectedMoments.length} onClick={() => run('gen', async () => update(await api.blogGenerate()))}>
            {busy === 'gen' ? 'Writing your blog…' : blog.versions.length ? 'Write a new blog from these' : `Write blog from ${blog.selectedMoments.length} moments`}
          </button>
        )}
      </section>

      <section className="card blog-main">
        {shown ? (
          <>
            <div className="blog-toolbar">
              <select value={viewing} onChange={(e) => setViewing(Number(e.target.value))}>
                {blog.versions.map((v, i) => (
                  <option key={i} value={i}>
                    v{i + 1}{i === blog.current ? ' (current)' : ''} — {v.revision ? `“${v.revision.slice(0, 40)}”` : 'first draft'}
                  </option>
                ))}
              </select>
              {viewing !== blog.current && (
                <button disabled={!!busy} onClick={() => run('cur', async () => update(await api.blogCurrent(viewing)))}>Restore this version</button>
              )}
              <span className="spacer" />
              <a className="button" href="/api/travel-document" target="_blank" rel="noreferrer">Open travel document</a>
              <a className="button primary" href="/api/travel-document?download=1">Download</a>
            </div>
            <article className="blog-text" dangerouslySetInnerHTML={{ __html: html }} />
            <div className="revise">
              <h3>Ask for a change</h3>
              <VoiceInput
                prompt={viewing === blog.current ? 'Say what to change, e.g. “make the ending funnier” or “add more about the food”.' : 'Revisions apply to the current version.'}
                submitLabel="Revise blog"
                busy={busy === 'rev'}
                onSubmit={revise}
              />
            </div>
          </>
        ) : (
          <p className="muted empty">Pick moments and write your blog — it will appear here.</p>
        )}
        {error && <div className="error">{error}</div>}
      </section>
    </div>
  );
}
