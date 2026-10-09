import { Marked } from 'marked';
import { useState } from 'react';

export async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

/** Tracks one asynchronous generative step: loading, error, result, and a way to re-run it. */
export function useAsync<A extends unknown[], T>(fn: (...args: A) => Promise<T>) {
  const [state, setState] = useState<{ loading: boolean; error: string | null; data: T | null; args: A | null }>(
    { loading: false, error: null, data: null, args: null },
  );
  const run = async (...args: A): Promise<T | null> => {
    setState((s) => ({ ...s, loading: true, error: null, args }));
    try {
      const data = await fn(...args);
      setState({ loading: false, error: null, data, args });
      return data;
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : String(e) }));
      return null;
    }
  };
  const rerun = () => (state.args ? run(...state.args) : Promise.resolve(null));
  const reset = () => setState({ loading: false, error: null, data: null, args: null });
  return { ...state, run, rerun, reset, setData: (data: T) => setState((s) => ({ ...s, data })) };
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const md = new Marked({ gfm: true, breaks: false });
md.use({ renderer: { html: (token) => escapeHtml(token.text) } });

export function Markdown({ text }: { text: string }) {
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: md.parse(text, { async: false }) as string }} />;
}

export function Spinner({ label }: { label: string }) {
  return <div className="spinner"><span className="dot" /> {label}</div>;
}

export function ErrorBox({ error, onRetry }: { error: string | null; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <div className="error">
      {error} {onRetry && <button className="link" onClick={onRetry}>Try again</button>}
    </div>
  );
}

// ---------- minimal C syntax highlighter (formal medium) ----------
const C_KEYWORDS = new Set(('auto break case char const continue default do double else enum extern float for goto if inline int long ' +
  'register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while bool size_t NULL true false FILE').split(' '));
const TOKEN = /(\/\/.*$|\/\*.*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|^\s*#\s*\w+|\b\d+(?:\.\d+)?[uUlLfF]*\b|\b[A-Za-z_]\w*\b)/g;

export function HighlightedC({ line }: { line: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of line.matchAll(TOKEN)) {
    const t = m[0];
    const i = m.index ?? 0;
    if (i > last) parts.push(line.slice(last, i));
    let cls = '';
    if (t.startsWith('//') || t.startsWith('/*')) cls = 'tok-comment';
    else if (t.startsWith('"') || t.startsWith("'")) cls = 'tok-string';
    else if (/^\s*#/.test(t)) cls = 'tok-preproc';
    else if (/^\d/.test(t)) cls = 'tok-number';
    else if (C_KEYWORDS.has(t)) cls = 'tok-keyword';
    else if (line.slice(i + t.length).trimStart().startsWith('(')) cls = 'tok-fn';
    parts.push(cls ? <span key={k++} className={cls}>{t}</span> : t);
    last = i + t.length;
  }
  if (last < line.length) parts.push(line.slice(last));
  return <>{parts.length ? parts : '\u00a0'}</>;
}
