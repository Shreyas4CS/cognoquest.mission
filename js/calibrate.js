'use strict';
/* Cogno AI-Vision Mission · calibrate & check (Step 3)
   Before driving: spin each motor and check it turns the right way, make the
   robot drive straight (trim), set the one-tap turn time, and check every
   ultrasonic sensor with a hand. Results are saved, so the stepper shows ✓. */

const CAL_MOTORS = [
  {id:'lf', t:'Left wheel forward', d:'Only the LEFT wheel should turn, rolling FORWARD.', ic:'i-arrowup', w:(s) => [s, 0], side:'left'},
  {id:'rf', t:'Right wheel forward', d:'Only the RIGHT wheel should turn, rolling FORWARD.', ic:'i-arrowup', w:(s) => [0, s], side:'right'},
  {id:'fw', t:'Both forward', d:'Both wheels roll FORWARD. The robot moves ahead.', ic:'i-arrowup', w:(s) => [s, s]},
  {id:'bk', t:'Both backward', d:'Both wheels roll BACKWARD. The robot reverses.', ic:'i-arrowdown', w:(s) => [-s, -s]},
  {id:'sp', t:'Spin right', d:'Left wheel forward, right wheel backward. The robot turns on the spot to the RIGHT.', ic:'i-turnr', w:(s) => [s, -s]}
];
/* what a student can answer after a motor test, and what to fix */
const CAL_ANS = {
  ok:  {t:'Correct', c:'ok'},
  way: {t:'Wrong way', c:'bad', fix:m => m.side ? `The ${m.side} motor turns backwards. Swap its two wires on the motor driver (${m.side === 'left' ? 'OUT1 ↔ OUT2' : 'OUT3 ↔ OUT4'}).` : 'Run the two single-wheel tests first: they show which motor is reversed.'},
  swap:{t:'Other wheel', c:'bad', fix:() => 'The left and right motors are swapped. Swap the left motor wires with the right motor wires on the motor driver (OUT1/OUT2 ↔ OUT3/OUT4).'},
  none:{t:'Did not move', c:'bad', fix:m => `Check the battery is charged and switched on, the motor wires are tight${m.side ? ` (${m.side} motor)` : ''}, and the ENA / ENB jumpers or wires on the motor driver. Try a higher test speed: some motors need 50%+ to start.`}
};

const Calib = {
  res:LS.get('calib', {}), run:null, hand:{},
  save(){ LS.set('calib', this.res); renderStepper(); },
  /* all the checks, for the progress tag and the stepper tick */
  checks(){
    const sens = Prog.d.sensors.map(s => 'us' + s.id);
    const ids = [...CAL_MOTORS.map(m => m.id), 'straight', 'turn', ...sens];
    return {ids, ok:ids.filter(id => this.res[id] === 'ok').length};
  },
  done(){ const c = this.checks(); return c.ok === c.ids.length; },
  can(){
    if (!BLE.connected){ toast('Connect the robot first', 'warn'); return false; }
    return true;
  },
  /* drive the wheels for a few seconds, then stop */
  drive(l, r, secs, id){
    if (!this.can()) return;
    this.stop(true); Drive.stopAll();
    const until = performance.now() + secs*1000;
    const send = () => BLE.setLatest(`D,${Math.round(l)},${Math.round(r)}`);
    send();
    this.run = {id, until, hb:setInterval(send, 200), t:setTimeout(() => this.stop(), secs*1000)};
    renderCalib();
  },
  stop(quiet){
    if (!this.run) return;
    clearInterval(this.run.hb); clearTimeout(this.run.t); const id = this.run.id; this.run = null;
    BLE.latest = null; if (BLE.connected) BLE.send('S');
    if (!quiet){ this.asked = id; renderCalib(); }
  },
  speed(){ return LS.get('calSpeed', 60); },
  secs(){ return LS.get('calSecs', 1); },
  motor(id){ const m = CAL_MOTORS.find(x => x.id === id); const [l, r] = m.w(this.speed()); this.drive(l, r, this.secs(), id); },
  straight(){ const s = this.speed(), t = S.trim/100; this.drive(s*(1 + t), s*(1 - t), 2, 'straight'); },
  turn(){ const s = Math.max(40, S.turn); this.drive(s, -s, S.qeSecs, 'turn'); },
  /* ultrasonic: hand close (5–15 cm), then hand away (more than 30 cm or nothing) */
  sensorTick(){
    if (!BLE.connected || performance.now() - Prog.distAt > 1500) return;
    let ch = false;
    for (const s of Prog.d.sensors){
      const d = Prog.dist[s.id], h = this.hand[s.id] || (this.hand[s.id] = {near:false, far:false});
      if (d === undefined) continue;
      if (!h.near && d >= 3 && d <= 15){ h.near = true; ch = true; beep(880, .08); }
      if (h.near && !h.far && (d === 0 || d > 30)){ h.far = true; ch = true; }
      if (h.near && h.far && this.res['us' + s.id] !== 'ok'){ this.res['us' + s.id] = 'ok'; this.save(); beep(1175, .12); toast(`${SENS[s.id]} sensor works ✓`, 'ok'); }
    }
    if (ch) renderCalib();
  }
};

/* "Fix the wheel directions" without touching the wires. Saved in the settings and used by EVERY way of
   driving: arrow keys, on-screen buttons, Q/E turns, conditions (Rule Builder), Code mode and these tests.
   (The robot's own obstacle rules from Step 2 run on the robot: for those, fix the wires.) */
const CAL_DIR = [
  {k:'swapLR', t:'Swap left and right wheels', d:'Use this when “Left wheel forward” turns the RIGHT wheel. Left goes left again, also in the obstacle rules (the program is uploaded again).'},
  {k:'invL', t:'Reverse the left wheel', d:'Use this when the left wheel rolls backward in “Left wheel forward”. The obstacle rules on the robot still need the wires swapped (OUT1 ↔ OUT2).'},
  {k:'invR', t:'Reverse the right wheel', d:'Use this when the right wheel rolls backward in “Right wheel forward”. The obstacle rules on the robot still need the wires swapped (OUT3 ↔ OUT4).'},
  {k:'backSteer', t:'Reversing: Left turns the front left', d:'Off = like a car: reversing with Left swings the back of the robot to the left, so the front goes right. On = the front of the robot turns the way you press, also when reversing.'}
];
function calDirCard(){
  const n = CAL_DIR.filter(o => S[o.k]).length;
  return `<div class="calc caldir ${n ? 'ok' : ''}"><div class="calh"><span class="cali">${icon('i-turnr')}</span><div class="grow"><b>Fix the wheel directions</b><small>Left goes right, or a wheel turns the wrong way? Switch the fix on here, then press “Test again” above. It works everywhere: keys, conditions, Code mode and the obstacle rules.</small></div>${n ? `<span class="calr ok">${icon('i-check')}${n} on</span>` : ''}</div>
    <div class="caldirs">${CAL_DIR.map(o => `<label class="caldo"><input type="checkbox" data-cal="dir" data-k="${o.k}" ${S[o.k] ? 'checked' : ''}><span><b>${o.t}</b><small>${o.d}</small></span></label>`).join('')}</div></div>`;
}
function calQuick(m, r){
  const k = r === 'swap' ? 'swapLR' : r === 'way' && m.side ? (m.side === 'left' ? 'invL' : 'invR') : null;
  return k ? `<button class="btn btn--sm btn--grad" data-cal="qfix" data-k="${k}">${S[k] ? 'Fix is ON · test again' : 'Or fix it in the app'}</button>` : '';
}
function calDir(k, on){
  const wasSynced = k === 'swapLR' && Prog.synced();
  S[k] = on; saveS(); Drive.update();
  toast(`${CAL_DIR.find(o => o.k === k).t}: ${on ? 'ON' : 'OFF'}. Press Test again to check.`, 'ok');
  /* the robot's own obstacle rules (steer left / right) need the new program: send it now if the robot had the old one */
  if (k === 'swapLR' && Prog.d.obs.some(o => o.on && (o.act === 'LEFT' || o.act === 'RIGHT'))){
    if (wasSynced && BLE.connected && BLE.canProg && !Prog.busy) Prog.upload();
    else toast('Upload your program again in Step 2 · Code, so the robot’s obstacle rules steer the right way too.', 'warn');
  }
  renderCalib();
}

/* only rewrite a panel when its content changed (keeps clicks and slider drags working) */
function calSet(sel, html){ const el = $(sel); if (!el || el.dataset.h === html) return; el.dataset.h = html; el.innerHTML = html; el.querySelectorAll('input[type=range]').forEach(setRange); }
function renderCalib(){
  const P = $('#pCalib'); if (!P || Page.cur !== 'calib') return;
  const c = Calib.checks(), tag = $('#calTag');
  tag.className = 'tag ' + (c.ok === c.ids.length ? 'ok' : 'violet'); tag.textContent = `${c.ok}/${c.ids.length} checks`;
  const nx = $('#toRules4 small'); if (nx) nx.textContent = c.ok === c.ids.length ? 'Your robot is checked and tuned' : `${c.ok}/${c.ids.length} checks done · you can finish them later`;
  /* robot */
  const live = BLE.connected, onRobot = Prog.synced();
  calSet('#calRobot', `<div class="crobot"><span class="ci ${live ? 'ok' : ''}">${icon(live ? 'i-check' : 'i-bt')}</span>
    <div class="grow"><b>${live ? `${esc(BLE.name || 'Robot')} connected` : 'Connect your robot'}</b><small>${live ? 'Lift the robot so the wheels are off the table for the wheel tests, or give it space to move.' : 'Turn the robot on and connect over Bluetooth. Then test each part below.'}</small></div>
    <div class="row wrap">${live ? '' : `<button class="btn btn--grad" data-cal="connect">${icon('i-bt')}Connect robot</button>`}<button class="btn btn--sm btn--ghost" data-cal="reset">Start the checks again</button></div></div>`);
  /* motors */
  const sp = Calib.speed(), secs = Calib.secs(), run = Calib.run;
  const card = m => {
    const r = Calib.res[m.id], A = CAL_ANS[r], ask = Calib.asked === m.id && !run;
    return `<div class="calc ${r === 'ok' ? 'ok' : r ? 'bad' : ''} ${run?.id === m.id ? 'run' : ''}">
      <div class="calh"><span class="cali">${icon(m.ic)}</span><div class="grow"><b>${m.t}</b><small>${m.d}</small></div>
        ${r ? `<span class="calr ${A.c}">${icon(r === 'ok' ? 'i-check' : 'i-x')}${A.t}</span>` : ''}
        <button class="btn btn--sm ${run?.id === m.id ? 'btn--dark' : ''}" data-cal="motor" data-id="${m.id}" ${live ? '' : 'disabled'}>${icon(run?.id === m.id ? 'i-stop' : 'i-play')}${run?.id === m.id ? 'Running…' : r ? 'Test again' : 'Test'}</button></div>
      ${ask || (r && r !== 'ok') ? `<div class="calq"><span>What happened?</span>${['ok', 'way', ...(m.side ? ['swap'] : []), 'none'].map(k => `<button class="${r === k ? 'on' : ''} ${CAL_ANS[k].c}" data-cal="ans" data-id="${m.id}" data-v="${k}">${CAL_ANS[k].t}</button>`).join('')}</div>` : ''}
      ${r && r !== 'ok' ? `<p class="calfix">${icon('i-warn')}<span>${A.fix(m)}${calQuick(m, r)}</span></p>` : ''}
    </div>`;
  };
  calSet('#calMotors', `
    <div class="calset"><label class="field"><span>Test speed <output class="mono">${sp}%</output></span><input type="range" data-cal="speed" min="30" max="100" step="5" value="${sp}"></label>
      <label class="field"><span>Each test runs <output class="mono">${fmtS(secs)}</output></span><input type="range" data-cal="secs" min=".5" max="3" step=".5" value="${secs}"></label></div>
    ${CAL_MOTORS.map(card).join('')}
    ${calDirCard()}
    <button class="btn btn--dark calstop" data-cal="stop">${icon('i-stop')}STOP <kbd>Space</kbd></button>`);
  /* drive straight + turn time */
  const st = Calib.res.straight, tu = Calib.res.turn;
  calSet('#calTune', `
    <div class="calc ${st === 'ok' ? 'ok' : ''} ${run?.id === 'straight' ? 'run' : ''}">
      <div class="calh"><span class="cali">${icon('i-compass')}</span><div class="grow"><b>Drive straight</b><small>Put the robot on the floor. It drives forward for 2 s. Does it go straight?</small></div>
        ${st === 'ok' ? `<span class="calr ok">${icon('i-check')}Straight</span>` : ''}<button class="btn btn--sm" data-cal="straight" ${live ? '' : 'disabled'}>${icon('i-play')}${st ? 'Test again' : 'Test'}</button></div>
      ${Calib.asked === 'straight' && !run || (st && st !== 'ok') ? `<div class="calq"><span>It went…</span><button data-cal="drift" data-v="l">${icon('i-turnl')}to the left</button><button class="ok ${st === 'ok' ? 'on' : ''}" data-cal="drift" data-v="ok">straight</button><button data-cal="drift" data-v="r">to the right${icon('i-turnr')}</button></div>` : ''}
      <label class="field calsl"><span>Trim <output class="mono">${S.trim > 0 ? '+' : ''}${S.trim}</output></span><input type="range" data-cal="trim" min="-25" max="25" step="1" value="${S.trim}"></label>
      <small class="hint">Drifts left → the left wheel is slower, so trim goes up (+). Drifts right → trim goes down (−). Test again until it is straight.</small>
      <div class="calsl2"><label class="field"><span>Left wheel power <output class="mono">${S.pwmL}%</output></span><input type="range" data-cal="pwmL" min="50" max="120" step="1" value="${S.pwmL}"></label>
        <label class="field"><span>Right wheel power <output class="mono">${S.pwmR}%</output></span><input type="range" data-cal="pwmR" min="50" max="120" step="1" value="${S.pwmR}"></label></div>
      <small class="hint" style="display:block;margin-top:.7rem">Still crooked with trim? Set the power (PWM) of each side of the motor driver: goes left → more left power or less right power.</small>
    </div>
    <div class="calc ${tu === 'ok' ? 'ok' : ''} ${run?.id === 'turn' ? 'run' : ''}">
      <div class="calh"><span class="cali">${icon('i-rot')}</span><div class="grow"><b>One-tap turn (Q / E)</b><small>The robot spins right for the turn time. Is it a quarter turn (90°)? “Change lane” and “Go around it” use this too.</small></div>
        ${tu === 'ok' ? `<span class="calr ok">${icon('i-check')}90°</span>` : ''}<button class="btn btn--sm" data-cal="turn" ${live ? '' : 'disabled'}>${icon('i-play')}${tu ? 'Test again' : 'Test'}</button></div>
      ${Calib.asked === 'turn' && !run || (tu && tu !== 'ok') ? `<div class="calq"><span>It turned…</span><button data-cal="tturn" data-v="less">too little</button><button class="ok ${tu === 'ok' ? 'on' : ''}" data-cal="tturn" data-v="ok">just 90°</button><button data-cal="tturn" data-v="more">too much</button></div>` : ''}
      <div class="calsl2"><label class="field"><span>Turn time <output class="mono">${fmtS(S.qeSecs)}</output></span><input type="range" data-cal="qe" min="0.2" max="2" step="0.05" value="${S.qeSecs}"></label>
        <label class="field"><span>Turn strength <output class="mono">${S.turn}%</output></span><input type="range" data-cal="tstr" min="30" max="100" step="5" value="${S.turn}"></label></div>
    </div>`);
  /* sensors */
  const sens = Prog.d.sensors, fresh = live && performance.now() - Prog.distAt < 1500;
  calSet('#calSens', !sens.length ? `<div class="gempty">No ultrasonic sensors in your program. Add them in <b>Step 2 · Code</b> to test them here.<div style="margin-top:.6rem"><button class="btn btn--sm" data-cal="code">${icon('i-code')}Go to Code</button></div></div>`
    : `${!live ? `<p class="hint">Connect the robot to see live distances.</p>` : !onRobot ? `<p class="hint cwarn">${icon('i-warn')}Upload your program first, so the robot knows which pins the sensors use. <button class="btn btn--sm" data-cal="code">${icon('i-upload')}Upload in Code</button></p>` : !fresh ? `<p class="hint cwarn">${icon('i-warn')}No distances from the robot yet. Check the sensor wires, then wait a moment.</p>` : ''}
    <div class="calus">${sens.map(s => {
      const d = Prog.dist[s.id], has = fresh && d !== undefined, h = Calib.hand[s.id] || {}, ok = Calib.res['us' + s.id] === 'ok';
      const w = has && d ? Math.max(4, 100 - Math.min(d, 150)/1.5) : 0;
      return `<div class="calu ${ok ? 'ok' : ''}">
        <div class="calh"><span class="cali">${icon('i-sonar')}</span><div class="grow"><b>${SENS[s.id]} sensor</b><small>TRIG ${s.trig} · ECHO ${s.echo}</small></div>${ok ? `<span class="calr ok">${icon('i-check')}Works</span>` : ''}</div>
        <div class="calnum">${!has ? '—' : d ? d + '<small> cm</small>' : '<small>nothing near</small>'}</div>
        <i class="calbar" style="--w:${w}%"></i>
        <ol class="calsteps"><li class="${h.near || ok ? 'done' : ''}">Hold your hand about <b>10 cm</b> in front of it</li><li class="${h.far || ok ? 'done' : ''}">Take your hand away</li></ol>
        ${has || ok ? '' : `<small class="calfix">${icon('i-warn')}Shows “—”? Check VCC → 5V, GND → GND, and that TRIG / ECHO go to pins ${s.trig} / ${s.echo}.</small>`}
      </div>`;
    }).join('')}</div>`);
}

function calibEvents(){
  const P = $('#pCalib');
  P.addEventListener('click', e => {
    const b = e.target.closest('[data-cal]'); if (!b) return;
    const k = b.dataset.cal, id = b.dataset.id, v = b.dataset.v;
    if (k === 'connect') BLE.pair();
    else if (k === 'code') Page.set('code');
    else if (k === 'reset'){ Calib.res = {}; Calib.hand = {}; Calib.asked = null; Calib.save(); renderCalib(); }
    else if (k === 'stop') Calib.stop(true);
    else if (k === 'motor'){ if (Calib.run?.id === id) Calib.stop(); else Calib.motor(id); }
    else if (k === 'ans'){ Calib.res[id] = v; Calib.asked = v === 'ok' ? null : id; Calib.save(); renderCalib(); }
    else if (k === 'qfix'){ if (!S[b.dataset.k]) calDir(b.dataset.k, true); }
    else if (k === 'straight') Calib.straight();
    else if (k === 'turn') Calib.turn();
    else if (k === 'drift'){
      if (v === 'ok'){ Calib.res.straight = 'ok'; Calib.asked = null; toast('Drives straight ✓', 'ok'); }
      else { S.trim = clamp(S.trim + (v === 'l' ? 3 : -3), -25, 25); saveS(); Calib.res.straight = 'drift'; toast(`Trim is now ${S.trim > 0 ? '+' : ''}${S.trim}. Test again.`, 'ok'); }
      Calib.save(); syncTuning(); renderCalib();
    }
    else if (k === 'tturn'){
      if (v === 'ok'){ Calib.res.turn = 'ok'; Calib.asked = null; toast('One-tap turn set ✓', 'ok'); }
      else { S.qeSecs = +clamp(S.qeSecs*(v === 'less' ? 1.12 : .9), .2, 2).toFixed(2); saveS(); Calib.res.turn = 'adj'; toast(`Turn time is now ${fmtS(S.qeSecs)}. Test again.`, 'ok'); }
      Calib.save(); syncTuning(); renderCalib();
    }
  });
  P.addEventListener('pointerdown', e => { if (e.target.matches('input[type=range]')) Calib.dragging = true; });
  document.addEventListener('pointerup', () => { Calib.dragging = false; });
  P.addEventListener('input', e => {
    const el = e.target, k = el.dataset.cal; if (!k) return;
    if (k === 'dir'){ calDir(el.dataset.k, el.checked); return; }
    const out = el.parentElement.querySelector('output'), v = +el.value;
    if (k === 'speed'){ LS.set('calSpeed', v); out.textContent = v + '%'; }
    else if (k === 'secs'){ LS.set('calSecs', v); out.textContent = fmtS(v); }
    else if (k === 'trim'){ S.trim = v; saveS(); out.textContent = (v > 0 ? '+' : '') + v; syncTuning(); }
    else if (k === 'qe'){ S.qeSecs = v; saveS(); out.textContent = fmtS(v); syncTuning(); }
    else if (k === 'pwmL' || k === 'pwmR'){ S[k] = v; saveS(); out.textContent = v + '%'; syncTuning(); }
    else if (k === 'tstr'){ S.turn = v; saveS(); out.textContent = v + '%'; syncTuning(); }
    setRange(el);
  });
  document.addEventListener('keydown', e => { if (Page.cur === 'calib' && View.cur === 'app' && e.code === 'Space' && !e.target.matches('input,textarea,select,button')){ e.preventDefault(); Calib.stop(true); renderCalib(); } });
  $('#toRules4').onclick = () => Page.set('rules');
  setInterval(() => { if (Page.cur === 'calib' && View.cur === 'app'){ Calib.sensorTick(); if (performance.now() - (Calib.lastR || 0) > 400){ Calib.lastR = performance.now(); if (!document.activeElement?.matches('#pCalib input[type=range]') || !Calib.dragging) renderCalib(); } } }, 150);
}
/* keep the Tuning sliders on the Mission page in step */
function syncTuning(){
  const set = (id, out, v, txt) => { const el = $('#' + id); if (!el) return; el.value = v; setRange(el); $('#' + out).textContent = txt; };
  set('trim', 'trimOut', S.trim, (S.trim > 0 ? '+' : '') + S.trim); set('turn', 'turnOut', S.turn, S.turn + '%'); set('qeSecs', 'qeOut', S.qeSecs, fmtS(S.qeSecs)); set('pwmL', 'pwmLOut', S.pwmL, S.pwmL + '%'); set('pwmR', 'pwmROut', S.pwmR, S.pwmR + '%');
}
