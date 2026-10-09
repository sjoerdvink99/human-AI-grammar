// [tool_4 translate]: r11 plan + r12 currentStep + r13 guidance -> r15 card (visual).
// Deterministic rendering of the current step as an instruction card image.
import type { Plan, StepSelection } from '../../shared/types.ts';

export function renderStepCard(plan: Plan, selection: StepSelection, guidance: string): string {
  const W = 960;
  const H = 600;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const step = plan.steps[selection.index];

  g.fillStyle = '#10151c';
  g.fillRect(0, 0, W, H);

  // Progress rail
  const n = plan.steps.length;
  const railY = 48;
  const gap = (W - 120) / Math.max(n - 1, 1);
  for (let i = 0; i < n; i++) {
    const s = plan.steps[i];
    const x = 60 + i * gap;
    if (i < n - 1) {
      g.strokeStyle = '#2c3744';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(x, railY);
      g.lineTo(x + gap, railY);
      g.stroke();
    }
    g.beginPath();
    g.arc(x, railY, i === selection.index ? 16 : 11, 0, Math.PI * 2);
    g.fillStyle =
      i === selection.index ? '#f5b83d' : s.status === 'done' ? '#3fb27f' : s.status === 'retry' ? '#e0605a' : '#3a4654';
    g.fill();
    g.fillStyle = i === selection.index ? '#10151c' : '#e8edf2';
    g.font = 'bold 14px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(i + 1), x, railY + 1);
  }

  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#8a98a8';
  g.font = '600 18px system-ui, sans-serif';
  g.fillText(`STEP ${selection.index + 1} OF ${n}${step.status === 'retry' ? ' · TRY AGAIN' : ''}`, 60, 112);

  g.fillStyle = '#ffffff';
  g.font = 'bold 38px system-ui, sans-serif';
  let y = wrap(g, step.instruction, 60, 162, W - 120, 46, 4);

  if (step.targetLabel) {
    y += 18;
    g.font = '600 22px system-ui, sans-serif';
    const label = `◎ ${step.targetLabel}`;
    const tw = g.measureText(label).width;
    g.fillStyle = '#f5b83d';
    roundRect(g, 60, y - 26, tw + 28, 38, 19);
    g.fill();
    g.fillStyle = '#10151c';
    g.fillText(label, 74, y);
    y += 30;
  }

  g.fillStyle = '#b9c4d0';
  g.font = 'italic 22px system-ui, sans-serif';
  y = wrap(g, `“${guidance}”`, 60, y + 32, W - 120, 30, 3);

  g.fillStyle = '#3fb27f';
  g.font = '20px system-ui, sans-serif';
  wrap(g, `✓ Done when: ${step.expectedOutcome}`, 60, Math.max(y + 30, H - 70), W - 120, 26, 2);

  return c.toDataURL('image/png');
}

function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number, maxLines: number) {
  const words = text.split(/\s+/);
  let line = '';
  let lines = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (g.measureText(test).width > maxW && line) {
      lines++;
      if (lines === maxLines) {
        g.fillText(line + ' …', x, y);
        return y + lh;
      }
      g.fillText(line, x, y);
      y += lh;
      line = words[i];
    } else line = test;
  }
  if (line) g.fillText(line, x, y);
  return y + lh;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
