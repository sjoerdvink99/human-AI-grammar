// Process 1: (scene_1 + camera_1) -> [human specify] -> manual_controls_1 -> [tool_1 modify] -> camera_2 -> [tool_1 translate] -> view_1
import type { AppContext, Mode } from '../context';
import type { CameraPanel } from '../ui';
import { ManualControlPanel } from './common';

export function manualMode(ctx: AppContext, panel: CameraPanel): Mode {
  const controls = new ManualControlPanel(ctx, 'P1 manual');
  return {
    key: 'manual',
    label: 'Manual',
    processes: 'P1',
    hint: 'Drag to orbit the scene view. Steer the red camera with the sliders or the keyboard.',
    orbitLeft: true,
    mount(side) {
      panel.label.textContent = 'view_1';
      side.append(panel.el, controls.el);
      controls.mount();
    },
    unmount() {
      controls.unmount();
    },
    update() {},
    render() {
      panel.render();
    },
  };
}
