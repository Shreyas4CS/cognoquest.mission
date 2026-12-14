'use strict';
/* Cogno AI-Vision Mission · Conditions › Code mode (CognoScript cards)
   The language itself lives in js/cognoscript/ (no DOM there). This file is the
   app side: the cards list, the editor, Test / Run, driving the robot, the
   autonomous zone, admin settings and "convert my rules to code". */

/* =====================================================================
   SETTINGS (Admin › Settings, or carried by the mission START QR)
   ===================================================================== */
const CS_DEF = {enabled:true, mult:1.5, minConf:.6, rate:10, msPerDeg:0, budget:5000};
const csCfg = () => ({...CS_DEF, ...(LS.get('adm.cs', null) || {}), ...(CodeMode.event || {})});
/* "msPerDeg 0" = use this team's own calibration (Step 3: the Q / E turn time is a 90° turn) */
const csMsPerDeg = () => { const c = csCfg(); return c.msPerDeg > 0 ? c.msPerDeg : Math.round((S.qeSecs || .7)*1000/90*100)/100; };

/* =====================================================================
   SENSORS for sensor("name"): add a new sensor here, in one place.
   read() returns a number, or null when there is no fresh reading.
   ===================================================================== */
const usRead = id => { const d = Prog.dist?.[id]; return BLE.connected && performance.now() - (Prog.distAt || 0) < 1500 && d > 0 ? d : null; };
const CS_SENSORS = {
  front:{read:() => usRead('F'), coded:() => !!Prog.sensor('F'), doc:'front ultrasonic, cm'},
  left: {read:() => usRead('L'), coded:() => !!Prog.sensor('L'), doc:'left ultrasonic, cm'},
  right:{read:() => usRead('R'), coded:() => !!Prog.sensor('R'), doc:'right ultrasonic, cm'},
  back: {read:() => usRead('B'), coded:() => !!Prog.sensor('B'), doc:'back ultrasonic, cm'},
};
const csSensorNames = () => Object.keys(CS_SENSORS).filter(k => CS_SENSORS[k].coded());

/* =====================================================================
   TEMPLATES
   ===================================================================== */
const CS_NEW_RULE = 'when:\n    see("object_name") and confidence("object_name") > 0.8\ndo:\n    stop(2)\n';
const CS_NEW_FREE = '# plain code: runs every tick\nif see("object_name"):\n    stop()\nelif see("other_object"):\n    speed(30)\n';
const CS_TEMPLATES = {
  traffic:{name:'Traffic rules', setup:'', rules:[
    ['Red light stop', 'when:\n    see("red_light") and confidence("red_light") > 0.85\ndo:\n    stop(2)\n'],
    ['Green light go', 'when:\n    seen_new("green_light")\ndo:\n    beep(1)\n    forward()\n'],
    ['School zone slow', 'if between("school_zone", "school_zone_end"):\n    forward(30)\n'],
  ], def:'forward()'},
  counter:{name:'Counter example', setup:'', rules:[
    ['Say the count', 'when:\n    seen_new("cone")\ndo:\n    print("Cones so far: " + count("cone"))\n'],
    ['Turn at the 3rd cone', 'when:\n    seen_new("cone") and count("cone") == 3\ndo:\n    beep(2)\n    turn_left(90)\n'],
  ], def:'forward()'},
  timers:{name:'Timers example', setup:'', rules:[
    ['Honk every 10 s', 'when:\n    elapsed("lap") > 10\ndo:\n    beep(1)\n    reset_timer("lap")\n'],
    ['Slow after 60 s', 'when:\n    timer() > 60\ndo:\n    speed(35)\n'],
    ['Pause if stuck in place', 'when:\n    last_seen("cone") < 0.5 and elapsed("lap") > 8\ndo:\n    stop(1)\n'],
  ], def:'forward()'},
};

/* =====================================================================
   STORE · saved with the team's data (like the Rule Builder conditions)
   order holds code card ids and 'rb:<id>' for Rule Builder cards
   ===================================================================== */
const CodeStore = {
  d:Object.assign({v:1, mode:'rules', setup:'', def:'stop()\n', rules:[], order:[]}, LS.get('cs', null) || {}),
  save(){ LS.set('cs', this.d); },
  rule(id){ return this.d.rules.find(r => r.id === id); },
  /* every card in priority order: code cards and Rule Builder cards */
  items(){
    const d = this.d, out = [], seen = new Set();
    for (const id of d.order){
      if (seen.has(id)) continue;
      if (id.startsWith('rb:')){ const r = Rules.list.find(x => x.id === id.slice(3)); if (r){ out.push({type:'rule', id, r}); seen.add(id); } }
      else { const r = this.rule(id); if (r){ out.push({type:'code', id, r}); seen.add(id); } }
    }
    for (const r of d.rules) if (!seen.has(r.id)) out.push({type:'code', id:r.id, r});
    for (const r of Rules.list) if (!seen.has('rb:' + r.id)) out.push({type:'rule', id:'rb:' + r.id, r});
    d.order = out.map(x => x.id);
    return out;
  }
};

/* =====================================================================
   RULE BUILDER → CODE (a learning bridge; a few features have no code twin)
   ===================================================================== */
function csQ(s){ return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'; }
function ruleToCode(r){
  const L = csQ(r.label || 'object_name'), lines = [], notes = [];
  const acts = (r.acts || []).map(normStep);
  let when;
  if (isUS(r)) when = `sensor(${csQ((SENS[r.s] || 'front').toLowerCase())}) ${r.far ? '>' : '<'} ${r.cm}`;
  else if (r.src === 'start') when = 'timer() < 0.3';
  else if (r.src === 'timer') when = r.every ? `elapsed(${csQ('every ' + r.at)}) >= ${r.at}` : `timer() >= ${r.at} and timer() < ${r.at} + 0.2`;
  else when = `${r.once ? `count(${L}) == 1 and ` : ''}seen_new(${L})${r.min && Math.abs(r.min - csCfg().minConf) > .001 ? ` and confidence(${L}) >= ${r.min}` : ''}`;
  if (r.delay) notes.push(`waits ${r.delay} s first: add wait(${r.delay}) at the top if you need it`);
  const deg = secs => Math.max(5, Math.round(secs*90/(S.qeSecs || .7)));
  const sideW = v => csQ(v === 'r' ? 'right' : 'left');
  let seg = 0;                                                          // where the actions since the last repeat start
  for (const s of acts){
    const A = ACT[s.k]; if (!A) continue;
    if (s.w && !['stop', 'stopw'].includes(s.k)) notes.push(`${A.t.toLowerCase()} kept going "until…": here it runs for ${s.secs || s.wmax || 1} s`);
    switch (s.k){
      case 'stop': case 'stopw': lines.push(s.w === 'gone' ? `stop_until_gone(${L}${s.wmax ? `, ${s.wmax}` : ''})` : s.w === 'see' && s.wt?.label ? `stop_until(${csQ(s.wt.label)}${s.wmax ? `, ${s.wmax}` : ''})` : `stop(${s.secs || 2})`); break;
      case 'fwd': lines.push(`forward(${s.speed || 50}, ${s.secs || 1})`); break;
      case 'back': lines.push(`backward(${s.speed || 50}, ${s.secs || 1})`); break;
      case 'left': lines.push(`turn_left(${deg(s.secs || .5)})`); break;
      case 'right': lines.push(`turn_right(${deg(s.secs || .5)})`); break;
      case 'uturn': lines.push('u_turn()'); break;
      case 'curvel': lines.push(`curve_left(${s.speed || 60}, ${s.secs || 1})`); break;
      case 'curver': lines.push(`curve_right(${s.speed || 60}, ${s.secs || 1})`); break;
      case 'lane': lines.push(`change_lane(${sideW(s.side)}, ${s.speed || 50}, ${s.secs || .8})`); break;
      case 'around': lines.push(`go_around(${sideW(s.side)}, ${s.speed || 50}, ${s.secs || .8})`); break;
      case 'dance': lines.push('victory_dance()'); break;
      case 'speed': lines.push(`speed(${s.speed || 40})`); break;
      case 'faster': lines.push(`speed_up(${s.by || 10})`); break;
      case 'slower': lines.push(`slow_down(${s.by || 10})`); break;
      case 'boost': lines.push(`boost(${s.speed || 90}, ${s.secs || 3})`); break;
      case 'slow': lines.push(`slow_for(${s.speed || 40}, ${s.secs || 4})`); break;
      case 'wait': lines.push(`wait(${s.secs || 2})`); break;
      case 'repeat': { const body = lines.splice(seg); if (body.length) lines.push(`repeat ${(s.times || 1) + 1}:`, ...body.map(l => '    ' + l)); seg = lines.length; continue; }
      case 'ignore': lines.push(`ignore_for(${s.secs || 8})`); break;
      case 'auto': case 'zone': case 'park': {
        const timed = s.until !== 'label', fn = s.k === 'auto' ? 'auto_zone' : s.k === 'zone' ? 'speed_zone' : 'parking_mode';
        const args = s.k === 'park' ? [s.speed || 25, csQ(PARK_DIR[s.dir] || 'backward')] : [s.speed || 30];
        if (timed) args.push(s.secs || 8);
        lines.push(`${fn}(${args.join(', ')})`);
        if (!timed && s.endLabel) notes.push(`the zone ends at "${s.endLabel}": add a card  when: seen_new(${csQ(s.endLabel)})  do: end_zone()`);
        if (s.subs?.length) notes.push(`${s.subs.length} rule${s.subs.length > 1 ? 's' : ''} inside the zone: make a card for each, above this one`);
        break;
      }
      case 'parked': lines.push('parked()'); break;
      case 'end': lines.push('end_zone()'); break;
      case 'honk': lines.push(`honk(${s.beeps || 2})`); break;
      case 'say': lines.push(`say(${csQ(s.text || r.label)})`); break;
      case 'show': lines.push(`show(${csQ(s.text || r.label)})`); break;
      case 'sound': lines.push(`play_sound(${csQ(s.snd || 'chime')})`); break;
      case 'photo': lines.push('take_photo()'); break;
      case 'count': lines.push(`count_it(${L})`); break;
      case 'checkpoint': lines.push('checkpoint()'); break;
      default: notes.push(`${A.t.toLowerCase()} has no code twin`); continue;
    }
  }
  if (r.src === 'timer' && r.every) lines.push(`reset_timer(${csQ('every ' + r.at)})`);
  if (!lines.length) lines.push('pass');
  return `# from Rule Builder: ${String(trigShort(r) || '').replace(/\n/g, ' ')}\n${notes.map(n => '# note: ' + n + '\n').join('')}when:\n    ${when}\ndo:\n${lines.map(l => '    ' + l).join('\n')}\n`;
}
const rbName = r => `${trigShort(r) || 'Condition'}${r.acts?.[0] ? ' → ' + stepShort(r.acts[0]) : ''}`;

/* =====================================================================
   EDITOR · CodeMirror 6 (loaded from a CDN), or a plain text box if offline
   ===================================================================== */
const CM_URL = 'https://esm.sh/';
const CSEditor = {
  view:null, ta:null, cm:null, loading:null, onChange:null, suppress:false,
  async mount(host){
    if (this.view || this.ta) return;
    if (!this.loading) this.loading = this.loadCM().catch(e => { console.warn('CodeMirror did not load, using a plain editor', e); return null; });
    const cm = await this.loading;
    if (this.view || this.ta) return;
    host.innerHTML = '';
    if (cm) this.makeCM(host, cm); else this.makeTA(host);
  },
  async loadCM(){
    const [state, view, language, autocomplete, lint, commands, highlight] = await Promise.all(['@codemirror/state@6', '@codemirror/view@6', '@codemirror/language@6', '@codemirror/autocomplete@6', '@codemirror/lint@6', '@codemirror/commands@6', '@lezer/highlight@1'].map(m => import(CM_URL + m)));
    return {state, view, language, autocomplete, lint, commands, highlight};
  },
  makeCM(host, cm){
    const {state:St, view:V, language:Lg, autocomplete:Ac, lint:Li, commands:Cmd, highlight:H} = cm, CS = window.CognoScript, B = CS.BUILTINS;
    const KW = new Set(['var', 'if', 'elif', 'else', 'and', 'or', 'not', 'loop', 'repeat', 'when', 'do', 'pass']), ATOM = /^(true|false|null|none)$/i;
    const lang = Lg.StreamLanguage.define({
      name:'cognoscript',
      token(s){
        if (s.eatSpace()) return null;
        if (s.peek() === '#'){ s.skipToEnd(); return 'comment'; }
        if (s.match(/^"(?:[^"\\]|\\.)*"?/) || s.match(/^'(?:[^'\\]|\\.)*'?/)) return 'string';
        if (s.match(/^(?:\d+\.?\d*|\.\d+)/)) return 'number';
        if (s.match(/^[A-Za-z_]\w*/)){ const w = s.current().toLowerCase(); return ATOM.test(w) ? 'atom' : KW.has(w) ? 'keyword' : B[w] ? (B[w].motor ? 'variableName.special' : 'variableName.standard') : 'variableName'; }
        if (s.match(/^(?:==|!=|<=|>=|\+=|-=|[-+*/%<>=])/)) return 'operator';
        s.next(); return null;
      },
      languageData:{commentTokens:{line:'#'}, closeBrackets:{brackets:['(', '"', "'"]}}
    });
    const T = H.tags, style = Lg.HighlightStyle.define([
      {tag:T.keyword, color:'#7C3AED', fontWeight:'700'}, {tag:T.atom, color:'#C2410C', fontWeight:'600'}, {tag:T.number, color:'#C2410C'},
      {tag:T.string, color:'#0F8A5F'}, {tag:T.comment, color:'#8A93AD', fontStyle:'italic'}, {tag:T.operator, color:'#5B6478'},
      {tag:T.special(T.variableName), color:'#D9480F', fontWeight:'700'}, {tag:T.standard(T.variableName), color:'#1D6FE0', fontWeight:'600'}, {tag:T.variableName, color:'#1F2540'}]);
    /* autocomplete: built-ins, keywords, your variables, and your objects inside quotes */
    const LABEL_FN = /(?:see|confidence|seen_new|count|last_seen)\(\s*(["'])([^"']*)$/, SENS_FN = /sensor\(\s*(["'])([^"']*)$/, KEY_FN = /key\(\s*(["'])([^"']*)$/;
    const complete = ctx => {
      const before = ctx.state.sliceDoc(Math.max(0, ctx.pos - 80), ctx.pos);
      let m;
      if ((m = LABEL_FN.exec(before))) return {from:ctx.pos - m[2].length, options:CodeMode.labels().map(l => ({label:l, type:'text', detail:'your object'})), validFor:/^[^"']*$/};
      if ((m = SENS_FN.exec(before))) return {from:ctx.pos - m[2].length, options:Object.keys(CS_SENSORS).map(k => ({label:k, type:'text', detail:CS_SENSORS[k].coded() ? CS_SENSORS[k].doc : 'not in Code yet'})), validFor:/^[^"']*$/};
      if ((m = KEY_FN.exec(before))) return {from:ctx.pos - m[2].length, options:['back', 'forward', 'left', 'right', 'up', 'down', 'w', 'a', 's', 'd', 'shift'].map(k => ({label:k, type:'text'})), validFor:/^[^"']*$/};
      const w = ctx.matchBefore(/[A-Za-z_]\w*/);
      if (!w || (w.from === w.to && !ctx.explicit)) return null;
      const call = (name) => (view, c, from, to) => { view.dispatch({changes:{from, to, insert:name + '()'}, selection:{anchor:from + name.length + 1}}); };
      return {from:w.from, validFor:/^\w*$/, options:[
        ...Object.entries(B).map(([k, b]) => ({label:k, type:'function', detail:b.sig, info:b.doc, apply:call(k), boost:b.group === 'Perception' ? 2 : b.group === 'Actions' ? 1 : 0})),
        ...['if', 'elif', 'else', 'and', 'or', 'not', 'repeat', 'when', 'do', 'true', 'false', 'pass'].map(k => ({label:k, type:'keyword'})),
        ...CodeMode.vars().map(v => ({label:v, type:'variable', detail:'your variable'}))]};
    };
    /* Enter keeps the indent, and adds 4 spaces after a line ending in ':' */
    const enter = view => {
      const {state} = view, r = state.selection.main, line = state.doc.lineAt(r.head), ind = /^\s*/.exec(line.text)[0];
      const code = line.text.slice(0, r.head - line.from).replace(/#.*$/, '').trimEnd();
      const ins = '\n' + ind + (code.endsWith(':') ? '    ' : '');
      view.dispatch(state.update(state.replaceSelection(ins), {scrollIntoView:true, userEvent:'input'})); return true;
    };
    /* lines that ran in the last tick */
    const setFired = St.StateEffect.define();
    const fired = St.StateField.define({
      create:() => V.Decoration.none,
      update(deco, tr){ deco = deco.map(tr.changes); for (const e of tr.effects) if (e.is(setFired)) deco = e.value; return deco; },
      provide:f => V.EditorView.decorations.from(f)
    });
    const linter = Li.linter(view => CodeMode.lintDoc(view.state.doc.toString()).map(d => {
      const doc = view.state.doc, ln = doc.line(Math.min(Math.max(1, d.line), doc.lines)), from = Math.min(ln.to, ln.from + Math.max(0, d.col - 1)), to = Math.max(from + 1, Math.min(ln.to, ln.from + Math.max(0, d.endCol - 1)));
      return {from, to:Math.min(to, doc.length), severity:d.sev === 'warning' ? 'warning' : 'error', message:`Line ${d.line}: ${d.msg}`};
    }), {delay:250});
    this.cm = {St, V, setFired}; this.edComp = new St.Compartment();
    this.view = new V.EditorView({parent:host, state:St.EditorState.create({doc:'', extensions:[
      V.lineNumbers(), V.highlightActiveLineGutter(), V.highlightActiveLine(), V.drawSelection(), Cmd.history(), Lg.bracketMatching(), Ac.closeBrackets(),
      Lg.indentUnit.of('    '), St.EditorState.tabSize.of(4), lang, Lg.syntaxHighlighting(style), Li.lintGutter(), linter, fired,
      Ac.autocompletion({override:[complete], icons:false, activateOnTyping:true}),
      V.keymap.of([{key:'Enter', run:enter}, ...Ac.closeBracketsKeymap, ...Ac.completionKeymap, ...Cmd.defaultKeymap, ...Cmd.historyKeymap, Cmd.indentWithTab, {key:'Mod-s', run:() => { CodeMode.save(); return true; }}]),
      V.EditorView.updateListener.of(u => { if (u.docChanged && !this.suppress) this.onChange?.(this.get()); }),
      this.edComp.of(V.EditorView.editable.of(true)),
    ]})});
  },
  makeTA(host){
    host.innerHTML = '<textarea class="csta" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>';
    this.ta = host.firstChild;
    this.ta.addEventListener('input', () => !this.suppress && this.onChange?.(this.get()));
    this.ta.addEventListener('keydown', e => {
      if (e.key === 'Tab'){ e.preventDefault(); document.execCommand('insertText', false, '    '); }
      else if (e.key === 'Enter'){ e.preventDefault(); const v = this.ta.value, p = this.ta.selectionStart, ls = v.lastIndexOf('\n', p - 1) + 1, line = v.slice(ls, p), ind = /^\s*/.exec(line)[0]; document.execCommand('insertText', false, '\n' + ind + (line.replace(/#.*$/, '').trimEnd().endsWith(':') ? '    ' : '')); }
      else if ((e.ctrlKey || e.metaKey) && e.key === 's'){ e.preventDefault(); CodeMode.save(); }
    });
  },
  get(){ return this.view ? this.view.state.doc.toString() : this.ta ? this.ta.value : ''; },
  set(src, ro){
    this.suppress = true; this.firedKey = null;
    if (this.view){ this.view.dispatch({changes:{from:0, to:this.view.state.doc.length, insert:src}, selection:{anchor:0}, effects:this.edComp.reconfigure(this.cm.V.EditorView.editable.of(!ro))}); this.view.dom.classList.toggle('ro', !!ro); this.view.scrollDOM.scrollTop = 0; }
    else if (this.ta){ this.ta.value = src; this.ta.readOnly = !!ro; }
    this.suppress = false;
  },
  goto(line){
    if (this.view){ const d = this.view.state.doc, l = d.line(Math.min(Math.max(1, line), d.lines)); this.view.dispatch({selection:{anchor:l.from, head:l.to}, scrollIntoView:true}); this.view.focus(); }
    else if (this.ta){ const v = this.ta.value.split('\n'); const s = v.slice(0, line - 1).reduce((a, x) => a + x.length + 1, 0); this.ta.focus(); this.ta.setSelectionRange(s, s + (v[line - 1] || '').length); }
  },
  /* highlight the lines that ran; bold the line that drove the robot */
  fired(lines, motorLine){
    const key = lines.join(',') + '|' + motorLine; if (key === this.firedKey) return; this.firedKey = key;
    if (!this.view) return;
    const {V, setFired} = this.cm, d = this.view.state.doc, b = [];
    for (const n of [...new Set(lines)].sort((a, c) => a - c)) if (n >= 1 && n <= d.lines) b.push(V.Decoration.line({class:n === motorLine ? 'cm-csdrive' : 'cm-csran'}).range(d.line(n).from));
    this.view.dispatch({effects:setFired.of(V.Decoration.set(b))});
  },
};

/* =====================================================================
   CODE MODE
   ===================================================================== */
const CodeMode = {
  sel:'default', cap:100, holdStop:false, lastCap:100, drafts:{}, rt:null, testing:false, armed:false, t0:0, last:null, log:[], tab:'console', event:null, zoneLock:null, sent:'', rtErr:null, renderT:0, timer:0, manual:false,
  on(){ return CodeStore.d.mode === 'code' && csCfg().enabled; },
  labels(){ return Data.real().map(c => c.name); },
  vars(){ return []; },                                   // CognoScript is used without variables
  /* the text of a card: unsaved draft first */
  saved(id){ const d = CodeStore.d; if (id === 'setup') return d.setup; if (id === 'default') return d.def; if (id.startsWith('rb:')){ const r = Rules.list.find(x => x.id === id.slice(3)); return r ? ruleToCode(r) : ''; } return CodeStore.rule(id)?.src ?? ''; },
  src(id){ return this.drafts[id] ?? this.saved(id); },
  dirty(id){ return id ? this.drafts[id] !== undefined && this.drafts[id] !== this.saved(id) : Object.keys(this.drafts).some(k => this.dirty(k)); },
  modeOf(id){ return id === 'setup' ? 'setup' : id === 'default' ? 'default' : 'rule'; },
  compileOpts(){ return {labels:this.labels(), sensors:csSensorNames(), vars:new Set(), noVars:true}; },
  lint(id, src = this.src(id)){ const CS = window.CognoScript; return CS.compile(src, this.modeOf(id), this.compileOpts()).diags; },
  lintDoc(src){ return this.lint(this.sel, src); },
  cardDiags(id){ return this.lint(id); },

  /* ---------- running ---------- */
  program(){ return {setup:'', def:CodeStore.d.def, rules:CodeStore.items().map(it => ({id:it.id, name:it.type === 'code' ? it.r.name : rbName(it.r), src:this.saved(it.id), on:it.r.on !== false}))}; },
  makeRt(){
    const c = csCfg();
    return new window.CognoScript.Runtime(this.program(), {labels:this.labels(), sensors:csSensorNames(), minConf:c.minConf, budget:c.budget, msPerDeg:csMsPerDeg(), turnSpeed:Math.max(40, S.turn), speed:S.speed});
  },
  missionActive(){ return View.cur === 'app' && Page.cur === 'mission' && (Mission.state === 'search' || Mission.state === 'run' || (Mission.state === 'idle' && S.practice)); },
  running(){ return !!this.rt; },
  boot(){
    this.rt = this.makeRt(); this.t0 = performance.now(); this.sent = ''; this.rtErr = null;
    if (!this.rt.ok){ const e = this.rt.firstError(); this.halt(); this.armed = false; this.testing = false; this.rtErr = e; this.say('error', `${this.cardName(e.cardId)} · Line ${e.line}: ${e.msg}`, e.cardId); toast(`Fix the code first: ${this.cardName(e.cardId)}, line ${e.line}`, 'bad'); this.renderAll(); return false; }
    const r = this.rt.start(this.frame(0)); this.events(r);
    this.say('info', this.testing ? 'Test started · motors are OFF, watch what the robot WOULD do' : 'Script started');
    return true;
  },
  reboot(){ if (this.rt){ this.rt = null; this.boot(); } },
  halt(){ this.cap = 100; if (this.holdStop){ this.holdStop = false; setTimeout(() => Drive.update()); } if (this.zoneLock?.src === 'code') this.zone(false, true); if (!this.rt && !this.sent) return; this.rt = null; this.last = null; if (!this.testing) this.sendStop(); this.sent = ''; this.renderLive(); },
  kill(why = 'Stopped'){
    const was = this.rt || this.armed || this.testing; this.armed = false; this.testing = false; this.zone(false, true); this.rt = null; this.last = null;
    this.sendStop(); this.sent = '';
    if (was){ this.say('info', `${why} · script and motors stopped`); toast(`${why}: script and motors stopped`, 'warn'); }
    this.renderAll();
  },
  frame(t){
    const res = Engine.res, cur = Engine.cur;
    const preds = cur && res?.list ? res.list.filter(x => !x.c.bg).map(x => ({label:x.c.name, conf:x.p})) : [];
    if (cur && !preds.some(p => norm(p.label) === norm(cur.name))) preds.push({label:cur.name, conf:res?.conf || 0});
    const sensors = {}; for (const [k, s] of Object.entries(CS_SENSORS)){ const v = s.read(); if (v !== null && v !== undefined) sensors[k] = v; }
    /* keys held on the keyboard AND on the on-screen buttons; also by what they do: key("back"), key("forward"), key("left"), key("right") */
    const keys = new Set(this.keys), MV = {f:'forward', b:'back', l:'left', r:'right', fl:'forward', fr:'forward'}, AR = {ArrowUp:'up', ArrowDown:'down', ArrowLeft:'left', ArrowRight:'right'};
    for (const k of Drive.keys){ keys.add(AR[k] || String(k).toLowerCase()); const m = MV[Prog.move(k)]; if (m){ keys.add(m); if (m === 'back') keys.add('reverse'); } }
    return {t, preds, keys:[...keys], sensors};
  },
  loop(){
    clearTimeout(this.timer);
    const rate = clamp(+csCfg().rate || 10, 2, 30);
    this.timer = setTimeout(() => this.loop(), 1000/rate);
    try { this.tick(); } catch (e){ console.error(e); }
  },
  tick(){
    const want = this.on() && (this.testing ? View.cur === 'app' && Page.cur === 'rules' : this.armed && this.missionActive());
    if (!want){ if (this.rt) this.halt(); if (this.testing && !(View.cur === 'app' && Page.cur === 'rules')){ this.testing = false; this.renderAll(); } return; }
    if (!this.rt && !this.boot()) return;
    const now = performance.now(), t = !this.testing && Mission.state === 'run' && Mission.t0 ? (now - Mission.t0)/1000 : (now - this.t0)/1000;
    const r = this.rt.tick(this.frame(+t.toFixed(2)));
    this.last = r; this.events(r);
    if (r.paused){ this.rtErr = r.error; const e = r.error; this.say('error', `${this.cardName(e?.cardId)} · Line ${e?.line || '?'}: ${e?.msg}`, e?.cardId); toast(`Script paused · ${this.cardName(e?.cardId)}, line ${e?.line}: ${e?.msg}`, 'bad'); this.rt = null; this.armed = false; this.testing = false; this.zone(false, true); this.sendStop(); this.renderAll(); return; }
    this.cap = r.cap ?? 100;
    if (!this.testing){                                                       // auto_zone() / parking_mode() lock the keyboard
      const z = r.zone && (r.zone.kind === 'auto' || r.zone.kind === 'park') ? r.zone : null;
      if (z && (!this.zoneLock || this.zoneLock.src === 'code')){ if (!this.zoneLock) this.zone((z.kind === 'park' ? 'Parking · ' : '') + this.cardName(z.by), false, 'code'); }
      else if (!z && this.zoneLock?.src === 'code') this.zone(false, false);
      this.drive(r);
    }
    if (now - this.renderT > 220){ this.renderT = now; this.renderLive(); }
  },
  events(r){
    for (const e of r.events || []){
      if (e.type === 'print') this.say('print', e.text, e.card, e.line);
      else if (e.type === 'warn') this.say('warn', e.text, e.card, e.line);
      else if (e.type === 'beep'){ if (this.testing) this.say('info', `would beep ×${e.n}`, e.card, e.line); else horn(e.n); }
      else if (e.type === 'say'){ this.say('info', `says “${e.text}”`, e.card, e.line); try { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(e.text)); } catch {} }
      else if (e.type === 'sound'){ this.say('info', `plays the ${e.snd}`, e.card, e.line); playSound(e.snd); }
      else if (e.type === 'show'){ this.say('info', `shows “${e.text}”`, e.card, e.line); stageBanner(e.text, '#7C5CFF'); }
      else if (e.type === 'count'){ this.say('info', `${e.label}: ${e.n}`, e.card, e.line); toast(`${e.label}: ${e.n}`, 'ok'); }
      else if (e.type === 'info') this.say('info', e.text, e.card, e.line);
      else if (e.type === 'checkpoint'){ if (this.testing || Mission.state !== 'run') this.say('info', 'would mark a checkpoint (only during a mission)', e.card, e.line); else { Rules.quick({k:'checkpoint'}, {label:this.cardName(e.card)}); this.say('info', `checkpoint ${Rules.cpN}`, e.card, e.line); } }
      else if (e.type === 'parked'){ const t = e.secs !== null ? ` in ${e.secs} s` : ''; this.say('info', `Parked!${t}`, e.card, e.line); if (!this.testing){ stageBanner(`Parked!${t}`, '#08946A'); playSound('win'); if (Rules.stats) (Rules.stats.parked = Rules.stats.parked || []).push({t:e.secs, label:this.cardName(e.card)}); } }
      else if (e.type === 'zone'){
        const nm = {auto:'Auto drive zone', park:'Parking mode', limit:'Speed limit zone'}[e.kind] || 'Zone';
        this.say('info', e.on ? `${nm} ON${e.kind === 'limit' ? ` · max ${e.speed}%` : e.kind === 'park' ? ` · ${e.dir} at ${e.speed}%` : ` · drives at ${e.speed}%`}${e.kind !== 'limit' ? ' · keyboard OFF' : ''}` : `${nm} OFF (${e.why})${e.kind !== 'limit' ? ' · keyboard ON' : ''}`, e.card, e.line);
        if (e.kind === 'limit' && !this.testing){ toast(e.on ? `Speed limit zone: max ${e.speed}%` : 'Speed limit zone ended', 'ok'); beep(e.on ? 740 : 990, .08); }
      }
      else if (e.type === 'capture'){ if (this.testing || Mission.state !== 'run') this.say('info', 'would take the mission photo (only during a mission)', e.card, e.line); else { Mission.capture(); this.say('info', 'photo taken', e.card, e.line); } }
    }
  },
  wheels(c){
    if (!c || c.kind === 'stop') return [0, 0];
    const t = S.trim/100, sp = c.speed;
    if (c.kind === 'forward') return [Math.round(sp*(1 + t)), Math.round(sp*(1 - t))];
    if (c.kind === 'backward') return [-Math.round(sp*(1 + t)), -Math.round(sp*(1 - t))];
    if (c.kind === 'curve_left') return [Math.round(sp*.35), Math.round(sp)];
    if (c.kind === 'curve_right') return [Math.round(sp), Math.round(sp*.35)];
    return c.kind === 'left' ? [-c.speed, c.speed] : [c.speed, -c.speed];
  },
  drive(r){
    /* a stop from a rule card (stop(), stop_until…, parked()) beats your keys: it is a safety rule. Any other move: your keys win */
    const hold = r.cmd?.kind === 'stop' && !!r.controller && r.controller !== 'default';
    if (hold !== this.holdStop){ this.holdStop = hold; if (hold && Drive.keys.size) toast(`${this.cardName(r.controller)}: STOP (your keys are paused)`, 'warn'); Drive.update(); }
    if ((r.cap ?? 100) !== this.lastCap){ this.lastCap = r.cap ?? 100; if (!hold) Drive.update(); }   // speed_zone / slow_for cap your keys too
    this.manual = !this.zoneLock && !hold && (Drive.keys.size > 0 || !!Rules.seq?.manual);   // otherwise your keys win (unless in an autonomous zone)
    if (this.manual) { this.sent = ''; return; }
    const [l, rr] = this.wheels(r.cmd);
    if (!l && !rr){ if (this.sent !== 'S') this.sendStop(); }
    else { const d = `D,${l},${rr}`, now = performance.now(); if (d !== this.sent || now - (this.sentT || 0) > 190){ this.sent = d; this.sentT = now; if (BLE.connected) BLE.setLatest(d); } }   // a new move at once, the same move again every 0.2 s (keeps the robot's safety timer happy)
    Drive.l = l; Drive.r = rr; renderDrive();
  },
  sendStop(){ this.sent = 'S'; BLE.latest = null; if (BLE.connected) BLE.send('S'); Drive.l = Drive.r = 0; if (typeof renderDrive === 'function') renderDrive(); },

  /* ---------- autonomous zone (QR): the keyboard is locked, the script drives ---------- */
  zone(on, quiet, src = 'qr'){
    const was = !!this.zoneLock;
    this.zoneLock = on ? {name:on === true ? 'Autonomous zone' : on, t0:performance.now(), src} : null;
    if (!on) this.cap = 100;
    if (on && !was){ Drive.keys.clear(); Drive.update(); if (!quiet){ toast(src === 'code' ? `${on}: keyboard OFF, your code drives` : 'Autonomous zone: keyboard locked, your code drives', 'ok'); beep(740, .08); setTimeout(() => beep(990, .1), 120); } }
    if (!on && was && !quiet){ toast('Zone exit: you can drive again', 'ok'); beep(990, .08); setTimeout(() => beep(740, .1), 120); }
    const b = $('#csZoneBan'); if (b){ b.hidden = !this.zoneLock; if (this.zoneLock) b.innerHTML = `${icon('i-lock')}<b>AUTONOMOUS ZONE</b><span>keyboard locked · your code drives · <kbd>Space</kbd> = emergency stop</span>`; }
    if (typeof Rules !== 'undefined') Rules.renderBar();
  },
  blocksKeys(){ return this.on() && !!this.zoneLock && this.running(); },
  blocked(){ const n = performance.now(); if (n - (this.lastBlock || 0) < 2000) return; this.lastBlock = n; toast('Autonomous zone: the keyboard is locked. Space stops everything.', 'warn'); },
  onQR(q){
    if (!this.on()){ toast('That is an autonomous zone card: it only works in Code mode', 'warn'); return; }
    const on = q.on !== '0';
    if (on && !this.running()){ toast('Autonomous zone, but your code is not running (press Run on the Conditions page)', 'warn'); return; }
    this.zone(on ? (q.name || 'Autonomous zone') : false);
  },

  /* ---------- the console ---------- */
  say(kind, text, card, line){
    const t = this.rt ? this.rt.now : 0;
    this.log.push({kind, text, card, line, t}); if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
    if (this.tab === 'console') this.renderTools();
  },
  cardName(id){ if (!id) return 'Code'; if (id === 'setup') return 'Variables & setup'; if (id === 'default') return 'Default'; if (id === 'main') return 'loop'; const it = CodeStore.items().find(x => x.id === id); return it ? (it.type === 'code' ? it.r.name : rbName(it.r)) : id; },

  /* ---------- editing ---------- */
  open(id, line){
    if (this.sel !== id){ const cur = CSEditor.get(); if (this.sel && !this.sel.startsWith('rb:') && cur !== this.saved(this.sel)) this.drafts[this.sel] = cur; }
    this.sel = id; this.renderAll(); if (line) setTimeout(() => CSEditor.goto(line), 30);
  },
  edited(src){ if (this.sel.startsWith('rb:')) return; if (src === this.saved(this.sel)) delete this.drafts[this.sel]; else this.drafts[this.sel] = src; this.renderList(); this.renderStat(); },
  save(id = this.sel, quiet){
    if (id.startsWith('rb:')) return;
    if (id === this.sel){ const v = CSEditor.get(); if (v !== this.saved(id)) this.drafts[id] = v; }
    const src = this.drafts[id]; const d = CodeStore.d;
    if (src !== undefined){ if (id === 'setup') d.setup = src; else if (id === 'default') d.def = src; else { const r = CodeStore.rule(id); if (r) r.src = src; } }
    if (id === this.sel){ const nm = $('#csName')?.value?.trim(); const r = CodeStore.rule(id); if (r && nm) r.name = nm.slice(0, 40); }
    delete this.drafts[id]; CodeStore.save(); if (this.rtErr?.cardId === id) this.rtErr = null;
    const bad = this.lint(id).filter(x => x.sev === 'error').length;
    if (!quiet) toast(bad ? `Saved, but it has ${bad} problem${bad > 1 ? 's' : ''} to fix` : 'Saved', bad ? 'warn' : 'ok');
    if (this.rt){ this.rt = null; this.boot(); }
    this.renderAll(); renderStepper();
  },
  saveAll(){ for (const id of Object.keys(this.drafts)) this.save(id, true); this.save(this.sel, true); toast('All cards saved', 'ok'); },
  discard(){ this.drafts = {}; this.renderAll(); },
  add(kind){
    const n = CodeStore.d.rules.length + 1, r = {id:newId('c'), name:kind === 'free' ? `Free rule ${n}` : `Code rule ${n}`, on:true, src:kind === 'free' ? CS_NEW_FREE : CS_NEW_RULE};
    const items = CodeStore.items(); CodeStore.d.rules.push(r); CodeStore.d.order = [...items.map(x => x.id), r.id]; CodeStore.save();
    this.open(r.id); setTimeout(() => { $('#csName')?.select(); }, 50);
  },
  dup(id){
    const items = CodeStore.items(), i = items.findIndex(x => x.id === id); if (i < 0) return;
    if (items[i].type === 'rule'){ const c = clone(items[i].r); c.id = newId('r'); Rules.list.splice(Rules.list.indexOf(items[i].r) + 1, 0, c); Rules.save(); CodeStore.d.order.splice(i + 1, 0, 'rb:' + c.id); }
    else { const r = {...clone(items[i].r), id:newId('c'), name:items[i].r.name + ' (copy)', src:this.src(id)}; CodeStore.d.rules.push(r); CodeStore.d.order.splice(i + 1, 0, r.id); }
    CodeStore.save(); this.renderAll(); toast('Duplicated', 'ok');
  },
  async del(id){
    const it = CodeStore.items().find(x => x.id === id); if (!it) return;
    if (!(await modal({title:`Delete “${it.type === 'code' ? it.r.name : rbName(it.r)}”?`, text:it.type === 'rule' ? 'This deletes the Rule Builder condition too.' : 'This code card will be gone.', ok:'Delete', danger:true}))) return;
    if (it.type === 'rule'){ Rules.list = Rules.list.filter(x => x !== it.r); Rules.save(); } else CodeStore.d.rules = CodeStore.d.rules.filter(x => x !== it.r);
    CodeStore.d.order = CodeStore.d.order.filter(x => x !== id); delete this.drafts[id]; CodeStore.save();
    if (this.sel === id) this.sel = 'default'; this.renderAll(); renderStepper();
  },
  toggle(id){
    const it = CodeStore.items().find(x => x.id === id); if (!it) return;
    it.r.on = it.r.on === false; if (it.type === 'rule') Rules.save(); else CodeStore.save();
    if (this.rt) this.reboot(); this.renderAll(); renderStepper();
  },
  convert(id){
    const items = CodeStore.items(), i = items.findIndex(x => x.id === id); if (i < 0 || items[i].type !== 'rule') return;
    const rr = items[i].r, r = {id:newId('c'), name:rbName(rr).slice(0, 40), on:true, src:ruleToCode(rr)};
    rr.on = false; Rules.save(); CodeStore.d.rules.push(r); CodeStore.d.order.splice(i + 1, 0, r.id); CodeStore.save();
    this.open(r.id); toast('Converted. The Rule Builder card is kept, switched off.', 'ok');
  },
  convertAll(){
    const rb = CodeStore.items().filter(x => x.type === 'rule' && x.r.on !== false);
    if (!rb.length){ toast(Rules.list.length ? 'All your Rule Builder conditions are already switched off' : 'You have no Rule Builder conditions yet', 'warn'); return; }
    for (const it of rb) this.convert(it.id);
    toast(`Converted ${rb.length} condition${rb.length > 1 ? 's' : ''} to code`, 'ok');
  },
  move(from, to){
    const o = CodeStore.items().map(x => x.id), i = o.indexOf(from); if (i < 0 || from === to) return;
    o.splice(i, 1); const j = to === null ? o.length : o.indexOf(to); o.splice(j < 0 ? o.length : j, 0, from);
    CodeStore.d.order = o; CodeStore.save(); if (this.rt) this.reboot(); this.renderList();
  },
  async template(k){
    const T = CS_TEMPLATES[k]; if (!T) return;
    if (!(await modal({title:`Add “${T.name}”?`, text:`Adds ${T.rules.length} code cards, and sets the Default card to <code>${esc(T.def)}</code>. Your other cards stay.`, ok:'Add cards'}))) return;
    const d = CodeStore.d;
    d.def = T.def + '\n'; delete this.drafts.default;
    const ids = T.rules.map(([name, src]) => { const r = {id:newId('c'), name, on:true, src}; d.rules.push(r); return r.id; });
    d.order = [...CodeStore.items().map(x => x.id).filter(x => !ids.includes(x)), ...ids];
    CodeStore.save(); this.open(ids[0]); toast(`${T.name} added: change "object_name"s to your own objects`, 'ok');
  },
  check(){
    if (this.sel && !this.sel.startsWith('rb:')){ const v = CSEditor.get(); if (v !== this.saved(this.sel)) this.drafts[this.sel] = v; }
    const all = [...CodeStore.items().filter(x => x.r.on !== false).map(x => x.id), 'default'];
    let errs = 0, warns = 0, first = null;
    for (const id of all){ for (const d of this.lint(id)){ if (d.sev === 'error'){ errs++; first = first || {id, d}; } else warns++; } }
    this.say(errs ? 'error' : 'ok', errs ? `Check: ${errs} problem${errs > 1 ? 's' : ''}${warns ? `, ${warns} warning${warns > 1 ? 's' : ''}` : ''}. First: ${this.cardName(first.id)}, line ${first.d.line}: ${first.d.msg}` : `Check: all ${all.length} cards look good${warns ? ` (${warns} warning${warns > 1 ? 's' : ''})` : ''}${this.dirty() ? '. Remember to Save.' : ''}`);
    if (first) this.open(first.id, first.d.line); else this.renderAll();
    this.tab = 'console'; this.renderTools();
    return !errs;
  },
  async test(){
    if (this.testing){ this.testing = false; this.halt(); this.say('info', 'Test stopped'); this.renderAll(); return; }
    if (this.dirty() && await modal({title:'Save before testing?', text:'Test runs your <b>saved</b> cards. Save your changes first?', ok:'Save all & test', cancel:'Test saved version'})) this.saveAll();
    if (!Brain.model) toast('No trained AI yet: see() will always be false', 'warn');
    if (Source.kind === 'none') toast('No camera: the AI sees nothing', 'warn');
    this.armed = false; this.testing = true; this.rt = null; this.tab = 'tick'; this.renderAll();
  },
  async run(){
    if (this.dirty() && await modal({title:'Save before running?', text:'The robot runs your <b>saved</b> cards. Save your changes first?', ok:'Save all & run', cancel:'Run saved version'})) this.saveAll();
    const rt = this.makeRt(); if (!rt.ok){ const e = rt.firstError(); toast(`Fix the code first: ${this.cardName(e.cardId)}, line ${e.line}`, 'bad'); this.open(e.cardId, e.line); return; }
    this.testing = false; this.rt = null; this.armed = true;
    toast(Mission.state === 'idle' ? 'Code is armed: it drives when the mission starts (or switch on Practise)' : 'Code is armed', 'ok');
    Page.set('mission');
  },
  setMode(m){
    if (m === 'code' && !csCfg().enabled){ toast('The organisers switched Code mode off for this event', 'warn'); return; }
    if (['search', 'reveal', 'run'].includes(Mission.state)){ toast('Finish the mission before switching mode', 'warn'); return; }
    CodeStore.d.mode = m; CodeStore.save(); if (m !== 'code') this.kill('Switched to Rule Builder');
    Rules.form = null; renderRules(); this.renderAll(); renderStepper();
  },
  exportJSON(){
    if (this.dirty()) toast('Unsaved changes are not in the file: Save first', 'warn');
    const d = CodeStore.d, data = {app:'cognoscript', v:1, team:S.team || '', at:new Date().toISOString(), mode:d.mode, setup:d.setup, def:d.def, rules:d.rules, order:d.order, ruleBuilder:Rules.list};
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type:'application/json'}));
    a.download = `${(S.team || 'team').replace(/[^\w-]+/g, '_')}-rules.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  importJSON(){
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = async () => {
      try {
        const f = inp.files[0]; if (!f) return; const j = JSON.parse(await f.text());
        if (j.app !== 'cognoscript' || !Array.isArray(j.rules)) throw new Error('not a rules file');
        if (!(await modal({title:'Replace your rules?', text:`This file has <b>${j.rules.length} code cards</b>${Array.isArray(j.ruleBuilder) ? ` and <b>${j.ruleBuilder.length} Rule Builder conditions</b>` : ''}. They replace the ones on this device.`, ok:'Replace', danger:true}))) return;
        const d = CodeStore.d; d.setup = String(j.setup ?? ''); d.def = String(j.def ?? 'stop()\n');
        d.rules = j.rules.filter(r => r && typeof r.src === 'string').map(r => ({id:String(r.id || newId('c')), name:String(r.name || 'Code rule').slice(0, 40), on:r.on !== false, src:r.src}));
        d.order = Array.isArray(j.order) ? j.order.map(String) : [];
        if (Array.isArray(j.ruleBuilder)){ Rules.list = j.ruleBuilder.map(migrateRule); Rules.save(); }
        CodeStore.save(); this.drafts = {}; this.sel = 'default'; renderRules(); this.renderAll(); renderStepper(); toast('Rules imported', 'ok');
      } catch (e){ toast('That file could not be read: ' + e.message, 'bad'); }
    };
    inp.click();
  },

  /* ---------- rendering ---------- */
  renderAll(){
    const on = this.on(), p = $('#pRules'); if (!p) return;
    p.classList.toggle('code', on);
    $$('#csMode [data-m]').forEach(b => { b.classList.toggle('on', b.dataset.m === (on ? 'code' : 'rules')); if (b.dataset.m === 'code') b.disabled = !csCfg().enabled; });
    $('#csMode').title = csCfg().enabled ? '' : 'The organisers switched Code mode off';
    const ph = $('#pRules .phead p'); if (ph){ ph.dataset.rb = ph.dataset.rb || ph.innerHTML; ph.innerHTML = on ? 'Write your rules as <b>CognoScript</b> code. Each card is one rule; the <b>top</b> rule that drives wins. Test them live with the camera before you run them on the robot.' : ph.dataset.rb; }
    if (!on) return;
    $('#rTag').textContent = `${CodeStore.items().filter(x => x.r.on !== false).length} code rules on`;
    CSEditor.mount($('#csCM')).then(() => this.renderEditor());
    this.renderList(); this.renderTools(); this.renderStat();
  },
  renderEditor(){
    const id = this.sel, rb = id.startsWith('rb:'), it = CodeStore.items().find(x => x.id === id);
    if (id !== 'default' && !it){ this.sel = CodeStore.items()[0]?.id || 'default'; return this.renderEditor(); }
    if (CSEditor.get() !== this.src(id) || CSEditor.cur !== id){ CSEditor.set(this.src(id), rb); CSEditor.cur = id; CSEditor.fired([]); }
    const nm = $('#csName'); nm.value = id === 'setup' ? 'Variables & setup' : id === 'default' ? 'Default (when no rule drives)' : it.type === 'code' ? it.r.name : rbName(it.r);
    nm.readOnly = id === 'setup' || id === 'default' || rb;
    $('#csKind').innerHTML = rb ? `<span class="csb rule">Rule</span>` : id === 'setup' || id === 'default' ? `<span class="csb pin">${id === 'setup' ? 'Runs once' : 'Fallback'}</span>` : `<span class="csb code">Code</span>`;
    $('#csSave').hidden = rb; $('#csConv1').hidden = !rb;
    $('#csHint').innerHTML = icon(rb ? 'i-eye' : id === 'setup' ? 'i-list' : id === 'default' ? 'i-flag' : 'i-rules') + '<span>' + (rb ? `This is a <b>Rule Builder</b> card shown as code (read-only). <b>Convert to code</b> to edit it here.` : id === 'setup' ? `Make a variable by writing a name and a starting value, one per line: <code>cones = 0</code> · <code>mode = "normal"</code> · <code>parked = false</code>. Or use <b>Add variable</b> in the Variables tab. Runs once at the start; every rule can use them. UPPER/lower case does not matter.` : id === 'default' ? `Drives the robot only when <b>no rule above</b> called a motor action this tick, e.g. <code>forward()</code> or <code>stop()</code>.` : `<code>when:</code> one condition, <code>do:</code> what to do. Or write plain <code>if</code> / <code>elif</code> / <code>else</code> code. <kbd>Ctrl</kbd>+<kbd>S</kbd> saves.`) + '</span>';
    this.renderTop();
  },
  renderTop(){
    const t = $('#csTest'), r = $('#csRun'), st = $('#csRunSt');
    t.classList.toggle('on', this.testing); t.innerHTML = `${icon(this.testing ? 'i-stop' : 'i-eye')}${this.testing ? 'Stop test' : 'Test'}`;
    r.classList.toggle('on', this.armed);
    st.className = 'csrunst ' + (this.testing ? 'test' : this.armed ? (this.rt ? 'live' : 'armed') : this.rtErr ? 'err' : '');
    st.innerHTML = this.testing ? `<i></i>TEST · motors off` : this.armed ? (this.rt ? '<i></i>RUNNING on the robot' : '<i></i>ARMED · runs in the mission') : this.rtErr ? `${icon('i-warn')}Paused by an error` : 'Not running';
  },
  item(it, i){
    const id = it.id, code = it.type === 'code', name = code ? it.r.name : rbName(it.r), on = it.r.on !== false;
    const diags = this.lint(id), err = diags.find(d => d.sev === 'error'), rte = this.rtErr?.cardId === id ? this.rtErr : null;
    const e = rte || err, first = (this.src(id).split('\n').find(l => l.trim() && !l.trim().startsWith('#') && !/^(when|do)\s*:/.test(l.trim())) || '').trim();
    return `<div class="csc ${this.sel === id ? 'sel' : ''} ${on ? '' : 'off'} ${this.dirty(id) ? 'dirty' : ''}" draggable="true" data-id="${esc(id)}" style="--i:${i}">
      <span class="csgrip" title="Drag to change the order">${icon('i-list')}</span><span class="csnum">${i + 1}</span>
      <div class="grow" data-open="${esc(id)}"><b>${esc(name)}<span class="csdot" title="Unsaved changes"></span></b><small><span class="csb ${code ? 'code' : 'rule'}">${code ? 'Code' : 'Rule'}</span><code>${esc(first.slice(0, 60))}</code></small>
      ${e ? `<button class="cserr" data-jump="${esc(id)}" data-line="${e.line || 1}" title="${esc(e.msg)}">${icon('i-warn')}Line ${e.line || '?'}: ${esc(e.msg.length > 58 ? e.msg.slice(0, 56) + '…' : e.msg)}</button>` : ''}</div>
      <span class="toggle ${on ? 'on' : ''}" data-tog="${esc(id)}" role="switch" title="On / off"></span>
      <div class="csacts">${code ? `<button class="ibtn" data-open="${esc(id)}" title="Edit" aria-label="Edit">${icon('i-edit')}</button>` : `<button class="ibtn" data-conv="${esc(id)}" title="Convert to code" aria-label="Convert to code">${icon('i-code')}</button>`}<button class="ibtn" data-dup="${esc(id)}" title="Duplicate" aria-label="Duplicate">${icon('i-copy')}</button><button class="ibtn danger" data-del="${esc(id)}" title="Delete" aria-label="Delete">${icon('i-trash')}</button></div></div>`;
  },
  pin(id){
    const n = id === 'setup' ? this.vars().length : 0, e = this.lint(id).find(d => d.sev === 'error') || (this.rtErr?.cardId === id ? this.rtErr : null);
    return `<div class="csc pin ${id} ${this.sel === id ? 'sel' : ''} ${this.dirty(id) ? 'dirty' : ''}" data-id="${id}" data-open="${id}">
      <span class="csri">${icon(id === 'setup' ? 'i-list' : 'i-flag')}</span>
      <div class="grow"><b>${id === 'setup' ? 'Variables &amp; setup' : 'Default'}<span class="csdot"></span></b><small>${id === 'setup' ? `runs once at the start · ${n} variable${n === 1 ? '' : 's'}${n ? ': ' + esc(this.vars().slice(0, 4).join(', ')) : ''}` : `when no rule drives · <code>${esc((this.src('default').split('\n').find(l => l.trim() && !l.trim().startsWith('#')) || 'nothing').trim().slice(0, 40))}</code>`}</small>
      ${e ? `<button class="cserr" data-jump="${id}" data-line="${e.line || 1}">${icon('i-warn')}Line ${e.line || '?'}: ${esc(e.msg.slice(0, 56))}</button>` : ''}</div></div>`;
  },
  renderList(){
    const items = CodeStore.items(), on = items.filter(x => x.r.on !== false).length;
    $('#rCount').textContent = `${on} on`;
    $('#csList').innerHTML = `<div class="csprio">${icon('i-arrowdown')}<span><b>Top rule wins.</b> Each tick every rule runs top to bottom; the first one that calls a motor action drives the robot.</span></div>`
      + (items.length ? items.map((it, i) => this.item(it, i)).join('') : '<div class="gempty">No rules yet. Tap <b>New code rule</b>, or load a template above the editor.</div>')
      + `<div class="csdrop" data-drop="end"></div>` + this.pin('default');
    this.renderLive();
  },
  /* live colours on the cards: grey idle, green flash = condition true, outline = driving now */
  renderLive(){
    const r = this.last, live = this.rt && r;
    $$('#csList .csc[data-id]').forEach(el => {
      const c = live ? r.cards[el.dataset.id] : null, ctrl = live && r.controller === el.dataset.id;
      el.classList.toggle('fire', !!c?.fired); el.classList.toggle('ctrl', !!ctrl); el.classList.toggle('held', !!(ctrl && r.held));
    });
    if (live && r.cards[this.sel]){ const c = r.cards[this.sel]; CSEditor.fired(c.lines, r.controller === this.sel ? c.motor?.line : 0); }
    else CSEditor.fired([]);
    this.renderStat(); this.renderTop();
    if (this.tab === 'vars' || this.tab === 'tick') this.renderTools();
    if (Page.cur === 'mission') Rules.renderBar();
  },
  cmdText(c){
    if (!c) return 'nothing (no rule drives, Default is empty)';
    if (c.kind === 'seq') return `${c.name || 'a sequence'} (${c.steps.length} moves, ${c.secs} s)`;
    const t = c.kind === 'stop' ? (c.untilSee ? `stop until it sees ${c.untilSee}` : c.untilGone ? `stop until ${c.untilGone} is gone` : `stop${c.secs ? ` for ${c.secs} s` : ''}`)
      : c.kind === 'left' || c.kind === 'right' ? `turn ${c.kind} ${c.deg}°` : `${c.kind.replace('_', ' ')} at ${c.speed}%${c.capped ? ' (capped)' : ''}${c.secs ? ` for ${c.secs} s` : ''}`;
    return (c.name && !['stop until gone', 'stop until seen'].includes(c.name) ? `${c.name}${c.part ? ' ' + c.part : ''} · ` : '') + t;
  },
  renderStat(){
    const el = $('#csStat'); if (!el) return;
    const r = this.last, diags = this.sel ? this.lint(this.sel) : [];
    let h = '';
    if (this.rt && r){
      const who = r.controller ? this.cardName(r.controller) : '';
      h = `<div class="csnow ${this.testing ? 'test' : ''}">${icon(this.testing ? 'i-eye' : 'i-robot')}<span>${this.testing ? 'Would' : this.manual ? 'You are driving (keys win) · code wants to' : 'Now'}: <b>${esc(this.cmdText(r.cmd))}</b>${who ? ` · by <b>${esc(who)}</b>${r.held ? ` (timed, ${r.busyLeft} s left)` : ''}` : ''}</span><small>AI: ${Engine.cur ? `${esc(Engine.cur.name)} ${Math.round((Engine.res?.conf || 0)*100)}%` : 'nothing'}</small></div>`;
    }
    const re = this.rtErr && this.rtErr.cardId === this.sel ? this.rtErr : null;
    if (re) h += `<button class="csrterr" data-goto="${re.line || 1}">${icon('i-warn')}<span><b>Stopped while running · Line ${re.line || '?'}:</b> ${esc(re.msg)}. Fix it, Save, then Test or Run again.</span></button>`;
    h += diags.length ? `<div class="csdiags">${diags.slice(0, 4).map(d => `<button class="csdg ${d.sev}" data-goto="${d.line}">${icon('i-warn')}<span><b>Line ${d.line}:</b> ${esc(d.msg)}</span></button>`).join('')}${diags.length > 4 ? `<small class="hint">+${diags.length - 4} more</small>` : ''}</div>`
      : `<div class="csok">${icon('i-check')}No problems in this card${this.dirty(this.sel) ? ' · <b>not saved yet</b>' : ''}</div>`;
    if (el.dataset.h !== h){ el.dataset.h = h; el.innerHTML = h; }
  },
  renderTools(){
    const el = $('#csToolsBody'); if (!el) return;
    if (this.tab === 'vars') this.tab = 'console';
    $$('#csTabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === this.tab));
    const r = this.last; let h = '';
    if (this.tab === 'console'){
      h = this.log.length ? this.log.slice(-120).map(l => `<div class="csl ${l.kind}">${l.t ? `<span class="t">${(+l.t).toFixed(1)}s</span>` : '<span class="t"></span>'}${l.card ? `<button class="c" data-jump="${esc(l.card)}" data-line="${l.line || 1}">${esc(this.cardName(l.card))}${l.line ? ':' + l.line : ''}</button>` : ''}<span>${esc(l.text)}</span></div>`).join('') : '<div class="gempty">Messages from <code>print()</code>, warnings and errors show here.</div>';
    } else if (this.tab === 'tick'){
      h = r && this.rt ? `<div class="cstick">${[...CodeStore.items().filter(x => x.r.on !== false), {id:'default'}].map(it => { const c = r.cards[it.id] || {}, ctrl = r.controller === it.id;
        return `<div class="${ctrl ? 'ctrl' : c.fired ? 'fire' : ''}"><button class="c" data-jump="${esc(it.id)}" data-line="${c.motor?.line || c.lines?.[0] || 1}">${esc(this.cardName(it.id))}</button><span>${ctrl ? `${icon('i-robot')}<b>drives: ${esc(this.cmdText(r.cmd))}</b>` : c.motor ? `wanted ${esc(this.cmdText(c.motor))}, but a higher rule${r.held ? ' (or a timed action)' : ''} wins` : c.fired ? 'condition true · no motor action' : 'not true'}${c.lines?.length ? ` <small class="hint">lines ${c.lines.join(', ')}</small>` : ''}</span></div>`; }).join('')}</div>` : '<div class="gempty">Press <b>Test</b> to see which rule fires each tick, live from the camera (motors stay off).</div>';
    } else {
      const B = window.CognoScript.BUILTINS, groups = {};
      for (const [k, b] of Object.entries(B)) (groups[b.group] = groups[b.group] || []).push([k, b]);
      h = `<details class="csref" open><summary>Syntax</summary><pre>if see("cone") and count("cone") &gt;= 3:
    turn_left(90)
elif between("School zone", "School zone end"):
    forward(30)
elif not see("cone") or sensor("front") &lt; 20:
    stop(1)
else:
    forward()
repeat 3:              # up to 20 times
    beep(1)
# compare: == != &lt; &gt; &lt;= &gt;=   maths: + - * / %   words: and or not
# no variables: functions remember things for you (count, between, last_seen, seen_ever, elapsed)</pre></details>`
        + Object.entries(groups).map(([g, l]) => `<details class="csref" ${g === 'Perception' || g === 'Move' ? 'open' : ''}><summary>${esc(g)}${['Stop', 'Move', 'Speed'].includes(g) ? ' <small class="hint">(motor actions: top rule wins)</small>' : g === 'Zones' ? ' <small class="hint">(auto_zone and parking_mode turn the keyboard OFF)</small>' : ''}</summary>${l.map(([k, b]) => `<div class="csfn"><button data-ins="${esc(b.sig)}" title="Insert">${esc(b.sig)}</button><span>${esc(b.doc)}${b.motor ? ' <i class="csb code">motor</i>' : ''}</span></div>`).join('')}</details>`).join('')
        + `<details class="csref"><summary>Sensors</summary>${Object.entries(CS_SENSORS).map(([k, s]) => `<div class="csfn"><button data-ins='sensor("${k}")'>sensor("${k}")</button><span>${esc(s.doc)}${s.coded() ? '' : ' · <i>not in Code yet</i>'}</span></div>`).join('')}</details>`;
    }
    if (el.dataset.h !== h){ const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 8; el.dataset.h = h; el.innerHTML = h; if (this.tab === 'console' && atEnd) el.scrollTop = el.scrollHeight; }
  },
  /* the mode bar on the Mission page while Code mode is on */
  renderBar(el){
    const r = this.last, live = this.rt && r, z = this.zoneLock;
    const stop = `<button class="btn btn--sm btn--danger" id="csKill">${icon('i-stop')}STOP <kbd>Space</kbd></button>`;
    let cls = 'idle', head, right = '', sub = '';
    if (!this.armed){ head = `${icon('i-code')}<b>CODE MODE · not running</b><span>press Run on the Conditions page to arm your code</span>`; right = `<button class="btn btn--sm" id="csArm">${icon('i-play')}Run code</button>`; }
    else if (!live){ head = `${icon('i-code')}<b>CODE ARMED</b><span>${Mission.state === 'idle' ? 'it drives when the mission starts (or switch on Practise)' : Mission.state === 'reveal' ? 'memorise the mission' : 'starting…'}</span>`; right = (Mission.state === 'idle' ? `<label class="tgl">Practise now<span class="toggle ${S.practice ? 'on' : ''}" id="practT" role="switch"></span></label>` : '') + stop; }
    else {
      const who = r.controller ? this.cardName(r.controller) : '';
      cls = z ? 'auto' : this.manual ? 'man' : r.cmd?.kind === 'stop' ? 'stop' : 'turn';
      head = z ? `${icon('i-lock')}<b>AUTONOMOUS ZONE · ${esc(z.name)}</b><span>keyboard locked · ${esc(this.cmdText(r.cmd))}${who ? ` · ${esc(who)}` : ''}</span>`
        : this.manual ? `${icon('i-key')}<b>MANUAL · you drive</b><span>your keys win · code paused for the motors</span>`
        : `${icon('i-code')}<b>CODE · ${esc(this.cmdText(r.cmd))}</b><span>${who ? `by ${esc(who)}` : 'no rule fired'}${r.held ? ` · ${r.busyLeft} s left` : ''}</span>`;
      right = stop;
      const vars = Object.entries(r.vars || {}).slice(0, 5).map(([k, v]) => `${esc(k)} = ${esc(window.CognoScript.show(v))}`).join(' · ');
      sub = vars ? `Variables: ${vars}` : '';
    }
    const html = `<div class="mb-l">${head}</div>${right ? `<div class="mb-r">${right}</div>` : ''}${sub ? `<div class="mb-s">${sub}</div>` : ''}`;
    if (el.dataset.k !== cls + html){ el.dataset.k = cls + html; el.className = 'panel modebar ' + cls; el.innerHTML = html;
      $('#csKill')?.addEventListener('click', () => this.kill('STOP pressed'));
      $('#csArm')?.addEventListener('click', () => { const rt = this.makeRt(); if (!rt.ok){ toast('Fix the code first (Conditions page)', 'bad'); return; } this.armed = true; this.renderAll(); Rules.renderBar(); });
      $('#practT')?.addEventListener('click', () => { S.practice = !S.practice; saveS(); toast(S.practice ? 'Practice: your code drives while you practise' : 'Practice off', 'ok'); if (!S.practice) this.halt(); el.dataset.k = ''; Rules.renderBar(); }); }
  },

  /* ---------- events (once) ---------- */
  keys:new Set(),
  init(){
    CSEditor.onChange = src => this.edited(src);
    const keyName = e => ({ArrowUp:'up', ArrowDown:'down', ArrowLeft:'left', ArrowRight:'right', Shift:'shift', ' ':'space'}[e.key] || e.key.toLowerCase());
    const typing = e => e.target.closest?.('input,textarea,select,.cm-editor,[contenteditable="true"]');
    document.addEventListener('keydown', e => {
      if (!typing(e)) this.keys.add(keyName(e));
      if (e.code === 'Space' && !typing(e) && this.on() && (this.rt || this.armed || this.testing) && View.cur === 'app' && (Page.cur === 'mission' || this.testing)){ e.preventDefault(); e.stopImmediatePropagation(); this.kill('Space pressed'); }
    }, true);
    document.addEventListener('keyup', e => this.keys.delete(keyName(e)), true);
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('beforeunload', e => { if (this.dirty()){ e.preventDefault(); e.returnValue = ''; } });
    $('#csMode').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (b && !b.disabled) this.setMode(b.dataset.m); });
    $('#csSave').onclick = () => this.save();
    $('#csCheck').onclick = () => this.check();
    $('#csTest').onclick = () => this.test();
    $('#csRun').onclick = () => this.run();
    $('#csStop').onclick = () => this.kill('Stop pressed');
    $('#csConv1').onclick = () => this.convert(this.sel);
    $('#csConvAll').onclick = () => this.convertAll();
    $('#csTpl').onchange = e => { const v = e.target.value; e.target.value = ''; if (v) this.template(v); };
    $('#csNew').onclick = () => this.add('when');
    $('#csNewFree').onclick = () => this.add('free');
    $('#csExport').onclick = () => this.exportJSON();
    $('#csImport').onclick = () => this.importJSON();
    $('#csName').addEventListener('change', () => { const r = CodeStore.rule(this.sel); const v = $('#csName').value.trim(); if (r && v){ r.name = v.slice(0, 40); CodeStore.save(); this.renderList(); } });
    $('#csTabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b){ this.tab = b.dataset.tab; this.renderTools(); } });
    $('#csClear').onclick = () => { this.log = []; this.renderTools(); };
    const jump = e => { const j = e.target.closest('[data-jump]'); if (j){ e.stopPropagation(); this.open(j.dataset.jump, +j.dataset.line || 1); return true; } return false; };
    $('#csToolsBody').addEventListener('click', e => {
      if (jump(e)) return;
      const ins = e.target.closest('[data-ins]'); if (ins && CSEditor.view && !this.sel.startsWith('rb:')){ const v = CSEditor.view, p = v.state.selection.main; v.dispatch({changes:{from:p.from, to:p.to, insert:ins.dataset.ins}}); v.focus(); }
    });
    $('#csStat').addEventListener('click', e => { const g = e.target.closest('[data-goto]'); if (g) CSEditor.goto(+g.dataset.goto); });
    const list = $('#csList');
    list.addEventListener('click', e => {
      if (jump(e)) return;
      const g = s => e.target.closest(s);
      if (g('[data-tog]')) this.toggle(g('[data-tog]').dataset.tog);
      else if (g('[data-dup]')) this.dup(g('[data-dup]').dataset.dup);
      else if (g('[data-del]')) this.del(g('[data-del]').dataset.del);
      else if (g('[data-conv]')) this.convert(g('[data-conv]').dataset.conv);
      else if (g('[data-open]')) this.open(g('[data-open]').dataset.open);
      else if (g('.csc[data-id]')) this.open(g('.csc[data-id]').dataset.id);
    });
    /* drag to reorder (order = priority) */
    let drag = null;
    list.addEventListener('dragstart', e => { const c = e.target.closest('.csc[draggable="true"]'); if (!c) return; drag = c.dataset.id; c.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', drag); } catch {} });
    list.addEventListener('dragend', () => { drag = null; $$('#csList .drag,#csList .over').forEach(x => x.classList.remove('drag', 'over')); });
    list.addEventListener('dragover', e => { if (!drag) return; const c = e.target.closest('.csc[draggable="true"],.csdrop'); if (!c) return; e.preventDefault(); $$('#csList .over').forEach(x => x.classList.remove('over')); c.classList.add('over'); });
    list.addEventListener('drop', e => { if (!drag) return; e.preventDefault(); const c = e.target.closest('.csc[draggable="true"],.csdrop'); if (!c) return; this.move(drag, c.dataset.drop === 'end' ? null : c.dataset.id); drag = null; });
    this.loop();
  },
  /* leaving the Conditions page with unsaved cards */
  async askLeave(p){
    const n = Object.keys(this.drafts).filter(k => this.dirty(k)).length;
    const ok = await modal({title:'Save your code?', text:`<b>${n} card${n > 1 ? 's have' : ' has'}</b> unsaved changes. The robot only uses saved cards.`, ok:'Save all', cancel:'Keep editing', extra:'<button class="btn btn--ghost" id="csLeaveNo" style="margin-top:.6rem">Leave without saving</button>', onOpen:m => { m.querySelector('#csLeaveNo').onclick = () => { this.leaveOk = true; m._close(false); Page.set(p); this.leaveOk = false; }; }});
    if (ok){ this.saveAll(); Page.set(p); }
  }
};

/* =====================================================================
   ADMIN · Code mode settings
   ===================================================================== */
function renderCsAdmin(){
  const el = $('#sCode'); if (!el) return;
  const c = {...CS_DEF, ...(LS.get('adm.cs', null) || {})};
  el.innerHTML = `<div class="csadm">
    <label class="csadm-on"><input type="checkbox" data-cs="enabled" ${c.enabled ? 'checked' : ''}><span><b>Allow Code mode</b><small>Teams can write CognoScript rules on the Conditions page</small></span></label>
    <label class="field">Score multiplier for Code mode<input class="inp" type="number" step="0.1" min="1" max="5" data-cs="mult" value="${c.mult}"><small class="hint">Only when the team finishes the mission (END QR) in Code mode</small></label>
    <label class="field">Minimum confidence for see()<input class="inp" type="number" step="0.05" min="0.1" max="0.99" data-cs="minConf" value="${c.minConf}"></label>
    <label class="field">Ticks per second<input class="inp" type="number" step="1" min="2" max="30" data-cs="rate" value="${c.rate}"></label>
    <label class="field">Turn calibration (ms per degree)<input class="inp" type="number" step="0.5" min="0" max="60" data-cs="msPerDeg" value="${c.msPerDeg}"><small class="hint">0 = each team's own Q/E calibration (Step 3)</small></label>
    <label class="field">Steps per tick (budget)<input class="inp" type="number" step="500" min="500" max="50000" data-cs="budget" value="${c.budget}"></label>
  </div><p class="hint" style="margin-top:.6rem">These go into the mission START QR, so every team's laptop uses them. Print the <b>AUTO ZONE</b> and <b>ZONE EXIT</b> cards from a mission's QR cards: scanning AUTO ZONE locks the keyboard so only the team's code drives, until ZONE EXIT.</p>`;
  el.oninput = e => {
    const i = e.target.closest('[data-cs]'); if (!i) return;
    const cur = {...CS_DEF, ...(LS.get('adm.cs', null) || {})}, k = i.dataset.cs;
    if (k === 'enabled') cur.enabled = i.checked;
    else { const v = +i.value; if (!isFinite(v)) return; cur[k] = clamp(v, +i.min, +i.max); }
    LS.set('adm.cs', cur); CodeMode.renderAll();
  };
}
/* START QR field: cs=enabled~mult~minConf~rate~msPerDeg~budget */
const csQR = () => { const c = {...CS_DEF, ...(LS.get('adm.cs', null) || {})}; return `${c.enabled ? 1 : 0}~${c.mult}~${c.minConf}~${c.rate}~${c.msPerDeg}~${c.budget}`; };
function csParseQR(s){
  if (!s) return null; const p = String(s).split('~').map(Number);
  if (p.length < 4 || p.some(x => !isFinite(x))) return null;
  return {enabled:p[0] === 1, mult:clamp(p[1], 1, 5), minConf:clamp(p[2], .1, .99), rate:clamp(p[3], 2, 30), msPerDeg:clamp(p[4] || 0, 0, 60), budget:clamp(p[5] || 5000, 500, 50000)};
}
