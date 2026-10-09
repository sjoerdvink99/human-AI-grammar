// Process 3: a new question about the whole video (r24 human specify).
import { useState } from 'react';

export function AskBar({ onAsk, busy, disabled }: { onAsk: (text: string) => Promise<void>; busy: boolean; disabled: boolean }) {
  const [text, setText] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    await onAsk(text.trim());
    setText('');
  }
  return (
    <form className="askbar" onSubmit={submit}>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask a new question about this video…" disabled={busy || disabled} />
      <button className="primary" disabled={busy || disabled || !text.trim()}>
        {busy ? 'Answering…' : 'Add to map'}
      </button>
    </form>
  );
}
