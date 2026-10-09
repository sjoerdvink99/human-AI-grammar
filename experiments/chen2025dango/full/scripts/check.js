// Static check: syntax-check every JS module and compile the Python runtime.
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const js = ['server', 'public', 'test', 'scripts'].flatMap(walk).filter((f) => f.endsWith('.js'));
for (const f of js) execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
// import every shared/server module to catch bad imports
for (const f of js.filter((f) => /^(server|public\/shared)\//.test(f) && !f.endsWith('index.js'))) await import('../' + f);
execFileSync('python3', ['-m', 'py_compile', 'runtime/wrangle.py', 'runtime/runner.py'], { stdio: 'inherit' });
console.log(`checked ${js.length} JS files and the Python runtime`);
