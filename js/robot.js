'use strict';
/* Cogno AI-Vision Mission · Bluetooth and keyboard driving */
/* =====================================================================
   BLUETOOTH · Nordic UART to the ESP32:  D,<left>,<right>  (−100…100)  and  S
   ===================================================================== */
const BLE = {
  dev:null, rx:null, connected:false, connecting:false, busy:false, latest:null, q:[], inbuf:'',
  async pair(){
    if (!navigator.bluetooth){ toast('Bluetooth needs Chrome or Edge on a laptop (or Android).', 'bad'); return; }
    try {
      const filters = [{services:[SVC]}]; if (S.blePrefix.trim()) filters.unshift({namePrefix:S.blePrefix.trim()});
      await this.connect(await navigator.bluetooth.requestDevice({filters, optionalServices:[SVC]}));
    } catch (e) { if (e.name !== 'NotFoundError') toast('Robot connection failed: ' + e.message, 'bad'); this.connecting = false; renderBle(); }
  },
  async connect(dev){
    this.dev = dev; this.connecting = true; renderBle();
    if (!dev._cq){ dev._cq = true; dev.addEventListener('gattserverdisconnected', () => this.onDisc()); }
    const svc = await (await dev.gatt.connect()).getPrimaryService(SVC);
    this.rx = await svc.getCharacteristic(RXU);
    this.fw = null; this.fwG = false; this.gyro = false; this.heading = null; this.inbuf = ''; this.canProg = false; this.name = dev.name || ''; Prog.robot = null; Prog.reading = null; Prog.dist = {}; Rules.autoSent = false;
    try { const tx = await svc.getCharacteristic(TXU); if (!tx._cq){ tx._cq = true; tx.addEventListener('characteristicvaluechanged', e => this.onData(e.target.value)); } await tx.startNotifications(); } catch {}
    this.connected = true; this.connecting = false; this.busy = false; this.latest = null; this.q = [];
    toast('Robot connected over Bluetooth', 'ok'); renderBle(); this.send('S'); this.send('H');
  },
  onDisc(){ const was = this.connected; this.connected = false; this.rx = null; renderBle(); if (was && this.dev){ toast('Robot disconnected. Reconnecting…', 'warn'); this.reconnect(); } },
  async reconnect(){ for (let i = 0; i < 6 && !this.connected && this.dev; i++){ await sleep(1500); try { await this.connect(this.dev); return; } catch { this.connecting = false; renderBle(); } } },
  disconnect(){ const d = this.dev; this.dev = null; this.connected = false; try { d?.gatt?.disconnect(); } catch {} renderBle(); },
  /* lines from the robot: I (hello), Y (heading), TD (turn done), B (bump), L (lifted), F (flipped) */
  onData(v){
    this.inbuf += new TextDecoder().decode(v); let i;
    while ((i = this.inbuf.indexOf('\n')) >= 0){ const ln = this.inbuf.slice(0, i).trim(); this.inbuf = this.inbuf.slice(i + 1); if (ln) this.onLine(ln); }
    if (this.inbuf.length > 400) this.inbuf = '';
  },
  onLine(ln){
    const p = ln.split(','), k = p[0];
    if (k === 'I'){ this.fw = p[1] || '?'; this.name = p[2] || this.name; this.fwG = false; this.canProg = /^aiv-([2-9]|\d\d)/.test(this.fw); if (this.canProg) this.send('G?'); renderBle(); renderCode(); renderObs(); Rules.renderBar(); }
    else if (k === 'G') Prog.onLine(p);
    else if (k === 'U') Prog.onDist(p.slice(1));
    else if (k === 'O') Prog.onObstacle(p);
    else if (k === 'Y'){ this.heading = (+p[1] || 0)/10; renderGyro(); }
    else if (k === 'TD') Rules.turnDone(p[1]);
    else if (k === 'B') Rules.bump(+p[1]/10);
    else if (k === 'L') Rules.lift();
    else if (k === 'F') Rules.flip();
  },
  /* Calibrate → "Fix the wheel directions": every drive line to the robot passes here, so the fix works
     everywhere (keys, conditions, Code mode, calibration tests). The page always thinks in "left wheel, right wheel". */
  fixD(s){
    const pl = S.pwmL ?? 100, pr = S.pwmR ?? 100;
    if (!/^D,/.test(s) || !(S.swapLR || S.invL || S.invR || pl !== 100 || pr !== 100)) return s;
    let [, l, r] = s.split(','); l = +l; r = +r;
    l = Math.round(clamp(l*pl/100, -100, 100)); r = Math.round(clamp(r*pr/100, -100, 100));   // Tuning: power of each side of the motor driver
    if (S.invL) l = -l; if (S.invR) r = -r; if (S.swapLR) [l, r] = [r, l];
    return `D,${l},${r}`;
  },
  setLatest(s){ this.latest = this.fixD(s) + '\n'; this.pump(); },
  send(s){ s = this.fixD(s); this.q.push(s + '\n'); if (this.q.length > 20) this.q.splice(0, this.q.length - 20); this.pump(); },
  sendBulk(lines){ this.q.push(...lines.map(s => s + '\n')); this.pump(); },
  async pump(){
    if (this.busy || !this.connected || !this.rx) return;
    let msg; if (this.q.length) msg = this.q.shift(); else if (this.latest){ msg = this.latest; this.latest = null; } else return;
    this.busy = true;
    /* drive commands (D, S) wait for the robot's "got it": then the computer can never pile up old commands,
       so a key press reaches the wheels at once and a stop is never stuck behind seconds of old "go" lines.
       Big uploads (G lines) still go without waiting, they are not time critical. */
    const sendOne = async (ch, sure) => {
      const rx = this.rx; if (!rx) return;
      const w = sure && rx.writeValueWithResponse && rx.properties?.write !== false ? rx.writeValueWithResponse(ch) : rx.writeValueWithoutResponse ? rx.writeValueWithoutResponse(ch) : rx.writeValue(ch);
      w?.catch?.(() => {}); await Promise.race([w, sleep(400)]);                                  // never hang the queue on a bad link
    };
    const sure = /^[DS]/.test(msg);
    try { const b = new TextEncoder().encode(msg); for (let i = 0; i < b.length; i += 20) await sendOne(b.slice(i, i + 20), sure); if (msg === 'S\n') this.retryS = 0; }
    catch (e) { console.warn('BLE write', e); if (msg === 'S\n' && !this.q.includes(msg) && (this.retryS = (this.retryS || 0) + 1) <= 2) this.q.unshift(msg); }   // a stop must arrive
    this.busy = false; if (this.q.length || this.latest) this.pump();
  }
};
function renderBle(){
  const c = BLE.connected; setTimeout(renderGyro, 0);
  $('#bleChip').classList.toggle('on', c); $('#bleChipDot').dataset.s = c ? 'ok' : BLE.connecting ? 'busy' : '';
  $('#bleChipTxt').textContent = c ? (BLE.name || BLE.dev?.name || 'Robot') : BLE.connecting ? 'Connecting…' : 'Robot';
  if (Page.cur === 'mission' && Mission.state === 'idle') Mission.render();
  if (Page.cur === 'code') renderCode(); if (Page.cur === 'calib') renderCalib(); if (Page.cur === 'rules') renderObs(); renderDist(); renderStepper();
}
async function bleToggle(){
  if (BLE.connected){ if (await modal({title:'Disconnect the robot?', text:'The robot stops. You can reconnect any time.', ok:'Disconnect', danger:true})){ Drive.stopAll(); BLE.disconnect(); } }
  else BLE.pair();
}

/* =====================================================================
   DRIVE · keyboard → wheel speeds (Mission page)
   ===================================================================== */
const Drive = {
  keys:new Set(), shift:false, l:0, r:0, hb:0, sentStop:true,
  moving(){ return this.l !== 0 || this.r !== 0; },
  compute(){
    let f = 0, t = 0; for (const k of this.keys){ const v = HOLD[Prog.move(k)]; if (v){ f += v[0]; t += v[1]; } } f = Math.sign(f); t = Math.sign(t);
    if (f < 0 && S.backSteer) t = -t;                                            // Calibrate: reversing, Left turns the robot's nose left
    let l = 0, r = 0;
    if (f){ l = r = f; if (t > 0) r = f*.35; if (t < 0) l = f*.35; } else if (t){ l = t*S.turn/100; r = -t*S.turn/100; }
    const sp = S.speed*(this.shift ? .45 : 1); l *= sp*(1 + S.trim/100); r *= sp*(1 - S.trim/100);
    return [Math.round(clamp(l, -100, 100)), Math.round(clamp(r, -100, 100))];
  },
  update(){
    let [l, r] = this.compute();
    const cap = Rules.cap(); if (cap < 100){ const m = Math.max(Math.abs(l), Math.abs(r)); if (m > cap){ l = Math.round(l*cap/m); r = Math.round(r*cap/m); } }
    const L = Rules.lock();
    if (L){ clearInterval(this.hb); this.hb = 0; this.sentStop = false; this.l = this.r = L.kind === 'auto' ? L.speed : 0; renderDrive(); return; }   // conditions are driving
    const changed = l !== this.l || r !== this.r; this.l = l; this.r = r;
    if (this.moving()){ this.sentStop = false; if (changed) BLE.setLatest(`D,${l},${r}`); if (!this.hb) this.hb = setInterval(() => this.moving() && BLE.setLatest(`D,${this.l},${this.r}`), 200); }
    else { clearInterval(this.hb); this.hb = 0; if (!this.sentStop){ BLE.latest = null; BLE.send('S'); this.sentStop = true; } }
    renderDrive();
  },
  stopAll(){ this.keys.clear(); this.shift = false; this.update(); if (BLE.connected && !Rules.lock()){ BLE.latest = null; BLE.send('S'); } },
  /* a key or on-screen key went down / up; only keys from the Code blocks do anything */
  press(key, down, shift){
    const m = Prog.move(key); if (!m) return false;
    if (m.startsWith('sp')){ if (down){ S.speed = +m.slice(2); saveS(); this.update(); } return true; }
    if (!down){ if (this.keys.delete(key)) this.update(); return true; }
    if (m === 'stop' && CodeMode.running()){ CodeMode.kill('Stop key'); this.stopAll(); return true; }
    if (CodeMode.blocksKeys()){ CodeMode.blocked(); return true; }                 // autonomous zone: only the code drives
    if (m === 'tl' || m === 'tr'){ this.turn(m === 'tl' ? -1 : 1, shift ? .5 : 1); return true; }
    if (m === 'stop'){ this.stopAll(); return true; }
    this.keys.add(key); if (shift !== undefined) this.shift = shift;
    if (CodeMode.running()) CodeMode.tick();                                        // let the code see this key first, so a stop() rule wins before the robot moves
    if (Rules.lock() && Rules.seq) Rules.blocked(); this.update(); return true;
  },
  turn(dir, k = 1){ if (CodeMode.blocksKeys()){ CodeMode.blocked(); return; } if (Rules.lock()){ Rules.blocked(); return; } this.keys.clear(); clearInterval(this.hb); this.hb = 0; const sp = Math.max(40, S.turn); Rules.startMove([{l:dir*sp, r:-dir*sp, ms:S.qeSecs*1000*k}], null, dir < 0 ? 'Q turn left' : 'E turn right'); }
};
/* =====================================================================
   DASHBOARD · car style speedometer + tachometer under the camera (Mission)
   Speed = how fast the robot goes forward / back (average of both wheels).
   Motor = how hard the motors work (the busiest wheel), shown like engine
   rpm: spinning on the spot is 0 speed but high motor rpm, like a car.
   ===================================================================== */
const GAUGES = {
  gSpd:{max:100, major:10, minor:5, every:20, label:'SPEED', unit:'% power', red:null},
  gRpm:{max:8, major:1, minor:.5, every:1, label:'MOTOR', unit:'×1000 rpm', red:6.5}
};
const G_A0 = -125, G_A1 = 125;
const gAng = (g, v) => G_A0 + (G_A1 - G_A0)*clamp(v, 0, g.max)/g.max;
function gaugeSvg(id){
  const g = GAUGES[id], cx = 100, cy = 100, R = 84;
  const pt = (a, r) => { const t = (a - 90)*Math.PI/180; return [+(cx + r*Math.cos(t)).toFixed(2), +(cy + r*Math.sin(t)).toFixed(2)]; };
  const arc = (a, b, r) => { const [x0, y0] = pt(a, r), [x1, y1] = pt(b, r); return `M${x0} ${y0}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${x1} ${y1}`; };
  let ticks = '', nums = '';
  for (let v = 0; v <= g.max + 1e-9; v += g.minor){
    const a = gAng(g, v), major = Math.abs(v/g.major - Math.round(v/g.major)) < 1e-6, hot = g.red != null && v >= g.red - 1e-9;
    const [x0, y0] = pt(a, R), [x1, y1] = pt(a, R - (major ? 11 : 6));
    ticks += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" class="${major ? 'tk M' : 'tk'}${hot ? ' hot' : ''}"/>`;
    if (major && Math.abs(v/g.every - Math.round(v/g.every)) < 1e-6){ const [tx, ty] = pt(a, R - 24); nums += `<text x="${tx}" y="${ty + 4}" class="tn${hot ? ' hot' : ''}">${Math.round(v)}</text>`; }
  }
  return `<svg viewBox="0 0 200 200" class="gsvg" aria-label="${g.label}">
    <defs><linearGradient id="${id}Gr" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#1E9BFF"/><stop offset=".55" stop-color="#7C5CFF"/><stop offset="1" stop-color="#FF4F87"/></linearGradient>
      <radialGradient id="${id}Bg" cx=".5" cy=".5" r=".55"><stop offset="0" stop-color="#1B2550"/><stop offset="1" stop-color="#0B1024"/></radialGradient>
      <linearGradient id="${id}Nd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFB25E"/><stop offset="1" stop-color="#F5821F"/></linearGradient></defs>
    <circle cx="100" cy="100" r="97" fill="url(#${id}Bg)" class="gface"/>
    <path d="${arc(G_A0, G_A1, R + 7)}" class="gtrack"/>
    <path id="${id}Arc" d="${arc(G_A0, G_A1, R + 7)}" class="gval" stroke="url(#${id}Gr)" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/>
    ${g.red != null ? `<path d="${arc(gAng(g, g.red), G_A1, R - 3)}" class="gred"/>` : ''}
    ${ticks}${nums}
    ${id === 'gSpd' ? `<g id="gSpdLim" class="glim"><path d="M100 ${100 - R - 12} l-5 -8 h10z"/></g>` : ''}
    <g id="${id}N" class="gneedle" style="transform:rotate(${G_A0}deg)"><path d="M100 ${100 - R + 6} L104 100 L100 112 L96 100Z" fill="url(#${id}Nd)"/></g>
    <circle cx="100" cy="100" r="9" class="gcap"/><circle cx="100" cy="100" r="3.5" fill="#F5821F"/>
    <text x="100" y="152" class="gnum" id="${id}V">0</text>
    <text x="100" y="168" class="glab">${g.label} · ${g.unit}</text>
  </svg>`;
}
function setGauge(id, v, txt){
  const g = GAUGES[id], n = $('#' + id + 'N'); if (!n) return;
  n.style.transform = `rotate(${gAng(g, v)}deg)`;
  $('#' + id + 'Arc').style.strokeDashoffset = 100 - 100*clamp(v, 0, g.max)/g.max;
  $('#' + id + 'V').textContent = txt;
}
function renderCluster(l, r, mag){
  const box = $('#cluster'); if (!box) return;
  if (!box.dataset.built){ box.dataset.built = 1; $('#gSpd').innerHTML = gaugeSvg('gSpd'); $('#gRpm').innerHTML = gaugeSvg('gRpm'); }
  const fwd = (l + r)/2, spd = Math.round(Math.abs(fwd)), L = Rules.lock(), cap = Rules.cap();
  const rpm = mag ? .8 + mag/100*6.4 : BLE.connected ? .8 : 0;        // idles at 800 rpm when the robot is on
  setGauge('gSpd', spd, spd); setGauge('gRpm', rpm, rpm.toFixed(1));
  const lim = Math.min(S.speed, cap); $('#gSpdLim').style.transform = `rotate(${gAng(GAUGES.gSpd, lim)}deg)`;
  const gear = L?.kind === 'auto' ? 'A' : !mag ? 'N' : fwd > 4 ? 'D' : fwd < -4 ? 'R' : 'S';
  const ge = $('#cGear'); ge.textContent = gear; ge.dataset.g = gear;
  $('#cMode').innerHTML = L?.kind === 'auto' ? (L.park ? 'PARKING' : 'AUTO DRIVE') : `SET ${S.speed}%${Drive.shift ? ' · SLOW' : ''}${cap < 100 ? ` · <b>LIMIT ${cap}%</b>` : ''}`;
  box.classList.toggle('hot', rpm >= GAUGES.gRpm.red);
}
function renderDrive(){
  $$('#kbd .key[data-k]').forEach(k => k.classList.toggle('on', (k.dataset.ks || k.dataset.k).split(' ').some(x => Drive.keys.has(x))));
  const l = Drive.l, r = Drive.r;
  $('#wl').textContent = l; $('#wr').textContent = r;
  for (const [id, v] of [['#wlB', l], ['#wrB', r]]){ const el = $(id), w = Math.abs(v)/2; el.style.width = w + '%'; el.style.left = (v < 0 ? 50 - w : 50) + '%'; el.style.background = v < 0 ? 'var(--red)' : 'var(--mint)'; }
  const mag = Math.max(Math.abs(l), Math.abs(r));
  renderCluster(l, r, mag);
  let d = ['i-stop', 'STOPPED'];
  if (l > 0 && r > 0) d = Math.abs(l - r) < 10 ? ['i-arrowup', 'FORWARD'] : l < r ? ['i-arrowup', 'CURVE LEFT'] : ['i-arrowup', 'CURVE RIGHT'];
  else if (l < 0 && r < 0) d = ['i-arrowdown', 'REVERSE'];
  else if (l || r) d = ['i-rot', l < r ? 'SPIN LEFT' : 'SPIN RIGHT'];
  const dp = $('#dirPill'); dp.className = 'dirpill' + (mag ? ' go' : ''); dp.innerHTML = icon(d[0]) + d[1];
  const cd = $('#cDir'); if (cd) cd.textContent = d[1];
  $$('#numrow .key').forEach(k => k.classList.toggle('sel', +k.dataset.sp === S.speed));
  renderMode();
}
