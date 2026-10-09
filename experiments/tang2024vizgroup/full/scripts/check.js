// Syntax check of every JS file (the project has no build step).
import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
let n = 0;
for (const dir of ['server', 'public', 'test', 'scripts']) {
  for (const f of readdirSync(dir)) {
    if (!/\.(m?c?js)$/.test(f)) continue;
    execFileSync(process.execPath, ['--check', join(dir, f)], { stdio: 'inherit' });
    n++;
  }
}
console.log(`syntax ok: ${n} files`);
