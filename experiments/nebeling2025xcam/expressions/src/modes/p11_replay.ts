// Process 11: scene_1 -> [tool_1 extract] -> object_traces_1 (spatial) -> [tool_1 translate] -> replay_view_1 (visual)
import type { AppContext, Mode } from '../context';
import { el, section, button, select, slider, hex } from '../ui';
import { extractTraces, positionAt, ObjectTrace } from '../traces';
import { SharedRenderer } from '../render';

export function replayMode(ctx: AppContext): Mode {
  const canvas = el('canvas', { class: 'replay' });
  let traces: ObjectTrace[] = [];
  let window_ = '60';
  let t0 = 0;
  let t1 = 0;
  let cursor = 0;
  let playing = false;
  let speed = 2;
  const scrub = el('input', { type: 'range', min: '0', max: '1', step: '0.001', value: '1', class: 'wide' });
  const timeLabel = el('span', { class: 'mono small' });
  const summary = el('ul', { class: 'small mono' });
  scrub.addEventListener('input', () => {
    cursor = t0 + Number(scrub.value) * (t1 - t0);
    playing = false;
  });

  // [tool_1 extract]
  function extract() {
    const now = ctx.sim.time;
    const from = window_ === 'all' ? -Infinity : now - Number(window_);
    traces = extractTraces(ctx.sim.traces, from, now);
    const ts = ctx.sim.traces.filter((s) => s.t >= from);
    t0 = ts.length ? ts[0].t : now;
    t1 = now;
    cursor = t1;
    scrub.value = '1';
    summary.replaceChildren(...traces.map((tr) => el('li', {}, `${ctx.sim.get(tr.objectId)?.name}: ${tr.length.toFixed(1)} m, ${tr.points.length} points`)));
  }

  // [tool_1 translate]: object_traces -> replay_view (top-down floor plan)
  function draw() {
    const { w, h } = SharedRenderer.fit(canvas, 2);
    const g = canvas.getContext('2d')!;
    const s = Math.min(w, h) / 21;
    const X = (x: number) => w / 2 + x * s;
    const Y = (z: number) => h / 2 + z * s;
    g.fillStyle = '#20252f';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#384050';
    g.lineWidth = 1;
    for (let i = -10; i <= 10; i++) {
      g.beginPath();
      g.moveTo(X(i), Y(-10));
      g.lineTo(X(i), Y(10));
      g.moveTo(X(-10), Y(i));
      g.lineTo(X(10), Y(i));
      g.stroke();
    }
    g.strokeStyle = '#8890a0';
    g.lineWidth = 2;
    g.strokeRect(X(-10), Y(-10), 20 * s, 20 * s);
    for (const tr of traces) {
      const o = ctx.sim.get(tr.objectId);
      if (!o || tr.points.length === 0) continue;
      const col = hex(o.color);
      const moving = tr.length > 0.05;
      if (moving) {
        g.strokeStyle = col;
        g.globalAlpha = 0.25;
        g.lineWidth = 2;
        g.beginPath();
        tr.points.forEach((p, i) => (i ? g.lineTo(X(p.x), Y(p.z)) : g.moveTo(X(p.x), Y(p.z))));
        g.stroke();
        g.globalAlpha = 1;
        g.lineWidth = 3;
        g.beginPath();
        let first = true;
        for (const p of tr.points) {
          if (p.t > cursor) break;
          if (first) g.moveTo(X(p.x), Y(p.z));
          else g.lineTo(X(p.x), Y(p.z));
          first = false;
        }
        g.stroke();
      }
      const p = positionAt(tr, cursor);
      g.fillStyle = col;
      g.beginPath();
      g.arc(X(p.x), Y(p.z), Math.max(4, o.radius * s * (o.id === 'table' ? 1 : 0.8)), 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff';
      g.font = `${Math.round(11 * (w / 600) + 4)}px system-ui`;
      g.fillText(o.name, X(p.x) + 8, Y(p.z) - 8);
    }
    timeLabel.textContent = `t = ${cursor.toFixed(1)} s  (${(cursor - t1).toFixed(1)} s from now)`;
  }

  return {
    key: 'replay',
    label: 'Trace replay',
    processes: 'P11',
    hint: 'Extract where every object went, then scrub through the top-down replay.',
    orbitLeft: true,
    showLiveCamera: false,
    mount(side) {
      extract();
      side.append(
        section(
          'Replay view (replay_view_1)',
          el('div', { class: 'viewwrap square' }, canvas),
          el('div', { class: 'row' }, button('▶ Play', () => {
            if (cursor >= t1) cursor = t0;
            playing = true;
          }, 'primary'), button('⏸ Pause', () => (playing = false)), scrub),
          timeLabel,
        ),
        section(
          'Object traces',
          el('div', { class: 'row' }, select('Window', [['30', 'last 30 s'], ['60', 'last 60 s'], ['120', 'last 2 min'], ['all', 'everything (max 5 min)']], window_, (v) => ((window_ = v), extract())).row, button('Extract again', extract)),
          slider('Replay speed', 0.5, 10, 0.5, speed, (v) => (speed = v), undefined, '×').row,
          summary,
        ),
      );
    },
    update(dt) {
      if (playing) {
        cursor += dt * speed;
        if (cursor >= t1) {
          cursor = t1;
          playing = false;
        }
        scrub.value = String(t1 > t0 ? (cursor - t0) / (t1 - t0) : 1);
      }
    },
    render() {
      draw();
    },
  };
}
