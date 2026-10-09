// d3 ships its ESM entry as a bare re-export of its sub-packages, which a browser cannot
// resolve without a bundler or an import map. The UMD bundle is loaded by a classic script
// tag in index.html; this module hands it to the rest of the code as a normal import.
const d3 = globalThis.d3;
if (!d3) throw new Error('the d3 bundle did not load');
export default d3;
