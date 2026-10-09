// tool_2 = speech-to-text service. [tool_2 translate]: spoken_goal (audio) → goal (language).
// Uses the browser's Web Speech API; the goal can always be typed instead.

export const speechSupported = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);

/**
 * Start dictation. Calls onText(text, isFinal) with interim and final transcripts.
 * Returns a stop() function.
 */
export function startDictation({ onText, onEnd, onError, lang = navigator.language || 'en-US' }) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { onError?.(new Error('Speech recognition is not available in this browser — type the goal instead.')); return () => {}; }
  const rec = new SR();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.onresult = (e) => {
    let text = '';
    let final = true;
    for (const r of e.results) { text += r[0].transcript; if (!r.isFinal) final = false; }
    onText(text.trim(), final);
  };
  rec.onerror = (e) => onError?.(new Error(`Speech recognition error: ${e.error}`));
  rec.onend = () => onEnd?.();
  rec.start();
  return () => rec.stop();
}
