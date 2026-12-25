// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { guardHtml, guardLoops } from '../src/lib/loopguard';

const T = '__mdhTick()';
/** Runs guarded code whose tick throws after `max` calls. */
const run = (js: string, max = 1000) => { let n = 0; return new Function('__mdhTick', guardLoops(js))(() => { if (++n > max) throw new Error('stopped'); }); };

describe('guardLoops', () => {
  it.each([
    ['while (a) b()', `while (${T},a) b()`],
    ['do x(); while (a)', `do x(); while (${T},a)`],
    ['for (let i = 0; i < 3; i++) x()', `for (let i = 0; ${T},i < 3; i++) x()`],
    ['for (;;) x()', `for (;${T},true;) x()`],
    ['for (; /* c */ ;) x()', `for (; /* c */ ${T},true;) x()`],
    ['while /* c */ (a) {}', `while /* c */ (${T},a) {}`],
    ['`${(() => { while (a) {} })()}`', `\`\${(() => { while (${T},a) {} })()}\``],
    ['for (const f = () => { a; b }; f; ) {}', `for (const f = () => { a; b }; ${T},f; ) {}`],
  ])('adds the check: %s', (js, want) => expect(guardLoops(js)).toBe(want));

  it.each([
    '"while (a)"', "'it\\'s while (a)'", '`while (a) ${b} while (c)`', '// while (a)\nb', '/* for (;;) */ b', 'x = /while (a)[/"]/g', 'return /"/.test(a) ? "while (a)" : 1',
    'for (const a of b) c()', 'for (const a in b) c()', 'for await (const a of b) c()', 'a.while(b)', 'a.for(b;c)', 'whileLoop(a)', 'if (a) /"/.test(b)', '`a ${`b ${c}`} while (d)`', '"unclosed while', '`unclosed',
  ])('leaves alone: %s', (js) => expect(guardLoops(js)).toBe(js));

  it.each([
    'let i = 6, g = 3; const x = i / g; while (i > 0) i--; return x / 1',
    'let i = 4; const x = i++ / 2; while (i < 9) i++; return x / 1',
    'const a = [8], f = () => 4; const x = a[0] / f() / 1; let n = 0; while (n < 3) n++; return x',
    'let s = ""; for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) s += `${i}${j}`; return s.replace(/0/g, "/")',
    'let n = 0; do { n++; if (n === 2) continue } while (n < 5); return n',
  ])('gives the same result as the original: %s', (js) => expect(run(js)).toEqual(new Function(js)()));

  it.each([
    'while (true) {}', 'for (;;) {}', 'for (let i = 0; i < 1; ) {}', 'do {} while (1)', 'while (true) { try { while (true) {} } catch {} }',
    'const x = 1 / 2; while (true) {}', 'const r = /[/]"/; while (true) {}', 'let i = 1; i++ / 2; for (;;) {} // "/',
  ])('stops: %s', (js) => expect(() => run(js)).toThrow('stopped'));

  it('copes with a very long string and stays fast', () => {
    const js = `const a = "${'A'.repeat(900_000)}"; const b = \`${'B'.repeat(900_000)}\`; while (a) {}`;
    const t = performance.now();
    expect(guardLoops(js).endsWith(`while (${T},a) {}`)).toBe(true);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});

describe('guardHtml', () => {
  it('covers scripts and event attributes, not data blocks or text', () => {
    const out = guardHtml('<!DOCTYPE html><html lang="tr"><body onload="while(a);"><script type="module">while(b);</script><script type="application/json">"while(c)"</script><p>while(d)</p>');
    expect(out).toContain('<!doctype html><html lang="tr">');
    expect(out).toContain(`onload="while(${T},a);"`);
    expect(out).toContain(`while(${T},b);`);
    expect(out).toContain('"while(c)"');
    expect(out).toContain('<p>while(d)</p>');
  });
});
