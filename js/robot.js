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
  setLatest(s){ this.latest = s + '\n'; this.pump(); },
  send(s){ this.q.push(s + '\n'); if (this.q.length > 20) this.q.splice(0, this.q.length - 20); this.pump(); },
  sendBulk(lines){ this.q.push(...lines.map(s => s + '\n')); this.pump(); },
  async pump(){
    if (this.busy || !this.connected || !this.rx) return;
    let msg; if (this.q.length) msg = this.q.shift(); else if (this.latest){ msg = this.latest; this.latest = null; } else return;
    this.busy = true;
    try { const b = new TextEncoder().encode(msg); for (let i = 0; i < b.length; i += 20){ const ch = b.slice(i, i + 20); if (this.rx.writeValueWithoutResponse) await this.rx.writeValueWithoutResponse(ch); else await this.rx.writeValue(ch); } }
    catch (e) { console.warn('BLE write', e); }
    this.busy = false; if (this.q.length || this.latest) this.pump();
  }
};
function renderBle(){
  const c = BLE.connected; setTimeout(renderGyro, 0);
  $('#bleChip').classList.toggle('on', c); $('#bleChipDot').dataset.s = c ? 'ok' : BLE.connecting ? 'busy' : '';
  $('#bleChipTxt').textContent = c ? (BLE.name || BLE.dev?.name || 'Robot') : BLE.connecting ? 'Connecting…' : 'Robot';
  if (Page.cur === 'mission' && Mission.state === 'idle') Mission.render();
  if (Page.cur === 'code') renderCode(); if (Page.cur === 'rules') renderObs(); renderDist(); renderStepper();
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
    if (m === 'tl' || m === 'tr'){ this.turn(m === 'tl' ? -1 : 1, shift ? .5 : 1); return true; }
    if (m === 'stop'){ this.stopAll(); return true; }
    if (Rules.lock()) Rules.blocked(); this.keys.add(key); if (shift !== undefined) this.shift = shift; this.update(); return true;
  },
  turn(dir, k = 1){ if (Rules.lock()){ Rules.blocked(); return; } this.keys.clear(); clearInterval(this.hb); this.hb = 0; const sp = Math.max(40, S.turn); Rules.startMove([{l:dir*sp, r:-dir*sp, ms:S.qeSecs*1000*k}], null, dir < 0 ? 'Q turn left' : 'E turn right'); }
};
function renderDrive(){
  $$('#kbd .key[data-k]').forEach(k => k.classList.toggle('on', Drive.keys.has(k.dataset.k)));
  const l = Drive.l, r = Drive.r;
  $('#wl').textContent = l; $('#wr').textContent = r;
  for (const [id, v] of [['#wlB', l], ['#wrB', r]]){ const el = $(id), w = Math.abs(v)/2; el.style.width = w + '%'; el.style.left = (v < 0 ? 50 - w : 50) + '%'; el.style.background = v < 0 ? 'var(--red)' : 'var(--mint)'; }
  const mag = Math.max(Math.abs(l), Math.abs(r));
  $('#gArc').style.strokeDashoffset = 100 - mag; $('#gVal').textContent = mag; $('#gSub').textContent = `SPEED ${S.speed}%${Drive.shift ? ' · SLOW' : ''}`;
  let d = ['i-stop', 'STOPPED'];
  if (l > 0 && r > 0) d = Math.abs(l - r) < 10 ? ['i-arrowup', 'FORWARD'] : l < r ? ['i-arrowup', 'CURVE LEFT'] : ['i-arrowup', 'CURVE RIGHT'];
  else if (l < 0 && r < 0) d = ['i-arrowdown', 'REVERSE'];
  else if (l || r) d = ['i-rot', l < r ? 'SPIN LEFT' : 'SPIN RIGHT'];
  const dp = $('#dirPill'); dp.className = 'dirpill' + (mag ? ' go' : ''); dp.innerHTML = icon(d[0]) + d[1];
  $$('#numrow .key').forEach(k => k.classList.toggle('sel', +k.dataset.sp === S.speed));
  renderMode();
}
