// webpage: artifact visual — the live page, shown through the same-origin proxy.
// Also the surface of process 1's [human specify]: in a recording mode, clicks
// on the page become actions instead of normal interaction.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { Action, ActionKind } from '../types';
import type { Browser } from '../tools/execute';
import { formUrl, navigationTarget } from '../tools/execute';
import { fieldNameFor, pathSelector, targetSelector } from '../tools/selectors';
import { HIGHLIGHT, clearHighlight } from '../tools/match';
import { newId } from '../tools/extract';

export type PageMode = 'browse' | 'scrape_text' | 'scrape_link' | 'click' | 'enter' | 'running';

export interface PageFrameHandle extends Browser {
  window(): Window | null;
}

interface Props {
  initialUrl: string;
  mode: PageMode;
  onRecord: (a: Action) => void;
  onEnterRequest: (selector: string, el: HTMLInputElement) => void;
  onUrlChange: (url: string) => void;
}

const proxied = (url: string) => `/api/page?url=${encodeURIComponent(url)}`;

export const PageFrame = forwardRef<PageFrameHandle, Props>(function PageFrame(
  { initialUrl, mode, onRecord, onEnterRequest, onUrlChange },
  ref,
) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const urlRef = useRef(initialUrl);
  const modeRef = useRef(mode);
  const cbRef = useRef({ onRecord, onEnterRequest, onUrlChange });
  const pending = useRef<(() => void) | null>(null);
  const [address, setAddress] = useState(initialUrl);
  const [loading, setLoading] = useState(false);

  modeRef.current = mode;
  cbRef.current = { onRecord, onEnterRequest, onUrlChange };

  const load = useCallback((url: string) => {
    return new Promise<void>((resolve) => {
      urlRef.current = url;
      setAddress(url);
      setLoading(true);
      pending.current = resolve;
      if (iframe.current) iframe.current.src = proxied(url);
    });
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      doc: () => iframe.current?.contentDocument ?? null,
      window: () => iframe.current?.contentWindow ?? null,
      url: () => urlRef.current,
      load,
    }),
    [load],
  );

  useEffect(() => {
    if (initialUrl) void load(initialUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const doc = iframe.current?.contentDocument;
    if (mode === 'browse' || mode === 'running') clearHighlight(doc ?? null, HIGHLIGHT.hover);
  }, [mode]);

  const onLoad = () => {
    const doc = iframe.current?.contentDocument;
    if (!doc || !iframe.current?.getAttribute('src')) return;
    const finalUrl = doc.querySelector('meta[name="hx-final-url"]')?.getAttribute('content');
    if (finalUrl) {
      urlRef.current = finalUrl;
      setAddress(finalUrl);
    }
    setLoading(false);
    cbRef.current.onUrlChange(urlRef.current);
    attach(doc);
    const r = pending.current;
    pending.current = null;
    r?.();
  };

  function attach(doc: Document) {
    const recording = () => !['browse', 'running'].includes(modeRef.current);
    doc.addEventListener('mouseover', (e) => {
      if (!recording()) return;
      (e.target as Element).classList?.add(HIGHLIGHT.hover);
    });
    doc.addEventListener('mouseout', (e) => {
      (e.target as Element).classList?.remove(HIGHLIGHT.hover);
    });
    doc.addEventListener(
      'click',
      (e) => {
        const el = e.target as Element;
        const m = modeRef.current;
        // inputs need native focus in browse mode, everything else is handled here
        const isField = /^(input|textarea|select)$/i.test(el.tagName) && !/^(submit|button|image)$/i.test((el as HTMLInputElement).type);
        if (m === 'browse' && isField) return;
        e.preventDefault();
        e.stopPropagation();
        if (m === 'running') return;
        const url = urlRef.current;
        if (m === 'browse') {
          const target = navigationTarget(el, url);
          if (target) void load(target);
          return;
        }
        el.classList.remove(HIGHLIGHT.hover);
        if (m === 'scrape_text' || m === 'scrape_link') {
          const target = m === 'scrape_link' ? (el.closest('a[href]') ?? el) : el;
          const value =
            m === 'scrape_link'
              ? target.getAttribute('href')
                ? new URL(target.getAttribute('href')!, url).href
                : ''
              : (target.textContent ?? '').replace(/\s+/g, ' ').trim();
          target.classList.add(HIGHLIGHT.picked);
          cbRef.current.onRecord({
            id: newId('a'), kind: m as ActionKind, selector: pathSelector(target), pageUrl: url, value,
            field: fieldNameFor(target) + (m === 'scrape_link' ? '_link' : ''),
          });
          return;
        }
        if (m === 'click') {
          const target = navigationTarget(el, url);
          const clickEl = el.closest('a[href], button, input[type="submit"]') ?? el;
          cbRef.current.onRecord({
            id: newId('a'), kind: 'click', selector: targetSelector(clickEl), pageUrl: url,
            value: (clickEl.textContent ?? '').trim() || (clickEl as HTMLInputElement).value || '', navigates: !!target,
          });
          if (target) void load(target);
          return;
        }
        if (m === 'enter' && isField) {
          cbRef.current.onEnterRequest(targetSelector(el), el as HTMLInputElement);
        }
      },
      true,
    );
    doc.addEventListener(
      'submit',
      (e) => {
        e.preventDefault();
        const form = e.target as HTMLFormElement;
        const m = modeRef.current;
        if (m === 'running') return;
        const target = formUrl(form, urlRef.current);
        if (m !== 'browse') {
          cbRef.current.onRecord({
            id: newId('a'), kind: 'submit', selector: targetSelector(form), pageUrl: urlRef.current, value: '', navigates: true,
          });
        }
        void load(target);
      },
      true,
    );
  }

  return (
    <div className="page-frame">
      <form
        className="address-bar"
        onSubmit={(e) => {
          e.preventDefault();
          let u = address.trim();
          if (u && !/^https?:\/\//.test(u)) u = 'https://' + u;
          if (u) void load(u);
        }}
      >
        <input value={address} onChange={(e) => setAddress(e.target.value)} aria-label="Page address" />
        <button type="submit">Go</button>
        {loading && <span className="spinner">loading…</span>}
      </form>
      <iframe ref={iframe} title="webpage" onLoad={onLoad} className={`mode-${mode}`} />
    </div>
  );
});

export { proxied };
