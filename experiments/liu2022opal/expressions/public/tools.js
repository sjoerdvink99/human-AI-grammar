// tool_1 steps shared by browser and server (pure functions, no DOM).

/** tool_1 compose (P4–7, 11–14): subjects × styles → prompts */
export function composePrompts(subjects, styles) {
  const prompts = [];
  for (const subject of subjects) {
    for (const style of styles) {
      prompts.push({ subject, style, prompt: `${subject}, in the style of ${style}` });
    }
  }
  return prompts;
}

/** tool_1 compose (P17): selected keywords + tones + keyword icons + tone icons → subject_palette */
export function composeSubjectPalette(selectedKeywords, selectedTones, selectedKeywordIcons, selectedToneIcons) {
  const seen = new Set();
  const palette = [];
  for (const item of [...selectedKeywords, ...selectedTones, ...selectedKeywordIcons, ...selectedToneIcons]) {
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    palette.push(item);
  }
  return palette;
}

/**
 * tool_1 compose (P18): every image collection (+ its prompts) → gallery records.
 * `collections` maps a process name to an array of image records.
 */
export function composeGallery(collections) {
  const gallery = [];
  for (const [source, images] of Object.entries(collections)) {
    for (const img of images || []) {
      gallery.push({
        id: img.id,
        source,
        subject: img.subject,
        style: img.style,
        prompt: img.prompt,
        svg: img.svg,
        status: img.status,
        error: img.error,
        createdAt: img.createdAt,
      });
    }
  }
  return gallery.sort((a, b) => b.createdAt - a.createdAt);
}

/** tool_1 modify (P19): gallery_1 + discarded_images → gallery_2 */
export function discardImages(gallery, discardedIds) {
  const drop = new Set(discardedIds);
  return gallery.filter((rec) => !drop.has(rec.id));
}
