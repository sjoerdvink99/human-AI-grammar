// [tool execute] : evaluation code + responses -> numeric scores
import vm from 'node:vm';
import { spawn } from 'node:child_process';

function checkValue(v) {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  throw new Error(`evaluate() must return a number or boolean, got ${JSON.stringify(v)}`);
}

/** items: [{text, prompt, vars, meta, llm}] */
export function runJs(code, items) {
  const context = vm.createContext({ Math, JSON, String, Number, Array, Object, RegExp });
  vm.runInContext(code, context, { timeout: 2000 });
  if (typeof context.evaluate !== 'function') throw new Error('Define a function evaluate(response)');
  return items.map((item) => {
    try {
      context.__item = item;
      return { value: checkValue(vm.runInContext('evaluate(__item)', context, { timeout: 1000 })) };
    } catch (e) {
      return { value: null, error: String(e.message || e) };
    }
  });
}

const PY_RUNNER = `
import json, sys
class Response:
    def __init__(self, d):
        self.text = d['text']; self.prompt = d['prompt']; self.var = d['vars']; self.vars = d['vars']
        self.meta = d['meta']; self.llm = d['llm']
    def __str__(self): return self.text
payload = json.load(sys.stdin)
ns = {}
exec(payload['code'], ns)
if 'evaluate' not in ns:
    print(json.dumps({'fatal': 'Define a function evaluate(response)'})); sys.exit(0)
out = []
for d in payload['items']:
    try:
        v = ns['evaluate'](Response(d))
        if isinstance(v, bool): v = 1 if v else 0
        if not isinstance(v, (int, float)): raise ValueError('evaluate() must return a number or bool, got %r' % (v,))
        out.append({'value': v})
    except Exception as e:
        out.append({'value': None, 'error': repr(e)})
print(json.dumps({'results': out}))
`;

export function runPython(code, items) {
  return new Promise((resolve, reject) => {
    const child = spawn('python3', ['-I', '-c', PY_RUNNER]);
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Python evaluation timed out')); }, 20000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const json = JSON.parse(out.trim().split('\n').pop());
        if (json.fatal) return reject(new Error(json.fatal));
        resolve(json.results);
      } catch {
        reject(new Error(err.slice(-800) || 'Python evaluation failed'));
      }
    });
    child.stdin.end(JSON.stringify({ code, items }));
  });
}
