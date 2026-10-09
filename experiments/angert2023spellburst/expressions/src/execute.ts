// `[tool_2 execute]`: run a p5.js sketch in a sandboxed iframe and capture its canvas as the rendering.
import type { Rendering } from './types';

const CAPTURE_MS = 1200;
const TIMEOUT_MS = CAPTURE_MS + 5000;
const THUMB_MAX = 400;

export function buildSrcdoc(code: string, runId: string, capture: boolean): string {
  const head = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#fff;overflow:hidden;display:flex;align-items:center;justify-content:center;min-height:100vh}canvas{display:block;max-width:100vw;max-height:100vh;object-fit:contain}</style>
<script>
window.__report=function(m){m.__sx=${JSON.stringify(runId)};parent.postMessage(m,'*');};
window.addEventListener('error',function(e){__report({type:'error',message:(e.message||'Error')+(e.lineno&&window.__off?' (line '+(e.lineno-window.__off)+')':'')});});
window.addEventListener('unhandledrejection',function(e){__report({type:'error',message:String(e.reason&&e.reason.message||e.reason)});});
</script>
<script src="${location.origin}/vendor/p5.min.js"></script>
</head><body>
<script>window.__off=0;</script>
<script>
`;
  const offset = head.split('\n').length - 1;
  const fixedHead = head.replace('window.__off=0;', `window.__off=${offset};`);
  const captureScript = capture
    ? `<script>
setTimeout(function(){
  // If the browser throttled animation frames, draw a few frames by hand before capturing.
  try{ if(typeof window.draw==='function' && typeof window.redraw==='function' && (window.frameCount||0)<5){ for(var k=0;k<10;k++) window.redraw(); } }catch(err){}
  setTimeout(capture,50);
},${CAPTURE_MS});
function capture(){
  var c=document.querySelector('canvas');
  if(!c){__report({type:'done',image:null});return;}
  try{
    var s=Math.min(1,${THUMB_MAX}/Math.max(c.width,c.height));
    var o=document.createElement('canvas');o.width=Math.round(c.width*s);o.height=Math.round(c.height*s);
    var g=o.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,o.width,o.height);g.drawImage(c,0,0,o.width,o.height);
    __report({type:'done',image:o.toDataURL('image/jpeg',0.85)});
  }catch(err){__report({type:'done',image:null,error:String(err)});}
}
</script>`
    : '';
  return `${fixedHead}${code}\n</script>${captureScript}</body></html>`;
}

/** Execute code headlessly; resolves with the captured rendering and the first runtime error, if any. */
export function executeSketch(code: string): Promise<Rendering> {
  return new Promise((resolve) => {
    const runId = Math.random().toString(36).slice(2);
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    // Kept inside the viewport (but invisible) so the browser does not throttle its animation frames.
    iframe.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:600px;border:0;opacity:0;pointer-events:none;z-index:-1';
    let error: string | null = null;
    const finish = (r: Rendering) => {
      window.removeEventListener('message', onMsg);
      clearTimeout(timer);
      iframe.remove();
      resolve(r);
    };
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (!d || d.__sx !== runId) return;
      if (d.type === 'error' && !error) error = d.message;
      if (d.type === 'done') finish({ image: d.image, error: error || d.error || (d.image ? null : 'The sketch did not create a canvas.') });
    };
    const timer = setTimeout(() => finish({ image: null, error: error || 'The sketch timed out while running.' }), TIMEOUT_MS);
    window.addEventListener('message', onMsg);
    iframe.srcdoc = buildSrcdoc(code, runId, true);
    document.body.appendChild(iframe);
  });
}
