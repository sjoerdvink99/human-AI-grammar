// Minimal JSON syntax highlighting for the formal representation (r18).
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function highlightJson(src: string): string {
  return esc(src).replace(
    /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/gi,
    (m, str, colon, kw, num) =>
      str ? `<span class="${colon ? "j-key" : "j-str"}">${str}</span>${colon ?? ""}` : kw ? `<span class="j-kw">${kw}</span>` : num ? `<span class="j-num">${num}</span>` : m,
  );
}

export function Code({ source, maxHeight = 360 }: { source: string; maxHeight?: number }) {
  return <pre className="code" style={{ maxHeight }} dangerouslySetInnerHTML={{ __html: highlightJson(source) }} />;
}
