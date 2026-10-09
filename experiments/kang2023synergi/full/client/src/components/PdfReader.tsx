/** tool_6 document reader. Process 1/6: the scholar highlights passages and saves them as clips. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import { api } from '../api';
import type { Clip, PaperSummary } from '../types';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

interface Props {
  papers: PaperSummary[];
  paperId: string | null;
  clips: Clip[];
  onOpenPaper: (p: PaperSummary) => void;
  onClipSaved: (c: Clip) => void;
  notify: (msg: string, kind?: 'error' | 'info') => void;
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

export function PdfReader({ papers, paperId, clips, onOpenPaper, onClipSaved, notify }: Props) {
  const [numPages, setNumPages] = useState(0);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [width, setWidth] = useState(600);
  const [pending, setPending] = useState<{ text: string; page?: number; x: number; y: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const paper = papers.find((p) => p.id === paperId) || null;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(300, el.clientWidth - 32)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const paperClips = useMemo(() => clips.filter((c) => c.paperId === paperId), [clips, paperId]);
  const clipText = useMemo(() => paperClips.map((c) => squash(c.text)).join(' \u0000 '), [paperClips]);

  // Highlight text-layer items that belong to saved clips.
  const textRenderer = useCallback(
    ({ str }: { str: string }) => {
      const s = squash(str);
      if (s.length >= 4 && clipText.includes(s)) return `<mark class="clip-mark">${escapeHtml(str)}</mark>`;
      return escapeHtml(str);
    },
    [clipText],
  );

  function onMouseUp(e: React.MouseEvent) {
    const sel = window.getSelection();
    const text = sel ? squash(sel.toString()) : '';
    if (!sel || text.length < 20) return setPending(null);
    const pageEl = (sel.anchorNode?.parentElement as HTMLElement | null)?.closest('[data-page-number]');
    const page = pageEl ? Number(pageEl.getAttribute('data-page-number')) : undefined;
    const box = scrollRef.current!.getBoundingClientRect();
    setPending({ text, page, x: e.clientX - box.left, y: e.clientY - box.top + scrollRef.current!.scrollTop });
  }

  async function saveClip() {
    if (!pending || !paperId) return;
    try {
      const res = await api.saveClip(paperId, pending.text, pending.page);
      onClipSaved(res.clip);
      notify(res.warning || `Clip saved — cites ${res.citedReferences.length} reference(s).`, res.warning ? 'error' : 'info');
      window.getSelection()?.removeAllRanges();
      setPending(null);
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  }

  async function open(fn: () => Promise<PaperSummary>) {
    setBusy(true);
    try {
      onOpenPaper(await fn());
      setQuery('');
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel reader">
      <header className="panel-head">
        <h2>Reader</h2>
        <select value={paperId || ''} onChange={(e) => onOpenPaper(papers.find((p) => p.id === e.target.value)!)}>
          <option value="" disabled>
            {papers.length ? 'Choose a paper…' : 'No papers yet'}
          </option>
          {papers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title.slice(0, 70)}
            </option>
          ))}
        </select>
      </header>
      <form
        className="open-bar"
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim()) open(() => api.openPaper(query.trim()));
        }}
      >
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="arXiv id, DOI or PDF URL" />
        <button disabled={busy}>{busy ? 'Opening…' : 'Open'}</button>
        <label className="button secondary">
          Upload PDF
          <input
            type="file"
            accept="application/pdf"
            hidden
            onChange={(e) => e.target.files?.[0] && open(() => api.uploadPaper(e.target.files![0]))}
          />
        </label>
      </form>
      {paper && (
        <div className="paper-meta">
          <strong>{paper.title}</strong>
          <span>
            {paper.work?.authors.slice(0, 3).join(', ')} {paper.work?.year ? `· ${paper.work.year}` : ''} ·{' '}
            {paper.bibliographySize} references parsed · {paperClips.length} clips
          </span>
          {paper.bibliographySize === 0 && (
            <span className="warn">No reference list was found in this PDF, so clips from it can't seed threads.</span>
          )}
        </div>
      )}
      <div className="pdf-scroll" ref={scrollRef} onMouseUp={onMouseUp}>
        {!paper && (
          <div className="empty">
            Open a paper to start reading. Highlight a passage that describes a research problem and cites prior work, then
            save it as a clip.
          </div>
        )}
        {paper && (
          <Document
            key={paper.id}
            file={api.pdfUrl(paper.id)}
            onLoadSuccess={(d) => setNumPages(d.numPages)}
            loading={<div className="empty">Loading PDF…</div>}
          >
            {Array.from({ length: numPages }, (_, i) => (
              <Page key={i} pageNumber={i + 1} width={width} customTextRenderer={textRenderer} renderAnnotationLayer={false} />
            ))}
          </Document>
        )}
        {pending && (
          <button className="save-clip" style={{ left: pending.x, top: pending.y + 12 }} onMouseUp={(e) => e.stopPropagation()} onClick={saveClip}>
            ✂ Save clip
          </button>
        )}
      </div>
    </section>
  );
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
