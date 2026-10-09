// Output steps: [model_4 translate] feedback_text -> speech_feedback, [tool_4 translate] -> ar_feedback.

export const STRATEGY_STYLE = {
  stay_silent: { color: '#8a94a6', icon: '·' },
  inform: { color: '#3b82f6', icon: 'i' },
  remind: { color: '#a855f7', icon: '↺' },
  suggest: { color: '#10b981', icon: '→' },
  warn: { color: '#f59e0b', icon: '!' },
  answer: { color: '#06b6d4', icon: '✓' },
  ask_clarification: { color: '#ec4899', icon: '?' },
};

/**
 * [model_4 translate]: feedback_text -> speech_feedback.
 * Claude cannot synthesize audio, so this uses the browser's speech synthesis model.
 * Resolves when speaking ends (or immediately when nothing is spoken).
 */
export function model4Speak(text, { enabled = true } = {}) {
  if (!text || !enabled || !('speechSynthesis' in window)) return { utterance: null, done: Promise.resolve() };
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.05;
  const done = new Promise((resolve) => { u.onend = resolve; u.onerror = resolve; setTimeout(resolve, 15000); });
  speechSynthesis.speak(u);
  return { utterance: { text, voice: u.voice?.name || 'default', lang: u.lang }, done };
}

/**
 * [tool_4 translate]: contextual_state + feedback_strategy + feedback_text (+ attended bbox) -> ar_feedback.
 * Produces a declarative overlay spec, drawn by drawAR() each frame.
 */
export function tool4RenderAR({ contextual_state, feedback_strategy, feedback_text, bbox }) {
  const style = STRATEGY_STYLE[feedback_strategy.strategy] || STRATEGY_STYLE.inform;
  if (feedback_strategy.strategy === 'stay_silent') {
    // silent: only a faint acknowledgement that the assistant noticed the attended object
    return { highlight: { bbox, color: style.color, faint: true }, badge: null, callout: { box: null, title: '', text: '' }, created: performance.now() };
  }
  const showText = feedback_strategy.modality !== 'speech' && feedback_text;
  const [x, y, w, h] = bbox;
  // place the callout to the right of the object if there is room, else left
  const cw = 0.32, ch = showText ? 0.16 : 0.07;
  const cx = x + w + 0.02 + cw <= 1 ? x + w + 0.02 : Math.max(0, x - cw - 0.02);
  const cy = Math.min(Math.max(0, y), 1 - ch);
  return {
    highlight: { bbox, color: style.color },
    badge: { icon: style.icon, strategy: feedback_strategy.strategy, color: style.color },
    callout: {
      box: [cx, cy, cw, ch],
      title: contextual_state.focus_object + (contextual_state.is_known_object ? ' · remembered' : ''),
      text: showText ? feedback_text : '',
    },
    created: performance.now(),
  };
}

export function drawAR(ctx, spec, W, H, now = performance.now()) {
  if (!spec) return;
  const age = (now - spec.created) / 1000;
  const pulse = 0.5 + 0.5 * Math.sin(age * 4);
  const [x, y, w, h] = spec.highlight.bbox;
  ctx.save();
  if (spec.highlight.faint) {
    ctx.strokeStyle = spec.highlight.color; ctx.globalAlpha = 0.5; ctx.lineWidth = 2; ctx.setLineDash([2, 6]);
    roundRect(ctx, x * W, y * H, w * W, h * H, 10); ctx.stroke(); ctx.restore();
    return;
  }
  ctx.strokeStyle = spec.highlight.color;
  ctx.lineWidth = 3 + pulse * 2;
  ctx.shadowColor = spec.highlight.color;
  ctx.shadowBlur = 12;
  roundRect(ctx, x * W, y * H, w * W, h * H, 10);
  ctx.stroke();
  ctx.shadowBlur = 0;

  // badge
  const bx = x * W, by = y * H;
  ctx.fillStyle = spec.badge.color;
  ctx.beginPath(); ctx.arc(bx, by, 14, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 15px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(spec.badge.icon, bx, by + 1);

  // callout
  const [cx, cy, cw, ch] = spec.callout.box;
  const px = cx * W, py = cy * H, pw = cw * W;
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.font = '600 14px system-ui';
  const lines = spec.callout.text ? wrap(ctx, spec.callout.text, pw - 24, '15px system-ui') : [];
  const ph = 34 + lines.length * 20;
  ctx.fillStyle = 'rgba(12,16,28,0.82)';
  roundRect(ctx, px, py, pw, ph, 10); ctx.fill();
  ctx.fillStyle = spec.badge.color; ctx.fillRect(px, py + 8, 4, ph - 16);
  ctx.fillStyle = spec.badge.color; ctx.font = '600 13px system-ui';
  ctx.fillText(fit(ctx, `${spec.badge.strategy.replace('_', ' ').toUpperCase()} · ${spec.callout.title}`, pw - 24), px + 14, py + 10);
  ctx.fillStyle = '#f1f5f9'; ctx.font = '15px system-ui';
  lines.forEach((l, i) => ctx.fillText(l, px + 14, py + 30 + i * 20));
  // connector
  ctx.strokeStyle = spec.badge.color; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(cx > x ? (x + w) * W : x * W, (y + h / 2) * H);
  ctx.lineTo(cx > x ? px : px + pw, py + ph / 2);
  ctx.stroke();
  ctx.restore();
}

function fit(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

function wrap(ctx, text, maxW, font) {
  ctx.font = font;
  const words = text.split(/\s+/), lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
