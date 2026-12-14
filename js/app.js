'use strict';
/* Cogno AI-Vision Mission · pages, admin, events, start */
/* =====================================================================
   PAGES, STEPPER, VIEWS
   ===================================================================== */
const Page = {
  cur:LS.get('page', 'collect'),
  set(p, force){
    if (this.cur === 'rules' && p !== 'rules' && !force && !CodeMode.leaveOk && CodeMode.on() && CodeMode.dirty()){ CodeMode.askLeave(p); return; }
    if (Shoot.on) Shoot.stop();
    if (p !== 'mission' && Drive.moving()) Drive.stopAll();
    if (p !== 'calib') Calib.stop(true);
    const changed = p !== this.cur || force; this.cur = p; LS.set('page', p);
    const ids = {collect:'#pCollect', rules:'#pRules', code:'#pCode', calib:'#pCalib', train:'#pTrain', mission:'#pMission'};
    if (p !== 'mission') Rules.clear(true);
    for (const [k, id] of Object.entries(ids)) $(id).hidden = k !== p;
    $('#vApp .agrid').classList.toggle('nocam', ['code', 'calib', 'rules', 'train'].includes(p));
    $('#cluster').hidden = p !== 'mission';
    $('#zone').closest('label').hidden = p === 'collect';            // Collect uses the box you drag on the picture
    if (changed){ const el = $(ids[p]); [...el.children].forEach((c, i) => c.style.setProperty('--i', Math.min(i, 8))); el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter'); el.scrollTop = 0; window.scrollTo({top:0, behavior:'smooth'}); }
    if (p === 'collect') renderCollect();
    if (p === 'train') renderTrain();
    if (p === 'rules'){ Rules.form = null; Prog.oForm = null; openObs(false); renderRules(); }
    if (p === 'code') renderCode();
    if (p === 'calib'){ Calib.asked = null; renderCalib(); }
    if (p === 'mission'){ Mission.render(); renderKeys(); renderDrive(); renderGyro(); renderDist(); $('#modeBar').dataset.k = ''; Rules.renderBar(); }
    Engine.reset(); renderStepper(); renderMode(); renderHud(); predT = 0; renderPreds();
  }
};
function renderStepper(){
  const objs = Data.ready().filter(c => !c.bg).length, c1 = objs >= 2, c2 = !!Brain.model && !Brain.stale();
  const c15 = CodeMode.on() ? CodeStore.items().length > 0 : Rules.list.length > 0;
  const set = (p, done) => { const b = $(`.stp[data-p="${p}"]`); b.classList.toggle('on', Page.cur === p); b.classList.toggle('done', done && Page.cur !== p); b.querySelector('.sn').innerHTML = done && Page.cur !== p ? icon('i-check') : {collect:1, code:2, calib:3, rules:4, train:5, mission:6}[p]; };
  const c17 = Prog.synced();
  const c25 = Calib.done(), cc = Calib.checks();
  set('collect', c1); set('calib', c25); set('rules', c15); set('code', c17); set('train', c2); set('mission', Mission.state === 'done');
  $('#l1').classList.toggle('done', c1); $('#l15').classList.toggle('done', c15); $('#l17').classList.toggle('done', c17); $('#l25').classList.toggle('done', c25);
  $('#s25sub').textContent = c25 ? 'All working' : cc.ok ? `${cc.ok}/${cc.ids.length} checked` : 'Motors & sensors'; $('#l2').classList.toggle('done', c2);
  $('#s17sub').textContent = c17 ? 'On robot' : `${Prog.d.sensors.length} sensor${Prog.d.sensors.length === 1 ? '' : 's'} · ${Prog.d.keys.length} keys`;
  $('#s15sub').textContent = CodeMode.on() ? `Code · ${CodeStore.items().filter(x => x.r.on !== false).length} on` : c15 ? `${Rules.on().length} on` : 'None yet';
  $('#s1sub').textContent = `${Data.real().length} objects · ${Data.total()} photos`;
  $('#s2sub').textContent = !Brain.model ? 'Not trained' : Brain.stale() ? 'Retrain needed' : `${Math.round(Brain.model.acc*100)}% accurate`;
  $('#s3sub').textContent = {idle:'Drive & capture', search:'Searching…', reveal:'Memorise!', run:'Running', done:'Finished'}[Mission.state];
}
function renderNext(){
  const objs = Data.ready().filter(c => !c.bg).length, a = $('#toTrain'), b = $('#toMission');
  a.classList.toggle('dim', objs < 2);
  a.innerHTML = `<span class="ni">${icon('i-code')}</span><span><b>${objs >= 2 ? 'Next: code your robot' : 'Collect 2+ objects, then code your robot'}</b><small>${objs} object${objs === 1 ? '' : 's'} ready (${MIN_PICS}+ photos each)</small></span><span class="go">Code${icon('i-next')}</span>`;
  const t2 = $('#toTrain2'); if (t2){ t2.innerHTML = `<span class="ni">${icon('i-brain')}</span><span><b>Next: train the AI</b><small>${Rules.list.length ? `${Rules.list.length} condition${Rules.list.length > 1 ? 's' : ''} set` : 'You can add conditions later too'}</small></span><span class="go">Train${icon('i-next')}</span>`; }
  const M = Brain.model; b.classList.toggle('dim', !M);
  b.innerHTML = `<span class="ni">${icon('i-flag')}</span><span><b>${M ? 'Next: start the mission' : 'Train a model first'}</b><small>${M ? 'Drive, find the START QR, capture in order' : 'Then the mission unlocks'}</small></span><span class="go">Mission${icon('i-next')}</span>`;
}
const View = {
  cur:'home',
  set(v){
    this.cur = v;
    for (const [k, id] of [['home', '#vHome'], ['cam', '#vCam'], ['app', '#vApp'], ['admin', '#vAdmin']]) $(id).hidden = k !== v;
    document.body.style.overflow = v === 'cam' ? 'hidden' : '';
    if (v === 'app'){ AI.init(); if (!Link.peer) Link.start(); Page.set(Page.cur, true); }
    if (v === 'admin') Admin.enter();
    if (v !== 'cam' && Cam.joined) Cam.leave();
    if (v !== 'app'){ Drive.stopAll(); if (Source.local){ Source.stopLocal(); if (Source.kind === 'laptop') Source.show('none'); } }
    window.scrollTo(0, 0);
  }
};
const go = (v, hash) => { history.replaceState(null, '', hash ? '#' + hash : location.pathname + location.search); View.set(v); };

/* =====================================================================
   ADMIN · missions, official objects, results, settings
   ===================================================================== */
async function hashPw(s){
  try { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cognoquest:' + s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
  catch { let h = 2166136261; for (const ch of 'cognoquest:' + s){ h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return 'f' + (h >>> 0).toString(16); }
}
const SAMPLE = {id:'M01', title:'City tour', show:20, limit:300, peek:true, cap:'key', steps:[{type:'cap', obj:'Traffic signal'}, {type:'cap', obj:'School'}, {type:'push', from:'Park', to:'City Central'}, {type:'cap', obj:'Hospital'}], rules:['Do not touch the robot during the mission', 'Stay inside the track lines'], route:[{name:'Home', sign:false}, {name:'Red signal', sign:true}, {name:'School zone', sign:true}, {name:'School zone end', sign:true}, {name:'School', sign:false}], url:true};
const Admin = {
  missions:LS.get('adm.missions', null) || [SAMPLE], ed:null, edIdx:-1, tab:'missions',
  save(){ LS.set('adm.missions', this.missions); },
  enter(){
    const has = !!LS.get('adm.hash', null), ok = sessionStorage.getItem('cq.adm') === '1' && has;
    $('#admLogin').hidden = ok; $('#admApp').hidden = !ok;
    if (!ok){
      $('#admTitle').textContent = has ? 'Admin sign in' : 'Create admin password';
      $('#admSub').textContent = has ? 'Organisers only: create missions, print QR cards, see results.' : 'First time here. Choose a password for the organiser pages on this device.';
      $('#admPw2').hidden = has; $('#admGo').textContent = has ? 'Sign in' : 'Create & sign in'; $('#admPw').value = ''; $('#admPw2').value = '';
      setTimeout(() => $('#admPw').focus(), 50);
    } else this.show(this.tab);
  },
  async login(){
    const has = LS.get('adm.hash', null), pw = $('#admPw').value;
    if (!has){
      if (pw.length < 4){ toast('Use at least 4 characters', 'warn'); return; }
      if (pw !== $('#admPw2').value){ toast('The two passwords do not match', 'warn'); return; }
      LS.set('adm.hash', await hashPw(pw));
    } else if (await hashPw(pw) !== has){ const c = $('#admCard'); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); toast('Wrong password', 'bad'); return; }
    sessionStorage.setItem('cq.adm', '1'); this.enter(); toast('Signed in as admin', 'ok');
  },
  logout(){ sessionStorage.removeItem('cq.adm'); go('home'); toast('Signed out'); },
  show(t){
    this.tab = t;
    $$('.aside [data-a]').forEach(b => b.classList.toggle('on', b.dataset.a === t));
    for (const s of ['missions', 'objects', 'results', 'settings']) $('#a' + s[0].toUpperCase() + s.slice(1)).hidden = s !== t;
    $('#aEditor').hidden = true;
    if (t === 'missions') this.renderList();
    if (t === 'objects'){ const l = LS.get('adm.objects', []); $('#offTxt').value = l.join('\n'); $('#offCount').textContent = `${l.length} objects`; }
    if (t === 'results') this.renderResults();
    if (t === 'settings'){ $('#sUrl').value = LS.get('adm.url', ''); renderPts('#ptsAdmin'); renderCsAdmin(); }
    window.scrollTo(0, 0);
  },
  renderList(){
    $('#mList').innerHTML = this.missions.map((m, i) => `<div class="mitem" style="animation-delay:${i*50}ms"><div class="mt"><span class="mid">${esc(m.id)}</span><b>${esc(m.title || 'Untitled')}</b></div>
      <div class="steps">${m.steps.map((s, j) => `<span>${j + 1}. ${esc(s.type === 'push' ? `Push ${s.from} → ${s.to}` : s.obj)}</span>`).join('')}</div>${m.route?.length ? `<small class="hint">${icon('i-pin', 'width:14px;height:14px;vertical-align:-2px')} ${m.route.map(x => (x.sign ? '⚠ ' : '') + esc(x.name)).join(' → ')}</small>` : ''}
      <small class="hint">${icon('i-eye', 'width:14px;height:14px;vertical-align:-2px')} ${m.show}s · ${icon('i-clock', 'width:14px;height:14px;vertical-align:-2px')} ${fmtT(m.limit)} · ${m.peek ? 'peek on' : 'no peek'} · ${m.cap === 'auto' ? 'auto capture' : 'key C'}</small>
      <div class="acts"><button class="btn btn--sm btn--dark" data-ed="${i}">${icon('i-edit')}Edit</button><button class="btn btn--sm" data-pr="${i}">${icon('i-print')}Print</button><button class="btn btn--sm" data-du="${i}" title="Duplicate">${icon('i-copy')}</button><button class="ibtn danger" data-rm="${i}" title="Delete">${icon('i-trash')}</button></div></div>`).join('')
      + `<button class="newm" id="newM2"><span>${icon('i-plus')}New mission</span></button>`;
    $('#newM2').onclick = () => this.edit(-1);
  },
  edit(i){
    this.edIdx = i;
    const n = this.missions.length + 1;
    this.ed = i >= 0 ? JSON.parse(JSON.stringify(this.missions[i])) : {...JSON.parse(JSON.stringify(SAMPLE)), id:'M' + String(n).padStart(2, '0'), title:'', steps:[], route:[], rules:['Do not touch the robot during the mission']};
    $('#aMissions').hidden = true; $('#aEditor').hidden = false; $('#edTitle').textContent = i >= 0 ? `Edit ${this.ed.id}` : 'New mission';
    const e = this.ed; $('#eId').value = e.id; $('#eTitle').value = e.title; $('#eShow').value = e.show; $('#eLimit').value = e.limit; $('#eRules').value = e.rules.join('\n');
    $('#offData').innerHTML = LS.get('adm.objects', []).map(o => `<option value="${esc(o)}">`).join('');
    this.renderEd(); window.scrollTo(0, 0);
  },
  readEd(){
    const e = this.ed; e.id = clean($('#eId').value).slice(0, 10) || 'M01'; e.title = clean($('#eTitle').value).slice(0, 40);
    e.show = clamp(+$('#eShow').value || 20, 3, 120); e.limit = clamp(+$('#eLimit').value || 300, 30, 1800);
    e.rules = $('#eRules').value.split('\n').map(clean).filter(Boolean).slice(0, 8);
  },
  renderEd(){
    const e = this.ed;
    $('#ePeek').classList.toggle('on', e.peek); $('#eUrlT').classList.toggle('on', !!e.url);
    $$('#eCap button').forEach(b => b.classList.toggle('on', b.dataset.m === e.cap));
    $('#eSteps').innerHTML = e.steps.length ? e.steps.map((s, i) => { const push = s.type === 'push', col = push ? 'var(--violet)' : colorFor(i);
      return `<div class="sitem" style="--c:${col}"><span class="sn">${i + 1}</span><div><b>${esc(push ? `Push ${s.from} → ${s.to}` : s.obj)}</b><small>${push ? 'Push task · judged' : 'Capture photo'}</small></div><div class="row" style="gap:.25rem"><button class="ibtn" data-mv="${i},-1" ${i ? '' : 'disabled'}>${icon('i-arrowup')}</button><button class="ibtn" data-mv="${i},1" ${i < e.steps.length - 1 ? '' : 'disabled'}>${icon('i-arrowdown')}</button><button class="ibtn danger" data-del="${i}">${icon('i-x')}</button></div></div>`; }).join('')
      : '<div class="gempty">No steps yet. Add captures and push tasks below.</div>';
    e.route = e.route || [];
    $('#eRoute').innerHTML = e.route.length ? e.route.map((x, i) => `<div class="sitem" style="--c:${x.sign ? 'var(--sun)' : 'var(--sky)'}"><span class="sn">${icon(x.sign ? 'i-sign' : 'i-pin', 'width:16px;height:16px')}</span><div><b>${esc(x.name)}</b><small>${x.sign ? 'Sign · teams need a condition for it' : 'Place'}</small></div><div class="row" style="gap:.25rem"><button class="ibtn" data-rmv="${i},-1" ${i ? '' : 'disabled'}>${icon('i-arrowup')}</button><button class="ibtn" data-rmv="${i},1" ${i < e.route.length - 1 ? '' : 'disabled'}>${icon('i-arrowdown')}</button><button class="ibtn danger" data-rdel="${i}">${icon('i-x')}</button></div></div>`).join('')
      : '<div class="gempty">Optional. Add the places and signs on the way, e.g. Home → Red signal → School zone → School zone end → School.</div>';
    this.preview();
  },
  preview(){
    this.readEd(); const e = this.ed;
    if (!e.steps.length){ $('#ePreview').innerHTML = '<p class="hint">Add steps to see the preview.</p>'; $('#eQr').innerHTML = ''; return; }
    const m = parseQR(buildStart(e, false)); m.url = '';
    const save = Mission.m; Mission.m = m; const cards = Mission.cardsHTML(), rules = Mission.rulesHTML(); Mission.m = save;
    $('#ePreview').innerHTML = `<div class="runhead"><div><small class="hint">MISSION ${esc(e.id)}</small><h3 style="font-size:1.3rem">${esc(e.title || 'Your mission')}</h3></div><div class="countring" style="width:64px;height:64px"><svg viewBox="0 0 86 86"><circle class="tr" cx="43" cy="43" r="36"/><circle class="vl" cx="43" cy="43" r="36" pathLength="100" style="stroke-dashoffset:30"/></svg><b style="font-size:1.2rem">${e.show}</b></div></div><div class="mcards" style="margin-top:.8rem">${cards}</div>${rules}`;
    const caps = e.steps.filter(s => s.type === 'cap').map(s => s.obj);
    const cardsQ = [{k:'start', t:'START', s:`Mission ${e.id}`, d:buildStart(e, e.url)}, {k:'end', t:'END', s:`Mission ${e.id}`, d:`CQ2|END|id=${clean(e.id)}`}, ...caps.map(c => ({k:'', t:c, s:'Checkpoint', d:`CQ2|CP|name=${clean(c)}`})), ...(csCfg().enabled ? [{k:'az', t:'AUTO ZONE', s:'Code drives · keys locked', d:'CQ2|AZ|on=1|name=Autonomous zone'}, {k:'az', t:'ZONE EXIT', s:'Keyboard back on', d:'CQ2|AZ|on=0'}] : [])];
    this.cards = cardsQ;
    $('#eQr').innerHTML = window.qrcode ? cardsQ.map((c, i) => `<div class="qcard ${c.k}" style="animation-delay:${i*40}ms">${qrSvg(c.d)}<small>${esc(c.s)}</small><b>${esc(c.t)}</b></div>`).join('') : '<p class="hint">QR library did not load.</p>';
  },
  saveEd(){
    this.readEd(); const e = this.ed;
    if (!e.steps.length){ toast('Add at least one step', 'warn'); return; }
    if (this.missions.some((m, i) => i !== this.edIdx && norm(m.id) === norm(e.id))){ toast('Another mission already uses that ID', 'warn'); return; }
    if (this.edIdx >= 0) this.missions[this.edIdx] = e; else this.missions.push(e);
    this.save(); toast(`Mission ${e.id} saved`, 'ok'); this.show('missions');
  },
  print(m){
    const was = this.ed; this.ed = JSON.parse(JSON.stringify(m)); $('#eId').value = m.id; $('#eTitle').value = m.title; $('#eShow').value = m.show; $('#eLimit').value = m.limit; $('#eRules').value = m.rules.join('\n');
    this.preview(); const cards = this.cards; this.ed = was;
    $('#printArea').innerHTML = cards.map(c => `<div class="pc"><img src="${CQ_LOGO}" alt="CognoSpace"><div>${qrSvg(c.d)}</div><h2>${esc(c.t)}</h2><p>${esc(c.s)} · ${APP}</p></div>`).join('');
    setTimeout(() => window.print(), 200);
  },
  random(){
    const pool = LS.get('adm.objects', []); if (!pool.length){ toast('Add official objects first (Official objects page)', 'warn'); return; }
    const n = clamp(+$('#eRandN').value || 4, 1, Math.min(12, pool.length)), pick = [...pool].sort(() => Math.random() - .5).slice(0, n).map(o => ({type:'cap', obj:o}));
    const push = this.ed.steps.filter(s => s.type === 'push'); push.forEach(p => pick.splice(Math.floor(Math.random()*(pick.length + 1)), 0, p));
    this.ed.steps = pick; this.renderEd();
  },
  async renderResults(){
    const runs = (await DB.all('runs').catch(() => [])).sort((a, b) => b.score - a.score || a.duration - b.duration);
    this.runs = runs;
    $('#rTable').innerHTML = runs.length ? `<thead><tr><th>#</th><th>Team</th><th>Mission</th><th>Score</th><th>Mode</th><th>Objects</th><th>Search</th><th>Mission time</th><th>When</th></tr></thead><tbody>${runs.map((r, i) => { const ev = (() => { const s = Mission.m, c = Mission.captures, J = Mission.judge, E = Mission.endQR, R = Mission.remaining, P = Mission.peeks, RS = Mission.rstats; const MO = Mission.runMode, MU = Mission.codeMult; Object.assign(Mission, {m:r.mission, captures:r.captures, judge:r.judge, endQR:r.endQR, remaining:r.remaining, peeks:r.peeks, rstats:r.rules, runMode:r.mode, codeMult:r.codeMult}); const v = Mission.evaluate(); Object.assign(Mission, {m:s, captures:c, judge:J, endQR:E, remaining:R, peeks:P, rstats:RS, runMode:MO, codeMult:MU}); return v; })();
      return `<tr><td><span class="rank ${i < 3 ? 'r' + (i + 1) : ''}">${i + 1}</span></td><td><b>${esc(r.team)}</b></td><td>${esc(r.missionId)} ${r.title ? `<small class="hint">${esc(r.title)}</small>` : ''}</td><td class="sc">${r.score}</td><td>${r.mode === 'code' ? `<span class="csb code">Code ×${r.codeMult || 1}</span>` : '<span class="csb rule">Rules</span>'}</td><td>${ev.found}/${ev.exp}</td><td class="mono">${fmtT(r.searchSec || 0)}</td><td class="mono">${fmtT(r.duration)}</td><td><small class="hint">${new Date(r.at).toLocaleString([], {dateStyle:'medium', timeStyle:'short'})}</small></td></tr>`; }).join('')}</tbody>`
      : '<tbody><tr><td style="text-align:center;padding:2rem" class="hint">No missions have been run on this device yet.</td></tr></tbody>';
  }
};
function qrSvg(text){ const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({cellSize:4, margin:2, scalable:true}); }
function renderPts(sel){
  const rows = [['Correct object captured', PTS.found], ['Captured in the right order', PTS.order], ['Checkpoint QR matches the photo', PTS.cp], ['Whole sequence in order', PTS.full], ['Push task fully done', PTS.pushFull], ['Finished with END QR', PTS.finish], ['Time bonus', '+1 / 10 s'], ['Wrong object captured', PTS.wrong], ['Duplicate capture', PTS.dup], ['Mission peek', PTS.peek], ['Route sign obeyed (condition fired)', PTS.sign], ['Route sign missed', PTS.signMiss], ['Take-over in a zone or stop', PTS.override]];
  $(sel).innerHTML = rows.map(([n, v]) => `<div><span>${n}</span><b class="${typeof v === 'number' && v < 0 ? 'n' : 'p'}">${typeof v === 'number' && v > 0 ? '+' + v : v}</b></div>`).join('');
}

/* =====================================================================
   EVENTS
   ===================================================================== */
// landing
$('#hTeam').onclick = $('#hTeam2').onclick = $('#hLaunch').onclick = () => go('app', 'app');
$('#hCam').onclick = () => { go('cam', 'cam'); $('#camCode').value = LS.get('camCode', ''); renderRejoin(); };
function renderRejoin(){ const c = LS.get('camCode', ''), b = $('#camReBtn'); b.hidden = !c; if (c) b.innerHTML = `${icon('i-link')}Reconnect to laptop ${c}`; }
$('#camScanBtn').onclick = () => Cam.scan();
$('#camScanX').onclick = () => Cam.stopScan();
$('#camReBtn').onclick = () => Cam.join(LS.get('camCode', ''));
$('#hAdmin').onclick = () => go('admin', 'admin');
// Admin button in the team app and phone bars (asks first if that would interrupt something)
$('#aAdmin').onclick = async () => {
  if (Mission.scanning() && !(await modal({title:'Leave the mission?', danger:true, ok:'Go to admin', text:'A mission is running. Opening admin leaves this screen and the robot will stop.'}))) return;
  Drive.stopAll(); go('admin', 'admin');
};
$('#camAdmin').onclick = async () => {
  if (Cam.joined && !(await modal({title:'Open admin on this phone?', ok:'Go to admin', text:'This phone is streaming to a laptop. Opening admin disconnects the robot camera.'}))) return;
  Cam.leave(); go('admin', 'admin');
};
$('#camJoinAdmin').onclick = () => { Cam.leave(); go('admin', 'admin'); };
$('#camJoinHome').onclick = () => { Cam.leave(); go('home'); };
addEventListener('scroll', () => $('#lnav').classList.toggle('scrolled', scrollY > 10), {passive:true});
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting){ e.target.classList.add('in'); io.unobserve(e.target); if (e.target.dataset.count) countUp(e.target, +e.target.dataset.count, v => Math.round(v) + '+', 1400); } }), {threshold:.15});
$$('.rv, [data-count]').forEach(el => io.observe(el));
const mq = [['i-cam', 'Collect photos'], ['i-brain', 'Train in the browser'], ['i-send', 'Send to the robot'], ['i-wifi', 'Wi-Fi video'], ['i-bt', 'Bluetooth driving'], ['i-qr', 'QR missions'], ['i-trophy', 'Live scoring'], ['i-shield', 'Data stays on device']];
$('#marq').innerHTML = [...mq, ...mq].map(([i, t]) => `<span>${icon(i)}${t}</span>`).join('');
renderPts('#ptsList');
// phone
$('#camHome').onclick = () => go('home');
$('#camJoinBtn').onclick = () => Cam.join($('#camCode').value);
$('#camCode').addEventListener('keydown', e => { if (e.key === 'Enter') Cam.join($('#camCode').value); });
$('#camCode').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); });
$$('[data-ct]').forEach(b => b.onclick = () => Cam.tool(b.dataset.ct));
// app header
$('#aLogo').onclick = async () => { if (['search', 'reveal', 'run'].includes(Mission.state) && !(await modal({title:'Leave the mission?', text:'The timer keeps running while you are away.', ok:'Go home'}))) return; go('home'); };
$('#stepper').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) Page.set(b.dataset.p); });
$('#camChip').onclick = () => Source.remote ? Source.phone() : openPair();
$('#bleChip').onclick = bleToggle;
$('#eraseBtn').onclick = async () => {
  if (['search', 'reveal', 'run'].includes(Mission.state)){ toast('Finish or end the mission first', 'warn'); return; }
  if (!(await modal({title:'Erase all data on this device?', danger:true, ok:'Erase everything', text:`This deletes <b>${Data.real().length} objects</b>, <b>${Data.total()} photos</b>, the trained model, your conditions, mission results and team settings from this browser. Organiser missions are kept. This cannot be undone.`}))) return;
  Drive.stopAll(); for (const s of ['classes', 'images', 'runs', 'kv']) await DB.clear(s);
  for (const k of ['settings', 'page', 'sel', 'src', 'rules', 'prog', 'cs']) LS.del(k);
  toast('All data erased. Reloading…', 'ok'); setTimeout(() => location.reload(), 900);
};
// stage
$('#srcSeg').addEventListener('click', e => { const b = e.target.closest('[data-src]'); if (!b) return; b.dataset.src === 'laptop' ? Source.laptop() : Source.phone(); });
$('#emLaptop').onclick = () => Source.laptop();
$('#emRobot').onclick = () => Source.phone();
$$('[data-v]').forEach(b => b.onclick = () => {
  const v = b.dataset.v;
  if (v === 'rot' || v === 'mirror' || v === 'flip'){ S[v] = !S[v]; saveS(); renderSource(); }
  else if (v === 'power') Source.power();
  else if (v === 'switch') Source.switchCam();
  else if (v === 'torch') Link.send({t:'torch'});
  else if (v === 'zoom') Source.zoomStep();
  else if (v === 'wide'){ if (!Link.info?.wideOk){ toast(Source.kind === 'phone' ? 'This phone does not let the browser use an ultrawide lens' : 'Ultrawide needs the robot camera (phone)', 'warn'); return; } Link.send({t:'wide', v:!Link.info.wide}); }
  else if (v === 'focus') Source.focusStep();
  else if (v === 'horn') horn(1);
  else if (v === 'full') document.fullscreenElement ? document.exitFullscreen() : $('#stage').requestFullscreen?.();
});
// click the video to focus on that spot (cameras that allow it)
$('#stage').addEventListener('click', e => {
  if (Source.kind === 'none' || e.target.closest('button, a, input, .hud, .det')) return;
  const r = vid.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  let x = (e.clientX - r.left)/r.width, y = (e.clientY - r.top)/r.height;
  if ((S.mirror ? -1 : 1)*(S.rot ? -1 : 1) < 0) x = 1 - x; if ((S.flip ? -1 : 1)*(S.rot ? -1 : 1) < 0) y = 1 - y;
  const ring = document.createElement('div'); ring.className = 'focusring'; const sr = $('#stage').getBoundingClientRect();
  ring.style.left = (e.clientX - sr.left) + 'px'; ring.style.top = (e.clientY - sr.top) + 'px'; $('#stage').appendChild(ring); setTimeout(() => ring.remove(), 900);
  Source.focusStep({x, y});
});
S.scan = 'wide';   // locked: the AI always scans left + centre + right
$('#zone').value = S.zone; setRange($('#zone')); $('#zoneOut').textContent = S.zone + '%';
$('#zone').addEventListener('input', e => { S.zone = +e.target.value; setRange(e.target); $('#zoneOut').textContent = fullScan() ? 'Full' : S.zone + '%'; saveS(); if (isWide()) toast('Ultrawide is on, so the AI checks the full height. The slider counts again with the normal lens.'); else if (fullScan()) toast('Left + centre + right checks the whole picture. The slider sets the box for Centre, Left or Right only.'); });
// collect
$('#objAdd').onclick = async () => { const c = await addObj($('#objName').value); if (!c){ $('#objName').focus(); return; } $('#objName').value = ''; await selectObj(c.id); renderObjects(); renderOffList(); renderStepper(); toast(`Added “${c.name}”. Hold the shutter to take photos.`, 'ok'); };
$('#objName').addEventListener('keydown', e => { if (e.key === 'Enter') $('#objAdd').click(); });
$('#offList').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.hasAttribute('data-offall')){ let n = 0; for (const o of LS.get('adm.objects', [])) if (await addObj(o)) n++; toast(`Added ${n} objects`, 'ok'); }
  else { const c = await addObj(b.dataset.off); if (c) await selectObj(c.id); }
  renderObjects(); renderOffList(); renderStepper();
});
$('#objList').addEventListener('click', e => { const o = e.target.closest('.obj'); if (o) selectObj(o.dataset.id); });
$('#selCard').addEventListener('pointerdown', e => { const b = e.target.closest('#capBtn'); if (!b) return; e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch {} Shoot.start(b); });
['pointerup', 'pointercancel'].forEach(ev => document.addEventListener(ev, () => { if (Shoot.on && !Shoot.key) Shoot.stop(); }));
$('#selCard').addEventListener('click', async e => {
  const c = Data.byId(selId); if (!c) return;
  if (e.target.closest('#selGray')){ await Data.setProp(c.id, 'gray', !c.gray); renderSel(); renderStepper(); toast(c.gray ? `${c.name}: colour is ignored. Train again to use it.` : `${c.name}: colour counts again. Train again to use it.`, 'ok'); }
  else if (e.target.closest('#selFind')){
    if (!Data.count(c.id)){ toast('Take some photos first', 'warn'); return; }
    const b = e.target.closest('#selFind'); b.disabled = true; b.innerHTML = '<i class="spin"></i>Reading…';
    const f = await OCR.fromPhotos(c);
    if (f){ await Data.setProp(c.id, 'text', f.word); toast(`Found “${f.word}” in ${f.n} of ${f.of} photos`, 'ok'); } else toast('No clear word found. Type it yourself.', 'warn');
    renderSel();
  }
  else if (e.target.closest('#selUp')) Upload.open();
  else if (e.target.closest('#selDel')){ if (await modal({title:`Delete “${c.name}”?`, text:`Its ${Data.count(c.id)} photos are removed from this device.`, ok:'Delete', danger:true})){ await Data.remove(c.id); selId = Data.real()[0]?.id || 'bg'; LS.set('sel', selId); renderCollect(); renderStepper(); toast(`Deleted ${c.name}`); } }
  else if (e.target.closest('#selClear')){ if (Data.count(c.id) && await modal({title:`Clear photos of “${c.name}”?`, text:'The object stays. Take new photos afterwards.', ok:'Clear', danger:true})){ await Data.clearImages(c.id); renderSel(); renderObjects(); renderStepper(); } }
  else { const gi = e.target.closest('.gi button'); if (gi){ const d = gi.closest('.gi'); await Data.delImage(c.id, d.dataset.id); d.remove(); renderSelCount(); renderObjects(); renderStepper(); } }
});
$('#selCard').addEventListener('change', async e => {
  if (e.target.id === 'selText'){ const c = Data.byId(selId); if (!c) return; const t = String(e.target.value).trim().toUpperCase().slice(0, 24); e.target.value = t; await Data.setProp(c.id, 'text', t);
    if (t){ toast(`${c.name} is also found by the word “${t}”`, 'ok'); OCR.ensure(); } else toast(`${c.name}: text reading off`); return; }
  if (e.target.id !== 'selName') return; if (!(await Data.rename(selId, e.target.value))){ toast('Name is empty or already used', 'warn'); e.target.value = Data.byId(selId)?.name || ''; } renderObjects(); });
$('#upFile').onchange = e => Upload.files([...e.target.files]);
$('#toTrain').onclick = () => Page.set('code');
$('#toTrain2').onclick = () => Page.set('train');
rulesEvents(); obsEvents(); codeEvents(); calibEvents(); CodeMode.init(); renderKeys();
// train
$('#trainBtn').onclick = () => Brain.train();
$('#sendBtn').onclick = () => Brain.send();
$('#toMission').onclick = () => Page.set('mission');
$('#strict').value = S.strict; setRange($('#strict')); $('#strictOut').textContent = ['Relaxed', 'Normal', 'Strict'][S.strict];
$('#strict').addEventListener('input', e => { S.strict = +e.target.value; setRange(e.target); $('#strictOut').textContent = ['Relaxed', 'Normal', 'Strict'][S.strict]; saveS(); });
// drive
$('#numrow').addEventListener('click', e => { const k = e.target.closest('[data-sp]'); if (k){ S.speed = +k.dataset.sp; saveS(); Drive.update(); } });
$('#kbd').addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g){ e.preventDefault(); Page.set(g.dataset.go); } });
$('#kbd').addEventListener('pointerdown', e => { const k = e.target.closest('[data-k]'); if (!k) return; e.preventDefault(); if (k.dataset.k === 'stop'){ if (Rules.testing) Rules.clear(true); Drive.stopAll(); return; } try { k.setPointerCapture(e.pointerId); } catch {} Drive.press(k.dataset.k, true); });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => $('#kbd').addEventListener(ev, e => { const k = e.target.closest?.('[data-k]'); if (k && k.dataset.k !== 'stop') Drive.press(k.dataset.k, false); }));
for (const [id, key, out, fmt] of [['trim', 'trim', 'trimOut', v => (v > 0 ? '+' : '') + v], ['turn', 'turn', 'turnOut', v => v + '%'], ['pwmL', 'pwmL', 'pwmLOut', v => v + '%'], ['pwmR', 'pwmR', 'pwmROut', v => v + '%']]){
  const el = $('#' + id); el.value = S[key]; setRange(el); $('#' + out).textContent = fmt(S[key]);
  el.addEventListener('input', () => { S[key] = +el.value; setRange(el); $('#' + out).textContent = fmt(S[key]); saveS(); Drive.update(); });
}
{ const q = $('#qeSecs'); q.value = S.qeSecs; setRange(q); $('#qeOut').textContent = fmtS(S.qeSecs);
  q.addEventListener('input', () => { S.qeSecs = +q.value; setRange(q); $('#qeOut').textContent = fmtS(S.qeSecs); saveS(); }); }
$('#blePrefix').value = S.blePrefix; $('#blePrefix').addEventListener('input', e => { S.blePrefix = e.target.value; saveS(); });
// keyboard
const keyOf = e => { const k = KEYCODES[e.code] || (/^(Key|Digit|Numpad)[A-Z0-9]$/.test(e.code) ? e.code.slice(-1) : null); return k && PKEYS.includes(k) ? k : null; };
document.addEventListener('keydown', e => {
  if (View.cur !== 'app' || !$('#modal').hidden || e.target.matches('input,textarea,select') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (Page.cur === 'collect'){
    if ((e.code === 'KeyC' || e.code === 'Space') && !e.repeat){ e.preventDefault(); Shoot.key = true; Shoot.start(); }
    return;
  }
  if (Page.cur !== 'mission') return;
  const d = keyOf(e);
  if (d && Prog.move(d)){ e.preventDefault(); if (!e.repeat) Drive.press(d, true, e.shiftKey); return; }
  if (e.code === 'KeyO' && !e.repeat){ Rules.takeover(); return; }
  if (e.code === 'Space'){ e.preventDefault(); if (Rules.testing) Rules.clear(true); Drive.stopAll(); const s = $('#kbd .space'); s.classList.add('on'); setTimeout(() => s.classList.remove('on'), 200); return; }
  if (e.key === 'Shift'){ Drive.shift = true; Drive.update(); return; }
  if (e.repeat) return;
  if (e.code === 'KeyC') Mission.capture(); else if (e.code === 'KeyH') Mission.peek();
});
document.addEventListener('keyup', e => {
  if ((e.code === 'KeyC' || e.code === 'Space') && Shoot.key){ Shoot.key = false; Shoot.stop(); }
  const d = keyOf(e); if (d && Drive.keys.has(d)) Drive.press(d, false);
  if (e.key === 'Shift' && Drive.shift){ Drive.shift = false; Drive.update(); }
});
addEventListener('blur', () => { if (Drive.keys.size) Drive.stopAll(); if (Shoot.key){ Shoot.key = false; Shoot.stop(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden && Drive.moving()) Drive.stopAll(); });
// admin
$('#admGo').onclick = () => Admin.login();
$('#admPw').addEventListener('keydown', e => { if (e.key === 'Enter') ($('#admPw2').hidden ? Admin.login() : $('#admPw2').focus()); });
$('#admPw2').addEventListener('keydown', e => { if (e.key === 'Enter') Admin.login(); });
$('#admBack').onclick = $('#admHome').onclick = () => go('home');
$('#admOut').onclick = () => Admin.logout();
$$('.aside [data-a]').forEach(b => b.onclick = () => Admin.show(b.dataset.a));
$('#newMission').onclick = () => Admin.edit(-1);
$('#mList').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const A = Admin;
  if (b.dataset.ed) A.edit(+b.dataset.ed);
  else if (b.dataset.pr) A.print(A.missions[+b.dataset.pr]);
  else if (b.dataset.du){ const m = JSON.parse(JSON.stringify(A.missions[+b.dataset.du])); m.id = 'M' + String(A.missions.length + 1).padStart(2, '0'); A.missions.push(m); A.save(); A.renderList(); toast(`Duplicated as ${m.id}`, 'ok'); }
  else if (b.dataset.rm){ const m = A.missions[+b.dataset.rm]; if (await modal({title:`Delete mission ${m.id}?`, text:'Printed QR cards keep working, but the mission is removed from this list.', ok:'Delete', danger:true})){ A.missions.splice(+b.dataset.rm, 1); A.save(); A.renderList(); } }
});
$('#edCancel').onclick = () => Admin.show('missions');
$('#edSave').onclick = () => Admin.saveEd();
$('#ePrint').onclick = () => { Admin.readEd(); if (!Admin.ed.steps.length){ toast('Add at least one step', 'warn'); return; } Admin.print(Admin.ed); };
['eId', 'eTitle', 'eShow', 'eLimit', 'eRules'].forEach(id => $('#' + id).addEventListener('input', () => Admin.preview()));
$('#ePeek').onclick = () => { Admin.ed.peek = !Admin.ed.peek; Admin.renderEd(); };
$('#eUrlT').onclick = () => { Admin.ed.url = !Admin.ed.url; if (Admin.ed.url && !LS.get('adm.url', '')) toast('Set the results link in Settings first', 'warn'); Admin.renderEd(); };
$('#eCap').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (b){ Admin.ed.cap = b.dataset.m; Admin.renderEd(); } });
$('#eAddCap').onclick = () => { const v = clean($('#eObj').value); if (!v){ $('#eObj').focus(); return; } Admin.ed.steps.push({type:'cap', obj:v}); $('#eObj').value = ''; Admin.renderEd(); };
$('#eObj').addEventListener('keydown', e => { if (e.key === 'Enter') $('#eAddCap').click(); });
$('#eAddRoute').onclick = () => { const v = clean($('#eRouteIn').value); if (!v){ $('#eRouteIn').focus(); return; } (Admin.ed.route = Admin.ed.route || []).push({name:v, sign:$('#eRouteT').value === 'sign'}); $('#eRouteIn').value = ''; Admin.renderEd(); };
$('#eRouteIn').addEventListener('keydown', e => { if (e.key === 'Enter') $('#eAddRoute').click(); });
$('#eRoute').addEventListener('click', e => { const r = Admin.ed.route, mv = e.target.closest('[data-rmv]'), d = e.target.closest('[data-rdel]');
  if (mv){ const [i, s] = mv.dataset.rmv.split(',').map(Number); [r[i], r[i + s]] = [r[i + s], r[i]]; Admin.renderEd(); }
  if (d){ r.splice(+d.dataset.rdel, 1); Admin.renderEd(); } });
$('#eAddPush').onclick = () => { const f = clean($('#eFrom').value), t = clean($('#eTo').value); if (!f || !t){ toast('Fill in both zones', 'warn'); return; } Admin.ed.steps.push({type:'push', from:f, to:t}); $('#eFrom').value = $('#eTo').value = ''; Admin.renderEd(); };
$('#eSteps').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const s = Admin.ed.steps;
  if (b.dataset.del) s.splice(+b.dataset.del, 1);
  else if (b.dataset.mv){ const [i, d] = b.dataset.mv.split(',').map(Number); [s[i], s[i + d]] = [s[i + d], s[i]]; }
  Admin.renderEd();
});
$('#eRand').onclick = () => Admin.random();
$('#offSave').onclick = () => { const l = [...new Set($('#offTxt').value.split(/\n|,/).map(clean).filter(Boolean))]; LS.set('adm.objects', l); $('#offTxt').value = l.join('\n'); $('#offCount').textContent = `${l.length} objects`; toast(`Saved ${l.length} official objects`, 'ok'); };
$('#offCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#offTxt').value); toast('Copied', 'ok'); } catch {} };
$('#sUrl').addEventListener('input', e => LS.set('adm.url', e.target.value.trim()));
$('#sPwBtn').onclick = async () => { const a = $('#sPw1').value, b = $('#sPw2').value; if (a.length < 4){ toast('Use at least 4 characters', 'warn'); return; } if (a !== b){ toast('Passwords do not match', 'warn'); return; } LS.set('adm.hash', await hashPw(a)); $('#sPw1').value = $('#sPw2').value = ''; toast('Password updated', 'ok'); };
$('#rCsv').onclick = () => { const r = Admin.runs || []; if (!r.length) return toast('No results yet', 'warn'); const rows = [['rank', 'team', 'mission', 'score', 'search_s', 'mission_s', 'end_qr', 'captures', 'date'], ...r.map((x, i) => [i + 1, x.team, x.missionId, x.score, x.searchSec || 0, x.duration, x.endQR ? 'yes' : 'no', x.captures.map(c => c.label).join(' > '), new Date(x.at).toISOString()])]; download('cogno-aivision-results.csv', rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv'); };
$('#rJson').onclick = () => { const r = Admin.runs || []; if (!r.length) return toast('No results yet', 'warn'); download('cogno-aivision-results.json', JSON.stringify(r)); };
$('#rClear').onclick = async () => { if (await modal({title:'Clear all results on this device?', text:'Saved mission results and captured photos are deleted.', ok:'Clear', danger:true})){ await DB.clear('runs'); Admin.renderResults(); toast('Results cleared', 'ok'); } };

/* =====================================================================
   START
   ===================================================================== */
(async function start(){
  if (window.qrcode?.stringToBytesFuncs?.['UTF-8']) qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
  await Data.load(); await Brain.load();
  if (!selId || !Data.byId(selId)) selId = Data.real()[0]?.id || 'bg';
  renderBle(); renderSource(); renderDrive(); renderStepper();
  requestAnimationFrame(frame); Engine.loop();
  routeHash(); addEventListener('hashchange', routeHash);
})();
function routeHash(){
  const h = location.hash, m = /^#cam=([A-Za-z]{4})/.exec(h);
  if (m){ View.set('cam'); $('#camCode').value = m[1].toUpperCase(); Cam.join(m[1]); }
  else if (h === '#cam'){ View.set('cam'); $('#camCode').value = LS.get('camCode', ''); renderRejoin(); }
  else if (h === '#app') View.set('app');
  else if (h === '#admin') View.set('admin');
  else if (!h || h === '#' || h === '#home') View.set('home');
}
