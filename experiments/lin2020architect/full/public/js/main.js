import { load } from './state.js';
import { startCamera } from './camera.js';
import { initBuild } from './build.js';
import { initPlay } from './play.js';
import { initSandbox } from './sandbox.js';

await load();

const views = {
  build: document.getElementById('view-build'),
  play: document.getElementById('view-play'),
  sandbox: document.getElementById('view-sandbox'),
};
const controllers = {};
let current = null;

function setMode(mode) {
  if (current === mode) return;
  if (current) controllers[current].hide();
  for (const [k, v] of Object.entries(views)) v.hidden = k !== mode;
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  document.body.dataset.mode = mode;
  current = mode;
  controllers[mode].show();
}

controllers.build = initBuild(views.build, { onStartVR: () => setMode('play') });
controllers.play = initPlay(views.play, { onExit: () => setMode('build') });
controllers.sandbox = initSandbox(views.sandbox, { onUse: () => setMode('build') });

document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

setMode('build');
startCamera();
