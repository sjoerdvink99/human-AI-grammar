// Process 1 / process 6: read paper and [human select] text into saved_clips.
import { useRef, useState } from "react";
import type { Clip, Paper } from "../../../shared/types";
import { uid } from "../outline";

interface Props {
  paper?: Paper;
  loading: boolean;
  error?: string;
  onLoad: (arxiv: string) => void;
  onClip: (clip: Clip) => void;
}

export function Reader({ paper, loading, error, onLoad, onClip }: Props) {
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<{ x: number; y: number; clip: Clip } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const onMouseUp = () => {
    const sel = window.getSelection();
    const body = bodyRef.current;
    if (!sel || sel.isCollapsed || !body || !paper || !body.contains(sel.anchorNode)) return setPending(null);
    const text = sel.toString().replace(/\s+/g, " ").trim();
    if (text.length < 15) return setPending(null);
    const keys = new Set<string>();
    body.querySelectorAll<HTMLElement>("[data-keys]").forEach((el) => {
      if (sel.containsNode(el, true)) el.dataset.keys!.split(" ").forEach((k) => keys.add(k));
    });
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    const host = body.getBoundingClientRect();
    const citeKeys = [...keys];
    setPending({
      x: rect.left - host.left + rect.width / 2,
      y: rect.bottom - host.top + body.scrollTop + 6,
      clip: {
        id: uid(),
        text,
        paperId: paper.id,
        paperTitle: paper.title,
        citeKeys,
        cites: citeKeys.map((k) => paper.bibliography[k]).filter(Boolean),
        createdAt: Date.now(),
      },
    });
  };

  return (
    <section className="panel reader">
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) onLoad(input.trim());
        }}
      >
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="arXiv id or URL, e.g. 2307.03172" />
        <button disabled={loading}>{loading ? "Loading…" : "Open paper"}</button>
      </form>
      {error && <div className="error">{error}</div>}
      {!paper && !loading && (
        <div className="empty">
          Open a paper from arXiv, then highlight passages (ideally ones that cite other work) and press <b>Save clip</b>.
        </div>
      )}
      {paper && (
        <div className="paper" ref={bodyRef} onMouseUp={onMouseUp}>
          <h2>{paper.title}</h2>
          <div className="meta">
            {paper.authors}
            {paper.year ? ` · ${paper.year}` : ""}
            {paper.arxivId && (
              <>
                {" · "}
                <a href={`https://arxiv.org/abs/${paper.arxivId}`} target="_blank" rel="noreferrer">
                  arXiv:{paper.arxivId}
                </a>
              </>
            )}
            {!paper.fullText && <span className="badge">abstract only</span>}
          </div>
          {paper.sections.map((s, i) => (
            <div key={i}>
              <h4>{s.title}</h4>
              {s.paragraphs.map((p) => (
                <p key={p.id}>
                  {p.segments.map((seg, j) =>
                    seg.kind === "cite" ? (
                      <span
                        key={j}
                        className="cite"
                        data-keys={seg.keys.join(" ")}
                        title={seg.keys.map((k) => paper.bibliography[k]?.title).join("\n")}
                      >
                        {seg.text}
                      </span>
                    ) : (
                      <span key={j}>{seg.text}</span>
                    ),
                  )}
                </p>
              ))}
            </div>
          ))}
          {pending && (
            <button
              className="clip-btn"
              style={{ left: pending.x, top: pending.y }}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onClip(pending.clip);
                setPending(null);
                window.getSelection()?.removeAllRanges();
              }}
            >
              ✂ Save clip{pending.clip.cites.length ? ` (${pending.clip.cites.length} refs)` : ""}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
