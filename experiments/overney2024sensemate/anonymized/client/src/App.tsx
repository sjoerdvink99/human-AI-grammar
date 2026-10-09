import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { api, type DocState } from './api.ts';
import type { Codebook, CodeId, Doc, RelatedPassage, Span, Suggestion } from '../../shared/types.ts';

const PALETTE = ['#2f7dd1', '#d9542b', '#3a9a5b', '#9b59b6', '#c99a06', '#16a2a2', '#d6337f', '#6b7a8f'];

function codeColor(codebook: Codebook, id: CodeId) {
  const i = codebook.codes.findIndex((c) => c.id === id);
  return PALETTE[(i < 0 ? 7 : i) % PALETTE.length];
}

/** Map the current DOM selection inside `root` to document offsets using data-o attributes. */
function selectionToSpan(root: HTMLElement | null, text: string): Span | null {
  const sel = window.getSelection();
  if (!root || !sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const r = sel.getRangeAt(0);
  const off = (node: Node, o: number) => {
    const el = (node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement))?.closest<HTMLElement>('[data-o]');
    if (!el || !root.contains(el)) return null;
    return Number(el.dataset.o) + (node.nodeType === Node.TEXT_NODE ? o : 0);
  };
  let a = off(r.startContainer, r.startOffset);
  let b = off(r.endContainer, r.endOffset);
  if (a == null || b == null) return null;
  if (a > b) [a, b] = [b, a];
  // trim whitespace
  while (a < b && /\s/.test(text[a])) a++;
  while (b > a && /\s/.test(text[b - 1])) b--;
  if (a >= b) return null;
  return { text: text.slice(a, b), start: a, end: b };
}

export function App() {
  const [documents, setDocuments] = useState<Doc[]>([]); // r1*
  const [codebook, setCodebook] = useState<Codebook | null>(null); // r2
  const [documentId, setDocumentId] = useState<string | null>(null); // r3 (selected)
  const [ds, setDs] = useState<DocState | null>(null);
  const [selectedCode, setSelectedCode] = useState<CodeId | null>(null); // r5
  const [codeEntry, setCodeEntry] = useState<{ codeDefinition: string; codeExample: string } | null>(null); // r6 + r7
  const [activeId, setActiveId] = useState<string | null>(null); // r13
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.state().then((s) => {
      setDocuments(s.documents);
      setCodebook(s.codebook);
      setDocumentId(s.documents[0]?.id ?? null);
    }, (e) => setError(e.message));
  }, []);

  const reload = useCallback(async () => {
    if (!documentId) return;
    setDs(await api.doc(documentId));
  }, [documentId]);

  useEffect(() => {
    setDs(null);
    setActiveId(null);
    reload().catch((e) => setError(e.message));
  }, [reload]);

  // Process 2: [human select] r5 → [tool extract] r6 + r7
  useEffect(() => {
    if (!selectedCode) return setCodeEntry(null);
    api.codeEntry(selectedCode).then(setCodeEntry, (e) => setError(e.message));
  }, [selectedCode]);

  // Process 3 trigger
  const runSuggest = async () => {
    if (!documentId) return;
    setError(null);
    setActiveId(null);
    setStage('translate');
    try {
      await api.suggest(documentId, (m) => {
        if (m.stage === 'error') setError(m.error);
        setStage(m.stage);
      });
      await reload();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setStage(null);
    }
  };

  if (!codebook) return <div className="loading">{error ?? 'Loading…'}</div>;
  const active = ds?.suggestions.find((s) => s.id === activeId) ?? null;

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="sub">qualitative coding workbench · codebook: {codebook.name}</span>
        {error && (
          <span className="error" onClick={() => setError(null)} title="dismiss">
            ⚠ {error}
          </span>
        )}
      </header>
      <aside className="left">
        <section>
          <h2>Documents</h2>
          <ul className="doclist">
            {documents.map((d) => (
              <li key={d.id} className={d.id === documentId ? 'on' : ''} onClick={() => setDocumentId(d.id)}>
                {d.title}
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2>Codebook</h2>
          <ul className="codebook">
            {codebook.codes.map((c) => (
              <li
                key={c.id}
                className={c.id === selectedCode ? 'on' : ''}
                onClick={() => setSelectedCode(c.id === selectedCode ? null : c.id)}
              >
                <i style={{ background: codeColor(codebook, c.id) }} />
                {c.name}
              </li>
            ))}
          </ul>
          {selectedCode && codeEntry && (
            <div className="code-entry">
              <div className="label">Definition</div>
              <p>{codeEntry.codeDefinition}</p>
              <div className="label">Example</div>
              <p className="example">{codeEntry.codeExample}</p>
            </div>
          )}
        </section>
      </aside>

      <main>
        {ds ? (
          <DocumentPane
            codebook={codebook}
            ds={ds}
            setDs={setDs}
            activeId={activeId}
            setActiveId={setActiveId}
            stage={stage}
            runSuggest={runSuggest}
            onError={setError}
          />
        ) : (
          <div className="loading">Loading document…</div>
        )}
      </main>

      <aside className="right">
        {ds && (
          <SuggestionPane
            codebook={codebook}
            ds={ds}
            active={active}
            setActiveId={setActiveId}
            reload={reload}
            onError={setError}
            stage={stage}
          />
        )}
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------- centre: document (r3)

function DocumentPane(props: {
  codebook: Codebook;
  ds: DocState;
  setDs: (d: DocState) => void;
  activeId: string | null;
  setActiveId: (id: string | null) => void;
  stage: string | null;
  runSuggest: () => void;
  onError: (e: string) => void;
}) {
  const { codebook, ds, setDs, activeId, setActiveId, stage, runSuggest, onError } = props;
  const { document: doc } = ds;
  const textRef = useRef<HTMLDivElement>(null);
  const [manualSpan, setManualSpan] = useState<Span | null>(null); // r23
  const [chosenCode, setChosenCode] = useState<CodeId | ''>(''); // r22

  useEffect(() => {
    setManualSpan(null);
    setChosenCode('');
  }, [doc.id]);

  // Process 1: [human assign] → r4*
  const toggleDocCode = async (id: CodeId) => {
    const next = ds.documentCodes.includes(id) ? ds.documentCodes.filter((c) => c !== id) : [...ds.documentCodes, id];
    try {
      const r = await api.setDocumentCodes(doc.id, next);
      setDs({ ...ds, documentCodes: r.documentCodes });
    } catch (e: any) {
      onError(e.message);
    }
  };

  // Process 9: r22 options are the codes in r4* ∪ codes in r12*
  const pickable = useMemo(() => {
    const ids = new Set<CodeId>([...ds.documentCodes, ...ds.suggestions.map((s) => s.codeId)]);
    return codebook.codes.filter((c) => ids.has(c.id));
  }, [ds.documentCodes, ds.suggestions, codebook]);

  const saveSegment = async () => {
    if (!manualSpan || !chosenCode) return;
    try {
      const seg = await api.saveSegment(doc.id, chosenCode, manualSpan);
      setDs({ ...ds, segments: [...ds.segments, seg] });
      setManualSpan(null);
      window.getSelection()?.removeAllRanges();
    } catch (e: any) {
      onError(e.message);
    }
  };

  const applied = Object.values(ds.appliedCodes).filter((c) => c !== 'none');
  const appliedUnique = [...new Set(applied)];
  const sentences = ds.salience?.sentences ?? splitRows(doc.text);
  const stages = ['translate', 'extract', 'assign', 'compose'];

  return (
    <div className="docpane">
      <div className="dochead">
        <h2>{doc.title}</h2>
        <div className="row">
          <span className="label">Document codes</span>
          {codebook.codes.map((c) => {
            const on = ds.documentCodes.includes(c.id);
            return (
              <button
                key={c.id}
                className={'chip' + (on ? ' on' : '')}
                style={on ? { background: codeColor(codebook, c.id), borderColor: codeColor(codebook, c.id) } : { borderColor: codeColor(codebook, c.id) }}
                onClick={() => toggleDocCode(c.id)}
                title={c.definition}
              >
                {c.name}
              </button>
            );
          })}
        </div>
        <div className="row">
          <span className="label">Applied from review</span>
          {appliedUnique.length === 0 ? (
            <span className="muted">none yet — accept a suggestion</span>
          ) : (
            appliedUnique.map((id) => (
              <span key={id} className="tag" style={{ background: codeColor(codebook, id) }}>
                {codebook.codes.find((c) => c.id === id)?.name} ×{applied.filter((a) => a === id).length}
              </span>
            ))
          )}
        </div>
        <div className="row">
          <button className="primary" disabled={!!stage} onClick={runSuggest}>
            {stage ? 'Working…' : ds.suggestions.length ? '↻ Re-suggest codes' : '✦ Suggest codes'}
          </button>
          {stage && (
            <ol className="stages">
              {stages.map((s, i) => (
                <li key={s} className={s === stage ? 'now' : stages.indexOf(stage) > i || stage === 'done' ? 'done' : ''}>
                  {
                    {
                      translate: 'Scoring sentences (model 1)',
                      extract: 'Extracting passages (model 2)',
                      assign: 'Assigning codes (model 2)',
                      compose: 'Composing suggestions',
                    }[s]
                  }
                </li>
              ))}
            </ol>
          )}
          {!stage && ds.salience && <span className="muted">bars at left: sentence salience (model 1)</span>}
        </div>
      </div>

      <div
        className="doctext"
        ref={textRef}
        onMouseUp={() => {
          const s = selectionToSpan(textRef.current, doc.text);
          if (s) {
            setManualSpan(s);
            if (!chosenCode && pickable.length === 1) setChosenCode(pickable[0].id);
          }
        }}
      >
        {sentences.map((s, i) => (
          <div key={s.start} className="sent">
            <div className="gutter" title={ds.salience ? `salience ${ds.salience.salience[i].toFixed(2)}` : ''}>
              {ds.salience && <div className="bar" style={{ width: `${Math.round(ds.salience.salience[i] * 100)}%` }} />}
            </div>
            <div className="stext">
              <Chunks
                text={doc.text}
                from={s.start}
                to={s.end}
                ds={ds}
                codebook={codebook}
                activeId={activeId}
                manualSpan={manualSpan}
                onPick={setActiveId}
              />
            </div>
          </div>
        ))}
      </div>

      {manualSpan && (
        <div className="manual">
          <div className="label">Code your selection</div>
          <blockquote>“{manualSpan.text}”</blockquote>
          {pickable.length === 0 ? (
            <p className="muted">No codes available: assign document codes or run suggestions first.</p>
          ) : (
            <div className="row">
              {pickable.map((c) => (
                <button
                  key={c.id}
                  className={'chip' + (chosenCode === c.id ? ' on' : '')}
                  style={chosenCode === c.id ? { background: codeColor(codebook, c.id), borderColor: codeColor(codebook, c.id) } : { borderColor: codeColor(codebook, c.id) }}
                  onClick={() => setChosenCode(c.id)}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}
          <div className="row">
            <button className="primary" disabled={!chosenCode} onClick={saveSegment}>
              Save coded segment
            </button>
            <button onClick={() => setManualSpan(null)}>Cancel</button>
          </div>
        </div>
      )}

      {ds.segments.length > 0 && (
        <section className="segments">
          <h3>Coded segments</h3>
          <ul>
            {ds.segments.map((s) => (
              <li key={s.id}>
                <span className="tag" style={{ background: codeColor(codebook, s.codeId) }}>
                  {codebook.codes.find((c) => c.id === s.codeId)?.name}
                </span>{' '}
                “{s.text}”{' '}
                <button
                  className="x"
                  onClick={async () => {
                    await api.deleteSegment(s.id);
                    setDs({ ...ds, segments: ds.segments.filter((x) => x.id !== s.id) });
                  }}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function splitRows(text: string): Span[] {
  // Same sentence splitter as the server (kept local to avoid bundling node code).
  const out: Span[] = [];
  const re = /[^.!?\n]+(?:[.!?]+|\n|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const t = raw.trim();
    if (!t) continue;
    out.push({ text: t, start: m.index + lead, end: m.index + lead + t.length });
  }
  return out;
}

/** Renders [from,to) of the document split at every highlight boundary. Each piece carries data-o for selection mapping. */
function Chunks(props: {
  text: string;
  from: number;
  to: number;
  ds: DocState;
  codebook: Codebook;
  activeId: string | null;
  manualSpan: Span | null;
  onPick: (id: string) => void;
}) {
  const { text, from, to, ds, codebook, activeId, manualSpan, onPick } = props;
  const marks = [
    ...ds.suggestions.map((s) => ({ kind: 'sugg' as const, s })),
    ...ds.segments.map((s) => ({ kind: 'seg' as const, s })),
  ].filter((m) => m.s.end > from && m.s.start < to);
  const cuts = new Set([from, to]);
  for (const m of marks) {
    cuts.add(Math.max(from, m.s.start));
    cuts.add(Math.min(to, m.s.end));
  }
  if (manualSpan) {
    if (manualSpan.start > from && manualSpan.start < to) cuts.add(manualSpan.start);
    if (manualSpan.end > from && manualSpan.end < to) cuts.add(manualSpan.end);
  }
  const pts = [...cuts].sort((a, b) => a - b);
  const pieces = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const cover = marks.filter((m) => m.s.start <= a && m.s.end >= b);
    const sugg = cover.find((m) => m.kind === 'sugg')?.s as Suggestion | undefined;
    const seg = cover.find((m) => m.kind === 'seg')?.s;
    const style: CSSProperties = {};
    let cls = '';
    if (seg) {
      style.background = codeColor(codebook, (seg as any).codeId) + '40';
      cls += ' seg';
    }
    if (sugg) {
      const v = ds.verdicts[sugg.id];
      const col = codeColor(codebook, sugg.codeId);
      style.borderBottom = `3px ${v === 'accept' ? 'solid' : v === 'reject' ? 'dotted' : 'dashed'} ${col}`;
      if (v === 'accept' && !seg) style.background = col + '26';
      if (v === 'reject') cls += ' rejected';
      cls += ' sugg';
      if (sugg.id === activeId) cls += ' active';
    }
    if (manualSpan && manualSpan.start <= a && manualSpan.end >= b) cls += ' manualsel';
    pieces.push(
      <span
        key={a}
        data-o={a}
        className={cls.trim()}
        style={style}
        onClick={sugg ? () => window.getSelection()?.isCollapsed !== false && onPick(sugg.id) : undefined}
        title={sugg ? `${codebook.codes.find((c) => c.id === sugg.codeId)?.name} · ${(sugg.confidence * 100).toFixed(0)}%` : undefined}
      >
        {text.slice(a, b)}
      </span>,
    );
  }
  return <>{pieces}</>;
}

// ---------------------------------------------------------------- right: suggestions (r12*) and review of r13

function SuggestionPane(props: {
  codebook: Codebook;
  ds: DocState;
  active: Suggestion | null;
  setActiveId: (id: string | null) => void;
  reload: () => Promise<void>;
  onError: (e: string) => void;
  stage: string | null;
}) {
  const { codebook, ds, active, setActiveId, reload, onError, stage } = props;
  const [sort, setSort] = useState<'position' | 'confidence'>('position');
  const list = [...ds.suggestions].sort((a, b) => (sort === 'position' ? a.start - b.start : b.confidence - a.confidence));
  const reviewed = ds.suggestions.filter((s) => ds.verdicts[s.id]).length;

  return (
    <div className="spane">
      <h2>
        Suggestions{' '}
        {ds.suggestions.length > 0 && (
          <span className="muted">
            {reviewed}/{ds.suggestions.length} reviewed
          </span>
        )}
      </h2>
      {ds.suggestions.length === 0 ? (
        <p className="muted">{stage ? 'Generating…' : 'No suggestions yet. Use “Suggest codes” on the document.'}</p>
      ) : (
        <>
          <div className="row small">
            sort:
            <button className={'link' + (sort === 'position' ? ' on' : '')} onClick={() => setSort('position')}>
              position
            </button>
            <button className={'link' + (sort === 'confidence' ? ' on' : '')} onClick={() => setSort('confidence')}>
              confidence
            </button>
          </div>
          <ul className="suggs">
            {list.map((s) => {
              const v = ds.verdicts[s.id];
              return (
                <li key={s.id} className={(s.id === active?.id ? 'on ' : '') + (v ?? '')} onClick={() => setActiveId(s.id)}>
                  <div className="top">
                    <span className="tag" style={{ background: codeColor(codebook, s.codeId) }}>
                      {codebook.codes.find((c) => c.id === s.codeId)?.name}
                    </span>
                    <span className="conf" title={`confidence ${(s.confidence * 100).toFixed(0)}%`}>
                      <span style={{ width: `${s.confidence * 100}%` }} />
                    </span>
                    {v && <span className={'verdict ' + v}>{v === 'accept' ? '✓' : '✗'}</span>}
                  </div>
                  <div className="q">“{s.text}”</div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {active && <ReviewPanel key={active.id} codebook={codebook} ds={ds} s={active} reload={reload} onError={onError} />}
    </div>
  );
}

function ReviewPanel(props: { codebook: Codebook; ds: DocState; s: Suggestion; reload: () => Promise<void>; onError: (e: string) => void }) {
  const { codebook, ds, s, reload, onError } = props;
  const doc = ds.document;
  const code = codebook.codes.find((c) => c.id === s.codeId)!;
  const verdict = ds.verdicts[s.id]; // r14
  const appliedCode = ds.appliedCodes[s.id]; // r15
  const quoteRef = useRef<HTMLDivElement>(null);
  const [selectedPhrase, setSelectedPhrase] = useState<Span | null>(null); // r16
  const [phraseMap, setPhraseMap] = useState<string | null>(null); // r17
  const [related, setRelated] = useState<RelatedPassage[] | null>(null); // r20* (+ r21*)

  // Process 4: [human evaluate] → r14 ; Process 5 runs server-side → r15
  const evaluate = async (v: 'accept' | 'reject') => {
    try {
      await api.verdict(s.id, v);
      await reload();
    } catch (e: any) {
      onError(e.message);
    }
  };

  // Process 8: [tool compose] → r20*, available once r14 exists
  useEffect(() => {
    if (!verdict) return setRelated(null);
    api.related(s.id).then((r) => setRelated(r.passages), (e) => onError(e.message));
  }, [verdict, s.id]);

  // Process 6: [tool translate] r16 → r17
  useEffect(() => {
    if (!selectedPhrase) return setPhraseMap(null);
    api.phraseMap(doc.id, selectedPhrase).then((r) => setPhraseMap(r.svg), (e) => onError(e.message));
  }, [selectedPhrase, doc.id]);

  return (
    <div className="review">
      <h3>
        Review suggestion{' '}
        <span className="tag" style={{ background: codeColor(codebook, s.codeId) }}>
          {code.name}
        </span>{' '}
        <span className="muted">{(s.confidence * 100).toFixed(0)}% confidence</span>
      </h3>
      <p className="def">{code.definition}</p>
      <div className="label">Quote — select a phrase in it to inspect</div>
      <div
        className="quote"
        ref={quoteRef}
        onMouseUp={() => {
          const p = selectionToSpan(quoteRef.current, doc.text);
          if (p) setSelectedPhrase(p);
        }}
      >
        <span data-o={s.start}>{doc.text.slice(s.start, s.end)}</span>
      </div>

      <div className="row">
        <button className={'accept' + (verdict === 'accept' ? ' on' : '')} onClick={() => evaluate('accept')}>
          ✓ Accept
        </button>
        <button className={'reject' + (verdict === 'reject' ? ' on' : '')} onClick={() => evaluate('reject')}>
          ✗ Reject
        </button>
        {verdict && (
          <span className="muted">
            {appliedCode && appliedCode !== 'none' ? `→ document labelled “${code.name}”` : '→ no code applied'}
          </span>
        )}
      </div>

      {selectedPhrase && (
        <div className="phrase">
          <div className="label">
            Phrase “{selectedPhrase.text}” across the document{' '}
            <button className="x" onClick={() => setSelectedPhrase(null)}>
              ×
            </button>
          </div>
          {phraseMap && <div className="map" dangerouslySetInnerHTML={{ __html: phraseMap }} />}
          <ExcerptEditor key={`${selectedPhrase.start}-${selectedPhrase.end}`} doc={doc} initial={selectedPhrase} reload={reload} onError={onError} />
        </div>
      )}

      {verdict && related && (
        <div className="related">
          <div className="label">Related passages in this document — does “{code.name}” apply?</div>
          {related.length === 0 && <p className="muted">No passages share terms with this quote.</p>}
          <ul>
            {related.map((p) => (
              <li key={p.start}>
                <div className="q">{p.text}</div>
                <div className="row small">
                  <span className="muted">shares: {p.overlap.join(', ')}</span>
                  <button
                    className={'accept' + (p.verdict === 'applies' ? ' on' : '')}
                    onClick={async () => {
                      await api.relatedVerdict(s.id, p, 'applies');
                      setRelated(related.map((x) => (x.start === p.start ? { ...x, verdict: 'applies' } : x)));
                    }}
                  >
                    Applies
                  </button>
                  <button
                    className={'reject' + (p.verdict === 'not' ? ' on' : '')}
                    onClick={async () => {
                      await api.relatedVerdict(s.id, p, 'not');
                      setRelated(related.map((x) => (x.start === p.start ? { ...x, verdict: 'not' } : x)));
                    }}
                  >
                    Doesn't apply
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {ds.excerpts.length > 0 && (
        <div className="excerpts">
          <div className="label">Saved excerpts</div>
          <ul>
            {ds.excerpts.map((e) => (
              <li key={e.id}>
                “{e.text}”{' '}
                <button
                  className="x"
                  onClick={async () => {
                    await api.deleteExcerpt(e.id);
                    await reload();
                  }}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Process 7: [human modify] r16 → r18 by nudging word boundaries; [tool compose] → r19. */
function ExcerptEditor(props: { doc: Doc; initial: Span; reload: () => Promise<void>; onError: (e: string) => void }) {
  const { doc, initial, reload, onError } = props;
  const [edited, setEdited] = useState<Span>(initial); // r18
  const t = doc.text;
  const prevWord = (i: number) => {
    let j = i - 1;
    while (j > 0 && /\s/.test(t[j - 1])) j--;
    while (j > 0 && !/\s/.test(t[j - 1])) j--;
    return Math.max(0, j);
  };
  const nextWord = (i: number) => {
    let j = i;
    while (j < t.length && /\s/.test(t[j])) j++;
    while (j < t.length && !/\s/.test(t[j])) j++;
    return j;
  };
  const set = (start: number, end: number) => {
    if (start >= end) return;
    setEdited({ start, end, text: t.slice(start, end) });
  };
  const shrinkStart = () => {
    let j = edited.start;
    while (j < edited.end && !/\s/.test(t[j])) j++;
    while (j < edited.end && /\s/.test(t[j])) j++;
    set(j, edited.end);
  };
  const shrinkEnd = () => {
    let j = edited.end;
    while (j > edited.start && !/\s/.test(t[j - 1])) j--;
    while (j > edited.start && /\s/.test(t[j - 1])) j--;
    set(edited.start, j);
  };
  const ctx = 60;
  return (
    <div className="editor">
      <div className="label">Adjust excerpt boundaries</div>
      <div className="ctx">
        <span className="muted">…{t.slice(Math.max(0, edited.start - ctx), edited.start)}</span>
        <mark>{edited.text}</mark>
        <span className="muted">{t.slice(edited.end, edited.end + ctx)}…</span>
      </div>
      <div className="row small">
        start
        <button onClick={() => set(prevWord(edited.start), edited.end)} title="extend one word left">
          ◀
        </button>
        <button onClick={shrinkStart} title="shrink one word from the left">
          ▶
        </button>
        end
        <button onClick={shrinkEnd} title="shrink one word from the right">
          ◀
        </button>
        <button onClick={() => set(edited.start, nextWord(edited.end))} title="extend one word right">
          ▶
        </button>
        <button onClick={() => setEdited(initial)}>reset</button>
        <button
          className="primary"
          onClick={async () => {
            try {
              await api.saveExcerpt(doc.id, edited);
              await reload();
            } catch (e: any) {
              onError(e.message);
            }
          }}
        >
          Save excerpt
        </button>
      </div>
    </div>
  );
}
