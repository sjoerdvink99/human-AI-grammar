import { generateSkybox } from '../server/models.ts';
const t = Date.now();
const svg = await generateSkybox('A calm mountain lake at dusk with pine trees on the shore and soft pink clouds.');
console.log('ms', Date.now() - t, 'len', svg.length);
