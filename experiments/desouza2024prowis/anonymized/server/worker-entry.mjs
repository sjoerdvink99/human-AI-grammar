// Bootstraps the TypeScript worker (tool_3) inside a worker thread.
import { register } from 'tsx/esm/api';
register();
await import('./worker.ts');
