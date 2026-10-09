// Shared application state. Names follow the design's identifiers (without versions).
// Image = { svg: string, width: number, height: number }

export const state = {
  config: null,
  // process 1
  designImages: [], // design_images: current batch of alternatives
  t2iRounds: [], // earlier batches, kept for comparison
  design: null, // design: the selected alternative
  savedDesigns: [], // designs the designer saved for further development
  // process 2
  referenceImage: null, // reference_image: { dataUrl, width, height, name }
  i2iResults: [], // all renders from I2I with their settings
  // process 2 → 3 shared
  render: null, // render: { svg, width, height, versions: Image[], current: index }
};

const listeners = new Map();
export function on(evt, fn) {
  if (!listeners.has(evt)) listeners.set(evt, []);
  listeners.get(evt).push(fn);
}
export function emit(evt, payload) {
  for (const fn of listeners.get(evt) || []) fn(payload);
}

export function saveDesign(image, source) {
  state.savedDesigns.push({ ...image, source, savedAt: new Date() });
  emit('saved');
}

/** Start (or restart) process 3 from a render produced by process 2. */
export function setRender(image) {
  state.render = { versions: [image], current: 0 };
  emit('render');
}
export function currentRender() {
  const r = state.render;
  return r ? r.versions[r.current] : null;
}
/** A new version of render_1 from the redraw loop; later versions after the current one are dropped. */
export function pushRenderVersion(image) {
  const r = state.render;
  r.versions = r.versions.slice(0, r.current + 1);
  r.versions.push(image);
  r.current = r.versions.length - 1;
  emit('render');
}
export function selectRenderVersion(i) {
  state.render.current = i;
  emit('render');
}
