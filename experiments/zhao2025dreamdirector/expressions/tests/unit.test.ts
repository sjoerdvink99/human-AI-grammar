import { describe, expect, it } from 'vitest';
import { sanitizeSvg } from '../server/svg';
import { composePictureBook } from '../src/compose';

describe('sanitizeSvg', () => {
  it('strips scripts, handlers, text and external links', () => {
    const out = sanitizeSvg('junk <svg><script>alert(1)</script><rect onclick="x()" width="5"/><text>hi</text><image href="http://e/x.png"/><use href="#a"/></svg> tail')!;
    expect(out).not.toMatch(/script|onclick|<text|http:\/\/e/);
    expect(out).toMatch(/href="#a"/);
    expect(out).toMatch(/viewBox/);
    expect(out.startsWith('<svg')).toBe(true);
  });
  it('rejects non-svg', () => expect(sanitizeSvg('no image')).toBeNull());
});

describe('composePictureBook', () => {
  it('composes one page per segment, escaping text', () => {
    const html = composePictureBook('T', [{ segment: 'a <b>', image: '<svg></svg>' }, { segment: 'c' }]);
    expect(html.match(/class="page"/g)).toHaveLength(2);
    expect(html).toContain('a &lt;b&gt;');
    expect(html).toContain('illustration unavailable');
  });
});
