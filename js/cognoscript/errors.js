/* CognoScript · errors and friendly "did you mean" hints.
   Works in the browser (window.CognoScript) and in Node (require). */
(function (root) {
  const CS = root.CognoScript = root.CognoScript || {};

  /* a problem found while reading the code (before it runs) */
  class CSError extends Error {
    constructor(msg, line, col = 1, endCol = 0, sev = 'error') {
      super(`Line ${line}: ${msg}`);
      this.msg = msg; this.line = line; this.col = col; this.endCol = endCol || col + 1; this.sev = sev;
    }
  }
  /* a problem found while the code is running */
  class CSRuntimeError extends Error {
    constructor(msg, line) { super(line ? `Line ${line}: ${msg}` : msg); this.msg = msg; this.line = line || 0; }
  }

  function lev(a, b) {
    const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }
  /* the closest word in list, or '' when nothing is close */
  function didYouMean(word, list, norm = s => s.toLowerCase()) {
    const w = norm(word); let best = '', bd = Infinity;
    for (const c of list) { const d = lev(w, norm(c)); if (d < bd) { bd = d; best = c; } }
    return bd <= Math.max(w.length > 4 ? 2 : 1, Math.ceil(w.length / 3)) ? best : '';
  }
  /* labels: case, spaces, _ and - do not matter ("Red light" = "red_light") */
  const normLabel = s => String(s ?? '').toLowerCase().replace(/[_\-\s]+/g, ' ').trim();

  Object.assign(CS, { CSError, CSRuntimeError, didYouMean, lev, normLabel });
  if (typeof module !== 'undefined' && module.exports) module.exports = CS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
