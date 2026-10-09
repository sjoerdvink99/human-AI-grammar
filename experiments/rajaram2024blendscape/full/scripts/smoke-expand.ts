import { expand } from '../server/prompts.ts';
console.log(JSON.stringify(await expand({ activity: 'weekly design critique', theme: 'cozy cabin' })));
