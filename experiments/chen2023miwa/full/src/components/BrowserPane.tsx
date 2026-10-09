// webpage_1 + process 1's human specify: the target site in an iframe with a demonstration toolbar.
// tool_1 (recorder) listeners are attached to the iframe document on every page load.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { clearHighlight, flash, highlight } from '../lib/highlighter.ts';
import { clickTarget } from '../lib/recorder.ts';
import type { DemoAction } from '../lib/types.ts';
import { labelOf } from '../lib/xpath.ts';

export type Mode = 'browse' | 'scrape' | 'click' | 'type';

export interface BrowserHandle {
  iframe(): HTMLIFrameElement | null;
  doc(): Document | null;
}

interface Props {
  startUrl: string;
  mode: Mode;
  locked: boolean; // the interpreter is driving the page
  onMode(m: Mode): void;
  onAction(a: DemoAction): void;
  onTypeRequest(el: Element, url: string): void;
  onNavigate(url: string): void;
}

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: 'browse', label: 'Browse', hint: 'Use the page normally; nothing is recorded' },
  { id: 'scrape', label: 'Scrape', hint: 'Click an element to scrape its text' },
  { id: 'click', label: 'Click', hint: 'Click links and buttons; the click is recorded and performed' },
  { id: 'type', label: 'Type', hint: 'Click a text field to enter a value from your input data or a literal' },
];

export const BrowserPane = forwardRef<BrowserHandle, Props>(function BrowserPane(props, ref) {
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const [url, setUrl] = useState(props.startUrl);
  const [address, setAddress] = useState(props.startUrl);
  const [hoverLabel, setHoverLabel] = useState('');

  useImperativeHandle(ref, () => ({ iframe: () => frame.current, doc: () => frame.current?.contentDocument ?? null }));

  useEffect(() => {
    setUrl(props.startUrl);
    setAddress(props.startUrl);
  }, [props.startUrl]);

  const attach = () => {
    const doc = frame.current?.contentDocument;
    const win = frame.current?.contentWindow;
    if (!doc || !win) return;
    const href = win.location.href;
    setAddress(href);
    latest.current.onNavigate(href);

    doc.addEventListener('mouseover', (e) => {
      const { mode, locked } = latest.current;
      if (locked || mode === 'browse') return clearHighlight(doc, 'hover');
      let el = e.target as Element;
      if (el.id?.startsWith('__sx_')) return;
      if (mode === 'click') el = clickTarget(el);
      if (mode === 'type' && !el.matches('input,textarea')) return clearHighlight(doc, 'hover');
      highlight(doc, [el], 'hover', { label: () => labelOf(el) });
      setHoverLabel(`${el.tagName.toLowerCase()} · ${labelOf(el)}`);
    });
    doc.addEventListener('mouseleave', () => { clearHighlight(doc, 'hover'); setHoverLabel(''); });
    doc.addEventListener(
      'click',
      (e) => {
        const { mode, locked } = latest.current;
        if (locked || mode === 'browse') return;
        const raw = e.target as Element;
        const pageUrl = win.location.href;
        if (mode === 'scrape') {
          e.preventDefault();
          e.stopPropagation();
          flash(doc, raw);
          latest.current.onAction({ type: 'scrape', url: pageUrl, element: raw });
        } else if (mode === 'click') {
          const el = clickTarget(raw);
          latest.current.onAction({ type: 'click', url: pageUrl, element: el });
          // let the click proceed so the page navigates as in a real browser
        } else if (mode === 'type') {
          if (!raw.matches('input,textarea')) return;
          e.preventDefault();
          latest.current.onTypeRequest(raw, pageUrl);
        }
      },
      true,
    );
    // pressing Enter would submit forms without a recorded click: ask users to click the button instead
    doc.addEventListener('keydown', (e) => {
      if (latest.current.mode !== 'browse' && e.key === 'Enter') e.preventDefault();
    }, true);
  };

  const go = (target: string) => {
    if (!frame.current?.contentWindow) return;
    let u = target.trim();
    if (u.startsWith('/')) u = window.location.origin + u;
    if (props.mode !== 'browse') props.onAction({ type: 'goto', url: u });
    frame.current.contentWindow.location.href = u;
  };

  const back = () => {
    if (!frame.current?.contentWindow) return;
    if (props.mode !== 'browse') props.onAction({ type: 'goBack', url: address });
    frame.current.contentWindow.history.back();
  };

  return (
    <section className="browser panel">
      <div className="browser-bar">
        <button onClick={back} disabled={props.locked} title="Back (recorded as goBack when demonstrating)">◀</button>
        <form onSubmit={(e) => { e.preventDefault(); go(address); }} className="address">
          <input value={address} onChange={(e) => setAddress(e.target.value)} disabled={props.locked} aria-label="Address" />
        </form>
      </div>
      <div className="mode-bar" role="toolbar" aria-label="Demonstration mode">
        {MODES.map((m) => (
          <button key={m.id} className={`mode ${props.mode === m.id ? 'active' : ''} mode-${m.id}`} title={m.hint} disabled={props.locked} onClick={() => props.onMode(m.id)}>
            {m.label}
          </button>
        ))}
        <span className="mode-hint">
          {props.locked ? 'The script is running on this page…' : MODES.find((m) => m.id === props.mode)!.hint}
          {hoverLabel && !props.locked && props.mode !== 'browse' ? <em> — {hoverLabel}</em> : null}
        </span>
      </div>
      <iframe ref={frame} src={url} onLoad={attach} title="Target website" className={props.locked ? 'locked' : ''} />
    </section>
  );
});
