/* CognoScript · parser (tokens → syntax tree) and checker (friendly errors before running).
   Program shapes:
     script  : top-level lines run once, then   loop:  <block>  runs every tick
     setup   : var lines etc., run once (the "Variables & setup" card)
     rule    : either   when: <condition>  do: <block>   or plain if / elif / else code
     default : plain code (the pinned "Default" card) */
(function (root) {
  const CS = root.CognoScript = root.CognoScript || {};
  const { CSError, tokenize, BUILTINS, didYouMean, normLabel } = CS;

  const BANNED = {
    while: 'while loops are not allowed (the robot could get stuck). Your rules already run about 10 times a second; use repeat N: for a few repeats.',
    for: 'for loops are not allowed. Use repeat N: (up to 20 times).',
    def: 'you cannot make your own functions in CognoScript. Use the built-in ones.',
    function: 'you cannot make your own functions in CognoScript. Use the built-in ones.',
    import: 'import is not allowed in CognoScript.',
    return: 'return is not used in CognoScript.',
    class: 'class is not used in CognoScript.',
    lambda: 'lambda is not used in CognoScript.',
    let: 'use var to make a variable, e.g. var cones = 0',
    const: 'use var to make a variable, e.g. var cones = 0',
    else_if: 'write elif, not else_if',
  };

  function parse(src, mode = 'script') {
    const toks = tokenize(src);
    let p = 0;
    const peek = (o = 0) => toks[p + o], next = () => toks[p++];
    const is = (t, v) => peek().t === t && (v === undefined || peek().v === v);
    const fail = (msg, tk = peek()) => { throw new CSError(msg, tk.line, tk.col, tk.end); };
    const what = tk => tk.t === 'NEWLINE' ? 'the end of the line' : tk.t === 'EOF' ? 'the end of the code' : tk.t === 'INDENT' ? 'an indent' : tk.t === 'DEDENT' ? 'a smaller indent' : `"${tk.v}"`;
    /* the ':' at the end of if / elif / else / repeat / when / do / loop is optional: a line end is fine too */
    const expectColon = kw => { if (is('OP', ':')) { next(); return; } if (is('NEWLINE')) return; fail(`expected ':' after ${kw}`); };
    const expectEnd = () => {
      if (is('NEWLINE')) { next(); return; }
      if (is('OP', '=')) fail('use == to compare (= is for setting a variable)');
      fail(`unexpected ${what(peek())}. Put one thing on each line.`);
    };

    function block(kw) {
      if (!is('NEWLINE')) fail(`after ${kw}: start a new line and indent the code under it`);
      const nl = next();
      if (!is('INDENT')) throw new CSError(is('EOF')
        ? `${kw} needs something to do. Press Enter at the end of this line and write an action (the editor adds 4 spaces), e.g.  auto_zone(40)  or  stop()`
        : `the lines under ${kw} must start with 4 spaces (press Tab), so the robot knows they belong to it`, nl.line, nl.col, nl.end);
      next();
      const body = [];
      while (!is('DEDENT') && !is('EOF')) body.push(stmt());
      if (is('DEDENT')) next();
      return body;
    }

    function stmt() {
      const tk = peek();
      if (tk.t === 'INDENT') fail('this line is indented, but nothing above it opens a block (if, elif, else, repeat, loop, do)');
      if (tk.t === 'KW') {
        if (tk.v === 'var') {
          next(); const n = peek();
          if (n.t !== 'NAME') fail(n.t === 'KW' ? `"${n.v}" is a CognoScript word and cannot be a variable name` : 'expected a name after var, e.g. var cones = 0');
          next();
          if (!is('OP', '=')) fail(`give ${n.v} a starting value, e.g. var ${n.v} = 0`);
          next(); const e = expr(); expectEnd();
          return { type: 'Var', name: n.v, expr: e, line: tk.line, col: n.col, end: n.end };
        }
        if (tk.v === 'if') {
          next(); const branches = [];
          const test = expr(); expectColon('if'); branches.push({ test, body: block('if'), line: tk.line });
          let orelse = null, elseLine = 0;
          for (;;) {
            if (is('KW', 'elif')) { const e = next(); const t = expr(); expectColon('elif'); branches.push({ test: t, body: block('elif'), line: e.line }); continue; }
            if (!is('KW', 'else')) break;
            const e = next(); elseLine = e.line; if (is('KW', 'if')) { next(); const t = expr(); expectColon('else if'); branches.push({ test: t, body: block('else if'), line: e.line }); continue; }
            expectColon('else'); orelse = block('else'); break; }
          return { type: 'If', branches, orelse, elseLine, line: tk.line };
        }
        if (tk.v === 'elif') fail('elif must come right after an if block (at the same indent)');
        if (tk.v === 'else') fail('else must come right after an if or elif block (at the same indent)');
        if (tk.v === 'repeat') {
          next(); const count = expr(); expectColon('repeat');
          return { type: 'Repeat', count, body: block('repeat'), line: tk.line };
        }
        if (tk.v === 'pass') { next(); expectEnd(); return { type: 'Pass', line: tk.line }; }
        if (tk.v === 'loop') fail(mode === 'script' ? 'loop: must be at the left edge, not inside another block' : 'loop: is only for a whole-script program. In a rule card use when: / do: or plain if code.');
        if (tk.v === 'when' || tk.v === 'do') fail(`${tk.v}: must be at the left edge of a rule card`);
      }
      if (tk.t === 'NAME' && BANNED[tk.v] && !(peek(1).t === 'OP' && /^[-+]?=$/.test(peek(1).v))) fail(BANNED[tk.v]);
      if (tk.t === 'NAME' && peek(1).t === 'OP' && ['=', '+=', '-='].includes(peek(1).v)) {
        next(); const op = next().v, e = expr(); expectEnd();
        return { type: 'Assign', name: tk.v, op, expr: e, line: tk.line, col: tk.col, end: tk.end };
      }
      const e = expr();
      if (is('OP', '=') && e.type !== 'Name') fail('you can only set a variable, e.g. cones = 3');
      expectEnd();
      if (e.type === 'Name' && BUILTINS[e.name]) throw new CSError(`write ${e.name}() with brackets`, tk.line, tk.col, e.end || tk.end);
      if (e.type !== 'Call') throw new CSError('this line does not do anything. Did you mean to put it in an if, or call a function?', tk.line, tk.col, e.end || tk.end);
      return { type: 'Expr', expr: e, line: tk.line };
    }

    /* ---- expressions: or < and < not < compare < + - < * / % < unary - < call ---- */
    function expr() { return orE(); }
    function orE() { let l = andE(); while (is('KW', 'or')) { const o = next(); l = { type: 'Bin', op: 'or', l, r: andE(), line: o.line, col: o.col }; } return l; }
    function andE() { let l = notE(); while (is('KW', 'and')) { const o = next(); l = { type: 'Bin', op: 'and', l, r: notE(), line: o.line, col: o.col }; } return l; }
    function notE() { if (is('KW', 'not')) { const o = next(); return { type: 'Un', op: 'not', e: notE(), line: o.line, col: o.col }; } return cmp(); }
    const CMP = ['==', '!=', '<', '>', '<=', '>=', '='];
    function cmp() {
      const l = add();
      if (peek().t === 'OP' && CMP.includes(peek().v)) {
        const o = next(), r = add();
        if (o.v === '=') o.v = '==';                                            // if x = 3:  is read as  if x == 3:
        if (peek().t === 'OP' && CMP.includes(peek().v)) fail('compare one thing at a time, e.g. a < b and b < c');
        return { type: 'Bin', op: o.v, l, r, line: o.line, col: o.col, end: r.end };
      }
      return l;
    }
    function add() { let l = mul(); while (peek().t === 'OP' && (peek().v === '+' || peek().v === '-')) { const o = next(); const r = mul(); l = { type: 'Bin', op: o.v, l, r, line: o.line, col: o.col, end: r.end }; } return l; }
    function mul() { let l = unary(); while (peek().t === 'OP' && ['*', '/', '%'].includes(peek().v)) { const o = next(); const r = unary(); l = { type: 'Bin', op: o.v, l, r, line: o.line, col: o.col, end: r.end }; } return l; }
    function unary() { if (is('OP', '-')) { const o = next(); const e = unary(); return { type: 'Un', op: '-', e, line: o.line, col: o.col, end: e.end }; } if (is('OP', '+')) { next(); return unary(); } return primary(); }
    function primary() {
      const tk = peek();
      if (tk.t === 'NUM' || tk.t === 'STR') { next(); return { type: 'Lit', v: tk.v, line: tk.line, col: tk.col, end: tk.end }; }
      if (tk.t === 'KW' && ['true', 'True', 'false', 'False'].includes(tk.v)) { next(); return { type: 'Lit', v: tk.v.toLowerCase() === 'true', line: tk.line, col: tk.col, end: tk.end }; }
      if (tk.t === 'KW' && (tk.v === 'null' || tk.v === 'None')) { next(); return { type: 'Lit', v: null, line: tk.line, col: tk.col, end: tk.end }; }
      if (tk.t === 'NAME') {
        next();
        if (is('OP', '(')) {
          next(); const args = [];
          if (!is('OP', ')')) {
            for (;;) {
              if (is('NEWLINE') || is('EOF')) fail(`${tk.v}( is missing its closing )`);
              args.push(expr());
              if (is('OP', ',')) { next(); continue; }
              break;
            }
          }
          if (!is('OP', ')')) fail(is('NEWLINE') ? `${tk.v}( is missing its closing )` : `expected ')' or ',' in ${tk.v}(...), found ${what(peek())}`);
          const c = next();
          return { type: 'Call', name: tk.v, args, line: tk.line, col: tk.col, nameEnd: tk.end, end: c.end };
        }
        return { type: 'Name', name: tk.v, line: tk.line, col: tk.col, end: tk.end };
      }
      if (is('OP', '(')) {
        next(); const e = expr();
        if (!is('OP', ')')) fail('missing a closing )');
        next(); return e;
      }
      if (tk.t === 'KW' && ['and', 'or'].includes(tk.v)) fail(`${tk.v} needs something on its left, e.g. see("cone") ${tk.v} timer() > 5`);
      if (tk.t === 'NEWLINE' || tk.t === 'EOF') fail('this line ends too early: something is missing at the end');
      fail(`unexpected ${what(tk)}`);
    }

    /* ---- top level ---- */
    const prog = { type: 'Program', mode, body: [], loop: null, when: null, whenLine: 0, doBody: null };
    while (is('NEWLINE')) next();
    if (mode === 'rule' && is('KW', 'when')) {
      const w = next(); prog.whenLine = w.line;
      if (is('OP', ':') || is('NEWLINE')) {
        if (is('OP', ':')) next();
        if (!is('NEWLINE')) prog.when = expr();
        else { next(); if (!is('INDENT')) fail('put the condition on the next line, indented, e.g.\n    see("cone")'); next(); prog.when = expr(); expectEnd(); while (is('NEWLINE')) next(); if (!is('DEDENT')) fail('when: holds one condition. Join several with and / or.'); next(); }
        if (prog.when && !prog.doBody && is('NEWLINE')) next();
      } else { prog.when = expr(); expectColon('when'); if (is('NEWLINE')) next(); }
      if (!is('KW', 'do')) fail('a when: block needs a do: block after it (at the left edge)');
      const d = next(); expectColon('do');
      prog.doBody = block('do'); prog.doLine = d.line;
      if (!is('EOF')) fail('nothing can come after the do: block. Put more lines inside it (indented).');
      return prog;
    }
    while (!is('EOF')) {
      if (is('KW', 'loop')) {
        const l = peek();
        if (mode !== 'script') fail('loop: is only for a whole-script program. In a card, write when: / do: or plain if code.');
        if (prog.loop) fail('there can only be one loop:');
        next(); expectColon('loop'); prog.loop = block('loop'); prog.loopLine = l.line;
        if (!is('EOF')) fail('code after loop: must be inside it (indent it), or move it above loop: to run once');
        break;
      }
      if (is('KW', 'when') || is('KW', 'do')) fail(mode === 'rule' ? `${peek().v}: must be the first line of the card` : `${peek().v}: is only used in rule cards`);
      prog.body.push(stmt());
    }
    return prog;
  }

  /* ---------- checker: names, functions, objects, motors in the right place ---------- */
  function walk(nodes, f) {
    for (const n of nodes || []) {
      f(n);
      if (n.type === 'If') { n.branches.forEach(b => { walkE(b.test, f); walk(b.body, f); }); walk(n.orelse, f); }
      else if (n.type === 'Repeat') { walkE(n.count, f); walk(n.body, f); }
      else if (n.expr) walkE(n.expr, f);
    }
  }
  function walkE(e, f) { if (!e) return; f(e); if (e.type === 'Bin') { walkE(e.l, f); walkE(e.r, f); } else if (e.type === 'Un') walkE(e.e, f); else if (e.type === 'Call') e.args.forEach(a => walkE(a, f)); }

  /* opts: vars (Set of names declared in setup), labels (trained objects), sensors (names), keys */
  function check(prog, opts = {}) {
    const diags = [], vars = new Set(opts.vars || []), labels = opts.labels || [], mode = prog.mode;
    const labelSet = new Set(labels.map(normLabel)), fnNames = Object.keys(BUILTINS);
    const add = (n, msg, sev = 'error', col, end, fix) => diags.push({ line: n.line, col: col || n.col || 1, endCol: end || n.end || (n.col || 1) + 1, msg, sev, ...(fix ? { fix } : {}) });
    const inSetup = mode === 'setup' || mode === 'script', noVars = !!opts.noVars;
    const NOVAR = 'CognoScript has no variables: use a function instead, e.g. count("cone") == 3 to count, between("School zone", "School zone end") for a zone, last_seen("Hospital") < 10 for "recently".';
    const declared = new Set(vars);
    const visitE = (e, where) => walkE(e, n => {
      if (n.type === 'Name') {
        if (n.quoted) return;
        if (noVars) {
          if (BUILTINS[n.name]) add(n, `write ${n.name}() with brackets`);
          else { const dm = didYouMean(n.name, fnNames); add(n, dm ? `"${n.name}" is not a CognoScript word. Did you mean ${dm}()?` : `"${n.name}" is not a CognoScript word. Object names go in quotes, e.g. see("${n.name}"). ${NOVAR.split(':')[0]}.`); }
          return;
        }
        if (!declared.has(n.name)) {
          const dm = didYouMean(n.name, [...declared]);
          add(n, `"${n.name}" is not a variable yet.${dm ? ` Did you mean "${dm}"?` : inSetup ? ` Make it first: ${n.name} = 0` : ' Click "Create it" to add it to Variables & setup.'}`, 'error', 0, 0, !dm && !inSetup ? { create: n.name } : null);
        }
      } else if (n.type === 'Call') {
        const B = BUILTINS[n.name];
        if (!B) { const dm = didYouMean(n.name, fnNames); add(n, `there is no function called ${n.name}().${dm ? ` Did you mean ${dm}()?` : ''}`, 'error', n.col, n.nameEnd); return; }
        if (n.args.length < B.min || n.args.length > B.max) add(n, `${n.name}() takes ${B.min === B.max ? B.min : `${B.min} to ${B.max}`} value${B.max === 1 ? '' : 's'}: ${B.sig}`, 'error', n.col, n.end);
        if (B.motor && (mode === 'setup') && n.name !== 'speed') add(n, `${n.name}() drives the robot, so it cannot go in Variables & setup. Put it in a rule.`, 'error', n.col, n.nameEnd);
        if (where === 'cond' && (B.motor || B.action || n.name === 'reset_timer')) add(n, `${n.name}() is an action. Put it under do:, not in when:`, 'error', n.col, n.nameEnd);
        const a = n.args[0];
        for (const [ix, list] of Object.entries(B.choices || {})) {
          const x = n.args[+ix]; if (!x) continue;
          const ok = `${n.name}() takes ${list.map(v => `"${v}"`).join(list.length > 2 ? ', ' : ' or ').replace(/, ("[^"]+")$/, ' or $1')}`;
          if (x.type === 'Name') { x.quoted = true; add(x, `put it in quotes: ${ok}`); }
          else if (x.type === 'Lit' && (typeof x.v !== 'string' || !list.includes(x.v.toLowerCase()))) add(x, ok);
        }
        if (B.label || ['key', 'sensor', 'elapsed', 'reset_timer'].includes(n.name)) for (const x of n.args) if (x.type === 'Name' && !declared.has(x.name)) { x.quoted = true; add(x, `put the name in quotes: ${n.name}("${x.name}"${n.args.length > 1 ? ', …' : ''})`); }
        if (B.label === 2) for (const x of n.args.slice(1)) if (x.type === 'Lit' && typeof x.v === 'string' && labelSet.size && !labelSet.has(normLabel(x.v))) { const dm = didYouMean(x.v, labels, normLabel); add(x, `"${x.v}" is not one of your objects.${dm ? ` Did you mean "${dm}"?` : ''}`); }
        if ((B.label || ['key', 'sensor', 'elapsed', 'reset_timer'].includes(n.name)) && a?.type === 'Lit' && typeof a.v !== 'string') add(a, `${n.name}() needs a name in quotes, e.g. ${B.sig}${B.label ? '. To stop for some seconds write stop(3)' : ''}`);
        if (B.label && a?.type === 'Lit' && typeof a.v === 'string' && labelSet.size && !labelSet.has(normLabel(a.v))) {
          const dm = didYouMean(a.v, labels, normLabel);
          add(a, `"${a.v}" is not one of your objects.${dm ? ` Did you mean "${dm}"?` : ` Your objects: ${labels.slice(0, 6).join(', ')}${labels.length > 6 ? '…' : ''}`}`);
        }
        if (n.name === 'sensor' && a?.type === 'Lit' && typeof a.v === 'string' && opts.sensors && !opts.sensors.map(s => s.toLowerCase()).includes(a.v.toLowerCase()))
          add(a, `"${a.v}" is not one of your sensors${opts.sensors.length ? ` (${opts.sensors.join(', ')})` : '. Add an ultrasonic sensor block in Step 2 · Code'}. It will read null.`, 'warning');
        if (n.name === 'key' && a?.type === 'Lit' && typeof a.v === 'string' && a.v.length !== 1 && !['up', 'down', 'left', 'right', 'shift', 'space', 'forward', 'back', 'reverse'].includes(a.v.toLowerCase()))
          add(a, 'key() takes one key, e.g. key("w") or key("up")', 'warning');
        if (n.name === 'repeat') add(n, 'repeat is written as  repeat 3:  on its own line');
      }
    });
    const visit = (nodes, depth) => {
      for (const n of nodes || []) {
        if (noVars && (n.type === 'Var' || n.type === 'Assign')) { add(n, NOVAR); visitE(n.expr); continue; }
        if (n.type === 'Var') {
          visitE(n.expr);
          if (!inSetup) add(n, `make variables in the Variables & setup card, so every rule can use them. Click "Create it" to move it there.`, 'error', 0, 0, { create: n.name, line: n.line });
          else if (depth > 0) add(n, 'var must be at the left edge, not inside an if or repeat');
          else if (declared.has(n.name) && !(opts.vars || new Set()).has?.(n.name)) add(n, `${n.name} is already a variable. To change it write: ${n.name} = ...`);
          else if (BUILTINS[n.name]) add(n, `${n.name} is the name of a built-in function. Pick another name.`);
          declared.add(n.name);
        } else if (n.type === 'Assign') {
          visitE(n.expr);
          /* in Variables & setup, a plain  name = value  makes a new variable (var is optional) */
          if (!declared.has(n.name) && inSetup && depth === 0 && n.op === '=' && !BUILTINS[n.name]) { n.type = 'Var'; n.auto = true; declared.add(n.name); continue; }
          if (!declared.has(n.name)) { const dm = didYouMean(n.name, [...declared]); add(n, `"${n.name}" is not a variable yet.${dm ? ` Did you mean "${dm}"?` : inSetup ? ` Give it a starting value first: ${n.name} = 0` : ' Click "Create it" to add it to Variables & setup.'}`, 'error', 0, 0, !dm && !inSetup ? { create: n.name } : null); }
        } else if (n.type === 'If') { n.branches.forEach(b => { visitE(b.test, 'cond'); visit(b.body, depth + 1); }); visit(n.orelse, depth + 1); }
        else if (n.type === 'Repeat') {
          visitE(n.count);
          if (n.count.type === 'Lit' && (typeof n.count.v !== 'number' || n.count.v > 20 || n.count.v < 0)) add(n.count, typeof n.count.v !== 'number' ? 'repeat needs a number' : 'repeat can run at most 20 times (it will stop at 20)', typeof n.count.v !== 'number' ? 'error' : 'warning');
          visit(n.body, depth + 1);
        } else if (n.type === 'Expr') visitE(n.expr);
      }
    };
    visit(prog.body, 0);
    if (prog.when) visitE(prog.when, 'cond');
    if (prog.doBody) visit(prog.doBody, 0);
    if (prog.loop) visit(prog.loop, 0);
    prog.declared = declared;
    return diags;
  }

  /* parse + check in one go; never throws. Returns {ast, diags, ok} */
  function compile(src, mode = 'script', opts = {}) {
    let ast = null, diags = [];
    try { ast = parse(src, mode); diags = check(ast, opts); }
    catch (e) { if (e instanceof CSError) diags = [{ line: e.line, col: e.col, endCol: e.endCol, msg: e.msg, sev: 'error' }]; else throw e; }
    return { ast, diags, ok: !diags.some(d => d.sev === 'error') };
  }

  /* the vars a setup (or script) declares, in order */
  function declaredVars(src) {
    try { return [...new Set(parse(src, 'setup').body.filter(n => n.type === 'Var' || (n.type === 'Assign' && n.op === '=')).map(n => n.name))]; } catch { return []; }
  }

  Object.assign(CS, { parse, check, compile, declaredVars, walk, walkE });
  if (typeof module !== 'undefined' && module.exports) module.exports = CS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
