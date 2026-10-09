// Syntax-check every source file (the project has no build step).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const files = ['server', 'public', 'test'].flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`));
for (const f of files) execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
console.log(`checked ${files.length} files`);
