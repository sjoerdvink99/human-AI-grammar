import type { CellOutput } from '../../../shared/types';

export default function OutputView({ output, compact }: { output: CellOutput; compact?: boolean }) {
  if (output.kind === 'image') {
    const src = output.mime === 'image/svg+xml' ? `data:image/svg+xml;utf8,${encodeURIComponent(output.data)}` : `data:${output.mime};base64,${output.data}`;
    return <img className="out-img" src={src} alt="cell output" draggable={false} />;
  }
  if (output.kind === 'table') return <div className={`out-table ${compact ? 'compact' : ''}`} dangerouslySetInnerHTML={{ __html: sanitize(output.html) }} />;
  return <pre className="out-text">{output.text}</pre>;
}

// Notebook HTML outputs may contain scripts or styles; keep only table markup.
function sanitize(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '');
}
