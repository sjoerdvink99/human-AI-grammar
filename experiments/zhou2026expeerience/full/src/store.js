// Worked examples saved by students become peer_examples for later students.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = process.env.EXAMPLES_FILE || path.join(root, 'data', 'examples.json');
const SEED = path.join(root, 'data', 'seed-examples.json');

async function readAll() {
  try {
    return JSON.parse(await fs.readFile(FILE, 'utf8'));
  } catch {
    const seed = JSON.parse(await fs.readFile(SEED, 'utf8'));
    await writeAll(seed);
    return seed;
  }
}

async function writeAll(list) {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(list, null, 2));
}

export async function saveWorkedExample(example) {
  const all = await readAll();
  all.push(example);
  await writeAll(all);
  return example;
}

// (peer_examples_1)* grouped by topic for the topic cards.
export async function listPeerExamplesByTopic() {
  const all = await readAll();
  const groups = new Map();
  for (const ex of all) {
    for (const raw of String(ex.topics).split(/[,;\n]+/)) {
      const topic = raw.trim().toUpperCase();
      if (!topic) continue;
      if (!groups.has(topic)) groups.set(topic, []);
      groups.get(topic).push(ex);
    }
  }
  return [...groups.entries()]
    .map(([topic, examples]) => ({ topic, examples }))
    .sort((a, b) => b.examples.length - a.examples.length || a.topic.localeCompare(b.topic));
}

export async function getPeerExample(id) {
  return (await readAll()).find((e) => e.id === id) || null;
}
