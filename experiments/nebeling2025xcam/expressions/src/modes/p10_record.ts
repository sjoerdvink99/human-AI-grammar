// Process 10 (continues from process 1): view_1 -> [tool_1 execute] -> recording_1 -> [tool_1 execute] -> playback_1
import type { AppContext, Mode } from '../context';
import type { CameraPanel } from '../ui';
import { el, section, button } from '../ui';
import { ManualControlPanel } from './common';

/** recording: artifact visual */
interface Recording {
  id: number;
  url: string;
  blob: Blob;
  seconds: number;
  created: Date;
}

export function recordMode(ctx: AppContext, panel: CameraPanel): Mode {
  const controls = new ManualControlPanel(ctx, 'P1 manual (recording)');
  const takes: Recording[] = [];
  let recorder: MediaRecorder | null = null;
  let chunks: Blob[] = [];
  let startedAt = 0;
  const status = el('div', { class: 'small mono' }, 'Not recording.');
  const list = el('ul', { class: 'takes' });
  const video = el('video', { controls: '', class: 'view16x9 playback' });
  const recBtn = button('● Record', () => toggle(), 'primary');

  function toggle() {
    if (recorder) {
      recorder.stop();
      return;
    }
    const stream = panel.canvas.captureStream(30);
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    chunks = [];
    startedAt = performance.now();
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: recorder?.mimeType || 'video/webm' });
      const rec: Recording = { id: takes.length + 1, url: URL.createObjectURL(blob), blob, seconds: (performance.now() - startedAt) / 1000, created: new Date() };
      takes.push(rec);
      recorder = null;
      recBtn.textContent = '● Record';
      recBtn.classList.remove('active');
      status.textContent = `Saved take ${rec.id}.`;
      renderTakes();
      play(rec);
    };
    recorder.start(250);
    recBtn.textContent = '■ Stop';
    recBtn.classList.add('active');
  }
  // [tool_1 execute]: recording -> playback
  function play(r: Recording) {
    video.src = r.url;
    video.play().catch(() => {});
    list.querySelectorAll('li').forEach((li) => li.classList.toggle('current', li.dataset.id === String(r.id)));
  }
  function renderTakes() {
    list.replaceChildren(
      ...takes.map((t) => {
        const a = el('a', { href: t.url, download: `take-${t.id}.webm` }, 'download');
        const li = el('li', {}, button(`▶ Take ${t.id}`, () => play(t)), ` ${t.seconds.toFixed(1)} s · ${t.created.toLocaleTimeString()} · `, a);
        li.dataset.id = String(t.id);
        return li;
      }),
    );
  }

  return {
    key: 'record',
    label: 'Record & play',
    processes: 'P10 (from P1)',
    hint: 'Record the manually operated camera view (view_1), then play takes back.',
    orbitLeft: true,
    mount(side) {
      panel.label.textContent = 'view_1';
      side.append(panel.el, section('Recorder', el('div', { class: 'row' }, recBtn), status, list, el('div', { class: 'viewwrap' }, video, el('span', { class: 'viewlabel' }, 'playback_1'))), controls.el);
      controls.mount();
    },
    unmount() {
      controls.unmount();
      if (recorder) recorder.stop();
    },
    update() {
      if (recorder) status.textContent = `Recording… ${((performance.now() - startedAt) / 1000).toFixed(1)} s`;
    },
    render() {
      panel.render();
    },
  };
}
