'use strict';
/* Cogno AI-Vision Mission · mission (Step 5), sounds, stage overlay */
/* =====================================================================
   MISSION (Step 3)
   QR:  CQ2|START|id=M01|t=City tour|show=20|limit=300|peek=1|cap=key|tasks=School;push:Park>City Central;Hospital|rules=No touching~Stay on track|url=https://…
        CQ2|END|id=M01        CQ2|CP|name=School
   ===================================================================== */
function parseQR(text){
  const p = String(text || '').trim().split('|'); if (!/^CQ[12]$/.test(p[0]) || !p[1]) return null;
  const o = {kind:p[1].toUpperCase()};
  for (const kv of p.slice(2)){ const i = kv.indexOf('='); if (i > 0) o[kv.slice(0, i).trim().toLowerCase()] = kv.slice(i + 1).trim(); }
  if (o.kind === 'START'){
    o.show = clamp(+o.show || 20, 3, 300); o.limit = clamp(+o.limit || 300, 20, 3600); o.id = o.id || 'M?'; o.title = o.t || '';
    o.peek = o.peek !== '0'; o.cap = o.cap === 'auto' ? 'auto' : 'key';
    o.rules = (o.rules || '').split('~').map(s => s.trim()).filter(Boolean);
    o.tasks = (o.tasks || '').split(';').map(s => s.trim()).filter(Boolean).map(s => { const m = /^push\s*:\s*(.+?)\s*>\s*(.+)$/i.exec(s); return m ? {type:'push', from:m[1], to:m[2]} : {type:'cap', obj:s}; });
    o.route = (o.route || '').split(';').map(s => s.trim()).filter(Boolean).map(s => ({name:s.replace(/^!/, '').trim(), sign:s.startsWith('!')}));
    o.cs = csParseQR(o.cs);
    if (!o.tasks.length) return null;
  }
  return o;
}
function buildStart(m, withUrl){
  const tasks = m.steps.map(s => s.type === 'push' ? `push:${clean(s.from)}>${clean(s.to)}` : clean(s.obj)).join(';');
  const url = withUrl ? (LS.get('adm.url', '') || '').trim() : '';
  return `CQ2|START|id=${clean(m.id)}|t=${clean(m.title)}|show=${m.show}|limit=${m.limit}|peek=${m.peek ? 1 : 0}|cap=${m.cap}|tasks=${tasks}` + (m.route?.length ? `|route=${m.route.map(x => (x.sign ? '!' : '') + clean(x.name)).join(';')}` : '') + (m.rules.length ? `|rules=${m.rules.map(clean).join('~')}` : '') + (url ? `|url=${url.replace(/\|/g, '')}` : '') + `|cs=${csQR()}`;
}
const Mission = {
  state:'idle', m:null, t0:0, sT0:0, searchSec:0, revealEnd:0, remaining:0, captures:[], peeks:0, peekUntil:0, endQR:false, reason:'', judge:{push:{}}, run:null, tickT:0, lastAuto:0, awaitCP:null,
  scanning(){ return this.state === 'search' || this.state === 'run'; },
  start(){
    if (Source.kind === 'none'){ toast('Turn on a camera first', 'warn'); return; }
    if (!Brain.model){ toast('Train the model first (Step 5)', 'warn'); return; }
    S.team = ($('#teamIn')?.value || S.team).trim(); saveS();
    if (!S.team){ toast('Type your team name first', 'warn'); $('#teamIn')?.focus(); return; }
    this.state = 'search'; this.sT0 = performance.now(); this.m = null;
    clearInterval(this.tickT); this.tickT = setInterval(() => this.tick(), 200);
    this.render(); renderMode(); beep(660, .1); toast('Go! Drive the robot to the START QR card', 'ok');
  },
  begin(m){
    this.searchSec = (performance.now() - this.sT0)/1000;
    const missing = m.tasks.filter(t => t.type === 'cap' && !Brain.model?.cls.some(c => norm(c.name) === norm(t.obj))).map(t => t.obj);
    if (missing.length) toast(`Your AI was not trained on: ${missing.join(', ')}`, 'bad');
    Object.assign(this, {m, captures:[], peeks:0, endQR:false, reason:'', judge:{push:{}}, run:null, awaitCP:null});
    Rules.startRun(m); this.rstats = Rules.stats;
    CodeMode.event = m.cs || null; CodeMode.zone(false, true);                  // this event's Code mode settings
    if (CodeStore.d.mode === 'code' && !csCfg().enabled) toast('Code mode is off for this event: your Rule Builder conditions are used', 'warn');
    this.runMode = CodeMode.on() ? 'code' : 'rules'; this.codeMult = this.runMode === 'code' ? csCfg().mult : 1;
    if (this.runMode === 'code' && !CodeMode.armed) toast('Code mode: your code is not armed. Press Run code in the bar.', 'warn');
    this.state = 'reveal'; this.revealEnd = performance.now() + m.show*1000; Drive.stopAll();
    this.render(); renderMode(); beep(880, .12);
  },
  startRun(){ this.state = 'run'; this.t0 = performance.now(); CodeMode.reboot(); this.remaining = this.m.limit; this.render(); renderMode(); beep(660, .1); setTimeout(() => beep(990, .15), 140); toast(`Mission hidden. Go!${this.m.cap === 'auto' ? '' : ' Press C at each target.'}`, 'ok'); },
  tick(){
    const now = performance.now(), ht = $('#hTimer');
    if (this.state === 'search'){
      const s = (now - this.sT0)/1000; ht.hidden = false; ht.classList.remove('low'); ht.textContent = fmtT(s);
      const el = $('#searchT'); if (el) el.textContent = fmtT(s);
    } else if (this.state === 'reveal'){
      const left = Math.max(0, (this.revealEnd - now)/1000), ring = $('#cRing');
      if (ring){ ring.style.strokeDashoffset = 100 - left/this.m.show*100; $('#cNum').textContent = Math.ceil(left); }
      if (left <= 0) this.startRun();
    } else if (this.state === 'run'){
      this.remaining = this.m.limit - (now - this.t0)/1000;
      const tt = fmtT(this.remaining), low = this.remaining <= 30;
      ht.hidden = false; ht.textContent = tt; ht.classList.toggle('low', low);
      const bt = $('#bigT'); if (bt){ bt.textContent = tt; bt.classList.toggle('low', low); }
      $('#mCards')?.classList.toggle('hide', now > this.peekUntil);
      if (this.remaining <= 0) this.finish(false, 'Time is up');
    }
    renderHud();
  },
  onQR(text){
    const q = parseQR(text);
    if (!q){ if (this.state === 'search') toast('That QR is not a mission card', 'warn'); return; }
    if (q.kind === 'START' && this.state === 'search'){ toast(`START found: mission ${q.id}`, 'ok'); this.begin(q); }
    else if (q.kind === 'CP' && this.state === 'run') this.onCheckpoint(q.name || '');
    else if (q.kind === 'AZ' && (this.state === 'run' || this.state === 'search')) CodeMode.onQR(q);
    else if (q.kind === 'END' && this.state === 'run'){ if (q.id && norm(q.id) !== norm(this.m.id)){ toast(`That END card is for mission ${q.id}`, 'warn'); return; } toast('END scanned · checking your captures', 'ok'); this.finish(true, 'END QR scanned'); }
  },
  /* C always takes the photo (near or far). The AI's best guess is the label; then the team must scan the checkpoint QR */
  capture(){
    if (this.state !== 'run') return;
    const f = proc; if (!f.width || Source.kind === 'none'){ toast('No camera picture to capture', 'warn'); return; }
    const r = Engine.res; let c = null, conf = 0, sure = false;
    if (r?.c){ c = r.c; conf = r.conf; sure = true; }
    else { const b = r?.list?.find(x => !x.c.bg); if (b){ c = b.c; conf = b.p*.5; } }
    const sh = document.createElement('canvas'); sh.width = f.width; sh.height = f.height; sh.getContext('2d').drawImage(f, 0, 0);
    const retake = this.awaitCP !== null, n = retake ? this.captures[this.awaitCP].n : this.captures.length + 1;
    const shot = {n, id:c?.id || null, label:c ? c.name : 'Not recognised', conf:+conf.toFixed(3), sure, why:sure ? '' : (r?.why || 'AI not ready'), t:+((performance.now() - this.t0)/1000).toFixed(1), img:sh.toDataURL('image/jpeg', .8), cp:null, cpState:'wait'};
    if (retake) this.captures[this.awaitCP] = shot; else { this.captures.push(shot); this.awaitCP = this.captures.length - 1; }
    Engine.lastQR = '';                                   // so a checkpoint card already in view is read straight away
    flashStage(); beep(1200, .06); flyToStrip(shot.img); this.lastAuto = performance.now();
    toast(`${retake ? 'Retaken' : 'Captured'}: ${shot.label}${sure ? '' : ' (not sure)'}. Now scan the checkpoint QR`, sure ? 'ok' : 'warn');
    setTimeout(() => this.renderLive(), 300);
  },
  onCheckpoint(name){
    if (this.awaitCP === null){ toast('Capture the object first (C), then scan its checkpoint QR', 'warn'); beep(220, .12); return; }
    const s = this.captures[this.awaitCP]; s.cp = name; s.cpState = norm(name) === norm(s.label) ? 'ok' : 'bad'; this.awaitCP = null;
    if (s.cpState === 'ok'){ toast(`Checkpoint ${name} ✓ matches the photo`, 'ok'); beep(990, .08); setTimeout(() => beep(1320, .1), 110); }
    else { toast(`Checkpoint is ${name}, but the AI saw ${s.label}. This capture will not count.`, 'bad'); beep(220, .2); }
    this.renderLive();
  },
  skipCP(){ if (this.awaitCP === null) return; this.captures[this.awaitCP].cpState = 'skip'; this.awaitCP = null; toast('Checkpoint skipped', 'warn'); this.renderLive(); },
  autoCapture(){ const c = Engine.cur; if (!c || this.awaitCP !== null || performance.now() - this.lastAuto < 4000 || this.captures.some(x => x.id === c.id) || (Engine.res?.conf || 0) < .75) return; this.capture(); },
  peek(){ if (this.state !== 'run') return; if (!this.m.peek){ toast('Peeking is switched off for this mission', 'warn'); return; } this.peeks++; this.peekUntil = performance.now() + 3000; toast(`Peek ${this.peeks} · ${PTS.peek} points`, 'warn'); },
  async cancel(){ if (await modal({title:'Stop searching?', text:'The mission has not started yet. You can start again any time.', ok:'Stop'})){ clearInterval(this.tickT); this.state = 'idle'; $('#hTimer').hidden = true; Drive.stopAll(); this.render(); renderMode(); renderHud(); } },
  async endNow(){ if (this.state === 'run' && await modal({title:'End the mission now?', text:'Without the END QR you lose the finish bonus and the time bonus.', ok:'End mission', danger:true})) this.finish(false, 'Ended by hand'); },
  finish(endQR, reason){
    clearInterval(this.tickT); this.tickT = 0;
    this.endQR = endQR; this.reason = reason; this.remaining = Math.max(0, this.m.limit - (performance.now() - this.t0)/1000);
    this.state = 'done'; $('#hTimer').hidden = true; Rules.clear(true); CodeMode.zone(false, true); CodeMode.halt(); Drive.stopAll();
    const ev = this.evaluate();
    this.run = {id:'run-' + Date.now(), at:Date.now(), team:S.team || 'Team', missionId:this.m.id, title:this.m.title, mission:this.m, searchSec:+this.searchSec.toFixed(1), duration:+(this.m.limit - this.remaining).toFixed(1), remaining:+this.remaining.toFixed(1), endQR, reason, peeks:this.peeks, captures:this.captures, judge:this.judge, rules:this.rstats, mode:this.runMode || 'rules', codeMult:this.codeMult || 1, codeRules:this.runMode === 'code' ? CodeStore.items().filter(x => x.r.on !== false).length : 0, score:ev.total};
    DB.put('runs', this.run).catch(e => console.warn(e));
    this.render(); renderMode(); renderHud(); if (ev.total > 0) confetti(); beep(endQR ? 1046 : 330, .25);
  },
  evaluate(){
    const m = this.m, caps = this.captures, J = this.judge;
    const exp = m.tasks.map((t, i) => ({...t, i})).filter(t => t.type === 'cap'), keys = exp.map(t => norm(t.obj));
    const ck = c => (c.cpState === 'bad' || !c.id) ? '\u0000' + c.n : norm(c.label);
    const first = new Map(); caps.forEach((c, j) => { const k = ck(c); if (!first.has(k)) first.set(k, j); });
    const pos = keys.map(k => first.has(k) ? first.get(k) : -1);
    const idx = pos.map((p, i) => i).filter(i => pos[i] >= 0), L = idx.map(() => 1), P = idx.map(() => -1);
    for (let a = 0; a < idx.length; a++) for (let b = 0; b < a; b++) if (pos[idx[b]] < pos[idx[a]] && L[b] + 1 > L[a]){ L[a] = L[b] + 1; P[a] = b; }
    let best = -1; L.forEach((v, i) => { if (best < 0 || v > L[best]) best = i; });
    const inOrder = new Set(); for (let i = best; i >= 0; i = P[i]) inOrder.add(idx[i]);
    const rows = []; let found = 0, ordered = 0, push = 0, cpN = 0;
    m.tasks.forEach((t, i) => {
      if (t.type === 'cap'){
        const e = exp.findIndex(x => x.i === i), p = pos[e], shot = p >= 0 ? caps[p] : null, st = !shot ? 'bad' : inOrder.has(e) ? 'good' : 'half';
        if (shot) found++; if (st === 'good') ordered++; if (shot?.cpState === 'ok') cpN++;
        rows.push({i, t, shot, st, why:!shot ? 'Not captured' : st === 'good' ? `Captured in order · ${Math.round(shot.conf*100)}% sure` : 'Captured, but out of order'});
      } else {
        const j = J.push[i] || 'pending', st = j === 'full' ? 'good' : j === 'half' ? 'half' : j === 'miss' ? 'bad' : '';
        if (j === 'full') push += PTS.pushFull; if (j === 'half') push += PTS.pushHalf;
        rows.push({i, t, st, judge:j, why:j === 'pending' ? 'Judge: did the block reach the zone?' : j === 'full' ? 'Fully inside the zone' : j === 'half' ? 'Partly inside' : 'Not delivered'});
      }
    });
    const keySet = new Set(keys), extra = caps.map((c, j) => ({c, j})).filter(({c, j}) => !keySet.has(ck(c)) || first.get(ck(c)) !== j).map(({c}) => ({c, kind:keySet.has(ck(c)) ? 'dup' : c.cpState === 'bad' ? 'mismatch' : 'wrong'}));
    const rs = this.rstats || {handled:{}, overrides:0, bumps:0, lifts:0}, signs = (m.route || []).filter(x => x.sign), sOk = signs.filter(x => rs.handled?.[norm(x.name)]).length, sMiss = signs.length - sOk;
    const wrong = extra.filter(x => x.kind !== 'dup').length, dups = extra.length - wrong, full = exp.length > 0 && ordered === exp.length, timeB = this.endQR ? Math.floor(this.remaining/10) : 0;
    const B = [['Correct objects captured', found, found*PTS.found], ['Captured in the right order', ordered, ordered*PTS.order], ['Checkpoint QR matched', cpN, cpN*PTS.cp], ['Full sequence bonus', full ? 'yes' : 'no', full ? PTS.full : 0], ['Push tasks (judge)', '', push], ['Wrong objects captured', wrong, wrong*PTS.wrong], ['Duplicate captures', dups, dups*PTS.dup], ['Mission peeks', this.peeks, this.peeks*PTS.peek], ...(signs.length ? [['Route signs obeyed', `${sOk}/${signs.length}`, sOk*PTS.sign], ['Route signs missed', sMiss, sMiss*PTS.signMiss]] : []), ['Take-overs', rs.overrides || 0, (rs.overrides || 0)*PTS.override], ['Finished with END QR', this.endQR ? 'yes' : 'no', this.endQR ? PTS.finish : 0], ['Time bonus (1 per 10 s left)', fmtT(this.remaining), timeB]];
    const sub = B.reduce((a, b) => a + b[2], 0), mult = this.runMode === 'code' ? this.codeMult || 1 : 1;
    if (mult > 1) B.push([`Code mode bonus (×${mult}${this.endQR ? '' : ', needs the END QR'})`, this.endQR ? 'yes' : 'no', this.endQR && sub > 0 ? Math.round(sub*(mult - 1)) : 0]);
    return {rows, extra, B, total:Math.max(0, B.reduce((a, b) => a + b[2], 0)), found, ordered, exp:exp.length, signs, rs};
  },
  judgeChanged(){ if (!this.run) return; this.run.judge = this.judge; this.run.score = this.evaluate().total; DB.put('runs', this.run).catch(() => {}); this.renderResults(false); },
  async upload(){
    if (!this.run) return; const url = (this.m.url || LS.get('adm.url', '') || '').trim();
    if (!url){ toast('No results link was set by the organisers. Use Download instead.', 'warn'); return; }
    const ev = this.evaluate(), body = JSON.stringify({...this.run, app:APP, breakdown:ev.B, conditions:this.rstats, verdicts:ev.rows.map(r => ({step:r.i + 1, task:r.t.type === 'cap' ? r.t.obj : `push ${r.t.from} > ${r.t.to}`, result:r.st || 'pending', captured:r.shot?.label || null}))});
    const b = $('#upBtn'); b.disabled = true; b.innerHTML = '<i class="spin"></i>Uploading';
    try { await fetch(url, {method:'POST', mode:'no-cors', headers:{'Content-Type':'text/plain;charset=utf-8'}, body}); toast('Results sent to the organisers', 'ok'); this.run.uploaded = Date.now(); DB.put('runs', this.run).catch(() => {}); }
    catch (e) { toast('Upload failed: ' + e.message + '. Download the file instead.', 'bad'); }
    b.disabled = false; b.innerHTML = icon('i-send') + (this.run.uploaded ? 'Uploaded ✓' : 'Upload results');
  },
  downloadRun(){ if (this.run) download(`cogno-aivision-${(this.run.team || 'team').replace(/\W+/g, '-')}-${this.run.missionId}.json`, JSON.stringify({...this.run, breakdown:this.evaluate().B}, null, 1)); },
  reset(){ clearInterval(this.tickT); this.tickT = 0; this.state = 'idle'; this.m = null; this.captures = []; this.run = null; $('#hTimer').hidden = true; this.render(); renderMode(); renderHud(); },
  cardsHTML(){
    return this.m.tasks.map((t, i) => {
      const cap = t.type === 'cap', col = cap ? (Brain.model?.cls.find(c => norm(c.name) === norm(t.obj))?.color || 'var(--brand)') : 'var(--violet)';
      return `<div class="mcard" style="--n:${i};--c:${col};--cs:color-mix(in srgb,${col} 12%,#fff)"><span class="mn">${i + 1}</span><div><b>${esc(cap ? t.obj : `Push: ${t.from} → ${t.to}`)}</b><small>${cap ? 'Capture a photo' : 'Push the block into the zone'}</small></div>${icon(cap ? 'i-cam' : 'i-push', 'color:' + col)}</div>`;
    }).join('');
  },
  /* the route map: places and signs in order (signs = the robot must react) */
  mapHTML(live){
    const R = this.m.route || []; if (!R.length) return '';
    const h = this.rstats?.handled || {};
    return `<div class="rmap"><small class="hint">${icon('i-pin', 'width:14px;height:14px;vertical-align:-2px')} ROUTE MAP</small><div class="rm-row">${R.map((x, i) => `${i ? '<span class="rm-ar"></span>' : ''}<span class="rm-n ${x.sign ? 'sg' : 'pl'} ${live && x.sign && h[norm(x.name)] ? 'done' : ''}">${icon(x.sign ? 'i-sign' : 'i-pin')}<b>${esc(x.name)}</b></span>`).join('')}</div></div>`;
  },
  rulesHTML(){
    const r = [...this.m.rules, ...((this.m.route || []).some(x => x.sign) ? [`Your conditions must react to the signs on the route (+${PTS.sign} each, ${PTS.signMiss} if missed). Taking over costs ${PTS.override}.`] : []), `Capture in the order shown, then scan the checkpoint QR next to each object (+${PTS.cp}). Wrong objects ${PTS.wrong}, repeats ${PTS.dup}.`, this.m.peek ? `Press H to peek for 3 s (${PTS.peek} each).` : 'No peeking in this mission.', `Scan the END QR before ${fmtT(this.m.limit)} runs out.`];
    return `<div class="rules"><b>${icon('i-shield', 'width:16px;height:16px')}Rules</b><ul>${r.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
  },
  render(){
    const box = $('#mBox'), st = this.state, tag = $('#mTag');
    tag.textContent = {idle:'Ready', search:'Searching', reveal:'Memorise!', run:'Running', done:'Finished'}[st];
    tag.className = 'tag ' + ({search:'sky', reveal:'warn', run:'bad', done:'ok'}[st] || 'brand');
    $('#beam').hidden = st !== 'search';
    if (st === 'idle'){
      const items = [[Source.kind !== 'none', Source.kind === 'phone' ? 'Robot camera streaming' : Source.kind === 'laptop' ? 'Camera on (laptop, for practice)' : 'Camera on', Source.kind === 'none' ? `<button class="btn btn--sm" data-go="cam">Connect</button>` : ''],
        [BLE.connected, BLE.connected ? `Robot connected · ${esc(BLE.dev?.name || '')}` : 'Robot connected over Bluetooth', BLE.connected ? '' : `<button class="btn btn--sm" data-go="ble">Connect</button>`],
        [!!Brain.model && !Brain.stale(), Brain.model ? (Brain.stale() ? 'Model trained (data changed since)' : `Model trained · ${Math.round(Brain.model.acc*100)}% accurate`) : 'Model trained', Brain.model && !Brain.stale() ? '' : `<button class="btn btn--sm" data-go="train">Train</button>`]];
      box.innerHTML = `<div class="pb" style="padding-top:1.1rem"><label class="field">Team name<input class="inp" id="teamIn" maxlength="30" placeholder="e.g. Team 07 · Robo Rangers" value="${esc(S.team)}"></label>
        <div class="prechk">${items.map(([ok, t, b]) => `<div class="${ok ? 'ok' : ''}"><span class="ck">${ok ? icon('i-check') : ''}</span>${t}${b}</div>`).join('')}</div>
        <button class="btn btn--grad btn--xl btn--block" id="mStart">${icon('i-play')}Start mission</button>
        <p class="hint" style="text-align:center;margin-top:.6rem">The clock starts now: drive to the <b>START QR</b> card on the track to unlock your mission.</p></div>`;
      $('#mStart').onclick = () => this.start();
      $('#teamIn').oninput = e => { S.team = e.target.value; saveS(); };
      box.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { const g = b.dataset.go; g === 'cam' ? Source.phone() : g === 'ble' ? BLE.pair() : Page.set('train'); });
    } else if (st === 'search'){
      box.innerHTML = `<div class="search"><div class="radar">${icon('i-qr')}</div><b>Find the START QR</b><p class="hint" style="max-width:340px;margin:.3rem auto .6rem">Drive with <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> until the card fills the camera view.</p>
        <div class="bigtimer" id="searchT">00:00</div><small class="hint">search time</small>
        <div class="row wrap" style="justify-content:center;margin-top:1rem"><button class="btn btn--sm" id="mCancel">Stop</button></div>
        <details class="more" style="width:100%;max-width:420px"><summary>${icon('i-chev')}No card? Paste the mission code</summary><div class="row" style="margin-top:.5rem"><input class="inp mono" id="mCode" placeholder="CQ2|START|id=…"><button class="btn btn--sm btn--brand" id="mCodeGo">Go</button></div></details></div>`;
      $('#mCancel').onclick = () => this.cancel();
      $('#mCodeGo').onclick = () => { const q = parseQR($('#mCode').value); q?.kind === 'START' ? this.begin(q) : toast('That is not a START code', 'bad'); };
    } else if (st === 'reveal'){
      box.innerHTML = `<div class="pb" style="padding-top:1.1rem"><div class="runhead"><div><small class="hint">MISSION ${esc(this.m.id)}</small><h3 style="font-size:1.5rem">${esc(this.m.title || 'Your mission')}</h3><p class="hint">Memorise it. It hides when the ring runs out.</p></div>
        <div class="countring"><svg viewBox="0 0 86 86"><circle class="tr" cx="43" cy="43" r="36"/><circle class="vl" id="cRing" cx="43" cy="43" r="36" pathLength="100" style="stroke-dashoffset:0"/></svg><b id="cNum">${this.m.show}</b></div></div>
        ${this.mapHTML(false)}<div class="mcards" id="mCards" style="margin-top:1rem">${this.cardsHTML()}</div>${this.rulesHTML()}</div>`;
    } else if (st === 'run'){
      box.innerHTML = `<div class="pb" style="padding-top:1.1rem"><div class="runhead"><div><small class="hint">TIME LEFT</small><div class="bigtimer" id="bigT">${fmtT(this.remaining)}</div></div>
        ${this.m.cap === 'auto' ? '<span class="tag sky">Auto capture is on</span>' : `<button class="btn btn--brand btn--lg" id="mCap">${icon('i-shot')}Capture <kbd style="background:rgba(255,255,255,.25);color:#fff;border-color:rgba(255,255,255,.4)">C</kbd></button>`}</div>
        <div id="cpArea"></div>${this.mapHTML(true)}
        <div class="memo"><div><b>${icon('i-eye', 'vertical-align:-4px;color:var(--brand)')} Mission hidden</b><p class="hint">${this.m.tasks.length} steps. Remember the order!${this.m.peek ? ' <kbd>H</kbd> to peek (−5).' : ''}</p></div></div>
        <div class="mcards hide" id="mCards" style="margin-bottom:.9rem">${this.cardsHTML()}</div>
        <div class="row" style="justify-content:space-between;margin:.2rem 0 .4rem"><b style="font-family:var(--f-d)">Your steps</b><span class="tag" id="capN">0</span></div>
        <div class="steplist" id="strip"></div>
        <div class="row" style="justify-content:flex-end;margin-top:.4rem"><button class="btn btn--sm btn--ghost" id="mEnd">End without END QR</button></div></div>`;
      $('#mCap')?.addEventListener('click', () => this.capture()); $('#mEnd').onclick = () => this.endNow(); this.renderLive();
    } else if (st === 'done') this.renderResults(true);
  },
  renderStrip(){ this.renderLive(); },
  /* live view while running: the photo just taken, the checkpoint prompt, then every step one by one */
  renderLive(){
    const el = $('#strip'); if (!el) return; $('#capN').textContent = this.captures.length;
    const pct = s => s.sure ? Math.round(s.conf*100) + '%' : 'not sure';
    const cpTag = s => s.cpState === 'ok' ? `<span class="tag ok">${icon('i-check')}Checkpoint ${esc(s.cp)}</span>` : s.cpState === 'bad' ? `<span class="tag bad">Checkpoint ${esc(s.cp)} ✕</span>` : s.cpState === 'skip' ? '<span class="tag">No checkpoint</span>' : `<span class="tag warn pulse">${icon('i-qr')}Scan checkpoint</span>`;
    el.innerHTML = this.captures.length ? this.captures.map(s => `<div class="lstep ${s.cpState}"><span class="vn">${s.n}</span><img src="${s.img}" alt=""><div><b>${esc(s.label)}</b><small>AI ${pct(s)} · at ${fmtT(s.t)}</small></div>${cpTag(s)}</div>`).join('') : '<div class="empty">Press <kbd>C</kbd> at each target. Each photo shows up here, then you scan its checkpoint QR.</div>';
    const a = $('#cpArea'), w = this.awaitCP !== null ? this.captures[this.awaitCP] : null;
    a.innerHTML = w ? `<div class="cpwait"><img src="${w.img}" alt=""><div class="cpw-b"><small>STEP ${w.n} CAPTURED</small><b>${w.sure ? 'AI sees' : 'AI guess'}: ${esc(w.label)} <span class="hint">${pct(w)}</span></b>
        <p>${w.sure ? '' : `<span style="color:var(--sun-d)">${esc(w.why)}. Get closer and retake if it is wrong.</span><br>`}Now show the <b>checkpoint QR</b> next to this object to the camera.</p>
        <div class="row wrap" style="gap:.4rem"><button class="btn btn--sm" id="cpRetake">${icon('i-shot')}Retake <kbd>C</kbd></button><button class="btn btn--sm btn--ghost" id="cpSkip">Skip checkpoint</button></div></div>
        <span class="cpq">${icon('i-qr')}</span></div>` : '';
    if (w){ $('#cpRetake').onclick = () => this.capture(); $('#cpSkip').onclick = () => this.skipCP(); }
    const cb = $('#mCap'); if (cb) cb.innerHTML = icon('i-shot') + (w ? 'Retake' : 'Capture') + ' <kbd style="background:rgba(255,255,255,.25);color:#fff;border-color:rgba(255,255,255,.4)">C</kbd>';
    el.scrollTop = el.scrollHeight;
  },
  renderResults(animate){
    const ev = this.evaluate(), box = $('#mBox'), url = (this.m.url || LS.get('adm.url', '')).trim();
    const rows = ev.rows.map((r, k) => {
      const cap = r.t.type === 'cap';
      const ctl = !cap ? `<div class="seg3" data-push="${r.i}">${[['full', 'Full'], ['half', 'Half'], ['miss', 'Miss']].map(([v, t]) => `<button data-pv="${v}" class="${r.judge === v ? 'on' : ''}">${t}</button>`).join('')}</div>` : `<span class="tag ${r.st === 'good' ? 'ok' : r.st === 'half' ? 'warn' : 'bad'}">${r.st === 'good' ? '+' + (PTS.found + PTS.order + (r.shot.cpState === 'ok' ? PTS.cp : 0)) : r.st === 'half' ? '+' + (PTS.found + (r.shot.cpState === 'ok' ? PTS.cp : 0)) : '0'}</span>`;
      return `<div class="vrow ${r.st}" style="--n:${animate ? k : 0}"><span class="vn">${r.i + 1}</span>${r.shot ? `<img src="${r.shot.img}" alt="">` : `<span class="noimg">${icon(cap ? 'i-cam' : 'i-push')}</span>`}<div><b>${esc(cap ? r.t.obj : `Push: ${r.t.from} → ${r.t.to}`)}</b><small>${esc(r.why)}${r.shot ? (r.shot.cpState === 'ok' ? ' · checkpoint ✓' : ' · no checkpoint') : ''}</small></div>${ctl}</div>`;
    }).join('');
    const extra = ev.extra.map(x => `<div class="vrow bad"><span class="vn">✕</span><img src="${x.c.img}" alt=""><div><b>${esc(x.c.label)}</b><small>${x.kind === 'dup' ? 'Captured again' : x.kind === 'mismatch' ? `AI saw ${esc(x.c.label)}, checkpoint was ${esc(x.c.cp)}` : !x.c.id ? 'The AI did not recognise anything' : 'Not in this mission'} · #${x.c.n} at ${fmtT(x.c.t)}</small></div><span class="tag bad">${x.kind === 'dup' ? PTS.dup : PTS.wrong}</span></div>`).join('');
    box.innerHTML = `<div class="pb" style="padding-top:1.1rem">
      <div class="score-hero"><small>${esc(S.team || 'Team')} · Mission ${esc(this.m.id)} · ${esc(this.reason)}</small><div class="sv grad-text" id="scoreV">${animate ? 0 : ev.total}</div><small>points</small>
        <div class="row wrap" style="gap:.4rem;margin-top:.6rem;justify-content:center"><span class="tag ok">${ev.found}/${ev.exp} objects</span><span class="tag sky">${ev.ordered}/${ev.exp} in order</span><span class="tag">search ${fmtT(this.searchSec)}</span><span class="tag">mission ${fmtT(this.m.limit - this.remaining)}</span></div></div>
      <div class="verd">${rows}${extra}${ev.signs.map(x => { const ok = ev.rs.handled?.[norm(x.name)]; return `<div class="vrow ${ok ? 'good' : 'bad'}"><span class="vn">${icon('i-sign', 'width:15px;height:15px')}</span><span class="noimg">${icon('i-rules')}</span><div><b>${esc(x.name)}</b><small>${ok ? 'Route sign · your condition reacted' : 'Route sign · no condition reacted'}</small></div><span class="tag ${ok ? 'ok' : 'bad'}">${ok ? '+' + PTS.sign : PTS.signMiss}</span></div>`; }).join('')}</div>
      ${ev.rs.log?.length ? `<details class="more"><summary>${icon('i-chev')}Robot decisions (${ev.rs.log.length})</summary><div class="rdlog">${ev.rs.log.map(l => `<div><span class="mono">${fmtT(l.t)}</span><b>${esc(l.label)}</b><span>${esc(l.text)}</span></div>`).join('')}</div></details>` : ''}
      <table class="btab">${ev.B.map(([n, v, p]) => `<tr class="${p > 0 ? 'pos' : p < 0 ? 'neg' : ''}"><td>${n}${v !== '' ? ` <span class="hint">(${v})</span>` : ''}</td><td>${p > 0 ? '+' : ''}${p}</td></tr>`).join('')}<tr class="tot"><td>Total</td><td>${ev.total}</td></tr></table>
      <div class="row wrap" style="margin-top:1rem"><button class="btn btn--grad" id="upBtn" ${url ? '' : 'title="No results link set by the organisers"'}>${icon('i-send')}${this.run?.uploaded ? 'Uploaded ✓' : 'Upload results'}</button><button class="btn" id="dlBtn">${icon('i-down')}Download</button><span class="grow"></span><button class="btn btn--ghost" id="newM">New mission</button></div></div>`;
    if (animate) countUp($('#scoreV'), ev.total, v => Math.round(v), 1400);
    box.querySelectorAll('[data-push]').forEach(s => s.addEventListener('click', e => { const b = e.target.closest('[data-pv]'); if (!b) return; this.judge.push[+s.dataset.push] = b.dataset.pv; this.judgeChanged(); }));
    $('#upBtn').onclick = () => this.upload(); $('#dlBtn').onclick = () => this.downloadRun(); $('#newM').onclick = () => this.reset();
  }
};
function renderHud(){
  const h = $('#hud'), st = Mission.state, on = Page.cur === 'mission' && (['search', 'reveal', 'run'].includes(st) || Rules.active());
  h.hidden = !on; if (!on) return;
  const L = Rules.lock(), mp = !Rules.active() ? '' : L?.kind === 'auto' ? (L.park ? `<span class="pill auto">${icon('i-target')}PARKING</span>` : `<span class="pill auto">${icon('i-robot')}AUTO ${Rules.zone.speed}%</span>`) : L?.kind === 'stop' ? `<span class="pill rec">${icon('i-stop')}STOP</span>` : L?.kind === 'move' ? `<span class="pill">${icon('i-rot')}MOVING</span>` : Rules.cap() < 100 ? `<span class="pill">${icon('i-gauge')}MAX ${Rules.cap()}%</span>` : '';
  if (st === 'run') h.innerHTML = `<span class="pill ${Mission.remaining <= 30 ? 'rec' : ''}">${icon('i-clock')}<span class="mono">${fmtT(Mission.remaining)}</span></span><span class="pill">${icon('i-cam')}${Mission.captures.length} captured</span>${mp}`;
  else if (st === 'idle') h.innerHTML = `<span class="pill">${icon('i-rules')}PRACTICE</span>${mp}`;
  else if (st === 'reveal') h.innerHTML = `<span class="pill rec"><span class="dot"></span>MEMORISE THE MISSION</span>`;
  else h.innerHTML = `<span class="pill">${icon('i-qr')}Looking for START QR</span>${mp}`;
}
function flashStage(){ const f = document.createElement('div'); f.className = 'flash'; $('#stage').appendChild(f); setTimeout(() => f.remove(), 480); }
function flyToStrip(src){
  const st = $('#stage').getBoundingClientRect(), strip = $('#strip')?.getBoundingClientRect(); if (!strip) return;
  const im = new Image(); im.src = src; im.className = 'flyer';
  Object.assign(im.style, {left:st.left + st.width*.3 + 'px', top:st.top + st.height*.25 + 'px', width:st.width*.4 + 'px'});
  document.body.appendChild(im);
  requestAnimationFrame(() => requestAnimationFrame(() => Object.assign(im.style, {left:strip.right - 110 + 'px', top:strip.top + 4 + 'px', width:'104px', opacity:'.4'})));
  setTimeout(() => im.remove(), 800);
}
let actx = null;
/* phones only allow sound after a tap: unlock the audio on the first touch */
addEventListener('pointerdown', () => { try { actx = actx || new AudioContext(); if (actx.state !== 'running') actx.resume(); } catch {} }, {capture:true, passive:true});
const hornLit = (sel, n) => $$(sel).forEach(b => { b.classList.add('on'); clearTimeout(b._hT); b._hT = setTimeout(() => b.classList.toggle('on', false), 480*n); });
/* a car-style horn: two buzzy tones a third apart, n honks */
function hornSound(n = 1, vol = LS.get('hornVol', 80)){
  try {
    actx = actx || new AudioContext(); if (actx.state !== 'running') actx.resume();
    const t0 = actx.currentTime + .02, len = .34, gap = .14;
    for (let i = 0; i < n; i++){
      const t = t0 + i*(len + gap), g = actx.createGain(), lp = actx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 2200;
      g.gain.setValueAtTime(0, t); const pk = .6*clamp(vol, 0, 100)/100 + .0001; g.gain.linearRampToValueAtTime(pk, t + .02); g.gain.setValueAtTime(pk, t + len - .05); g.gain.linearRampToValueAtTime(0, t + len);
      g.connect(lp).connect(actx.destination);
      for (const f of [415, 523]){ const o = actx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(g); o.start(t); o.stop(t + len + .02); }
    }
  } catch {}
  hornLit('[data-v="horn"],[data-ct="horn"]', n);
}
/* honk on the robot phone when it is the camera, otherwise on the laptop */
function horn(n = 1){
  if (Link.conn?.open){ Link.send({t:'horn', n, v:S.hornVol}); hornLit('[data-v="horn"]', n); }
  else hornSound(n, S.hornVol);
}
{ const hv = $('#hornVol'), ho = $('#hornVolOut'), show = () => { hv.value = S.hornVol; ho.textContent = S.hornVol + '%'; };
  show();
  hv.addEventListener('input', () => { S.hornVol = +hv.value; saveS(); show(); Link.send({t:'hornVol', v:S.hornVol}); });
  hv.addEventListener('change', () => horn(1)); }   // let go of the slider: a test honk at the new volume
function beep(freq, dur){ try { actx = actx || new AudioContext(); const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = freq; g.gain.setValueAtTime(.12, actx.currentTime); g.gain.exponentialRampToValueAtTime(.001, actx.currentTime + dur); o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + dur); } catch {} }
function confetti(n=170, spread=200){
  const cv = $('#confetti'); cv.hidden = false; const x = cv.getContext('2d'), W = cv.width = innerWidth, H = cv.height = innerHeight;
  const cols = ['#F5821F', '#FF4F87', '#7C5CFF', '#1E9BFF', '#10C08A', '#FFBE2E'];
  const P = Array.from({length:n}, () => ({x:W/2 + (Math.random() - .5)*spread, y:H*.35, vx:(Math.random() - .5)*16, vy:-Math.random()*14 - 4, r:Math.random()*6 + 4, c:cols[Math.floor(Math.random()*6)], a:Math.random()*6, s:(Math.random() - .5)*.3}));
  const t0 = performance.now();
  (function f(now){ x.clearRect(0, 0, W, H); for (const p of P){ p.vy += .38; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.a += p.s; x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c; x.fillRect(-p.r/2, -p.r/4, p.r, p.r/2); x.restore(); } if (now - t0 < 3000) requestAnimationFrame(f); else { x.clearRect(0, 0, W, H); cv.hidden = true; } })(t0);
}
const confettiSmall = () => confetti(70, 80);

/* =====================================================================
   STAGE render: detection badge, mode pill, overlay
   ===================================================================== */
let detT = 0;
function renderDet(){
  const now = performance.now(); if (now - detT < 90) return; detT = now;
  const pg = Page.cur, c = Engine.cur, r = Engine.res;
  let col = 'var(--faint)', name, why, pct = 0;
  if (pg === 'collect'){
    const s = Data.byId(selId); col = s?.color || col;
    name = s ? (Shoot.on ? `Capturing ${s.name}…` : s.name) : 'No object selected';
    why = s ? `${Data.count(s.id)} photos · drag the box to fit the object` : 'Add an object on the right';
    pct = s ? Math.min(100, Math.round(Data.count(s.id)/GOOD_PICS*100)) : 0;
    $('#detPct').textContent = Data.count(s?.id) || 0; $('#detPct').nextElementSibling.textContent = 'photos';
  } else {
    col = c ? c.color : col; pct = c && r?.c === c ? Math.round(r.conf*100) : 0;
    name = !Brain.model ? 'Not trained yet' : !AI.ready ? 'AI loading…' : c ? c.name : r?.c ? `Checking ${r.c.name}…` : 'Nothing seen';
    why = !Brain.model ? 'Train the model in Step 5' : c && r?.text && r.c?.id === c.id ? `Read the word “${r.text}” · any colour` : c ? (Mission.state === 'run' ? (Mission.m.cap === 'auto' ? 'Auto capture is on' : 'Press C to capture') : 'Inside the AI box') : (r?.why || 'Point the camera at a trained object');
    $('#detPct').textContent = pct + '%'; $('#detPct').nextElementSibling.textContent = 'sure';
  }
  $('#detSw').style.background = col; $('#detName').textContent = name; $('#detWhy').textContent = why;
  $('#detBar').style.width = pct + '%'; $('#detBar').style.background = col;
}
function renderMode(){
  const p = $('#pMode'); if (!p) return; let t = 'Idle', s = '';
  if (Shoot.on){ t = 'Capturing'; s = 'bad'; }
  else if (Page.cur === 'collect'){ t = 'Collecting'; s = 'ok'; }
  else if (Brain.running){ t = 'Training'; s = 'busy'; }
  else if (Mission.state === 'run'){ t = 'Mission running'; s = 'bad'; }
  else if (Mission.state === 'reveal'){ t = 'Memorise'; s = 'busy'; }
  else if (Mission.state === 'search'){ t = 'Scanning for QR'; s = 'busy'; }
  else if (Drive.moving()){ t = 'Driving'; s = 'ok'; }
  else if (Brain.model && AI.ready){ t = 'AI ready'; s = 'ok'; }
  else if (Brain.model){ t = 'AI loading'; s = 'busy'; }
  p.innerHTML = `<span class="dot" data-s="${s}"></span>${t}`; p.className = 'pill' + (Shoot.on || Mission.state === 'run' ? ' rec' : '');
}
const ov = $('#ov');
function contentRect(W, H, vw, vh){ const s = Math.min(W/vw, H/vh), w = vw*s, h = vh*s; return {x:(W - w)/2, y:(H - h)/2, w, h}; }
function rr(x, cx, y, w, h, r){ x.beginPath(); x.moveTo(cx + r, y); x.arcTo(cx + w, y, cx + w, y + h, r); x.arcTo(cx + w, y + h, cx, y + h, r); x.arcTo(cx, y + h, cx, y, r); x.arcTo(cx, y, cx + w, y, r); x.closePath(); }
let dash = 0;
function frame(){
  requestAnimationFrame(frame);
  if (View.cur !== 'app') return;
  const st = $('#stage'), W = st.clientWidth, H = st.clientHeight, dpr = devicePixelRatio || 1;
  if (ov.width !== Math.round(W*dpr) || ov.height !== Math.round(H*dpr)){ ov.width = Math.round(W*dpr); ov.height = Math.round(H*dpr); }
  const x = ov.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
  const cb = $('#cropBox'), cropOn = Page.cur === 'collect' && Source.kind !== 'none' && !!proc.width;
  if (cb && cb.hidden === cropOn) cb.hidden = !cropOn;
  if (Source.kind === 'none' || !proc.width) return;
  const rc = contentRect(W, H, proc.width, proc.height), k = rc.w/proc.width, boxes = Page.cur === 'collect' ? [zoneBox(proc.width, proc.height)] : scanBoxes(proc.width, proc.height);
  const b = (Engine.cur && boxes.find(o => o.x === Engine.box?.x && o.s === Engine.box?.s)) || (boxes.length > 2 ? boxes[1] : boxes[0]);
  const mx = px => S.mirror ? rc.x + rc.w - px*k : rc.x + px*k;
  const col = Page.cur === 'collect' ? (Shoot.on ? '#F0434F' : Data.byId(selId)?.color || '#fff') : Engine.cur ? Engine.cur.color : 'rgba(255,255,255,.85)';
  const solid = Shoot.on || (Page.cur !== 'collect' && !!Engine.cur);
  const bw = (b.w || b.s)*k, bh = (b.h || b.s)*k, bx = Math.min(mx(b.x), mx(b.x + (b.w || b.s))), by = rc.y + b.y*k, bs = Math.min(bw, bh);
  if (cropOn){ const st = `left:${bx}px;top:${by}px;width:${bw}px;height:${bh}px`; if (cb._st !== st){ cb._st = st; cb.style.cssText = st; } }
  if (boxes.length === 1){ x.fillStyle = 'rgba(13,19,38,.32)'; x.beginPath(); x.rect(rc.x, rc.y, rc.w, rc.h); x.rect(bx + bw, by, -bw, bh); x.fill('evenodd'); }
  else {
    // one calm dotted outline around everything the AI checks (the small inner focus box is left out)
    const outer = boxes.length > 1 ? boxes.slice(0, -1) : boxes;
    const x0 = Math.min(...outer.map(o => Math.min(mx(o.x), mx(o.x + o.s)))), x1 = Math.max(...outer.map(o => Math.max(mx(o.x), mx(o.x + o.s))));
    const y0 = rc.y + Math.min(...outer.map(o => o.y))*k, y1 = rc.y + Math.max(...outer.map(o => o.y + o.s))*k, ins = 6;
    x.setLineDash([8, 10]); x.lineWidth = 2; x.strokeStyle = 'rgba(255,255,255,.4)'; rr(x, x0 + ins, y0 + ins, x1 - x0 - 2*ins, y1 - y0 - 2*ins, 18); x.stroke(); x.setLineDash([]);
  }
  dash = (dash + .6) % 28;
  if (boxes.length === 1 || solid){                                     // nothing seen on the Mission: no extra box in the middle
  x.setLineDash(solid ? [] : [14, 10]); x.lineDashOffset = -dash; x.lineWidth = solid ? 4 : 2.5; x.strokeStyle = col; rr(x, bx, by, bw, bh, 18); x.stroke(); x.setLineDash([]);
  x.lineWidth = 5; x.lineCap = 'round'; const L = Math.min(34, bs*.18);
  for (const [cx, cy, dx, dy] of [[bx, by, 1, 1], [bx + bw, by, -1, 1], [bx, by + bh, 1, -1], [bx + bw, by + bh, -1, -1]]){ x.beginPath(); x.moveTo(cx, cy + dy*L); x.lineTo(cx, cy); x.lineTo(cx + dx*L, cy); x.stroke(); }
  const label = Page.cur === 'collect' ? Data.byId(selId)?.name : Engine.cur?.name;
  if (label){ x.font = '800 14px "Plus Jakarta Sans",system-ui'; x.textBaseline = 'middle'; const tw = x.measureText(label).width + 22, ty = Math.max(rc.y + 6, by - 34); x.fillStyle = Page.cur === 'collect' ? col : Engine.cur.color; rr(x, bx, ty, tw, 26, 13); x.fill(); x.fillStyle = '#fff'; x.fillText(label, bx + 11, ty + 13.5); }
  }
  const q = Engine.qr;
  if (q && performance.now() - q.t < 700){
    const L2 = q.loc, pts = [L2.topLeftCorner, L2.topRightCorner, L2.bottomRightCorner, L2.bottomLeftCorner].map(p => [mx(p.x), rc.y + p.y*k]);
    x.globalAlpha = 1 - (performance.now() - q.t)/700; x.strokeStyle = '#10C08A'; x.lineWidth = 5; x.fillStyle = 'rgba(16,192,138,.18)';
    x.beginPath(); pts.forEach(([px, py], i) => i ? x.lineTo(px, py) : x.moveTo(px, py)); x.closePath(); x.fill(); x.stroke(); x.globalAlpha = 1;
  }
}
