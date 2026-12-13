/* CognoScript · tokenizer: text → tokens, with INDENT / DEDENT like Python */
(function (root) {
  const CS = root.CognoScript = root.CognoScript || {};
  const { CSError } = CS;

  const KEYWORDS = new Set(['var', 'if', 'elif', 'else', 'and', 'or', 'not', 'loop', 'repeat', 'when', 'do', 'pass',
    'true', 'false', 'True', 'False', 'null', 'None']);
  const OPS = ['===', '==', '!=', '<=', '>=', '+=', '-=', '=', '<', '>', '+', '-', '*', '/', '%', '(', ')', ',', ':'];

  /* tokens: {t:'NAME'|'KW'|'NUM'|'STR'|'OP'|'NEWLINE'|'INDENT'|'DEDENT'|'EOF', v, line, col, end} */
  /* Forgiving on purpose: names and words ignore UPPER/lower case (If, IF, Forward, MY_SPEED all work),
     curly quotes pasted from a PDF become normal quotes, and && || ! mean and / or / not. */
  function tokenize(src) {
    const out = [], stack = [0], lines = String(src ?? '').replace(/\r\n?/g, '\n').replace(/[\u201C\u201D\u201E\u2033]/g, '"').replace(/[\u2018\u2019\u2032]/g, "'").replace(/\u00A0/g, ' ').split('\n');
    let lastLine = 1;
    lines.forEach((text, li) => {
      const line = li + 1;
      let i = 0, ind = 0;
      while (i < text.length && (text[i] === ' ' || text[i] === '\t')) { ind += text[i] === '\t' ? 4 : 1; i++; }
      if (i >= text.length || text[i] === '#') return;                    // blank line or only a comment
      lastLine = line;
      const top = stack[stack.length - 1];
      if (ind > top) { stack.push(ind); out.push({ t: 'INDENT', v: '', line, col: 1, end: i + 1 }); }
      else if (ind < top) {
        while (stack[stack.length - 1] > ind) { stack.pop(); out.push({ t: 'DEDENT', v: '', line, col: 1, end: i + 1 }); }
        if (stack[stack.length - 1] !== ind) throw new CSError('this line is indented differently from the lines above it. Line it up with its block (use 4 spaces per level).', line, 1, i + 1);
      }
      while (i < text.length) {
        const c = text[i], col = i + 1;
        if (c === ' ' || c === '\t') { i++; continue; }
        if (c === '#') break;
        if (c === '"' || c === "'") {
          let j = i + 1, s = '';
          while (j < text.length && text[j] !== c) { if (text[j] === '\\' && j + 1 < text.length) { j++; s += text[j] === 'n' ? '\n' : text[j]; } else s += text[j]; j++; }
          if (j >= text.length) throw new CSError(`this text is missing its closing ${c}`, line, col, text.length + 1);
          out.push({ t: 'STR', v: s, line, col, end: j + 2 }); i = j + 1; continue;
        }
        if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(text[i + 1] || ''))) {
          const m = /^(\d+\.?\d*|\.\d+)/.exec(text.slice(i));
          if (/[A-Za-z_]/.test(text[i + m[0].length] || '')) throw new CSError('a name cannot start with a number', line, col, col + m[0].length + 1);
          out.push({ t: 'NUM', v: parseFloat(m[0]), line, col, end: col + m[0].length }); i += m[0].length; continue;
        }
        if (/[A-Za-z_]/.test(c)) {
          const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i))[0], w = m.toLowerCase();
          out.push({ t: KEYWORDS.has(w) ? 'KW' : 'NAME', v: w, line, col, end: col + m.length }); i += m.length; continue;
        }
        const word = text.startsWith('&&', i) || text.startsWith('||', i) ? 2 : (c === '&' || c === '|' || (c === '!' && text[i + 1] !== '=')) ? 1 : 0;
        if (word) { out.push({ t: 'KW', v: c === '&' ? 'and' : c === '|' ? 'or' : 'not', line, col, end: col + word }); i += word; continue; }
        const op = OPS.find(o => text.startsWith(o, i));
        if (op) { out.push({ t: 'OP', v: op === '===' ? '==' : op, line, col, end: col + op.length }); i += op.length; continue; }
        throw new CSError(`"${c}" is not allowed here`, line, col, col + 1);
      }
      out.push({ t: 'NEWLINE', v: '', line, col: text.length + 1, end: text.length + 2 });
    });
    while (stack.length > 1) { stack.pop(); out.push({ t: 'DEDENT', v: '', line: lastLine, col: 1, end: 2 }); }
    out.push({ t: 'EOF', v: '', line: lastLine, col: 1, end: 2 });
    return out;
  }

  Object.assign(CS, { tokenize, KEYWORDS });
  if (typeof module !== 'undefined' && module.exports) module.exports = CS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
