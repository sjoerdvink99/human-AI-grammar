// Writes a small demo project (and compiles it) into data/ so every process can be tried at once.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { composePackage } from '../lib/compose.js';
import { libraryAssets } from '../lib/assets.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');

export function demoProject() {
  const village = {
    id: 'sc-village', name: 'Village square', backgroundId: 'bg-village',
    placements: [
      { id: 'p-merchant', assetId: 'sp-merchant', x: 20, y: 48, w: 14, h: 28 },
      { id: 'p-key', assetId: 'sp-key', x: 62, y: 72, w: 8, h: 12 },
      { id: 'p-cat', assetId: 'sp-cat', x: 78, y: 62, w: 10, h: 18 },
    ],
    characters: [{ placementId: 'p-merchant', name: 'Mara the merchant', persona: 'A shrewd but kind trader who knows the old cave holds the lost lantern of the village. She wants it back.', voice: 'brisk, fond of bargains' }],
    objects: [{ placementId: 'p-key', name: 'Rusty key', description: 'An old iron key half-buried in the dust.', interactions: [{ verb: 'take', outcome: 'take', target: '', requires: '', text: 'the key comes loose' }, { verb: 'look', outcome: 'success', target: '', requires: '', text: 'engraved with a crystal' }] }],
  };
  const cave = {
    id: 'sc-cave', name: 'Crystal cave', backgroundId: 'bg-cave',
    placements: [
      { id: 'p-ghost', assetId: 'sp-ghost', x: 64, y: 30, w: 14, h: 30 },
      { id: 'p-chest', assetId: 'sp-chest', x: 30, y: 60, w: 16, h: 24 },
    ],
    characters: [{ placementId: 'p-ghost', name: 'The Warden', persona: 'Ghost of the cave keeper; speaks in riddles; will let the worthy take the lantern.', voice: 'slow, echoing' }],
    objects: [{ placementId: 'p-chest', name: 'Old chest', description: 'A locked chest glittering with crystal dust.', interactions: [{ verb: 'open', outcome: 'goto', target: 'sc-beach', requires: 'Rusty key', text: 'the lantern inside lights a hidden passage to the sea' }, { verb: 'look', outcome: 'reveal', target: '', requires: '', text: 'a keyhole shaped like a crystal' }] }],
  };
  const beach = { id: 'sc-beach', name: 'Moonlit beach', backgroundId: 'bg-beach', placements: [{ id: 'p-lantern', assetId: 'sp-lantern', x: 45, y: 55, w: 10, h: 20 }], characters: [], objects: [] };
  return {
    title: 'The Lost Lantern',
    r3: ['bg-village', 'bg-cave', 'bg-beach'],
    r4: ['sp-merchant', 'sp-key', 'sp-cat', 'sp-ghost', 'sp-chest', 'sp-lantern'],
    r5: { id: village.id, name: village.name, backgroundId: village.backgroundId, placements: village.placements },
    r6: village.characters,
    r7: village.objects,
    r8: [village, cave, beach],
    r9: { nodes: [{ sceneId: 'sc-village', x: 120, y: 180 }, { sceneId: 'sc-cave', x: 350, y: 120 }, { sceneId: 'sc-beach', x: 580, y: 200 }], edges: [{ id: 'e-1', from: 'sc-village', to: 'sc-cave', label: 'Follow the path to the cave' }, { id: 'e-2', from: 'sc-cave', to: 'sc-village', label: 'Return to the village' }] },
    r10: [
      { sceneId: 'sc-village', title: 'Village square', setting: 'A sleepy village at dusk; the festival lantern has gone missing.', goal: 'Find out where the lantern went.', mood: 'warm, curious', isStart: true, isEnding: false },
      { sceneId: 'sc-cave', title: 'Crystal cave', setting: 'A glittering cave guarded by a ghost.', goal: 'Get into the old chest.', mood: 'eerie', isStart: false, isEnding: false },
      { sceneId: 'sc-beach', title: 'Moonlit beach', setting: 'The passage opens onto a beach; the lantern glows over the sea.', goal: '', mood: 'triumphant', isStart: false, isEnding: true },
    ],
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const project = demoProject();
  const lib = libraryAssets();
  const idx = Object.fromEntries([...lib.r1, ...lib.r2].map((a) => [a.id, a.src]));
  await fs.mkdir(DATA, { recursive: true });
  await fs.writeFile(path.join(DATA, 'project.json'), JSON.stringify(project, null, 2));
  await fs.writeFile(path.join(DATA, 'package.json'), JSON.stringify(composePackage(project, idx), null, 2));
  console.log(`Seeded demo project "${project.title}" into ${DATA}`);
}
