// tool_4 translate — AR display and rendering, plus playback of speech_feedback.

const COLORS = { low: '#38bdf8', medium: '#a78bfa', high: '#f97316' };

/** Draw the overlay. Coordinates are normalised; the canvas covers the displayed frame. */
export function drawOverlay(canvas, { detections = [], showDetections = true, ar = null, gaze = null, now = performance.now() }) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  if (showDetections) {
    for (const d of detections) {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      path(ctx, d, W, H);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '12px system-ui';
      tag(ctx, d.label, d.bbox[0] * W, d.bbox[1] * H - 4, 'rgba(0,0,0,0.55)', '#fff');
    }
  }
  if (ar && ar.visible) renderAR(ctx, ar, W, H, gaze, now);
}

/**
 * ar_feedback: the guidance drawn in the user's view.
 * @param {{target:{bbox:number[],polygon?:number[][],label:string}, caption:string, text:string, form:string, urgency:string, checklist:string[]}} ar
 */
function renderAR(ctx, ar, W, H, gaze, now) {
  const color = ar.form === 'warning' ? '#ef4444' : COLORS[ar.urgency] || COLORS.medium;
  const [x, y, w, h] = ar.target.bbox;
  const pulse = 0.6 + 0.4 * Math.sin(now / 250);

  // highlight the object (all forms highlight the target)
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 18 * pulse;
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  path(ctx, ar.target, W, H);
  ctx.stroke();
  ctx.globalAlpha = 0.12 * pulse;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();

  if (ar.form === 'arrow' && gaze) {
    const sx = gaze.x * W, sy = gaze.y * H, tx = (x + w / 2) * W, ty = (y + h / 2) * H;
    arrow(ctx, sx, sy, tx, ty, color);
  }

  // caption next to the object; full guidance text below it
  const cx = Math.min((x + w) * W + 10, W - 230), cy = Math.max(y * H, 30);
  ctx.font = 'bold 16px system-ui';
  const icon = ar.form === 'warning' ? '⚠ ' : '';
  tag(ctx, icon + (ar.caption || ar.target.label), cx, cy, color, '#fff', 8);
  ctx.font = '13px system-ui';
  wrap(ctx, ar.text, cx, cy + 22, 220).forEach((line, i) => tag(ctx, line, cx, cy + 22 + i * 18, 'rgba(15,23,42,0.85)', '#e2e8f0', 4));
  if (ar.form === 'checklist' && ar.checklist?.length) {
    const top = cy + 30 + wrap(ctx, ar.text, cx, 0, 220).length * 18;
    ar.checklist.forEach((item, i) => tag(ctx, '☐ ' + item, cx, top + i * 20, 'rgba(15,23,42,0.85)', '#fde68a', 4));
  }
}

function path(ctx, d, W, H) {
  ctx.beginPath();
  if (d.polygon?.length >= 3) {
    d.polygon.forEach(([px, py], i) => (i ? ctx.lineTo(px * W, py * H) : ctx.moveTo(px * W, py * H)));
    ctx.closePath();
  } else {
    const [x, y, w, h] = d.bbox;
    ctx.rect(x * W, y * H, w * W, h * H);
  }
}

function tag(ctx, text, x, y, bg, fg, pad = 3) {
  const m = ctx.measureText(text);
  const h = parseInt(ctx.font, 10) || 12;
  ctx.fillStyle = bg;
  ctx.fillRect(x - pad, y - h - pad + 2, m.width + pad * 2, h + pad * 2);
  ctx.fillStyle = fg;
  ctx.fillText(text, x, y);
}

function wrap(ctx, text, _x, _y, maxW) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

function arrow(ctx, sx, sy, tx, ty, color) {
  const a = Math.atan2(ty - sy, tx - sx);
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(tx - 14 * Math.cos(a), ty - 14 * Math.sin(a)); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx - 16 * Math.cos(a - 0.4), ty - 16 * Math.sin(a - 0.4));
  ctx.lineTo(tx - 16 * Math.cos(a + 0.4), ty - 16 * Math.sin(a + 0.4));
  ctx.closePath(); ctx.fill();
}

/** Play speech_feedback through the browser synthesiser. Resolves when speaking ends. */
export function speak(plan, { muted }) {
  return new Promise((resolve) => {
    if (!plan || muted || !('speechSynthesis' in window)) return resolve(false);
    const u = new SpeechSynthesisUtterance(plan.utterance);
    u.rate = plan.rate; u.pitch = plan.pitch;
    u.onend = () => resolve(true); u.onerror = () => resolve(false);
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  });
}
