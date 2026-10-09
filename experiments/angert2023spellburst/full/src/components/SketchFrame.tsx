/**
 * tool_2 execute: runs p5.js sketch code in a sandboxed iframe and reports runtime errors.
 * The rendering (…_rendering) is the live canvas inside the frame.
 */
import { useEffect, useMemo, useRef, useState } from 'react';

const P5_URL = `${window.location.origin}/vendor/p5.min.js`;

const HEAD = `<!doctype html><html><head><meta charset="utf-8">
<style>html,body{margin:0;overflow:hidden;background:#fff}canvas{display:block}</style>
<script src="${P5_URL}"></script>
<script>
window.__offset = 0;
window.onerror = function (msg, src, line) {
  var l = line ? ' (line ' + Math.max(1, line - window.__offset) + ')' : '';
  parent.postMessage({ type: 'sketch-error', message: String(msg) + l }, '*');
};
window.addEventListener('load', function () {
  setTimeout(function () {
    var c = document.querySelector('canvas');
    parent.postMessage({ type: 'sketch-ok', w: c ? c.offsetWidth : 0, h: c ? c.offsetHeight : 0 }, '*');
  }, 60);
});
</script></head><body>
`;

export function buildSrcDoc(code: string): string {
  const offset = HEAD.split('\n').length; // user code starts on the line after <script>
  const safe = code.replace(/<\/script/gi, '<\\/script');
  return `${HEAD.replace('window.__offset = 0', `window.__offset = ${offset}`)}<script>\n${safe}\n</script></body></html>`;
}

interface Props {
  code: string;
  /** displayed width in px; height follows the canvas aspect ratio */
  width: number;
  onError?: (error: string | null) => void;
  /** bump to force a reload with identical code */
  reloadKey?: number;
}

export function SketchFrame({ code, width, onError, reloadKey }: Props) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState({ w: 400, h: 400 });
  const srcDoc = useMemo(() => buildSrcDoc(code), [code]);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    let errored = false;
    const handler = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow) return;
      const d = e.data;
      if (d?.type === 'sketch-error') {
        errored = true;
        onErrorRef.current?.(d.message);
      } else if (d?.type === 'sketch-ok') {
        if (d.w > 0 && d.h > 0) setSize({ w: d.w, h: d.h });
        if (!errored) onErrorRef.current?.(null);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [srcDoc, reloadKey]);

  const scale = width / size.w;
  return (
    <div className="sketch-frame" style={{ width, height: size.h * scale }}>
      <iframe
        key={reloadKey}
        ref={ref}
        title="sketch"
        sandbox="allow-scripts"
        srcDoc={srcDoc}
        width={size.w}
        height={size.h}
        style={{ transform: `scale(${scale})`, transformOrigin: '0 0' }}
      />
    </div>
  );
}
