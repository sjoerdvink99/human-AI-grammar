// Process 2, [tool_1 compose]: source_design + target_device + constraints -> working_design on a new artboard.
import type { Design, Device } from '../types';

export function composeWorkingDesign(source: Design, device: Device): Design {
  const d: Design = JSON.parse(JSON.stringify(source));
  d.width = device.width;
  d.height = device.height;
  // Keep text legible but proportional on smaller screens.
  if (device.width < 420) d.title.fontSize = Math.min(d.title.fontSize, 14);
  return d;
}
