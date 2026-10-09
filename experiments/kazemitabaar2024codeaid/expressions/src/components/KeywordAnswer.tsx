// v1 processes 20, 21, 22: select a highlighted keyword in general_answer_v1, specify a request, get a generated result.
import { Marked } from 'marked';
import { useState } from 'react';
import {
  DOCUMENTATION_REQUESTS, EXAMPLE_REQUESTS,
  type DocumentationRequest, type ExampleRequest, type KeywordExampleResult,
} from '../../shared/types.ts';
import { ErrorBox, HighlightedC, Markdown, Spinner, post, useAsync } from '../lib.tsx';

const md = new Marked({ gfm: true });
md.use({ renderer: { html: (t) => t.text.replace(/</g, '&lt;') } });
const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** Renders Markdown and turns occurrences of the extracted keywords into clickable spans (outside code blocks). */
function highlightKeywords(answer: string, keywords: string[]): string {
  const html = md.parse(answer, { async: false }) as string;
  if (!keywords.length) return html;
  const sorted = [...keywords].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(?<![\\w])(${sorted.map(reEscape).join('|')})(?![\\w])`, 'gi');
  let inPre = 0;
  return html.split(/(<[^>]+>)/).map((seg) => {
    if (seg.startsWith('<')) {
      if (/^<pre\b/i.test(seg)) inPre++;
      if (/^<\/pre>/i.test(seg)) inPre--;
      return seg;
    }
    if (inPre) return seg;
    return seg.replace(re, (m) => {
      const kw = keywords.find((k) => k.toLowerCase() === m.toLowerCase()) ?? m;
      return `<button type="button" class="kw" data-kw="${attr(kw)}">${m}</button>`;
    });
  }).join('');
}

type Action = 'example' | 'documentation' | 'question';

export function KeywordAnswer({ answer, keywords }: { answer: string; keywords: string[] }) {
  const [keyword, setKeyword] = useState<string | null>(null); // selected_*_keyword_1
  const [action, setAction] = useState<Action>('example');
  const [exampleRequest, setExampleRequest] = useState<ExampleRequest>('minimal'); // example_request_1
  const [docRequest, setDocRequest] = useState<DocumentationRequest>('summary'); // documentation_request_1
  const [kwQuestion, setKwQuestion] = useState(''); // keyword_question_1

  const example = useAsync((k: string, r: ExampleRequest) => post<KeywordExampleResult>('/api/v1/keyword/example', { keyword: k, request: r }));
  const docs = useAsync((k: string, r: DocumentationRequest) => post<{ documentation: string }>('/api/v1/keyword/docs', { keyword: k, request: r }));
  const qa = useAsync((k: string, q: string) => post<{ answer: string }>('/api/v1/keyword/question', { keyword: k, question: q }));

  function onClick(e: React.MouseEvent) {
    const el = (e.target as HTMLElement).closest('.kw') as HTMLElement | null;
    if (el?.dataset.kw) {
      setKeyword(el.dataset.kw);
      example.reset(); docs.reset(); qa.reset();
    }
  }

  return (
    <div className="keyword-answer">
      <div className="markdown" onClick={onClick} dangerouslySetInnerHTML={{ __html: highlightKeywords(answer, keywords) }} />
      {keywords.length > 0 && (
        <div className="kw-list">
          <span className="hint">Concepts:</span>
          {keywords.map((k) => (
            <button key={k} className={`chip ${keyword === k ? 'active' : ''}`} onClick={() => { setKeyword(k); example.reset(); docs.reset(); qa.reset(); }}>{k}</button>
          ))}
        </div>
      )}
      {keyword && (
        <div className="kw-panel">
          <div className="kw-panel-head">
            <strong className="mono">{keyword}</strong>
            <div className="seg">
              {(['example', 'documentation', 'question'] as Action[]).map((a) => (
                <button key={a} className={action === a ? 'active' : ''} onClick={() => setAction(a)}>
                  {a === 'example' ? 'Example' : a === 'documentation' ? 'Documentation' : 'Ask about it'}
                </button>
              ))}
            </div>
            <button className="link" onClick={() => setKeyword(null)}>Close</button>
          </div>

          {action === 'example' && (
            <div>
              <div className="row">
                <div className="seg small">
                  {EXAMPLE_REQUESTS.map((r) => (
                    <button key={r} className={exampleRequest === r ? 'active' : ''} onClick={() => setExampleRequest(r)}>{r === 'minimal' ? 'Minimal example' : 'Realistic example'}</button>
                  ))}
                </div>
                <button className="primary" disabled={example.loading} onClick={() => example.run(keyword, exampleRequest)}>{example.data ? 'Regenerate' : 'Show example'}</button>
              </div>
              {example.loading && <Spinner label="Writing an example…" />}
              <ErrorBox error={example.error} onRetry={example.rerun} />
              {example.data && (
                <>
                  <pre className="code-block c">{example.data.code.split('\n').map((l, i) => <div key={i} className="code-line"><span className="lt"><HighlightedC line={l} /></span></div>)}</pre>
                  <Markdown text={example.data.explanation} />
                </>
              )}
            </div>
          )}

          {action === 'documentation' && (
            <div>
              <div className="row">
                <div className="seg small">
                  {DOCUMENTATION_REQUESTS.map((r) => (
                    <button key={r} className={docRequest === r ? 'active' : ''} onClick={() => setDocRequest(r)}>{r === 'summary' ? 'Summary' : 'Full reference'}</button>
                  ))}
                </div>
                <button className="primary" disabled={docs.loading} onClick={() => docs.run(keyword, docRequest)}>{docs.data ? 'Regenerate' : 'Show documentation'}</button>
              </div>
              {docs.loading && <Spinner label="Writing documentation…" />}
              <ErrorBox error={docs.error} onRetry={docs.rerun} />
              {docs.data && <Markdown text={docs.data.documentation} />}
            </div>
          )}

          {action === 'question' && (
            <div>
              <div className="row">
                <input className="grow" value={kwQuestion} placeholder={`Ask something about ${keyword}…`} onChange={(e) => setKwQuestion(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && kwQuestion.trim()) qa.run(keyword, kwQuestion); }} />
                <button className="primary" disabled={qa.loading || !kwQuestion.trim()} onClick={() => qa.run(keyword, kwQuestion)}>Ask</button>
              </div>
              {qa.loading && <Spinner label="Thinking…" />}
              <ErrorBox error={qa.error} onRetry={qa.rerun} />
              {qa.data && <Markdown text={qa.data.answer} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
