// Process 1: [tool_4 execute] label_prompt → [human assign] overuse_labels
import { appById } from '../../../shared/apps.ts';
import type { LabelPrompt } from '../App.tsx';

export function LabelPromptOverlay({ prompt, onAnswer }: { prompt: LabelPrompt; onAnswer: (overuse: boolean | null) => void }) {
  const app = appById(prompt.appId);
  return (
    <div className="label-prompt" role="dialog" aria-label="Overuse label prompt">
      <div className="label-prompt-title">Quick check-in</div>
      <div className="label-prompt-text">{prompt.text}</div>
      <div className="label-prompt-sub">Overuse = using {app?.name ?? 'this app'} more than you want to, right now.</div>
      <div className="btn-row">
        <button className="btn danger" onClick={() => onAnswer(true)}>Yes, overuse</button>
        <button className="btn ok" onClick={() => onAnswer(false)}>No</button>
      </div>
      <button className="link" onClick={() => onAnswer(null)}>Not now</button>
    </div>
  );
}
