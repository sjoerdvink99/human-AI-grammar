// Entry point: wires the engine (tool_3), manipulation (human modify), processes, and both UIs.
import './style.css';
import { Engine } from './scene.ts';
import { Manipulator } from './manipulation.ts';
import { Processes } from './processes.ts';
import { Store } from './state.ts';
import { mountUI } from './ui.ts';
import { VRPanel } from './vrPanel.ts';

const engine = new Engine(document.getElementById('viewport')!);
const manipulator = new Manipulator(engine);
const store = new Store();
const processes = new Processes(store, engine, manipulator);
const vrPanel = new VRPanel(engine, processes);
manipulator.surfaces.push(vrPanel);

const render = mountUI(document.getElementById('panel')!, engine, manipulator, processes);
store.subscribe((s) => { render(s); vrPanel.update(s); });
store.update(() => {});

// Debug handle for walkthroughs in the browser console.
(window as unknown as Record<string, unknown>).systemX = { engine, store, processes, manipulator };
