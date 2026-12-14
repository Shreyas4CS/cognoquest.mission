'use strict';
/* Cogno AI-Vision Mission · code blocks and obstacle rules (Step 2) */
/* =====================================================================
   CODE (Step 3) · kid blocks → a small program saved on the robot
   The robot runs firmware aiv-2.0 ("block runner"). The webpage sends the
   program over Bluetooth (G,BEGIN … G,END), the robot checks it, saves it
   and answers G,OK. Obstacle rules run on the robot itself.
   ===================================================================== */
const PKEYS = [...'WASDQEZXRFGTIJKLUYBNVM', 'Up', 'Down', 'Left', 'Right', ...'1234567890'];
const PKEY_LBL = k => ({Up:'↑ Up', Down:'↓ Down', Left:'← Left', Right:'→ Right'})[k] || k;
const PMOVES = {f:'Move forward', b:'Move backward', l:'Spin left', r:'Spin right', fl:'Curve left', fr:'Curve right', tl:'Turn left (one tap)', tr:'Turn right (one tap)', stop:'Stop'};
const PSPEEDS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
for (const v of PSPEEDS) PMOVES['sp' + v] = `Set speed ${v}%`;
const PMOVE_SHORT = {f:'forward', b:'back', l:'spin L', r:'spin R', fl:'curve L', fr:'curve R', tl:'turn L', tr:'turn R', stop:'stop'};
for (const v of PSPEEDS) PMOVE_SHORT['sp' + v] = `speed ${v}%`;
const moveOpts = cur => `<optgroup label="Move">${Object.entries(PMOVES).filter(([m]) => !m.startsWith('sp')).map(([m, t]) => `<option value="${m}" ${m === cur ? 'selected' : ''}>${t}</option>`).join('')}</optgroup><optgroup label="Speed">${PSPEEDS.map(v => `<option value="sp${v}" ${'sp' + v === cur ? 'selected' : ''}>Set speed ${v}%</option>`).join('')}</optgroup>`;
const HOLD = {f:[1, 0], b:[-1, 0], l:[0, -1], r:[0, 1], fl:[1, -1], fr:[1, 1]};
const KEYCODES = {ArrowUp:'Up', ArrowDown:'Down', ArrowLeft:'Left', ArrowRight:'Right'};   // keyboard code → block key name
const SENS = {F:'Front', L:'Left', R:'Right', B:'Back'};
const TRIG_PINS = [4, 5, 15, 16, 17, 18, 19, 21, 22, 23, 32, 33], ECHO_PINS = [...TRIG_PINS, 34, 35, 36, 39];
const SENS_DEF = {F:[5, 18], L:[16, 35], R:[19, 34], B:[23, 36]};
const OACT = {
  STOP: {t:'Stop', d:'Stops while it is too close. You can still back away.', ic:'i-stop', c:'#F0434F'},
  SLOW: {t:'Slow down', d:'Caps the speed while it is close.', ic:'i-slow', c:'#D69A00', speed:1},
  LEFT: {t:'Steer left', d:'Spins left for the seconds you set, then drives on.', ic:'i-turnl', c:'#10C08A', speed:1, secs:1},
  RIGHT:{t:'Steer right', d:'Spins right for the seconds you set, then drives on.', ic:'i-turnr', c:'#10C08A', speed:1, secs:1},
  BACK: {t:'Back up', d:'Reverses for the seconds you set, then drives on.', ic:'i-arrowdown', c:'#0B74CF', speed:1, secs:1}
};
/* Calibrate → "Swap left and right wheels": the obstacle rules run on the robot, so the swap is written into
   the program we upload (steer left ↔ steer right). The page always shows what you chose. */
const oMirror = act => S.swapLR ? ({LEFT:'RIGHT', RIGHT:'LEFT'}[act] || act) : act;
const ODEF = {s:'F', cm:20, act:'STOP', secs:.6, speed:50, always:false, on:true};
const PROG_DEF = () => ({name:'CognoAIV-Car-01', sensors:[], keys:[], obs:[]});   // empty: only the fixed motor driver pins
/* one-time reset: older versions started with key blocks. Every device starts again with an empty
   Code tab (only the fixed motor driver pins). The Bluetooth name is kept */
(() => { if (LS.get('progV', 0) >= 2) return; const p = LS.get('prog', null); if (p) LS.set('prog', {name:p.name || PROG_DEF().name, sensors:[], keys:[], obs:[]}); LS.set('progV', 2); })();
function obsText(o, html = true){
  const b = s => html ? `<b>${esc(s)}</b>` : s, A = OACT[o.act];
  const what = {STOP:b('stop'), SLOW:`${b('slow down')} to ${o.speed}%`, LEFT:`${b('steer left')} for ${fmtS(o.secs)} at ${o.speed}%`, RIGHT:`${b('steer right')} for ${fmtS(o.secs)} at ${o.speed}%`, BACK:`${b('back up')} for ${fmtS(o.secs)} at ${o.speed}%`}[o.act];
  return `When the ${b(SENS[o.s] + ' sensor')} is less than ${b(o.cm + ' cm')} → ${what}${o.always ? ' · always' : ' · in Auto drive'}`;
}

const Prog = {
  d:Object.assign(PROG_DEF(), LS.get('prog', {})),
  robot:null, reading:null, dist:{}, distAt:0, wait:null, busy:false, oForm:null,
  save(){ LS.set('prog', this.d); renderStepper(); },
  move(k){ return this.d.keys.find(x => x.k === k)?.m; },
  sensor(id){ return this.d.sensors.find(s => s.id === id); },
  /* the program as text lines (the same text the robot stores) */
  lines(){
    const L = [`N,${this.d.name}`];
    for (const s of this.d.sensors) L.push(`U,${s.id},${s.trig},${s.echo}`);
    for (const o of this.d.obs) if (o.on && this.sensor(o.s)) L.push(`R,${o.s},${o.cm},${oMirror(o.act)},${Math.round((o.secs || .5)*1000)},${o.speed},${o.always ? 1 : 0},0`);
    for (const k of this.d.keys) L.push(`K,${k.k},${k.m}`);
    return L;
  },
  synced(){ return !!this.robot && this.robot.join('|') === this.lines().join('|'); },
  problems(){
    const p = [], used = {};
    if (!/^Cogno[A-Za-z0-9_-]{1,19}$/.test(this.d.name)) p.push({w:'name', t:'The Bluetooth name must be Cogno + 1 to 19 letters, numbers, - or _'});
    for (const s of this.d.sensors) for (const [pin, role] of [[s.trig, 'TRIG'], [s.echo, 'ECHO']]){
      if (used[pin]) p.push({w:'s' + s.id, t:`Pin ${pin} is used twice (${used[pin]} and ${SENS[s.id]} ${role})`}); else used[pin] = `${SENS[s.id]} ${role}`;
    }
    const keys = {}; for (const k of this.d.keys){ if (keys[k.k]) p.push({w:'k' + k.k, t:`Key ${k.k} has two blocks`}); keys[k.k] = 1; }
    return p;
  },
  /* ---- from the robot ---- */
  onLine(p){
    const k = p[1];
    if (k === 'BEGIN'){ this.reading = []; return; }
    if (k === 'END'){ if (this.reading){ this.robot = this.reading; this.reading = null; renderCode(); renderStepper(); } return; }
    if (k === 'OK'){ this.robot = this.lines(); this.done(true); return; }
    if (k === 'ERR'){ this.done(false, p.slice(2).join(',')); return; }
    if (k === 'RESTART'){ this.restarting = p[2]; toast(`Robot restarts as ${p[2]}… reconnecting`, 'ok'); return; }
    if (this.reading) this.reading.push(p.slice(1).join(','));
  },
  onDist(parts){
    for (const x of parts){ const [id, v] = x.split('='); if (SENS[id]) this.dist[id] = +v || 0; }
    const now = performance.now(); if (now - this.distAt < 120) return; this.distAt = now; renderDist();
  },
  onObstacle(p){
    const o = {s:p[2], cm:+p[3], act:oMirror(p[4])}, A = OACT[o.act];
    const msg = `Obstacle! ${SENS[o.s] || o.s} sensor ${o.cm} cm → ${A ? A.t.toLowerCase() : o.act}`;
    toast(msg, o.act === 'STOP' ? 'bad' : 'warn'); Rules.log('Ultrasonic', msg);
  },
  /* use the program that is on the robot */
  fromLines(L){
    const d = {name:this.d.name, sensors:[], keys:[], obs:this.d.obs.map(o => ({...o, on:false}))};
    for (const ln of L){ const p = ln.split(',');
      if (p[0] === 'N') d.name = p[1];
      else if (p[0] === 'U') d.sensors.push({id:p[1], trig:+p[2], echo:+p[3]});
      else if (p[0] === 'K' && PMOVES[p[2]]) d.keys.push({k:p[1], m:p[2]});
      else if (p[0] === 'R'){
        const o = {s:p[1], cm:+p[2], act:oMirror(p[3]), secs:+p[4]/1000, speed:+p[5], always:p[6] === '1', on:true};
        const same = d.obs.find(x => !x.on && x.s === o.s && x.cm === o.cm && x.act === o.act && x.secs === o.secs && x.speed === o.speed && x.always === o.always);
        if (same) same.on = true; else d.obs.push({...o, id:'o' + Math.random().toString(36).slice(2, 8)});
      }
    }
    this.d = d; this.save();
  },
  done(ok, err){ const w = this.wait; this.wait = null; clearTimeout(this.waitT); if (w) w(ok ? null : (err || 'No answer')); },
  async upload(){
    if (this.busy) return;
    if (!BLE.connected){ toast('Connect the robot first', 'warn'); return; }
    if (!BLE.canProg){ toast('This robot has old firmware. Upload the new robot code once with the Arduino IDE.', 'bad'); return; }
    const pr = this.problems(); if (pr.length){ toast(pr[0].t, 'bad'); renderCode(); return; }
    Drive.stopAll(); this.busy = true; renderCode();
    const L = this.lines(), oldName = BLE.name;
    const res = new Promise(r => { this.wait = r; this.waitT = setTimeout(() => this.done(false, 'The robot did not answer. Try again.'), 6000); });
    BLE.sendBulk(['G,BEGIN', ...L.map(l => 'G,' + l), `G,END,${L.length}`]);
    const err = await res; this.busy = false;
    if (err){ toast('Upload failed: ' + err, 'bad'); renderCode(); return; }
    toast(this.d.name !== oldName ? `Uploaded! The robot is now called ${this.d.name}.` : 'Uploaded! The robot saved your program.', 'ok');
    renderCode(); renderObs(); renderStepper();
  }
};

/* ---------- the blocks ---------- */
const pinOpts = (list, cur, taken) => list.map(p => `<option value="${p}" ${p === cur ? 'selected' : ''} ${taken.has(p) && p !== cur ? 'disabled' : ''}>${p}${taken.has(p) && p !== cur ? ' ·used' : ''}</option>`).join('');
function renderCode(){
  if (Page.cur !== 'code') return;
  const d = Prog.d, pr = Prog.problems(), bad = new Set(pr.map(x => x.w)), taken = new Set(d.sensors.flatMap(s => [s.trig, s.echo]));
  const usedKeys = new Set(d.keys.map(k => k.k)), freeKeys = PKEYS.filter(k => !usedKeys.has(k)), freeSens = Object.keys(SENS).filter(id => !Prog.sensor(id));
  const nObs = d.obs.filter(o => o.on && Prog.sensor(o.s)).length;
  $('#cProg').innerHTML = `
    <div class="bhat" style="--c:var(--brand)">${icon('i-power')}When the robot starts</div>
    <div class="blk lock">${icon('i-lock')}Motor driver pins <span class="fix">ENA 13</span><span class="fix">IN1 12</span><span class="fix">IN2 14</span><span class="fix">ENB 27</span><span class="fix">IN3 26</span><span class="fix">IN4 25</span><small>Fixed for every team.</small></div>
    <div class="blk ${bad.has('name') ? 'bad' : ''}" style="--c:var(--violet)">${icon('i-bt')}Bluetooth name <span class="fix">Cogno</span><input id="cName" maxlength="19" value="${esc(d.name.replace(/^Cogno/, ''))}" aria-label="Bluetooth name after Cogno"></div>
    ${d.sensors.map(s => `<div class="blk ${bad.has('s' + s.id) ? 'bad' : ''}" style="--c:#0EA5B7">${icon('i-sonar')}Ultrasonic sensor <select data-sid="${s.id}" data-sf="id">${Object.entries(SENS).map(([k, v]) => `<option value="${k}" ${k === s.id ? 'selected' : ''} ${k !== s.id && Prog.sensor(k) ? 'disabled' : ''}>${v}</option>`).join('')}</select> TRIG <select data-sid="${s.id}" data-sf="trig">${pinOpts(TRIG_PINS, s.trig, taken)}</select> ECHO <select data-sid="${s.id}" data-sf="echo">${pinOpts(ECHO_PINS, s.echo, taken)}</select><button class="x" data-xs="${s.id}" title="Remove block" aria-label="Remove block">${icon('i-x')}</button></div>`).join('')}
    ${nObs ? `<div class="blk" style="--c:#E07A1F">${icon('i-sonar')}Obstacle rules: ${nObs} <small>Made in <a href="#" class="lnk" data-go="obs">Step 4 · Conditions</a>. They are uploaded with this program.</small></div>` : ''}
    <div class="bhat" style="--c:var(--sky)">${icon('i-key')}When a key is pressed</div>
    ${d.keys.map((k, i) => `<div class="blk ${bad.has('k' + k.k) ? 'bad' : ''}" style="--c:${k.m.startsWith('sp') ? '#7C4DFF' : 'var(--sky-d)'}">When <select data-ki="${i}" data-kf="k">${PKEYS.map(x => `<option value="${x}" ${x === k.k ? 'selected' : ''} ${x !== k.k && usedKeys.has(x) ? 'disabled' : ''}>${PKEY_LBL(x)}</option>`).join('')}</select> is pressed → <select data-ki="${i}" data-kf="m">${moveOpts(k.m)}</select><button class="x" data-xk="${i}" title="Remove block" aria-label="Remove block">${icon('i-x')}</button></div>`).join('')}
    ${pr.length ? `<div class="warnlist" style="margin-top:.5rem">${pr.map(x => `<span class="tag bad">${esc(x.t)}</span>`).join('')}</div>` : ''}`;
  $('#cPal').innerHTML = `
    <div class="blk ${freeSens.length ? '' : 'off'}" draggable="true" data-add="sensor" style="--c:#0EA5B7">${icon('i-sonar')}Ultrasonic sensor <span class="fix">${4 - freeSens.length}/4</span></div>
    <div class="blk ${freeKeys.length ? '' : 'off'}" draggable="true" data-add="key" style="--c:var(--sky-d)">${icon('i-key')}When key is pressed → move</div>
    <div class="blk ${freeKeys.length ? '' : 'off'}" draggable="true" data-add="speed" style="--c:#7C4DFF">${icon('i-gauge')}When key is pressed → set speed</div>`;
  renderCodeRobot(); renderDist();
  $('#toTrain3').innerHTML = `<span class="ni">${icon('i-motor')}</span><span><b>Next: calibrate &amp; check</b><small>${Prog.synced() ? 'Program is on the robot · now test the motors and sensors' : 'Upload your program, then test the motors and sensors'}</small></span><span class="go">Calibrate${icon('i-next')}</span>`;
}
function renderCodeRobot(){
  const el = $('#cRobot'); if (!el) return;
  const tag = $('#cTag'), synced = Prog.synced();
  tag.className = 'tag ' + (synced ? 'ok' : 'violet'); tag.textContent = synced ? 'On robot ✓' : 'Not uploaded';
  let ic = 'i-bt', cls = '', title, sub, btns;
  if (!BLE.connected){ title = 'Connect your robot'; sub = 'Turn the robot on, then connect over Bluetooth to upload your program.'; btns = `<button class="btn btn--grad" id="cConnect">${icon('i-bt')}Connect robot</button>`; }
  else if (!BLE.canProg){ ic = 'i-warn'; cls = 'warn'; title = `${esc(BLE.name || 'Robot')} · firmware ${esc(BLE.fw || '?')}`; sub = 'This robot has old firmware. Upload the new robot code (aiv-2.0) once with the Arduino IDE, then come back.'; btns = ''; }
  else {
    cls = synced ? 'ok' : ''; ic = synced ? 'i-check' : 'i-upload';
    title = `${esc(BLE.name || 'Robot')} · firmware ${esc(BLE.fw)}`;
    sub = synced ? 'Your program is on the robot.' : Prog.robot ? 'Your blocks are different from the program on the robot.' : 'Reading the program on the robot…';
    btns = `${!synced && Prog.robot ? `<button class="btn btn--ghost btn--sm" id="cUseRobot">Use the robot's program</button>` : ''}<button class="btn btn--grad" id="cUpload" ${Prog.busy || synced || Prog.problems().length ? 'disabled' : ''}>${icon('i-upload')}${Prog.busy ? 'Uploading…' : synced ? 'Uploaded' : 'Upload to robot'}</button>`;
  }
  el.innerHTML = `<div class="crobot"><span class="ci ${cls}">${icon(ic)}</span><div class="grow"><b>${title}</b><small>${sub}</small></div><div class="row wrap">${btns}</div></div>`;
}
function renderDist(){
  const S0 = Prog.d.sensors, live = BLE.connected && BLE.canProg;
  const box = (s, big) => { const v = Prog.dist[s.id], has = live && v !== undefined, near = has && v > 0 && Prog.d.obs.some(o => o.on && o.s === s.id && v < o.cm);
    return big ? `<div class="usb" style="--w:${has && v ? Math.max(4, 100 - Math.min(v, 150)/1.5) : 0}%;--c:${near ? 'var(--red)' : 'var(--mint)'}"><small>${SENS[s.id]} · pins ${s.trig}/${s.echo}</small><b>${!has ? '—' : v ? v + ' cm' : 'clear'}</b><i></i></div>`
      : `<span class="${near ? 'near' : ''}">${s.id} ${!has ? '—' : v ? v + ' cm' : 'clear'}</span>`; };
  const html = !S0.length ? `<p class="hint">No sensors yet. Add an <b>Ultrasonic sensor</b> block.</p>` : `${live ? '' : `<p class="hint" style="margin-bottom:.5rem">Connect the robot and upload to see live distances.</p>`}<div class="uslive">${S0.map(s => box(s, true)).join('')}</div>`;
  for (const id of ['#cLive', '#oLive']){ const el = $(id); if (el && el.dataset.h !== html){ el.dataset.h = html; el.innerHTML = html; } }
  const st = $('#usStrip'); if (st){ st.hidden = !S0.length || !live; const h = S0.map(s => box(s, false)).join(''); if (st.dataset.h !== h){ st.dataset.h = h; st.innerHTML = h; } }
}
function addBlock(kind){
  const d = Prog.d;
  if (kind === 'sensor'){
    const id = Object.keys(SENS).find(k => !Prog.sensor(k)); if (!id) return toast('4 sensors is the maximum', 'warn');
    const taken = new Set(d.sensors.flatMap(s => [s.trig, s.echo]));
    let [t, e] = SENS_DEF[id]; if (taken.has(t)) t = TRIG_PINS.find(p => !taken.has(p)); taken.add(t); if (taken.has(e)) e = ECHO_PINS.slice().reverse().find(p => !taken.has(p));
    d.sensors.push({id, trig:t, echo:e});
  } else {
    const order = kind === 'speed' ? [...'1234567890', ...PKEYS] : PKEYS;   // speed blocks start on the number keys
    const k = order.find(x => !d.keys.some(y => y.k === x)); if (!k) return toast('All keys are used', 'warn');
    const n = '1234567890'.indexOf(k);
    d.keys.push({k, m:kind === 'speed' ? 'sp' + (n >= 0 ? (n + 1)*10 : 50) : 'f'});
  }
  Prog.save(); renderCode(); renderKeys();
}
function codeEvents(){
  const P = $('#pCode');
  P.addEventListener('click', async e => {
    const t = e.target, d = Prog.d;
    const xs = t.closest('[data-xs]'), xk = t.closest('[data-xk]'), add = t.closest('#cPal [data-add]'), go = t.closest('[data-go]');
    if (xs){ const id = xs.dataset.xs, n = d.obs.filter(o => o.s === id).length;
      if (n && !(await modal({title:`Remove the ${SENS[id]} sensor?`, text:`${n} obstacle rule${n > 1 ? 's use' : ' uses'} this sensor. ${n > 1 ? 'They' : 'It'} will stop working until you add the sensor again.`, ok:'Remove', danger:true}))) return;
      d.sensors = d.sensors.filter(s => s.id !== id); Prog.save(); renderCode(); }
    else if (xk){ d.keys.splice(+xk.dataset.xk, 1); Prog.save(); renderCode(); renderKeys(); }
    else if (add) addBlock(add.dataset.add);
    else if (go){ e.preventDefault(); if (go.dataset.go === 'obs'){ Page.set('rules'); openObs(true); } else Page.set(go.dataset.go); }
    else if (t.closest('#cConnect')) BLE.pair();
    else if (t.closest('#cUpload')) Prog.upload();
    else if (t.closest('#cUseRobot')){ if (await modal({title:"Use the robot's program?", text:'Your blocks will be replaced by the program saved on the robot.', ok:'Use it'})){ Prog.fromLines(Prog.robot); renderCode(); renderKeys(); } }
    else if (t.closest('#cReset')){ if (await modal({title:'Reset your blocks?', text:'Removes all your blocks. Only the fixed motor driver pins and the Bluetooth name stay. Obstacle rules stay in Conditions.', ok:'Reset', danger:true})){ const obs = d.obs; Prog.d = {...PROG_DEF(), name:d.name, obs}; Prog.save(); renderCode(); renderKeys(); } }
  });
  P.addEventListener('change', e => {
    const t = e.target, d = Prog.d;
    if (t.dataset.sid){ const s = Prog.sensor(t.dataset.sid), f = t.dataset.sf;
      if (f === 'id'){ const old = s.id; s.id = t.value; d.obs.forEach(o => { if (o.s === old) o.s = s.id; }); } else s[f] = +t.value;
      Prog.save(); renderCode(); }
    if (t.dataset.ki){ const k = d.keys[+t.dataset.ki]; k[t.dataset.kf] = t.value; Prog.save(); renderCode(); renderKeys(); }
  });
  P.addEventListener('input', e => { if (e.target.id === 'cName'){ Prog.d.name = 'Cogno' + e.target.value.trim(); Prog.save(); clearTimeout(Prog.nameT); Prog.nameT = setTimeout(() => { const f = document.activeElement === e.target, pos = e.target.selectionStart; renderCode(); if (f){ const n = $('#cName'); n.focus(); n.setSelectionRange(pos, pos); } }, 400); renderCodeRobot(); } });
  // drag from the palette into the program
  let dragKind = null;
  P.addEventListener('dragstart', e => { const b = e.target.closest?.('#cPal [data-add]'); dragKind = b ? b.dataset.add : null; if (b){ e.dataTransfer.setData('text/plain', b.dataset.add); e.dataTransfer.effectAllowed = 'copy'; } });
  P.addEventListener('dragend', () => { dragKind = null; $('#cProg').classList.remove('drop'); });
  const prog = $('#cProg');
  prog.addEventListener('dragover', e => { if (!dragKind) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; prog.classList.add('drop'); });
  prog.addEventListener('dragleave', () => prog.classList.remove('drop'));
  prog.addEventListener('drop', e => { e.preventDefault(); prog.classList.remove('drop'); const k = e.dataTransfer.getData('text/plain') || dragKind; dragKind = null; if (k === 'sensor' || k === 'key' || k === 'speed') addBlock(k); });
  $('#toTrain3').onclick = () => Page.set('calib');
}

/* ---------- obstacle rules (in Step 2 · Conditions) ---------- */
function renderObs(){
  const el = $('#oBody'); if (!el || Page.cur !== 'rules') return;
  const d = Prog.d, F = Prog.oForm || (Prog.oForm = {...ODEF}), sens = d.sensors;
  $('#oOn').textContent = $('#oOn2').textContent = d.obs.filter(o => o.on && Prog.sensor(o.s)).length + ' on';
  if (!sens.length){ el.innerHTML = `<p class="hint" style="margin-bottom:.7rem">Ultrasonic sensors measure how far away things are. In <b>Auto drive</b> the robot can use them to steer around obstacles by itself.</p><div class="gempty">No sensors yet. Add <b>Ultrasonic sensor</b> blocks in <b>Step 2 · Code</b> first.<div style="margin-top:.6rem"><button class="btn btn--sm" data-go="code">${icon('i-code')}Go to Code</button></div></div>`; return; }
  if (!Prog.sensor(F.s)) F.s = sens[0].id;
  const A = OACT[F.act];
  const fld = (k, lab, min, max, step, fmt) => `<label class="field">${lab} <output class="mono">${fmt(F[k])}</output><input type="range" data-of="${k}" min="${min}" max="${max}" step="${step}" value="${F[k]}"></label>`;
  let opts = fld('cm', 'Less than', 5, 100, 1, v => v + ' cm');
  if (A.secs) opts += fld('secs', 'For how long', .1, 3, .1, fmtS);
  if (A.speed) opts += fld('speed', 'Speed', 15, 100, 5, v => v + '%');
  opts += `<div class="field">Works<div class="seg3" id="oAlways" style="margin-top:.3rem"><button data-al="0" class="${F.always ? '' : 'on'}">in Auto drive</button><button data-al="1" class="${F.always ? 'on' : ''}">always</button></div></div>`;
  const synced = Prog.synced(), ready = BLE.connected && BLE.canProg;
  el.innerHTML = `
    <p class="hint" style="margin-bottom:.7rem">These rules run <b>on the robot</b>, so it reacts fast. They work in <b>Auto drive</b> (an auto zone), or always if you choose. The first rule in the list that matches wins.</p>
    <div class="rf-h"><span class="rf-n">1</span><b>When this sensor…</b></div>
    <div class="lchips">${sens.map(s => `<button class="lchip ${s.id === F.s ? 'on' : ''}" data-os="${s.id}" style="--c:#0EA5B7"><i></i>${SENS[s.id]} sensor</button>`).join('')}</div>
    <div class="rf-h"><span class="rf-n">2</span><b>…reads less than the distance, the robot does</b></div>
    <div class="actgrid">${Object.entries(OACT).map(([k, a]) => `<button class="actc ${F.act === k ? 'on' : ''}" data-oa="${k}" style="--c:${a.c}"><span class="ai">${icon(a.ic)}</span><b>${a.t}</b><small>${a.d}</small></button>`).join('')}</div>
    <div class="rf-h"><span class="rf-n">3</span><b>Settings</b></div>
    <div class="fgrid rfopts">${opts}</div>
    <div class="rfsum" style="--c:${A.c}">${icon(A.ic)}<p id="oSum">${obsText(F)}</p></div>
    <div class="row wrap" style="margin-top:.8rem"><button class="btn btn--grad" id="oAdd">${icon(F.id ? 'i-check' : 'i-plus')}${F.id ? 'Save changes' : 'Add obstacle rule'}</button>${F.id ? '<button class="btn btn--ghost" id="oCancel">Cancel</button>' : ''}</div>
    <div class="rlist" style="margin-top:1rem">${d.obs.length ? d.obs.map((o, i) => { const a = OACT[o.act], miss = !Prog.sensor(o.s);
      return `<div class="ritem oitem ${o.on && !miss ? '' : 'off'}" style="--c:${a.c}"><span class="ord"><button data-up="${i}" ${i ? '' : 'disabled'} aria-label="Move up">${icon('i-arrowup')}</button><button data-dn="${i}" ${i < d.obs.length - 1 ? '' : 'disabled'} aria-label="Move down">${icon('i-arrowdown')}</button></span><span class="ri">${icon(a.ic)}</span><div class="grow"><p>${obsText(o)}</p><small>Rule ${i + 1}${miss ? ` · <span style="color:var(--red)">the ${SENS[o.s]} sensor is not in your Code blocks</span>` : ''}</small></div><span class="toggle ${o.on ? 'on' : ''}" data-otog="${i}" role="switch" title="On / off"></span><button class="ibtn" data-oed="${i}" title="Edit" aria-label="Edit">${icon('i-edit')}</button><button class="ibtn danger" data-odel="${i}" title="Delete" aria-label="Delete">${icon('i-trash')}</button></div>`; }).join('') : '<div class="gempty">No obstacle rules yet.</div>'}</div>
    <div class="osync ${synced ? 'ok' : 'warn'}">${icon(synced ? 'i-check' : 'i-upload')}<span>${synced ? 'Rules are on the robot' : !BLE.connected ? 'Not on the robot yet · connect the robot to send them' : !BLE.canProg ? 'This robot needs the new firmware (aiv-2.0)' : 'Changed · send them to the robot'}</span>${!synced && ready ? `<button class="btn btn--sm btn--grad" id="oSend" ${Prog.busy ? 'disabled' : ''}>${icon('i-upload')}Send to robot</button>` : !BLE.connected ? `<button class="btn btn--sm" id="oConnect">${icon('i-bt')}Connect</button>` : ''}</div>
    <div style="margin-top:.8rem"><div class="hint" style="font-weight:700;margin-bottom:.4rem">Sensors live</div><div id="oLive"></div></div>
    <div class="row wrap" style="margin-top:.8rem"><button class="btn btn--sm" id="oTest" ${ready && synced ? '' : 'disabled'}>${icon('i-robot')}Test: Auto drive for 15 s</button><small class="hint">Opens the Mission page. Press <kbd>O</kbd> or <kbd>Space</kbd> to stop.</small></div>`;
  $$('#oBody input[type=range]').forEach(setRange); delete ($('#oLive') || {}).dataset?.h; renderDist();
}
function obsEvents(){
  const el = $('#oBody');
  el.addEventListener('click', async e => {
    const F = Prog.oForm, d = Prog.d, t = e.target, g = (s) => t.closest(s);
    if (g('[data-os]')){ F.s = g('[data-os]').dataset.os; renderObs(); }
    else if (g('[data-oa]')){ F.act = g('[data-oa]').dataset.oa; renderObs(); }
    else if (g('[data-al]')){ F.always = g('[data-al]').dataset.al === '1'; renderObs(); }
    else if (g('[data-go]')) Page.set(g('[data-go]').dataset.go);
    else if (g('#oCancel')){ Prog.oForm = {...ODEF}; renderObs(); }
    else if (g('#oAdd')){
      if (d.obs.length >= 8 && !F.id) return toast('8 obstacle rules is the maximum', 'warn');
      const o = {s:F.s, cm:F.cm, act:F.act, secs:F.secs, speed:F.speed, always:F.always, on:true, id:F.id || 'o' + Date.now().toString(36)};
      const i = d.obs.findIndex(x => x.id === F.id); if (i >= 0){ o.on = d.obs[i].on; d.obs[i] = o; } else d.obs.push(o);
      Prog.save(); toast(F.id ? 'Obstacle rule updated' : 'Obstacle rule added · send it to the robot', 'ok'); Prog.oForm = {...ODEF, s:F.s}; renderObs();
    }
    else if (g('[data-otog]')){ const o = d.obs[+g('[data-otog]').dataset.otog]; o.on = !o.on; Prog.save(); renderObs(); }
    else if (g('[data-oed]')){ Prog.oForm = {...d.obs[+g('[data-oed]').dataset.oed]}; renderObs(); $('#oPanel').scrollIntoView({behavior:'smooth', block:'start'}); }
    else if (g('[data-odel]')){ const i = +g('[data-odel]').dataset.odel; if (await modal({title:'Delete this obstacle rule?', text:obsText(d.obs[i]), ok:'Delete', danger:true})){ d.obs.splice(i, 1); Prog.save(); renderObs(); } }
    else if (g('[data-up]') || g('[data-dn]')){ const b = g('[data-up]') || g('[data-dn]'), i = +(b.dataset.up ?? b.dataset.dn), j = b.dataset.up !== undefined ? i - 1 : i + 1; [d.obs[i], d.obs[j]] = [d.obs[j], d.obs[i]]; Prog.save(); renderObs(); }
    else if (g('#oSend')) await Prog.upload();
    else if (g('#oConnect')) BLE.pair();
    else if (g('#oTest')){ Page.set('mission'); Rules.testAuto(15); }
  });
  el.addEventListener('input', e => {
    const k = e.target.dataset.of; if (!k) return; const F = Prog.oForm, v = +e.target.value; F[k] = v; setRange(e.target);
    const o = e.target.previousElementSibling; if (o) o.textContent = k === 'cm' ? v + ' cm' : k === 'speed' ? v + '%' : fmtS(v);
    $('#oSum').innerHTML = obsText(F);
  });
}
/* key labels on the Mission page keyboard + hint */
function renderKeys(){
  /* the on-screen keys are exactly the keys from the Code blocks */
  const short = k => ({Up:'↑', Down:'↓', Left:'←', Right:'→'})[k] || k;
  const moves = Prog.d.keys.filter(k => !k.m.startsWith('sp')), speeds = Prog.d.keys.filter(k => k.m.startsWith('sp')).sort((a, b) => +a.m.slice(2) - +b.m.slice(2));
  const kb = $('#kbd'); if (!kb) return;
  /* arrow pad, like Q W E / A S D on a keyboard. Keys that do the same move share one button (e.g. "W ↑").
       turn L / curve L | forward | turn R / curve R
       spin L           |  back   | spin R
       curve or turn    |  stop   | curve or turn       (when both a curve and a one-tap turn exist) */
  const SLOT = {f:[1, 2], b:[2, 2], l:[2, 1], r:[2, 3], fl:[1, 1], fr:[1, 3], tl:[1, 1], tr:[1, 3], stop:[3, 2]}, ALT = {fl:[3, 1], fr:[3, 3], tl:[3, 1], tr:[3, 3]};
  const groups = []; for (const k of moves){ const g = groups.find(x => x.m === k.m); if (g) g.keys.push(k.k); else groups.push({m:k.m, keys:[k.k]}); }
  const order = ['f', 'b', 'l', 'r', 'tl', 'tr', 'fl', 'fr', 'stop'], taken = new Set();
  groups.sort((x, y) => order.indexOf(x.m) - order.indexOf(y.m));
  for (const g of groups) g.p = [SLOT[g.m], ALT[g.m]].find(p => p && !taken.has(p + '')) || null, g.p && taken.add(g.p + '');
  const rows = Math.max(2, ...groups.map(g => g.p ? g.p[0] : 3));
  const keyHtml = g => `<div class="key${g.m === 'tl' || g.m === 'tr' ? ' turnk' : ''}${g.m === 'stop' ? ' stopk' : ''}${g.keys.length > 1 ? ' multi' : ''}" data-k="${esc(g.keys[0])}" data-ks="${esc(g.keys.join(' '))}" title="${esc(g.keys.map(PKEY_LBL).join(' or '))}: ${esc(PMOVES[g.m])}"${g.p ? ` style="grid-row:${g.p[0]};grid-column:${g.p[1]}"` : ''}>${esc(g.keys.map(short).join(' '))}<small>${PMOVE_SHORT[g.m]}</small></div>`;
  kb.innerHTML = (moves.length ? groups.map(keyHtml).join('')
    : `<div class="kbempty">No move keys yet.<br>Add <b>When key is pressed → move</b> in <a href="#" class="lnk" data-go="code">Code</a>.</div>`) + `<div class="key space" data-k="stop" style="grid-row:${moves.length ? rows + 1 + Math.ceil(groups.filter(g => !g.p).length/3) : 'auto'}">SPACE · STOP</div>`;
  const nr = $('#numrow'); nr.hidden = !speeds.length;
  nr.innerHTML = speeds.map(k => `<div class="key" data-k="${esc(k.k)}" data-sp="${k.m.slice(2)}" title="${esc(PKEY_LBL(k.k))}: ${esc(PMOVES[k.m])}">${esc(short(k.k))}<small>${k.m.slice(2)}%</small></div>`).join('');
  const h = $('#keyHint'); if (h) h.innerHTML = `${Prog.d.keys.length ? '' : 'No keys yet: add <b>When key is pressed</b> in <b>Code</b>.<br>'}<kbd>Space</kbd> stop <kbd>Shift</kbd> slow <kbd>C</kbd> capture <kbd>H</kbd> peek <kbd>O</kbd> take over`;
  renderDrive();
}
