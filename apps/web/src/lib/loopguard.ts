// The preview of an .html file runs the file's own scripts, and a loop that never ends would freeze the browser tab.
// So every `while (...)` and `for (;;)` in it gets a call to `__mdhTick()`, which throws when the scripts have run for too
// long (see html-frame.ts on the server). Only the preview gets the changed text; the file is never touched.
const TICK = '__mdhTick()';
const BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'instanceof', 'await', 'yield']);
const SPACE = /(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)+/y;
const STRING = /'[^'\\\n]*(?:\\[\s\S][^'\\\n]*)*'|"[^"\\\n]*(?:\\[\s\S][^"\\\n]*)*"/y;
const REGEX = /\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/y;
const WORD = /[\p{ID_Start}$_#\d][\p{ID_Continue}$\u200c\u200d]*/uy;
const TEMPLATE = /[^`\\$]*(?:(?:\\[\s\S]|\$(?!\{))[^`\\$]*)*(`|\$\{)?/y;      // up to the closing backtick or the next ${

type Open = { char: string; word: string; semicolons: number };

/** Adds the time check to the loops of a script. Reads just enough JavaScript to skip strings, comments, templates and regular expressions. */
export function guardLoops(js: string): string {
  let out = '', i = 0;
  let prev = '';                                  // the last thing that was not a space: a word, a sign, or 'value'
  let beforePrev = '';
  const open: Open[] = [];
  const take = (re: RegExp) => { re.lastIndex = i; const m = re.exec(js); if (m) { out += m[0]; i = re.lastIndex; } return m; };
  const saw = (token: string) => { beforePrev = prev; prev = token; };
  const template = () => { const m = take(TEMPLATE); if (m?.[1] === '${') { open.push({ char: '${', word: '', semicolons: 0 }); saw('{'); } else saw('value'); };

  while (i < js.length) {
    if (take(SPACE)) continue;
    if (take(STRING)) { saw('value'); continue; }
    const c = js[i]!;
    if (c === '/' && (!/^(?:value|\)|\]|[\p{ID_Start}$_#\d].*)$/u.test(prev) || BEFORE_REGEX.has(prev)) && take(REGEX)) { saw('value'); continue; }
    const word = take(WORD);
    if (word) { saw(prev === '.' ? 'value' : word[0]); continue; }      // a.while is a name, not a loop

    out += c; i++;
    if (c === '`') { template(); continue; }
    if (c === '(' || c === '[' || c === '{') {
      open.push({ char: c, word: c === '(' ? prev : '', semicolons: 0 });
      if (c === '(' && prev === 'while') out += `${TICK},`;
    } else if (c === ')' || c === ']' || c === '}') {
      const o = open.pop();
      if (o?.char === '${') { template(); continue; }
      if (c === ')' && o && ['if', 'while', 'for', 'with'].includes(o.word)) { saw(';'); continue; }      // if (x) /re/.test(y)
    } else if (c === ';') {
      const o = open.at(-1);
      if (o?.word === 'for' && o.char === '(' && ++o.semicolons === 1) {
        take(SPACE);
        out += js[i] === ';' ? `${TICK},true` : `${TICK},`;
      }
    } else if ((c === '+' || c === '-') && prev === c && js[i - 2] === c && beforePrev !== c) {
      saw(/^[\p{ID_Start}$_\d)\]]/u.test(beforePrev) ? 'value' : c);      // i++ / 2 is a division
      continue;
    }
    saw(c);
  }
  return out;
}

const isScript = (type: string) => /^(?:module|(?:text|application)\/(?:javascript|ecmascript))?$/i.test(type.trim());

/** The page with the time check in all of its scripts and in its onclick="..." style attributes. */
export function guardHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const s of doc.querySelectorAll('script')) if (isScript(s.getAttribute('type') ?? '')) s.textContent = guardLoops(s.textContent ?? '');
  for (const el of doc.querySelectorAll('*')) {
    for (const a of el.attributes) if (/^on/i.test(a.name)) a.value = guardLoops(a.value);
  }
  return (doc.doctype ? '<!doctype html>' : '') + doc.documentElement.outerHTML;
}
