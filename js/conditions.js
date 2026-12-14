'use strict';
/* Cogno AI-Vision Mission · conditions (Step 3) */

/* =====================================================================
   CONDITIONS · "when the AI sees X, the robot does A, then B, then C"
   A condition has a trigger (an object the AI sees) and a list of
   actions that run in order. It starts empty: students add actions
   with the + button. A zone action (auto drive or speed limit zone)
   can hold its own conditions, which only work inside that zone,
   e.g. inside the school zone: "sees Turn left → turn left 0.7 s".
   The laptop decides, the robot obeys. Moves are timed (no gyro).
   ===================================================================== */
const ACT = {
  stopw:{g:'stop', t:'Stop until…', sh:'Stop till gone', ic:'i-stop', c:'#F0434F', d:'Waits until the object is gone, or until it sees another one, e.g. red light → wait for green light.'},
  stop: {g:'stop', t:'Stop and wait', sh:'Stop', ic:'i-clock', c:'#D93A4A', d:'Stops for some seconds, then carries on.', secs:[.5, 15, .5], def:{secs:3}},
  fwd:  {g:'move', t:'Go forward', sh:'Forward', ic:'i-arrowup', c:'#0FA37A', d:'Drives forward for some seconds.', secs:[.1, 5, .1], speed:1, move:'f', def:{secs:1, speed:50}},
  back: {g:'move', t:'Reverse', sh:'Reverse', ic:'i-arrowdown', c:'#0FA37A', d:'Backs up for some seconds.', secs:[.1, 5, .1], speed:1, move:'b', def:{secs:1, speed:50}},
  left: {g:'move', t:'Turn left', sh:'Left', ic:'i-turnl', c:'#10C08A', d:'Spins left for some seconds.', secs:[.1, 3, .1], speed:1, move:'l', def:{secs:.7, speed:60}},
  right:{g:'move', t:'Turn right', sh:'Right', ic:'i-turnr', c:'#10C08A', d:'Spins right for some seconds.', secs:[.1, 3, .1], speed:1, move:'r', def:{secs:.7, speed:60}},
  uturn:{g:'move', t:'U-turn', sh:'U-turn', ic:'i-uturn', c:'#10C08A', d:'Spins round for some seconds.', secs:[.1, 4, .1], speed:1, move:'r', def:{secs:1.4, speed:60}},
  curvel:{g:'move', t:'Curve left', sh:'Curve L', ic:'i-turnl', c:'#0B8F6B', d:'Drives forward while bending left, like a car on a bend.', secs:[.1, 5, .1], speed:1, move:'cl', def:{secs:1, speed:60}},
  curver:{g:'move', t:'Curve right', sh:'Curve R', ic:'i-turnr', c:'#0B8F6B', d:'Drives forward while bending right.', secs:[.1, 5, .1], speed:1, move:'cr', def:{secs:1, speed:60}},
  lane: {g:'move', t:'Change lane', sh:'Lane', ic:'i-switch', c:'#0B8F6B', d:'Half turn, a short drive, half turn back: moves over one lane (uses your Q / E turn time).', secs:[.2, 3, .1], speed:1, side:1, combo:1, def:{secs:.8, speed:50, side:'l'}},
  around:{g:'move', t:'Go around it', sh:'Go around', ic:'i-rot', c:'#0B8F6B', d:'Drives round an obstacle and back to the same line (uses your Q / E turn time).', secs:[.2, 3, .1], speed:1, side:1, combo:1, def:{secs:.8, speed:50, side:'r'}},
  dance:{g:'move', t:'Victory dance', sh:'Dance', ic:'i-sparkle', c:'#FF4F87', d:'Wiggles left and right and honks. For the finish line!', combo:1, def:{speed:60}},
  speed:{g:'speed', t:'Change speed', sh:'Speed', ic:'i-gauge', c:'#D69A00', d:'In a zone: the new zone speed. Outside a zone: your driving speed.', speed:1, def:{speed:40}},
  faster:{g:'speed', t:'Speed up by', sh:'Faster', ic:'i-up', c:'#D69A00', d:'Adds to the speed (the zone speed inside a zone).', by:1, def:{by:10}},
  slower:{g:'speed', t:'Slow down by', sh:'Slower', ic:'i-down', c:'#D69A00', d:'Takes some speed away (the zone speed inside a zone).', by:1, def:{by:10}},
  boost:{g:'speed', t:'Boost for a while', sh:'Boost', ic:'i-gauge', c:'#E8590C', d:'A faster driving speed for some seconds, then back to normal. Great on a straight.', secs:[1, 15, 1], speed:1, def:{secs:3, speed:90}},
  slow: {g:'speed', t:'Slow down for a while', sh:'Slow', ic:'i-slow', c:'#D69A00', d:'Caps the speed for some seconds, e.g. at a speed breaker.', secs:[1, 15, 1], speed:1, def:{secs:4, speed:40}},
  auto: {g:'zone', t:'Auto drive zone', sh:'Auto drive', ic:'i-robot', c:'#7C5CFF', d:'Keyboard off: the robot drives itself until the zone ends. Add rules inside it.', speed:1, zone:1, def:{speed:30}},
  zone: {g:'zone', t:'Speed limit zone', sh:'Speed zone', ic:'i-pin', c:'#1E9BFF', d:'You keep driving, but the speed is capped until the zone ends. Add rules inside it.', speed:1, zone:1, def:{speed:30}},
  park: {g:'zone', t:'Parking mode', sh:'Parking', ic:'i-target', c:'#0EA5B7', d:'Keyboard off: the robot creeps slowly while YOUR rules inside (use the ultrasonic sensors) make the parking moves. Finish with "Parked!".', speed:1, zone:1, def:{speed:25, dir:'b'}},
  parked:{g:'zone', t:'Parked!', sh:'Parked!', ic:'i-check', c:'#08946A', d:'Stops the robot, ends parking mode and shows your parking time.'},
  end:  {g:'zone', t:'End the zone', sh:'End zone', ic:'i-flag', c:'#08946A', d:'For a "zone end" board. Ends any auto or speed zone.'},
  wait: {g:'flow', t:'Wait', sh:'Wait', ic:'i-clock', c:'#636D8C', d:'Waits before the next action. The robot is NOT stopped: you keep driving.', secs:[.5, 30, .5], def:{secs:2}},
  repeat:{g:'flow', t:'Repeat the actions above', sh:'Repeat', ic:'i-rot', c:'#636D8C', d:'Runs the actions above it again (since the last Repeat). E.g. a zig-zag.', times:1, def:{times:2}},
  ignore:{g:'flow', t:'Ignore it for a while', sh:'Ignore', ic:'i-eye', c:'#636D8C', d:'This condition will not fire again for some seconds, so one sign is not counted twice.', secs:[1, 60, 1], def:{secs:8}},
  honk: {g:'signal', t:'Honk', sh:'Honk', ic:'i-bell', c:'#E07A1F', d:'Sounds the horn and keeps going.', def:{beeps:2}},
  say:  {g:'signal', t:'Say it', sh:'Say', ic:'i-speak', c:'#E07A1F', d:'The laptop speaks your sentence out loud.', def:{text:''}},
  sound:{g:'signal', t:'Play a sound', sh:'Sound', ic:'i-bell', c:'#E07A1F', d:'The laptop plays a chime, a siren, an alarm or a win tune.', def:{snd:'chime'}},
  show: {g:'signal', t:'Show on screen', sh:'Show', ic:'i-sign', c:'#E07A1F', d:'Shows big words on the camera picture for 3 seconds, for the judges and the crowd.', def:{text:''}},
  photo:{g:'mission', t:'Take a photo', sh:'Photo', ic:'i-shot', c:'#FF4F87', d:'Captures a mission photo, like pressing C.'},
  checkpoint:{g:'mission', t:'Mark a checkpoint', sh:'Checkpoint', ic:'i-flag', c:'#7C5CFF', d:'Saves a split time (Checkpoint 1, 2, …) in the mission report.'},
  count:{g:'mission', t:'Count it', sh:'Count', ic:'i-plus', c:'#636D8C', d:'Counts how many times it is seen.'}
};
const ACT_GROUPS = [['stop', 'Stop'], ['move', 'Move'], ['speed', 'Speed'], ['flow', 'Wait & repeat'], ['zone', 'Zones'], ['signal', 'Sound & screen'], ['mission', 'Mission']];
const SOUNDS = {chime:'Chime', siren:'Siren', alarm:'Alarm', win:'Win tune'};
const ZONE_DEF = {until:'time', secs:8, endLabel:'', maxSecs:20};
const RULE_DEF = {src:'ai', label:'', s:'F', cm:20, far:false, at:30, every:false, min:.7, delay:0, once:false, on:true, acts:[]};
/* a trigger is either an object the AI sees (src 'ai') or an ultrasonic sensor reading less than cm (src 'us') */
/* more triggers: 'start' (the mission starts) and 'timer' (after / every N seconds of the mission) */
const isUS = o => o?.src === 'us';
const isAI = o => !o?.src || o.src === 'ai';
const isTime = o => o?.src === 'start' || o?.src === 'timer';
const usName = o => `${SENS[o.s] || o.s} sensor ${o.far ? '>' : '<'} ${o.cm} cm`;
const timeName = o => o.src === 'start' ? 'Mission start' : `${o.every ? 'Every' : 'After'} ${o.at} s`;
const trigShort = o => isUS(o) ? usName(o) : isTime(o) ? timeName(o) : o.label;
function syncLabel(o){ if (isUS(o)) o.label = usName(o); else if (isTime(o)) o.label = timeName(o); return o; }
const MAX_ACTS = 10, MAX_SUBS = 8;
const fmtS = v => (Math.round(v*10)/10).toString().replace(/\.0$/, '') + ' s';
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const clone = o => JSON.parse(JSON.stringify(o));
function newStep(k){ if (k === 'stopw') return {k:'stop', secs:3, w:'gone', wmax:30}; const A = ACT[k]; return {k, ...clone(A.def || {}), ...(A.zone ? {...ZONE_DEF, ...(k === 'park' ? {secs:40, maxSecs:40} : {}), subs:[]} : {})}; }
const PARK_DIR = {b:'backward', f:'forward', s:'still'};
/* "until": a timed or one-off action can instead keep going until the trigger is gone, or until the AI sees something else
   s.w = '' (for a time / once) | 'gone' | 'see' · s.wt = what it waits for {src, label, s, cm} · s.wmax = safety stop (s) */
const WAIT_K = ['stop', 'fwd', 'back', 'left', 'right', 'uturn', 'curvel', 'curver', 'slow', 'boost', 'wait', 'honk', 'say'];
const canWait = s => WAIT_K.includes(s.k);
const newTarget = () => ({src:'ai', label:'', s:'F', cm:20});
const normStep = s => s.k === 'stopw' ? {k:'stop', secs:3, w:'gone', wmax:30} : s;
const allSteps = r => (r.acts || []).flatMap(s => [s, ...(s.subs || []).flatMap(x => x.acts || [])]);
const trigOf = r => isUS(r) ? {src:'us', s:r.s, cm:r.cm, far:!!r.far, label:usName(r)} : {src:'ai', label:r.label};

/* old saved conditions (one action each) become the new shape (a list of actions) */
function migrateRule(r){
  if (Array.isArray(r.acts)) return {...RULE_DEF, ...r, acts:r.acts.filter(s => ACT[s.k]).map(normStep).map(s => ACT[s.k].zone ? {...ZONE_DEF, ...s, subs:(s.subs || []).map(x => ({...x, id:x.id || newId('z'), acts:(x.acts || []).filter(y => ACT[y.k]).map(normStep)}))} : s)};
  const out = {...RULE_DEF, id:r.id || newId('r'), on:r.on !== false, label:r.label || '', min:r.min ?? .7, delay:r.delay || 0, once:!!r.once, acts:[]};
  if (r.act === 'seq') out.acts = (r.steps || []).map(s => ({k:{f:'fwd', b:'back', l:'left', r:'right', s:'stop'}[s.m] || 'stop', secs:s.secs || 1, speed:s.speed || 50}));
  else if (ACT[r.act]){ const s = newStep(r.act); for (const f of ['secs', 'speed', 'beeps', 'text', 'until', 'endLabel', 'maxSecs']) if (r[f] !== undefined && f in s) s[f] = r[f]; out.acts = [normStep(s)]; }
  return out;
}

/* ---------- words ---------- */
/* a zone ends: when it sees a board ('label'), when a sensor is less / greater than N cm ('sensor'), or after a time */
const endSensor = s => s.until === 'sensor' && s.endUS?.s ? s.endUS : null;
function zoneEndText(s, b){ const e = endSensor(s); return e ? `until the ${b((SENS[e.s] || '…') + ' sensor')} is ${e.far ? 'greater' : 'less'} than ${b(e.cm + ' cm')}` : s.until === 'label' && s.endLabel ? `until it sees ${b(s.endLabel)}` : `for ${fmtS(s.secs)}`; }
function goneText(trig, b){ return isUS(trig) ? (trig.far ? 'until something is close again' : 'until the way is clear') : `until ${trig?.label ? b(trig.label) : 'it'} is gone`; }
function seeText(t, b){ return !t ? 'until …' : isUS(t) ? `until the ${b((SENS[t.s] || '…') + ' sensor')} is ${t.far ? 'greater' : 'less'} than ${b(t.cm + ' cm')}` : `until it sees ${b(t.label || '…')}`; }
function waitText(s, b, trig){ return !canWait(s) ? '' : s.w === 'gone' ? goneText(trig, b) : s.w === 'see' ? seeText(s.wt, b) : ''; }
function stepText(s, b, trig){
  const A = ACT[s.k]; if (!A) return '';
  const W = waitText(s, b, trig), D = W || `for ${fmtS(s.secs)}`, R = W ? `, again and again ${W}` : '';
  return {stopw:`${b('stop')} until it is gone`, stop:`${b('stop')} ${D}`,
    fwd:`${b('go forward')} at ${s.speed}% ${D}`, back:`${b('reverse')} at ${s.speed}% ${D}`,
    left:`${b('turn left')} at ${s.speed}% ${D}`, right:`${b('turn right')} at ${s.speed}% ${D}`, uturn:`${b('U-turn')} at ${s.speed}% ${D}`,
    speed:`${b('change speed')} to ${s.speed}%`, slow:`${b('slow to ' + s.speed + '%')} ${D}`,
    auto:`${b('drive itself')} at ${s.speed}% ${zoneEndText(s, b)}`, park:`${b('park')}: ${s.dir === 's' ? 'stay still' : `creep ${PARK_DIR[s.dir] || 'backward'} at ${s.speed}%`} ${zoneEndText(s, b)}`, parked:b('parked!'), zone:`${b('limit speed')} to ${s.speed}% ${zoneEndText(s, b)}`, end:b('end the zone'),
    honk:`${b('honk')} ${s.beeps}×${R}`, say:`${b('say')} “${esc(s.text || '…')}”${R}`, photo:b('take a photo'), count:b('count it'),
    curvel:`${b('curve left')} at ${s.speed}% ${D}`, curver:`${b('curve right')} at ${s.speed}% ${D}`,
    lane:`${b('change lane to the ' + (s.side === 'r' ? 'right' : 'left'))}`, around:`${b('go around it on the ' + (s.side === 'l' ? 'left' : 'right'))}`, dance:b('do a victory dance'),
    faster:`${b('speed up')} by ${s.by}%`, slower:`${b('slow down')} by ${s.by}%`, boost:`${b('boost to ' + s.speed + '%')} ${D}`,
    wait:`${b('wait')} ${D} (you keep driving)`, repeat:`${b('repeat the actions above')} ${s.times} more time${s.times > 1 ? 's' : ''}`, ignore:`${b('ignore it')} for ${fmtS(s.secs)}`,
    sound:`${b('play the ' + (SOUNDS[s.snd] || 'chime').toLowerCase())}`, show:`${b('show')} “${esc(s.text || '…')}” on screen`, checkpoint:b('mark a checkpoint')}[s.k];
}
function actsText(acts, b, trig){ return acts.length ? acts.map(s => stepText(s, b, trig)).join(', then ') : '<i>nothing yet</i>'; }
function ruleText(r, html = true){
  const b = s => html ? `<b>${esc(s)}</b>` : s;
  let t = `${isUS(r) ? `When the ${b((SENS[r.s] || '…') + ' sensor')} is ${r.far ? 'greater' : 'less'} than ${b(r.cm + ' cm')}` : r.src === 'start' ? `When the ${b('mission starts')}` : r.src === 'timer' ? (r.every ? `${b('Every ' + r.at + ' s')} of the mission` : `When ${b(r.at + ' s')} of the mission have passed`) : `When the AI sees ${b(r.label || '…')}`}${r.delay > 0 ? `, wait ${fmtS(r.delay)}, then` : ' →'} ${actsText(r.acts || [], b, r)}${r.once ? ' (only once)' : ''}`;
  for (const s of r.acts || []) if (s.subs?.length) t += `. Inside this zone: ${s.subs.map(x => `${b(trigShort(x) || '…')} → ${actsText(x.acts, b, x)}`).join('; ')}`;
  return html ? t : t.replace(/<[^>]+>/g, '');
}
function stepShort(s){
  const A = ACT[s.k]; if (!A) return '';
  const W = canWait(s) && s.w ? (s.w === 'gone' ? ' till gone' : ` till ${s.wt ? trigShort(s.wt) || '…' : '…'}`) : '';
  const t = W || (A.secs ? ' ' + fmtS(s.secs) : '');
  if (A.zone) return `${A.sh} ${s.speed}%`;
  if (s.k === 'speed') return `Speed ${s.speed}%`;
  if (s.k === 'slow') return `Slow ${s.speed}%${W || ' · ' + fmtS(s.secs)}`;
  if (s.k === 'honk') return `Honk ×${s.beeps}${W}`;
  if (s.k === 'faster' || s.k === 'slower') return `${A.sh} ${s.k === 'faster' ? '+' : '−'}${s.by}%`;
  if (s.k === 'boost') return `Boost ${s.speed}%${W || ' · ' + fmtS(s.secs)}`;
  if (s.k === 'repeat') return `Repeat ×${s.times}`;
  if (s.k === 'lane' || s.k === 'around') return `${A.sh} ${s.side === 'l' ? 'L' : 'R'}`;
  if (s.k === 'sound') return SOUNDS[s.snd] || 'Sound';
  return A.sh + t;
}
/* sensors a condition uses */
function ruleSensors(r){ const out = isUS(r) ? [r.s] : []; for (const s of r.acts || []){ const e = endSensor(s); if (e) out.push(e.s); } for (const s of r.acts || []) for (const x of s.subs || []) if (isUS(x)) out.push(x.s); for (const s of allSteps(r)) if (canWait(s) && s.w === 'see' && isUS(s.wt)) out.push(s.wt.s); return out; }
/* every label a condition reacts to (the trigger, zone-end boards, rules inside zones) */
function ruleLabels(r){ const out = isAI(r) ? [r.label] : []; for (const s of r.acts || []){ if (ACT[s.k]?.zone && s.until === 'label' && s.endLabel) out.push(s.endLabel); for (const x of s.subs || []) if (!isUS(x)) out.push(x.label); } for (const s of allSteps(r)) if (canWait(s) && s.w === 'see' && s.wt && !isUS(s.wt)) out.push(s.wt.label); return out.filter(Boolean).map(norm); }

/* =====================================================================
   ENGINE · runs while the mission (or practice) is on
   seq  = the actions of the condition that is running now (stop / move
          steps hold it; quick ones like honk run straight through)
   zone = the auto / speed zone that is on (with its inside rules)
   slow = a timed speed cap
   ===================================================================== */
const Rules = {
  list:(LS.get('rules', []) || []).map(migrateRule),
  form:null, pick:null, zone:null, seq:null, slow:null, boost:null, armed:{}, gone:{}, done:{}, cool:{}, due:{}, started:false, cpN:0, pending:[], counts:{}, hb:0, stats:null, lastBlock:0,
  save(){ LS.set('rules', this.list); },
  on(){ return this.list.filter(r => r.on); },
  active(){ return !(typeof CodeMode !== 'undefined' && CodeMode.on()) && View.cur === 'app' && Page.cur === 'mission' && (Mission.state === 'search' || Mission.state === 'run' || (Mission.state === 'idle' && (S.practice || this.testing))); },
  inRun(){ return Mission.state === 'run' && !!this.stats; },
  lock(){
    if (typeof CodeMode !== 'undefined' && CodeMode.on() && CodeMode.rt && CodeMode.holdStop) return {kind:'stop'};   // a code stop() beats the keys
    const c = this.seq?.cur;
    if (c && c.kind !== 'rep' && c.kind !== 'wait') return {kind:c.kind === 'move' ? 'move' : 'stop'};
    if (this.zone?.k === 'auto') return {kind:'auto', speed:this.zone.speed};
    if (this.zone?.k === 'park') return {kind:'auto', park:true, speed:this.zone.dir === 's' ? 0 : this.zone.dir === 'f' ? this.zone.speed : -this.zone.speed};
    return null;
  },
  cap(){ let c = 100; if (typeof CodeMode !== 'undefined' && CodeMode.on() && CodeMode.rt && CodeMode.cap < 100) c = Math.min(c, CodeMode.cap); if (this.zone?.k === 'zone') c = Math.min(c, this.zone.speed); if (this.slow) c = Math.min(c, this.slow.speed); return c; },
  startRun(m){
    this.clear(); this.armed = {}; this.gone = {}; this.done = {}; this.counts = {}; this.cool = {}; this.due = {}; this.started = false; this.cpN = 0;
    this.stats = {log:[], overrides:0, handled:{}, counts:this.counts, cps:[]};
    const signs = (m.route || []).filter(x => x.sign).map(x => x.name), known = new Set(this.on().flatMap(ruleLabels));
    const none = signs.filter(s => !known.has(norm(s)));
    if (none.length) setTimeout(() => toast(`No condition for: ${none.join(', ')}. The robot will not react to ${none.length > 1 ? 'them' : 'it'}.`, 'bad'), 1200);
  },
  /* every AI frame (only while active) */
  onFrame(){
    const subs = this.zone?.subs || [];
    if (!this.on().length && !subs.length) return;
    const now = performance.now(), cur = Engine.cur, conf = Engine.res?.conf || 0, n = cur ? norm(cur.name) : '';
    for (const r of [...this.list, ...subs]){
      if (!isAI(r)) continue;
      const seen = !!cur && n === norm(r.label);
      if (seen) this.gone[r.id] = 0; else if (!this.gone[r.id]) this.gone[r.id] = now;
      if (!seen && this.armed[r.id] === false && now - this.gone[r.id] > 1500) this.armed[r.id] = true;   // re-arm once it is out of view
    }
    for (const w of this.waits()) if (!isUS(w.t) && cur && n === norm(w.t.label)){ if (w.mode === 'gone') w.seen = now; else if (conf >= w.min*.9) w.hit = true; }
    if (!cur) return;
    const z = this.zone;
    if (z && z.st.until === 'label' && z.st.endLabel && n === norm(z.st.endLabel) && conf >= z.min*.9){ this.handled(cur.name); this.endZone(`${cur.name} seen`); }
    if (this.seq) return;                                              // finish the running actions first
    const ready = r => isAI(r) && n === norm(r.label) && this.armed[r.id] !== false && !(r.once && this.done[r.id]) && !(this.cool[r.id] > now);
    const inZone = (this.zone?.subs || []).filter(x => ready(x) && x.acts.length && conf >= this.zone.min);
    if (inZone.length){ this.fire(inZone[0], true); return; }          // a rule inside the zone wins over the normal one
    if (this.zone?.subs.some(x => isAI(x) && n === norm(x.label))) return;
    for (const r of this.on()) if (ready(r) && conf >= r.min){ this.fire(r); if (this.seq) return; }
  },
  /* ultrasonic readings from the robot (10x a second, only while active) */
  near(t, now = performance.now()){ const d = Prog.dist[t.s]; return BLE.connected && now - Prog.distAt < 1500 && (t.far ? !(d > 0 && d <= t.cm) : d > 0 && d < t.cm); },
  sensorTick(now){
    const subs = this.zone?.subs || [], us = [...this.on(), ...subs].filter(isUS), ws = this.waits().filter(w => isUS(w.t));
    const ze = this.zone && endSensor(this.zone.st);
    if (ze && !this.seq && this.near(ze, now)){                          // the zone's end sensor (waits for a running move to finish)
      const why = `${SENS[ze.s]} sensor ${ze.far ? '>' : '<'} ${ze.cm} cm`;
      if (this.zone.k === 'park') this.quick({k:'parked'}, this.zone.r); else this.endZone(why);
      return;
    }
    if (!us.length && !ws.length) return;
    for (const w of ws) if (this.near(w.t, now)){ if (w.mode === 'gone') w.seen = now; else w.hit = true; }
    for (const r of us){
      const seen = this.near(r, now);
      if (seen) this.gone[r.id] = 0; else if (!this.gone[r.id]) this.gone[r.id] = now;
      if (!seen && this.armed[r.id] === false && now - this.gone[r.id] > 1500) this.armed[r.id] = true;   // re-arm once the way is clear
    }
    if (this.seq) return;
    const ready = r => this.near(r, now) && this.armed[r.id] !== false && !(r.once && this.done[r.id]) && !(this.cool[r.id] > now);
    const z = subs.find(x => isUS(x) && x.acts.length && ready(x));
    if (z){ this.fire(z, true); return; }
    for (const r of this.on()) if (isUS(r) && ready(r)){ this.fire(r); if (this.seq) return; }
  },
  /* the "until" checks that are running now */
  waits(){ return [this.seq?.cur?.w, this.slow?.w, this.boost?.w].filter(Boolean); },
  endBoost(){ if (!this.boost) return; S.speed = this.boost.prev; saveS(); this.log(this.boost.label, `Boost over · back to ${S.speed}%`); this.boost = null; },
  newWait(s, r, now){ return canWait(s) && s.w && r && (s.w === 'gone' || s.wt) ? {mode:s.w, t:s.w === 'gone' ? trigOf(r) : s.wt, min:r.min ?? .7, seen:now, hit:false, max:safeOn(s.wsafe) ? s.wmax || 30 : Infinity} : null; },
  met(w, now){ return w.mode === 'gone' ? (now - w.seen > 1000 ? `${w.t.label || 'It'} is gone, carrying on` : '') : w.hit ? `${w.t.label || 'Seen'} · carrying on` : ''; },
  /* "the mission starts" and "after / every N s" (only in a real mission run) */
  timeTick(now){
    if (Mission.state !== 'run') return;
    const el = (now - Mission.t0)/1000;
    for (const r of this.on()){
      if (r.src === 'start' && !this.started) this.queue(r, now);
      if (r.src === 'timer'){ const due = this.due[r.id] ?? r.at; if (el >= due){ this.due[r.id] = r.every ? due + Math.max(1, r.at) : Infinity; this.queue(r, now); } }
    }
    this.started = true;
  },
  queue(r, now){ this.done[r.id] = true; this.pending.push({r, at:now + (r.delay || 0)*1000}); },
  fire(r, sub){
    this.armed[r.id] = false; this.done[r.id] = true; this.handled(r.label);
    if (r.delay > 0){ this.pending.push({r, at:performance.now() + r.delay*1000}); this.log(r.label, `Seen · acting in ${fmtS(r.delay)}`); this.renderBar(); return; }
    this.exec(r, sub);
  },
  exec(r, sub){
    if (!r.acts?.length){ this.note(r, 'seen, but it has no actions yet', 'warn'); return; }
    if (this.seq) return;
    const first = r.acts[0], k = first.k;
    this.note(r, `${sub ? 'in zone · ' : ''}${stepShort(first)}${r.acts.length > 1 ? ` +${r.acts.length - 1} more` : ''}`, k === 'stop' || k === 'stopw' ? 'bad' : k === 'slow' || k === 'speed' ? 'warn' : 'ok');
    this.seq = {r, label:r.label, acts:r.acts, i:-1, cur:null};
    this.next();
  },
  /* run the next action; quick ones run straight through, timed ones wait */
  next(){
    const q = this.seq; if (!q) return;
    const now = performance.now();
    while (++q.i < q.acts.length){
      const s = q.acts[q.i], A = ACT[s.k];
      if (s.k === '_mv'){ q.cur = {kind:'move', l:s.l, r:s.r, w:null, until:now + s.secs*1000, name:s.name}; BLE.latest = null; this.apply(); return; }
      if (!A) continue;
      if (A.combo){ q.acts = [...q.acts.slice(0, q.i), ...this.expand(s), ...q.acts.slice(q.i + 1)]; this.log(q.label, A.t); q.i--; continue; }
      if (s.k === 'repeat'){
        q.rep = q.rep || {}; const n = q.rep[q.i] || 0;
        if (n < s.times){ q.rep[q.i] = n + 1; let j = q.i - 1; while (j >= 0 && q.acts[j].k !== 'repeat') j--; this.log(q.label, `Repeat ${n + 1}/${s.times}`); q.i = j; }
        continue;
      }
      const w = this.newWait(s, q.r, now), dur = w ? w.max : s.secs;
      if (w && w.mode === 'see' && !isUS(w.t)) this.handled(w.t.label);
      if (s.k === 'stop' || s.k === 'stopw'){ q.cur = {kind:'stop', w, until:now + dur*1000}; this.log(q.label, `Stop ${w ? waitText(s, t => t, q.r) : 'for ' + fmtS(s.secs)}`); beep(330, .2); this.apply(); return; }
      if (s.k === 'wait'){ q.cur = {kind:'wait', w, until:now + dur*1000}; this.log(q.label, `Wait ${w ? waitText(s, t => t, q.r) : fmtS(s.secs)}`); this.renderBar(); return; }
      if (w && (s.k === 'honk' || s.k === 'say')){ this.quick(s, q.r); q.cur = {kind:'rep', s, w, label:q.label, every:s.k === 'honk' ? 1500 : 4000, last:now, until:now + dur*1000}; this.apply(); return; }
      if (A.move){
        const t = S.trim/100, sp = s.speed || 50, wh = {f:[sp*(1 + t), sp*(1 - t)], b:[-sp*(1 + t), -sp*(1 - t)], l:[-sp, sp], r:[sp, -sp], cl:[sp*.35, sp], cr:[sp, sp*.35]}[A.move];
        q.cur = {kind:'move', l:Math.round(wh[0]), r:Math.round(wh[1]), w, until:now + dur*1000, name:A.t};
        this.log(q.label, `${A.t} ${q.cur.w ? waitText(s, t => t, q.r) : fmtS(s.secs)} at ${sp}%`); BLE.latest = null; this.apply(); return;
      }
      this.quick(s, q.r);
    }
    this.seq = null; this.apply();                                     // done: back to manual (or to the auto zone)
  },
  /* lane change, going around and the dance are made of small timed moves */
  expand(s){
    const sp = s.speed || 50, ts = Math.max(40, S.turn), t = S.trim/100, T = S.qeSecs || .7, a = s.side === 'r' ? 'r' : 'l', b = a === 'l' ? 'r' : 'l';
    const F = secs => ({k:'_mv', l:Math.round(sp*(1 + t)), r:Math.round(sp*(1 - t)), secs, name:'Forward'});
    const Tn = (d, secs) => ({k:'_mv', l:d === 'l' ? -ts : ts, r:d === 'l' ? ts : -ts, secs, name:d === 'l' ? 'Turn left' : 'Turn right'});
    if (s.k === 'lane') return [Tn(a, T/2), F(s.secs), Tn(b, T/2)];
    if (s.k === 'around') return [Tn(a, T), F(s.secs), Tn(b, T), F(+(s.secs*1.6).toFixed(2)), Tn(b, T), F(s.secs), Tn(a, T)];
    return [...[0, 1, 2].flatMap(() => [Tn('l', .22), Tn('r', .22)]), {k:'honk', beeps:2}];
  },
  quick(s, r){
    const k = s.k, A = ACT[k], label = r?.label || '';
    if (k === 'faster' || k === 'slower'){
      const d = (k === 'faster' ? 1 : -1)*s.by;
      if (this.zone){ this.zone.speed = clamp(this.zone.speed + d, 15, 100); this.log(label, `Zone speed ${this.zone.speed}%`); }
      else if (this.boost){ this.boost.prev = clamp(this.boost.prev + d, 15, 100); this.log(label, `Driving speed after the boost ${this.boost.prev}%`); }   // during a boost: change the normal speed
      else { S.speed = clamp(S.speed + d, 15, 100); saveS(); this.log(label, `Driving speed ${S.speed}%`); }
      beep(k === 'faster' ? 700 : 480, .08); this.apply(); return;
    }
    if (k === 'boost'){ const now = performance.now(), w = this.newWait(s, r, now); if (!this.boost) this.boost = {prev:S.speed}; Object.assign(this.boost, {speed:s.speed, label, w, until:now + (w ? w.max : s.secs)*1000}); S.speed = s.speed; this.log(label, `Boost to ${s.speed}%`); beep(880, .06); setTimeout(() => beep(1175, .08), 80); this.apply(); return; }
    if (k === 'ignore'){ if (r) this.cool[r.id] = performance.now() + s.secs*1000; this.log(label, `Ignored for ${fmtS(s.secs)}`); return; }
    if (k === 'sound'){ playSound(s.snd); this.log(label, `Played ${SOUNDS[s.snd] || 'a sound'}`); return; }
    if (k === 'show'){ stageBanner(s.text || label, A.c); this.log(label, `Showed “${s.text || label}”`); return; }
    if (k === 'checkpoint'){
      const n = ++this.cpN, el = Mission.state === 'run' ? (performance.now() - Mission.t0)/1000 : null;
      this.stats?.cps.push({n, t:el, label}); this.log(label, `Checkpoint ${n}${el !== null ? ` · ${el.toFixed(1)} s` : ''}`);
      stageBanner(`Checkpoint ${n}${el !== null ? ' · ' + el.toFixed(1) + ' s' : ''}`, A.c); beep(988, .08); setTimeout(() => beep(1319, .12), 90); return;
    }
    if (k === 'end'){ if (this.zone) this.endZone(`${label} seen`); return; }
    if (k === 'parked'){
      const z = this.zone, secs = z ? ((performance.now() - z.t0)/1000).toFixed(1) : null;
      if (z) this.endZone(z.k === 'park' ? `parked in ${secs} s` : 'parked');
      BLE.latest = null; if (BLE.connected) BLE.send('S');
      this.log(label, `Parked!${secs ? ` in ${secs} s` : ''}`); if (this.stats) this.stats.parked = (this.stats.parked || []).concat({t:secs ? +secs : null, label});
      stageBanner(`Parked!${secs ? ' · ' + secs + ' s' : ''}`, ACT.parked.c); playSound('win'); return;
    }
    if (A.zone){ this.startZone(s, r); return; }
    if (k === 'speed'){
      if (this.zone){ this.zone.speed = s.speed; this.log(label, `Zone speed ${s.speed}%`); }
      else { S.speed = s.speed; saveS(); this.log(label, `Driving speed ${s.speed}%`); }
      beep(620, .08); this.apply(); return;
    }
    if (k === 'slow'){ const now = performance.now(), w = this.newWait(s, r, now); this.slow = {speed:s.speed, label, w, until:now + (w ? w.max : s.secs)*1000}; this.log(label, `Slow to ${s.speed}% ${w ? waitText(s, t => t, r) : 'for ' + fmtS(s.secs)}`); beep(520, .1); this.apply(); return; }
    if (k === 'honk'){ horn(s.beeps); this.log(label, `Honk ×${s.beeps}`); return; }
    if (k === 'say'){ const t = s.text || label; try { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(t)); } catch {} this.log(label, `Said “${t}”`); return; }
    if (k === 'photo'){ if (Mission.state === 'run'){ Mission.capture(); this.log(label, 'Took a photo'); } else toast(`${label} → photo (only during a mission)`, 'warn'); return; }
    if (k === 'count'){ this.counts[label] = (this.counts[label] || 0) + 1; this.log(label, `Count: ${this.counts[label]}`); toast(`${label}: ${this.counts[label]}`, 'ok'); this.renderBar(); }
  },
  startZone(s, r){
    if (this.zone?.st === s) return;
    const now = performance.now(), byLabel = (s.until === 'label' && s.endLabel) || !!endSensor(s);
    this.zone = {k:s.k, dir:s.dir || 'b', st:s, r, label:r?.label || 'Zone', speed:s.speed, min:r?.min ?? .7, subs:s.subs || [], t0:now, until:now + (byLabel ? (safeOn(s.safe) ? s.maxSecs : Infinity) : s.secs)*1000};
    for (const x of this.zone.subs){ this.armed[x.id] = true; this.done[x.id] = false; }
    this.log(this.zone.label, s.k === 'auto' ? `Auto zone: robot drives at ${s.speed}%, manual off` : s.k === 'park' ? `Parking mode: ${s.dir === 's' ? 'still' : `creeping ${PARK_DIR[s.dir] || 'backward'} at ${s.speed}%`}, manual off` : `Speed zone: max ${s.speed}%`);
    beep(740, .08); setTimeout(() => beep(990, .1), 120); this.apply();
  },
  /* manual Q / E timed turns (Drive.turn) */
  startMove(steps, r, name){
    if (!steps.length || this.seq) return;
    const s = steps[0];
    this.seq = {r:r || null, manual:!r, label:name || 'Move', acts:[], i:0, cur:{kind:'move', l:s.l, r:s.r, until:performance.now() + s.ms, name:name || 'Move'}};
    BLE.latest = null; this.apply();
  },
  turnDone(){},
  /* timers, 10x a second */
  time(){
    const now = performance.now();
    if (View.cur === 'app' && Page.cur === 'rules') renderRuleLive();
    if (!this.active()){
      const manual = this.seq?.manual && View.cur === 'app' && Page.cur === 'mission';   // Q / E work any time
      if (!manual){ if (this.zone || this.seq || this.slow || this.boost || this.pending.length){ this.pending = []; this.clear(true); } return; }
    }
    this.timeTick(now);
    let p; while (!this.seq && (p = this.pending.find(x => now >= x.at))){ this.pending = this.pending.filter(x => x !== p); this.exec(p.r); }
    this.sensorTick(now);
    const c = this.seq?.cur;
    if (c){
      if (c.w){
        const m = this.met(c.w, now);
        if (m) this.endCur(m); else if (now > c.until) this.endCur(`Safety stop after ${c.w.max} s, carrying on`);
        else if (c.kind === 'rep' && now - c.last > c.every){ c.last = now; if (c.s.k === 'honk') horn(c.s.beeps); else { try { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(c.s.text || c.label)); } catch {} } }
      }
      else if (now >= c.until) this.endCur('');
    }
    if (this.slow && (now > this.slow.until || (this.slow.w && this.met(this.slow.w, now)))){ this.slow = null; this.apply(); }
    if (this.boost && (now > this.boost.until || (this.boost.w && this.met(this.boost.w, now)))){ this.endBoost(); this.apply(); }
    if (this.zone && now > this.zone.until) this.endZone((this.zone.st.until === 'label' && this.zone.st.endLabel) || endSensor(this.zone.st) ? 'safety time reached' : 'time up');
    this.renderBar();
  },
  endCur(msg){
    const q = this.seq, c = q?.cur; if (!c) return;
    q.cur = null; if (msg) toast(msg, 'ok');
    if (c.kind === 'move' && BLE.connected){ BLE.latest = null; BLE.send('S'); }
    if (c.kind !== 'move') beep(880, .08);
    this.next();
  },
  endZone(why){
    const z = this.zone; this.zone = null;
    if (z){ this.log(z.label, `Zone ended (${why})`); toast(`Zone ended · ${why}. You drive again.`, 'ok'); beep(990, .08); setTimeout(() => beep(740, .1), 120); }
    this.apply();
  },
  /* send what the current state needs to the robot */
  sendAuto(){ const L = this.lock(), on = L?.kind === 'auto' && !L.park;   // parking: the robot's own obstacle stop stays off, your rules decide
    if (on !== !!this.autoSent){ this.autoSent = on; if (BLE.connected && BLE.canProg) BLE.send(`A,${on ? 1 : 0}`); } },
  /* drive by itself for some seconds to test the obstacle rules */
  testAuto(secs){
    if (!BLE.connected){ toast('Connect the robot first', 'warn'); return; }
    this.testing = true; this.zone = null; this.seq = null;
    const s = {...newStep('auto'), until:'time', secs};
    this.exec({id:'__test', label:'Auto drive test', min:.7, acts:[s]});
    toast(`Auto drive test for ${secs} s · obstacle rules are on. Press O or Space to stop.`, 'ok');
  },
  apply(){
    const L = this.lock(); clearInterval(this.hb); this.hb = 0; this.sendAuto(); if (!this.zone) this.testing = false;
    if (L?.kind === 'stop'){ BLE.latest = null; BLE.send('S'); }
    else if (L?.kind === 'move'){
      const c = this.seq.cur;
      if (!c.l && !c.r){ BLE.latest = null; BLE.send('S'); }
      else { const send = () => BLE.setLatest(`D,${c.l},${c.r}`); send(); this.hb = setInterval(send, 200); }
    } else if (L?.kind === 'auto'){
      const send = () => { const L2 = this.lock(); if (L2?.kind !== 'auto') return; const t = S.trim/100, v = L2.speed; if (!v){ BLE.setLatest('S'); return; } BLE.setLatest(`D,${Math.round(v*(1 + t))},${Math.round(v*(1 - t))}`); };
      send(); this.hb = setInterval(send, 200);
    }
    Drive.sentStop = false; Drive.update(); this.renderBar(); renderHud();
  },
  takeover(){
    if (!this.zone && !this.seq && !this.slow && !this.boost && !this.pending.length) return;
    if (this.seq?.r) this.armed[this.seq.r.id] = false; if (this.zone?.r) this.armed[this.zone.r.id] = false;
    this.endBoost(); this.seq = null; this.zone = null; this.slow = null; this.pending = []; BLE.latest = null; BLE.send('S');
    if (this.inRun()){ this.stats.overrides++; this.log('—', 'You took over'); toast(`You took over (${PTS.override})`, 'warn'); } else toast('You took over', 'warn');
    this.apply();
  },
  blocked(){
    const now = performance.now(); if (now - this.lastBlock < 2500) return; this.lastBlock = now;
    const L = this.lock(); if (!L) return;
    const why = L.kind === 'auto' ? `${this.zone.label}: the robot is driving` : L.kind === 'move' ? `${this.seq.cur.name}: the robot is moving` : `${this.seq.label || 'Stop'}: wait`;
    toast(`Manual is off (${why}). Press O to take over (${PTS.override}).`, 'warn');
    $('#modeBar')?.classList.remove('shake'); void $('#modeBar')?.offsetWidth; $('#modeBar')?.classList.add('shake');
  },
  clear(send){ const was = !!this.lock(); this.endBoost(); this.seq = null; this.zone = null; this.slow = null; this.pending = []; this.testing = false; clearInterval(this.hb); this.hb = 0; if (send && was && BLE.connected){ BLE.latest = null; BLE.send('S'); } this.sendAuto(); this.renderBar(); },
  handled(label){ if (this.inRun()) this.stats.handled[norm(label)] = true; },
  log(label, text){ if (this.inRun()) this.stats.log.push({t:+((performance.now() - Mission.t0)/1000).toFixed(1), label, text}); },
  note(r, text, kind){ this.log(r.label, text); toast(`${r.label} → ${text}`, kind === 'bad' ? 'bad' : kind === 'warn' ? 'warn' : 'ok'); },
  bump(){}, lift(){}, flip(){},

  /* ---------- the mode bar on the Mission page ---------- */
  renderBar(){
    const el = $('#modeBar'); if (!el || Page.cur !== 'mission') return;
    if ((typeof CodeMode !== 'undefined' && CodeMode.on())){ CodeMode.renderBar(el); return; }                 // Code mode has its own bar
    const now = performance.now(), n = this.on().length, act = this.active(), L = this.lock(), z = this.zone, q = this.seq;
    const cnt = Object.entries(this.counts).map(([k, v]) => `${esc(k)} ${v}`).join(' · ');
    const pend = this.pending.length ? `${esc(this.pending[0].r.label)}: acting in ${fmtS(Math.max(0, (this.pending[0].at - now)/1000))}` : '';
    const steps = q && q.acts.length > 1 ? ` · step ${q.i + 1}/${q.acts.length}` : '';
    const zEnd = () => endSensor(z.st) ? `Ends when the <b>${esc(SENS[z.st.endUS.s])} sensor is ${z.st.endUS.far ? 'greater' : 'less'} than ${z.st.endUS.cm} cm</b> ${isFinite(z.until) ? ` · safety stop in ${Math.ceil(Math.max(0, (z.until - now)/1000))} s` : ''}` : z.st.until === 'label' && z.st.endLabel ? `Ends at <b>${esc(z.st.endLabel)}</b> ${isFinite(z.until) ? ` · safety stop in ${Math.ceil(Math.max(0, (z.until - now)/1000))} s` : ''}` : `Ends in ${Math.ceil(Math.max(0, (z.until - now)/1000))} s`;
    const zIn = () => z.subs.length ? ` · inside: ${z.subs.map(x => esc(x.label)).join(', ')}` : '';
    const take = (dark) => `<button class="btn btn--sm ${dark ? 'btn--dark' : ''}" id="takeBtn">${icon('i-hand')}Take over <kbd>O</kbd></button>`;
    let cls = 'man', head = `${icon('i-key')}<b>MANUAL</b><span>you drive</span>`, sub = '', right = '';
    if (!act){
      cls = 'idle'; head = `${icon('i-rules')}<b>${n ? `${n} condition${n > 1 ? 's' : ''} ready` : 'No conditions'}</b><span>${!n ? 'the robot only does what you drive' : Mission.state === 'idle' ? 'they switch on when the mission starts' : Mission.state === 'reveal' ? 'memorise the mission' : 'mission finished'}</span>`;
      right = !n ? `<button class="btn btn--sm" data-rgo="1">Add conditions</button>` : Mission.state === 'idle' ? `<label class="tgl">Practise now<span class="toggle ${S.practice ? 'on' : ''}" id="practT" role="switch"></span></label>` : '';
    } else if (L?.kind === 'stop'){
      const c = q.cur;
      cls = 'stop'; head = `${icon('i-stop')}<b>STOP · ${esc(q.label)}</b><span>${c.w ? (c.w.mode === 'gone' ? 'waiting until it is gone' : `waiting for ${esc(c.w.t.label || '…')}`) : `wait ${Math.ceil(Math.max(0, (c.until - now)/1000))} s`}${steps}</span>`;
      right = take();
    } else if (L?.kind === 'move'){
      const c = q.cur;
      cls = 'turn'; head = `${icon('i-rot')}<b>MOVING · ${esc(q.label)}</b><span>${esc(c.name)} · ${c.w ? (c.w.mode === 'gone' ? 'until it is gone' : `until ${esc(c.w.t.label || '…')}`) : fmtS(Math.max(0, (c.until - now)/1000)) + ' left'}${steps}</span>`;
      right = take();
    } else if (L?.kind === 'auto'){
      cls = 'auto'; head = L.park ? `${icon('i-target')}<b>PARKING · ${esc(z.label)}</b><span>${z.dir === 's' ? 'standing still' : `creeping ${PARK_DIR[z.dir]} at ${z.speed}%`} · your sensor rules are in charge</span>` : `${icon('i-robot')}<b>AUTO · ${esc(z.label)}</b><span>robot drives at ${z.speed}% · hands off</span>`;
      sub = zEnd() + zIn(); right = take(true);
    } else {
      const caps = []; if (z?.k === 'zone') caps.push(`${esc(z.label)} · max ${z.speed}%`); if (this.boost) caps.push(`${esc(this.boost.label)} · boost ${this.boost.speed}%`); if (this.slow) caps.push(`${esc(this.slow.label)} · ${this.slow.speed}% ${this.slow.w ? (this.slow.w.mode === 'gone' ? 'until it is gone' : `until ${esc(this.slow.w.t.label || '…')}`) : `for ${Math.ceil(Math.max(0, (this.slow.until - now)/1000))} s`}`);
      if (caps.length){ cls = 'cap'; head = `${icon('i-gauge')}<b>MANUAL · ${this.boost && !this.slow && z?.k !== 'zone' ? 'BOOST' : 'LIMITED'}</b><span>${caps.join(' · ')}</span>`; if (z) sub = zEnd() + zIn(); }
      else sub = n ? `${n} condition${n > 1 ? 's' : ''} watching · <kbd>Q</kbd>/<kbd>E</kbd> timed turns` : 'No conditions · <kbd>Q</kbd>/<kbd>E</kbd> timed turns';
    }
    if (q?.cur?.kind === 'wait' || q?.cur?.kind === 'rep') sub = (sub ? sub + ' · ' : '') + `${esc(q.label)}: ${q.cur.kind === 'wait' ? (q.cur.w ? 'waiting' : `waiting ${Math.ceil(Math.max(0, (q.cur.until - now)/1000))} s`) : 'repeating'}`;
    if (pend) sub = (sub ? sub + ' · ' : '') + pend;
    if (cnt) sub = (sub ? sub + ' · ' : '') + `Counted: ${cnt}`;
    const html = `<div class="mb-l">${head}</div>${right ? `<div class="mb-r">${right}</div>` : ''}${sub ? `<div class="mb-s">${sub}</div>` : ''}`;
    if (el.dataset.k !== cls + html){ el.dataset.k = cls + html; el.className = 'panel modebar ' + cls; el.innerHTML = html;
      $('#takeBtn')?.addEventListener('click', () => this.takeover());
      el.querySelector('[data-rgo]')?.addEventListener('click', () => Page.set('rules'));
      $('#practT')?.addEventListener('click', () => { S.practice = !S.practice; saveS(); toast(S.practice ? 'Practice: conditions are on while you drive' : 'Practice off', 'ok'); if (!S.practice) this.clear(true); this.renderBar(); }); }
  }
};
setInterval(() => Rules.time(), 100);

/* =====================================================================
   STEP 3 PAGE · list of conditions + an editor that starts empty
   Paths like "acts.1.subs.0.acts.2" point into Rules.form, so one click
   handler serves every level of the editor.
   ===================================================================== */
const getPath = p => p === '' ? Rules.form : p.split('.').reduce((o, k) => o?.[k], Rules.form);
const parentOf = p => { const i = p.lastIndexOf('.'); return [getPath(p.slice(0, i)), +p.slice(i + 1)]; };
/* safety stop: a tick box (on unless unticked) + the seconds */
const safeOn = v => v !== false;
function safeBox(path, onF, secF, on, secs, lim){ return `<label class="csafe ${on ? 'on' : ''}"><input type="checkbox" data-path="${path}" data-f="${onF}" ${on ? 'checked' : ''}><span>safety stop</span></label>${on ? `after${numIn(path, secF, secs, lim, 's')}` : '<small class="hint">off: no time limit</small>'}`; }
const LIMITS = {cm:[3, 200, 1], speed:[15, 100, 5], beeps:[1, 5, 1], maxSecs:[5, 120, 5], zsecs:[2, 60, 1], wmax:[3, 120, 1], by:[5, 50, 5], times:[1, 10, 1], at:[1, 600, 1]};

function renderRules(){
  const n = Rules.list.length;
  $('#rTag').textContent = `${n} condition${n === 1 ? '' : 's'}`;
  renderRuleEdit(); renderRuleList(); renderRuleLive(); renderObs();
  if (typeof CodeMode !== 'undefined') CodeMode.renderAll();
}

/* one number box with its unit */
function numIn(path, f, val, [min, max, step], unit){ return `<label class="cnum"><input class="inp" type="number" inputmode="decimal" data-path="${path}" data-f="${f}" min="${min}" max="${max}" step="${step}" value="${val}"><span>${unit}</span></label>`; }
function objSel(path, f, val, ph, skip){
  const names = Data.real().map(c => c.name).filter(x => !skip || norm(x) !== norm(skip));
  const has = val && names.some(x => norm(x) === norm(val));
  return `<select class="inp cobj" data-path="${path}" data-f="${f}"><option value="">${ph}</option>${names.map(x => `<option ${norm(x) === norm(val) ? 'selected' : ''}>${esc(x)}</option>`).join('')}${val && !has ? `<option selected>${esc(val)}</option>` : ''}</select>`;
}
function stepRow(s, path, i, len, inZone, trig){
  const A = ACT[s.k], trigger = trig && !isUS(trig) ? trig.label : '', W = canWait(s) && s.w; let f = '';
  if (A.secs && !W && !A.combo) f += `${A.move ? 'for' : ''}${numIn(path, 'secs', s.secs, A.secs, 's')}`;
  if (A.speed && !A.zone) f += `${A.secs ? 'at' : 'to'}${numIn(path, 'speed', s.speed, LIMITS.speed, '%')}`;
  if (A.combo && A.secs) f += `forward part${numIn(path, 'secs', s.secs, A.secs, 's')}`;
  if (s.k === 'honk') f += numIn(path, 'beeps', s.beeps, LIMITS.beeps, '×');
  if (A.side) f += `<div class="seg3"><button data-side="${path}" data-v="l" class="${s.side === 'l' ? 'on' : ''}">left</button><button data-side="${path}" data-v="r" class="${s.side === 'r' ? 'on' : ''}">right</button></div>${s.k === 'lane' ? 'drive' : 'side'}`;
  if (A.by) f += numIn(path, 'by', s.by, LIMITS.by, '%');
  if (A.times) f += numIn(path, 'times', s.times, LIMITS.times, 'more times');
  if (s.k === 'sound') f += `<select class="inp cobj" data-path="${path}" data-f="snd">${Object.entries(SOUNDS).map(([k, v]) => `<option value="${k}" ${k === s.snd ? 'selected' : ''}>${v}</option>`).join('')}</select><button class="ibtn" data-hear="${s.snd}" title="Listen" aria-label="Listen">${icon('i-play')}</button>`;
  if (s.k === 'show') f += `<input class="inp csay" data-path="${path}" data-f="text" maxlength="40" placeholder="e.g. ${esc(trigger || 'School zone')}!" value="${esc(s.text)}">`;
  if (s.k === 'say') f += `<input class="inp csay" data-path="${path}" data-f="text" maxlength="80" placeholder="What to say, e.g. ${esc(trigger || 'School')} ahead" value="${esc(s.text)}">`;
  if (s.k === 'speed' && !inZone) f += `<small class="hint">your driving speed</small>`;
  if (s.k === 'park') f += `<div class="seg3">${Object.entries({b:'creep back', f:'creep forward', s:'stay still'}).map(([k, v]) => `<button data-dir="${path}" data-v="${k}" class="${(s.dir || 'b') === k ? 'on' : ''}">${v}</button>`).join('')}</div>`;
  if (A.zone && !(s.k === 'park' && s.dir === 's')) f += `at${numIn(path, 'speed', s.speed, LIMITS.speed, '%')}`;
  let zone = '';
  if (A.zone){
    const subs = s.subs || [];
    zone = `<div class="czone">
      <div class="czrow"><span class="czl">${s.k === 'park' ? 'Parking ends at “Parked!”, or' : 'Zone ends'}</span>
        <div class="seg3"><button data-until="${path}" data-u="label" class="${s.until === 'label' ? 'on' : ''}">when it sees…</button><button data-until="${path}" data-u="sensor" class="${s.until === 'sensor' ? 'on' : ''}">${icon('i-sonar')}when a sensor…</button><button data-until="${path}" data-u="time" class="${s.until === 'time' ? 'on' : ''}">after a time</button></div>
        ${s.until === 'label' ? `${objSel(path, 'endLabel', s.endLabel, 'Pick the end board', trigger)}${safeBox(path, 'safe', 'maxSecs', safeOn(s.safe), s.maxSecs, LIMITS.maxSecs)}`
          : s.until === 'sensor' ? endSensorPick(s, path)
          : numIn(path, 'secs', s.secs, LIMITS.zsecs, 's')}
      </div>
      <div class="czin"><div class="czh">${icon('i-rules')}<b>${s.k === 'park' ? 'Parking rules' : 'Inside this zone'}</b><small>${s.k === 'park' ? (subs.length ? 'these only work while parking. Finish with the <b>Parked!</b> action.' : 'e.g. <b>Back sensor less than 12 cm</b> → <b>Parked!</b> · <b>Right sensor greater than 30 cm</b> → turn right 0.4 s') : subs.length ? 'these only work while the zone is on' : 'e.g. when it sees a turn sign, turn. When it sees a speed sign, change speed.'}</small></div>
        ${subs.map((x, j) => subRow(x, `${path}.subs.${j}`)).join('')}
        ${subs.length < MAX_SUBS ? `<button class="cadd sm" data-addsub="${path}">${icon('i-plus')}${s.k === 'park' ? 'Add a parking rule' : 'Add a rule inside this zone'}</button>` : ''}
      </div>
    </div>`;
  }
  const wait = canWait(s) ? `<div class="cwait"><span class="czl">${A.secs ? 'How long' : 'How often'}</span>
      <div class="seg3"><button data-wmode="${path}" data-w="" class="${W ? '' : 'on'}">${A.secs ? 'for a time' : 'just once'}</button>${trig && isTime(trig) ? '' : `<button data-wmode="${path}" data-w="gone" class="${s.w === 'gone' ? 'on' : ''}">${esc(goneText(trig, x => x))}</button>`}<button data-wmode="${path}" data-w="see" class="${s.w === 'see' ? 'on' : ''}">until it sees…</button></div>
      ${s.w === 'see' ? subSel(s.wt || newTarget(), `${path}.wt`, 'Pick what it waits for') : ''}
      ${W ? safeBox(path, 'wsafe', 'wmax', safeOn(s.wsafe), s.wmax || 30, LIMITS.wmax) : ''}</div>` : '';
  return `<li class="cstep" style="--c:${A.c}">
    <div class="csh"><span class="csn">${i + 1}</span><span class="csi">${icon(s.k === 'stop' && W ? 'i-stop' : A.ic)}</span><b>${s.k === 'stop' && W ? 'Stop' : A.t}</b><span class="csf">${f}</span>
      <span class="cst"><button class="ibtn" data-mv="${path}" data-d="-1" title="Move up" aria-label="Move up" ${i ? '' : 'disabled'}>${icon('i-arrowup')}</button><button class="ibtn" data-mv="${path}" data-d="1" title="Move down" aria-label="Move down" ${i < len - 1 ? '' : 'disabled'}>${icon('i-arrowdown')}</button><button class="ibtn danger" data-sdel="${path}" title="Remove" aria-label="Remove">${icon('i-x')}</button></span></div>
    ${wait}${zone}</li>`;
}
/* only the sensors added in Step 2 · Code (plus the one already picked, if it was removed from Code since) */
const sensIds = cur => { const ids = Prog.d.sensors.map(x => x.id); if (cur && SENS[cur] && !ids.includes(cur)) ids.push(cur); return ids; };
const sensLbl = id => `${SENS[id]} sensor${Prog.sensor(id) ? '' : ' (not in Code)'}`;
const noSens = () => `<div class="gempty">No ultrasonic sensors yet. Add an <b>Ultrasonic sensor</b> block in <b>Step 2 · Code</b> and upload it to the robot.<div style="margin-top:.6rem"><button class="btn btn--sm" data-gocode="1">${icon('i-code')}Go to Code</button></div></div>`;
/* zone end: which sensor, less / greater, how many cm */
function endSensorPick(s, path){
  if (!Prog.d.sensors.length && !s.endUS) return `<small class="hint">Add an <b>Ultrasonic sensor</b> block in <b>Step 2 · Code</b> first. <a href="#" class="lnk" data-gocode="1">Go to Code</a></small>`;
  const e = s.endUS || (s.endUS = {src:'us', s:Prog.d.sensors[0].id, cm:10, far:false}), p = `${path}.endUS`;
  return `<select class="inp cobj" data-path="${p}" data-f="s">${sensIds(e.s).map(id => `<option value="${id}" ${id === e.s ? 'selected' : ''}>${sensLbl(id)}</option>`).join('')}</select>
    <div class="seg3"><button data-far="0" data-path="${p}" class="${e.far ? '' : 'on'}">less than</button><button data-far="1" data-path="${p}" class="${e.far ? 'on' : ''}">greater than</button></div>${numIn(p, 'cm', e.cm, LIMITS.cm, 'cm')}
    ${safeBox(path, 'safe', 'maxSecs', safeOn(s.safe), s.maxSecs, LIMITS.maxSecs)}`;
}
/* pick a sensor (top-level WHEN) */
function usPick(o, path){
  if (!Prog.d.sensors.length) return noSens();
  if (!SENS[o.s]) o.s = Prog.d.sensors[0].id;
  if (!Prog.sensor(o.s) && !o.id) o.s = Prog.d.sensors[0].id;          // a new condition starts on a coded sensor
  const d = Prog.dist[o.s], live = BLE.connected && performance.now() - Prog.distAt < 1500;
  const miss = !Prog.sensor(o.s);
  return `<div class="lchips">${sensIds(o.s).map(id => `<button class="lchip ${id === o.s ? 'on' : ''} ${Prog.sensor(id) ? '' : 'dim'}" data-us="${id}" data-path="${path}" style="--c:#0EA5B7"><i></i>${sensLbl(id)}</button>`).join('')}</div>
    ${miss ? `<p class="hint cwarn">${icon('i-warn')}The ${SENS[o.s]} sensor was removed from your program. Add it back in <b>Step 2 · Code</b>, or pick another sensor. <button class="btn btn--sm" data-gocode="1">${icon('i-code')}Go to Code</button></p>` : ''}
    <div class="cusrow">is<div class="seg3"><button data-far="0" data-path="${path}" class="${o.far ? '' : 'on'}">less than</button><button data-far="1" data-path="${path}" class="${o.far ? 'on' : ''}">greater than</button></div>${numIn(path, 'cm', o.cm, LIMITS.cm, 'cm')}<small class="hint">${live ? `now: <b>${d ? d + ' cm' : 'nothing near'}</b>` : 'connect the robot to see live distances'}</small></div>`;
}
/* WHEN picker inside a zone: objects and sensors in one list */
function subSel(x, path, ph = 'Pick an object or sensor'){
  const names = Data.real().map(c => c.name), sens = Prog.d.sensors, val = isUS(x) ? '__us:' + x.s : x.label;
  const extra = !isUS(x) && x.label && !names.some(n => norm(n) === norm(x.label)) ? `<option selected>${esc(x.label)}</option>` : '';
  return `<select class="inp cobj" data-path="${path}" data-f="trig"><option value="">${ph}</option>
    ${names.length ? `<optgroup label="The AI sees">${names.map(n => `<option ${!isUS(x) && norm(n) === norm(val) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>` : ''}
    ${sensIds(isUS(x) ? x.s : null).length ? `<optgroup label="Ultrasonic sensor">${sensIds(isUS(x) ? x.s : null).map(id => `<option value="__us:${id}" ${val === '__us:' + id ? 'selected' : ''}>${sensLbl(id)}</option>`).join('')}</optgroup>` : ''}${extra}</select>`
    + (isUS(x) ? `<div class="seg3"><button data-far="0" data-path="${path}" class="${x.far ? '' : 'on'}">less than</button><button data-far="1" data-path="${path}" class="${x.far ? 'on' : ''}">greater than</button></div>${numIn(path, 'cm', x.cm || 20, LIMITS.cm, 'cm')}` : '');
}
function subRow(x, path){
  return `<div class="csub">
    <div class="csubh"><span class="kw when">WHEN</span>${subSel(x, path)}<span class="kw do">DO</span><button class="ibtn danger" data-subdel="${path}" title="Remove this rule" aria-label="Remove this rule">${icon('i-trash')}</button></div>
    ${actsBlock(x.acts, `${path}.acts`, true, x)}
  </div>`;
}
function actsBlock(acts, path, inZone, trigger){
  const open = Rules.pick === path;
  return `<ol class="csteps">${acts.map((s, i) => stepRow(s, `${path}.${i}`, i, acts.length, inZone, trigger)).join('')}</ol>
    ${acts.length < MAX_ACTS ? `<button class="cadd ${open ? 'on' : ''} ${inZone ? 'sm' : ''}" data-add="${path}">${icon(open ? 'i-x' : 'i-plus')}${open ? 'Close' : acts.length ? 'Add another action' : 'Add an action'}</button>` : ''}
    ${open ? picker(path, inZone) : ''}`;
}
function picker(path, inZone){
  return `<div class="cpick">${ACT_GROUPS.map(([g, name]) => {
    const ks = Object.keys(ACT).filter(k => ACT[k].g === g && !(inZone && ACT[k].zone));
    return ks.length ? `<div class="cpg"><small>${name}</small><div class="cpgrid">${ks.map(k => `<button class="cpt" data-pick="${k}" data-list="${path}" style="--c:${ACT[k].c}" title="${esc(ACT[k].d)}">${icon(ACT[k].ic)}<span>${ACT[k].t}</span></button>`).join('')}</div></div>` : '';
  }).join('')}</div>`;
}
function renderRuleEdit(){
  const el = $('#rEdit'), F = Rules.form;
  el.hidden = !F; $('#pRules').classList.toggle('editing', !!F); if (F) openObs(false); $('#rNew').classList.toggle('on', !!F && !F.id); if (!F){ el.innerHTML = ''; return; }
  const labels = Data.real();
  el.innerHTML = `
    <div class="ph"><h2>${icon(F.id ? 'i-edit' : 'i-plus')}${F.id ? 'Edit condition' : 'New condition'}</h2><div class="r"><button class="ibtn" id="rfClose" title="Close" aria-label="Close">${icon('i-x')}</button></div></div>
    <div class="pb">
      <div class="cblk"><div class="clab"><span class="kw when">WHEN</span>
          <div class="seg3 csrc"><button data-src="ai" class="${isAI(F) ? 'on' : ''}">${icon('i-eye')}the AI sees…</button><button data-src="us" class="${isUS(F) ? 'on' : ''}">${icon('i-sonar')}ultrasonic sensor</button><button data-src="start" class="${F.src === 'start' ? 'on' : ''}">${icon('i-flag')}mission starts</button><button data-src="timer" class="${F.src === 'timer' ? 'on' : ''}">${icon('i-clock')}time passes</button></div></div>
        ${isUS(F) ? usPick(F, '') : F.src === 'start' ? `<p class="hint">Runs once, the moment the mission clock starts. E.g. say “Go team!”, then boost for 3 s.</p>`
          : F.src === 'timer' ? `<div class="cusrow"><div class="seg3"><button data-every="0" class="${F.every ? '' : 'on'}">once, after</button><button data-every="1" class="${F.every ? 'on' : ''}">every</button></div>${numIn('', 'at', F.at, LIMITS.at, 's')}<small class="hint">of the mission clock. E.g. every 30 s, honk. After 90 s, speed up.</small></div>`
          : labels.length ? `<div class="lchips">${labels.map(c => `<button class="lchip ${norm(c.name) === norm(F.label) ? 'on' : ''}" data-lab="${esc(c.name)}" style="--c:${c.color}"><i></i>${esc(c.name)}</button>`).join('')}</div>`
          : `<div class="gempty">No objects yet. Add some in <b>Step 1 · Collect</b> first, e.g. <b>Red signal</b>, <b>School zone</b>, <b>School zone end</b>.</div>`}
      </div>
      <div class="cblk"><div class="clab"><span class="kw do">DO</span>these actions, in order</div>
        ${F.acts.length ? '' : '<p class="hint cempty">Nothing yet. Tap <b>Add an action</b> to choose what the robot does.</p>'}
        ${actsBlock(F.acts, 'acts', false, F)}
      </div>
      <details class="more cmore"><summary>${icon('i-chev')}More options</summary>
        <div class="fgrid" style="margin-top:.6rem">
          <label class="field" ${isAI(F) ? '' : 'hidden'}>How sure the AI must be <output class="mono">${Math.round(F.min*100)}%</output><input type="range" data-path="" data-f="min" min="50" max="95" step="5" value="${Math.round(F.min*100)}"></label>
          <label class="field">Wait before acting <output class="mono">${F.delay ? fmtS(F.delay) : 'no wait'}</output><input type="range" data-path="" data-f="delay" min="0" max="3" step=".1" value="${F.delay}"></label>
          <div class="field" ${isTime(F) ? 'hidden' : ''}>Repeat<div class="seg3" style="margin-top:.3rem"><button data-once="0" class="${F.once ? '' : 'on'}">every time</button><button data-once="1" class="${F.once ? 'on' : ''}">only once</button></div></div>
        </div>
      </details>
      <div class="rfsum" style="--c:${F.acts[0] ? ACT[F.acts[0].k].c : 'var(--violet)'}">${icon(isUS(F) ? 'i-sonar' : F.src === 'start' ? 'i-flag' : F.src === 'timer' ? 'i-clock' : 'i-eye')}<p>${ruleText(F)}</p></div>
      <div class="row wrap" style="margin-top:.8rem"><button class="btn btn--grad" id="rfSave">${icon('i-check')}${F.id ? 'Save changes' : 'Save condition'}</button><button class="btn btn--ghost" id="rfCancel">Cancel</button></div>
    </div>`;
  $$('#rEdit input[type=range]').forEach(setRange);
}
function pwhen(o){ return isUS(o) ? `<span class="pwhen us">${icon('i-sonar')}${esc(usName(o))}</span>` : isTime(o) ? `<span class="pwhen tm">${icon(o.src === 'start' ? 'i-flag' : 'i-clock')}${esc(timeName(o))}</span>` : `<span class="pwhen">${esc(o.label || '…')}</span>`; }
const stepIc = s => s.k === 'stop' && s.w ? 'i-stop' : ACT[s.k].ic;
function chips(acts){ return acts.map(s => `<span class="pchip" style="--c:${ACT[s.k].c}">${icon(stepIc(s))}${esc(stepShort(s))}</span>`).join('<span class="parr">→</span>'); }
function renderRuleList(){
  const M = Brain.model, names = Data.real().map(c => norm(c.name)), editing = Rules.form?.id;
  $('#rCount').textContent = Rules.on().length + ' on';
  $('#rList').innerHTML = Rules.list.length ? Rules.list.map(r => {
    const a = r.acts[0] ? {c:ACT[r.acts[0].k].c, ic:stepIc(r.acts[0])} : {c:'#9AA3BF', ic:'i-rules'}, miss = ruleLabels(r).filter(l => !names.includes(l));
    const untrained = !miss.length && M && ruleLabels(r).some(l => !M.cls.some(c => norm(c.name) === l));
    const warn = !r.acts.length ? `<span style="color:var(--red)">no actions yet</span>` : miss.length ? `<span style="color:var(--red)">no photos for ${miss.length > 1 ? 'some labels' : 'a label'}</span>` : untrained ? `<span style="color:var(--sun-d)">retrain the AI to use it</span>` : '';
    const zones = r.acts.filter(s => s.subs?.length).map(s => `<div class="pin">${icon('i-rules')}<span>Inside ${esc(ACT[s.k].sh.toLowerCase())}:</span>${s.subs.map(x => `${pwhen(x)}${chips(x.acts)}`).join('<span class="psep">·</span>')}</div>`).join('');
    const lost = ruleSensors(r).filter(x => !Prog.sensor(x));
    const warn2 = lost.length ? `<span style="color:var(--red)">add the ${lost.map(x => SENS[x]).join(' + ')} sensor in Code</span>` : '';
    const endB = r.acts.find(s => ACT[s.k].zone && s.until === 'label' && s.endLabel), endS = r.acts.map(endSensor).find(Boolean);
    return `<div class="ritem citem ${r.on ? '' : 'off'} ${editing === r.id ? 'editing' : ''}" style="--c:${a.c}"><span class="ri">${icon(a.ic)}</span>
      <div class="grow"><p>${pwhen(r)}${r.acts.length ? chips(r.acts) : ''}${endB ? `<span class="pend">until ${esc(endB.endLabel)}</span>` : ''}${endS ? `<span class="pend">until ${esc(SENS[endS.s])} ${endS.far ? '>' : '<'} ${endS.cm} cm</span>` : ''}</p>${zones}<small>${isUS(r) ? 'Ultrasonic' : isTime(r) ? 'Mission clock' : `AI ${Math.round(r.min*100)}% sure`}${r.delay ? ` · waits ${fmtS(r.delay)}` : ''}${r.once ? ' · only once' : ''}${warn || warn2 ? ' · ' + (warn || warn2) : ''}</small></div>
      <span class="toggle ${r.on ? 'on' : ''}" data-tog="${r.id}" role="switch" title="On / off"></span><button class="ibtn" data-ed="${r.id}" title="Edit" aria-label="Edit">${icon('i-edit')}</button><button class="ibtn danger" data-del="${r.id}" title="Delete" aria-label="Delete">${icon('i-trash')}</button></div>`;
  }).join('') : `<div class="gempty">No conditions yet.<br>Tap <b>New condition</b> to make your first one.</div>`;
}
function renderRuleLive(){
  const el = $('#rLive'); if (!el || Page.cur !== 'rules') return;
  const usH = usLive(), set = h => { if (el.dataset.h !== h){ el.dataset.h = h; el.innerHTML = h; } };
  if (!Brain.model) return set(`<p class="hint">Train the AI in <b>Step 5</b>, then come back: point the camera at a sign and see which condition fires.</p>` + usH);
  if (Source.kind === 'none') return set(`<p class="hint">Turn on a camera to test your conditions live.</p>` + usH);
  const c = Engine.cur, conf = Engine.res?.conf || 0, n = c ? norm(c.name) : '', on = Rules.on();
  const row = (ok, col, ic, txt) => `<div class="rlh ${ok ? 'go' : ''}" style="--c:${col}">${icon(ic)}<span>${txt}</span></div>`;
  const out = [];
  if (c){
    for (const r of on.filter(r => isAI(r) && norm(r.label) === n)) out.push(row(conf >= r.min, ACT[r.acts[0]?.k]?.c || '#999', ACT[r.acts[0]?.k]?.ic || 'i-rules', `${conf >= r.min ? 'Would' : `Needs ${Math.round(r.min*100)}% to`}: ${actsText(r.acts, s => s, r)}`));
    for (const r of on) for (const s of r.acts){
      if (ACT[s.k].zone && s.until === 'label' && norm(s.endLabel) === n) out.push(row(true, '#08946A', 'i-flag', `Would end the ${esc(r.label)} zone`));
      for (const x of s.subs || []) if (!isUS(x) && norm(x.label) === n) out.push(row(conf >= r.min, '#7C5CFF', 'i-rules', `Inside “${esc(r.label)}”: ${actsText(x.acts, t => t, x)}`));
    }
  }
  const html = !c ? `<div class="rlv"><span class="sw"></span><div><b>Nothing steady</b><small>Point the camera at a sign</small></div></div>`
    : `<div class="rlv"><span class="sw" style="background:${c.color}"></span><div><b>${esc(c.name)}</b><small>AI ${Math.round(conf*100)}% sure</small></div></div>` +
      (out.length ? out.join('') : `<p class="hint" style="margin-top:.4rem">No condition for this label. The robot keeps going.</p>`);
  set(html + usH);
}
/* live distances and which sensor conditions would fire */
function usLive(){
  const on = Rules.on(), used = on.some(r => ruleSensors(r).length); if (!used) return '';
  const live = BLE.connected && performance.now() - Prog.distAt < 1500;
  if (!live) return `<div class="uslive"><p class="hint">${icon('i-sonar')}Connect the robot to test your ultrasonic conditions.</p></div>`;
  const rows = [];
  for (const r of on){
    if (isUS(r)){ const ok = Rules.near(r); rows.push(`<div class="rlh ${ok ? 'go' : ''}" style="--c:#0EA5B7">${icon('i-sonar')}<span>${esc(SENS[r.s])} ${Prog.dist[r.s] ? Prog.dist[r.s] + ' cm' : '—'} · ${ok ? 'Would' : `under ${r.cm} cm it would`}: ${actsText(r.acts, t => t, r)}</span></div>`); }
    for (const s of r.acts) for (const x of s.subs || []) if (isUS(x)){ const ok = Rules.near(x); rows.push(`<div class="rlh ${ok ? 'go' : ''}" style="--c:#7C5CFF">${icon('i-sonar')}<span>Inside “${esc(r.label)}” · ${esc(SENS[x.s])} ${Prog.dist[x.s] ? Prog.dist[x.s] + ' cm' : '—'}: ${actsText(x.acts, t => t, x)}</span></div>`); }
  }
  return `<div class="uslive">${rows.join('')}</div>`;
}

/* check a condition before saving; returns a message or '' */
function ruleProblem(F){
  if (isUS(F)){ if (!Prog.d.sensors.length) return 'Add an Ultrasonic sensor block in Step 2 · Code first'; if (!F.s) return 'Pick a sensor'; }
  else if (isAI(F) && !F.label) return 'Pick what the AI sees first';
  if (!F.acts.length) return 'Add at least one action with the + button';
  for (const s of allSteps(F)) if (canWait(s) && s.w === 'see' && !(s.wt && (isUS(s.wt) ? s.wt.s : s.wt.label))) return `${ACT[s.k].t}: pick what it waits for (until it sees…)`;
  for (const s of F.acts){
    if (!ACT[s.k].zone) continue;
    if (s.until === 'label' && !s.endLabel) return `${ACT[s.k].t}: pick the board that ends the zone, or choose "after a time"`;
    for (const x of s.subs || []){
      if (isUS(x) ? !x.s : !x.label) return `${ACT[s.k].t}: pick an object or sensor for each rule inside the zone`;
      if (!x.acts.length) return `${ACT[s.k].t}: the rule for ${trigShort(x)} has no actions yet`;
    }
  }
  return '';
}
function fixNum(f, s, v){
  if (f === 'cm') return isFinite(v) ? Math.round(clamp(v, LIMITS.cm[0], LIMITS.cm[1])) : s.cm;
  const A = ACT[s.k];
  const lim = LIMITS[f] && !['secs', 'speed', 'cm'].includes(f) ? LIMITS[f] : f === 'wmax' ? LIMITS.wmax : f === 'speed' ? LIMITS.speed : f === 'beeps' ? LIMITS.beeps : f === 'maxSecs' ? LIMITS.maxSecs : f === 'secs' ? (A.zone ? LIMITS.zsecs : A.secs) : null;
  if (!lim || !isFinite(v)) return s[f];
  return +(Math.round(clamp(v, lim[0], lim[1])/lim[2])*lim[2]).toFixed(2);
}
function rulesEvents(){
  const sum = () => { const p = $('#rEdit .rfsum p'); if (p) p.innerHTML = ruleText(Rules.form); };
  const ed = $('#rEdit');
  ed.addEventListener('click', e => {
    const F = Rules.form, t = e.target, g = s => t.closest(s);
    if (!F) return;
    if (g('[data-lab]')){ F.label = g('[data-lab]').dataset.lab; renderRuleEdit(); }
    else if (g('[data-src]')){ F.src = g('[data-src]').dataset.src; if (!isAI(F)) F.label = ''; renderRuleEdit(); }
    else if (g('[data-far]')){ const b = g('[data-far]'); getPath(b.dataset.path).far = b.dataset.far === '1'; renderRuleEdit(); }
    else if (g('[data-every]')){ F.every = g('[data-every]').dataset.every === '1'; renderRuleEdit(); }
    else if (g('[data-dir]')){ const b = g('[data-dir]'); getPath(b.dataset.dir).dir = b.dataset.v; renderRuleEdit(); }
    else if (g('[data-side]')){ const b = g('[data-side]'); getPath(b.dataset.side).side = b.dataset.v; renderRuleEdit(); }
    else if (g('[data-hear]')){ playSound(g('[data-hear]').dataset.hear); }
    else if (g('[data-us]')){ const b = g('[data-us]'); getPath(b.dataset.path).s = b.dataset.us; renderRuleEdit(); }
    else if (g('[data-gocode]')){ Page.set('code'); }
    else if (g('[data-add]')){ const p = g('[data-add]').dataset.add; Rules.pick = Rules.pick === p ? null : p; renderRuleEdit(); }
    else if (g('[data-pick]')){
      const b = g('[data-pick]'), list = getPath(b.dataset.list), k = b.dataset.pick, s = newStep(k);
      if (ACT[k].zone){ const end = Data.real().map(c => c.name).find(o => norm(o) !== norm(F.label) && norm(o).startsWith(norm(F.label)) && /end|over|exit/i.test(o)); if (end) Object.assign(s, {until:'label', endLabel:end}); }
      list.push(s); Rules.pick = null; renderRuleEdit();
    }
    else if (g('[data-sdel]')){ const [list, i] = parentOf(g('[data-sdel]').dataset.sdel); list.splice(i, 1); Rules.pick = null; renderRuleEdit(); }
    else if (g('[data-mv]')){ const b = g('[data-mv]'), [list, i] = parentOf(b.dataset.mv), j = i + +b.dataset.d; if (j >= 0 && j < list.length){ [list[i], list[j]] = [list[j], list[i]]; Rules.pick = null; renderRuleEdit(); } }
    else if (g('[data-wmode]')){ const b = g('[data-wmode]'), st = getPath(b.dataset.wmode); st.w = b.dataset.w; if (st.w === 'see' && !st.wt) st.wt = newTarget(); if (st.w && !st.wmax) st.wmax = 30; renderRuleEdit(); }
    else if (g('[data-until]')){ const b = g('[data-until]'); getPath(b.dataset.until).until = b.dataset.u; renderRuleEdit(); }
    else if (g('[data-addsub]')){ const p = g('[data-addsub]').dataset.addsub, s = getPath(p); const sens = Prog.d.sensors; (s.subs = s.subs || []).push({id:newId('z'), src:s.k === 'park' && sens.length ? 'us' : 'ai', label:'', s:sens[0]?.id || 'B', cm:s.k === 'park' ? 12 : 20, far:false, acts:[]}); Rules.pick = null; renderRuleEdit(); }
    else if (g('[data-subdel]')){ const [list, i] = parentOf(g('[data-subdel]').dataset.subdel); list.splice(i, 1); Rules.pick = null; renderRuleEdit(); }
    else if (g('[data-once]')){ F.once = g('[data-once]').dataset.once === '1'; renderRuleEdit(); }
    else if (g('#rfClose') || g('#rfCancel')){ Rules.form = null; Rules.pick = null; renderRules(); }
    else if (g('#rfSave')){
      const bad = ruleProblem(F); if (bad){ toast(bad, 'warn'); return; }
      const r = syncLabel(clone({...RULE_DEF, ...F, id:F.id || newId('r')})); delete r.touched;
      for (const st of r.acts) for (const x of st.subs || []) syncLabel(x);
      for (const st of allSteps(r)){ if (st.wt) syncLabel(st.wt); if (!canWait(st) || !st.w) delete st.wt; }
      const i = Rules.list.findIndex(x => x.id === F.id);
      if (i >= 0){ r.on = Rules.list[i].on; Rules.list[i] = r; } else Rules.list.push(r);
      Rules.save(); toast(F.id ? 'Condition updated' : 'Condition saved', 'ok'); Rules.form = null; Rules.pick = null; renderRules(); renderStepper();
    }
  });
  /* typing: update the data and the sentence without re-drawing (keeps the cursor) */
  ed.addEventListener('input', e => {
    const el = e.target, f = el.dataset.f; if (!Rules.form || !f || el.tagName === 'SELECT' || el.type === 'checkbox') return;
    const o = getPath(el.dataset.path);
    if (f === 'min'){ Rules.form.min = +el.value/100; el.previousElementSibling.textContent = el.value + '%'; setRange(el); }
    else if (f === 'delay'){ Rules.form.delay = +el.value; el.previousElementSibling.textContent = +el.value ? fmtS(+el.value) : 'no wait'; setRange(el); }
    else if (f === 'text') o.text = el.value;
    else if (el.value !== '') o[f] = fixNum(f, o, +el.value);
    sum();
  });
  ed.addEventListener('change', e => {
    const el = e.target, f = el.dataset.f; if (!Rules.form || !f) return;
    const o = getPath(el.dataset.path);
    if (el.type === 'checkbox'){ o[f] = el.checked; renderRuleEdit(); return; }
    if (el.tagName === 'SELECT' && f === 'trig'){ const v = el.value; if (v.startsWith('__us:')) Object.assign(o, {src:'us', s:v.slice(5), cm:o.cm || 20}); else Object.assign(o, {src:'ai', label:v}); renderRuleEdit(); return; }
    if (el.tagName === 'SELECT'){ o[f] = el.value; renderRuleEdit(); return; }
    if (el.type === 'number'){ o[f] = fixNum(f, o, +el.value); el.value = o[f]; sum(); }
  });
  $('#oOpen').addEventListener('click', () => { const on = !$('#pRules').classList.contains('obs'); if (on && Rules.form){ Rules.form = null; Rules.pick = null; renderRules(); } openObs(on); });
  $('#oClose').addEventListener('click', () => openObs(false));
  $('#rNew').addEventListener('click', () => { Rules.form = {...clone(RULE_DEF), id:null}; Rules.pick = null; renderRules(); $('#pRules .rmain').scrollTop = 0; });
  $('#rList').addEventListener('click', async e => {
    const g = s => e.target.closest(s), tg = g('[data-tog]'), edb = g('[data-ed]'), del = g('[data-del]');
    if (tg){ const r = Rules.list.find(x => x.id === tg.dataset.tog); r.on = !r.on; Rules.save(); renderRuleList(); renderStepper(); }
    else if (edb){ const r = Rules.list.find(x => x.id === edb.dataset.ed); Rules.form = clone(r); Rules.pick = null; renderRules(); }
    else if (del){ const r = Rules.list.find(x => x.id === del.dataset.del); if (await modal({title:'Delete this condition?', text:ruleText(r), ok:'Delete', danger:true})){ Rules.list = Rules.list.filter(x => x !== r); if (Rules.form?.id === r.id) Rules.form = null; Rules.save(); renderRules(); renderStepper(); } }
  });
}
function renderGyro(){}
/* the obstacle rules (they run on the robot) open from their own button, above "New condition" */
function openObs(on){
  const P = $('#pRules'); if (!P) return;
  P.classList.toggle('obs', on); $('#oOpen')?.classList.toggle('on', on);
  if (on){ renderObs(); const m = $('#pRules .rmain'); if (m) m.scrollTop = 0; }
}

/* ---------- laptop sounds and big words on the camera picture ---------- */
function playSound(k){
  const seq = {chime:[[784, .12], [988, .12], [1175, .22]], siren:[[700, .25], [950, .25], [700, .25], [950, .25]], alarm:[[880, .09], [0, .06], [880, .09], [0, .06], [880, .09], [0, .06], [880, .09]], win:[[523, .12], [659, .12], [784, .12], [1047, .32]]}[k] || [[880, .15]];
  let t = 0; for (const [f, d] of seq){ if (f) setTimeout(() => beep(f, d), t*1000); t += d; }
}
function stageBanner(text, color){
  const st = $('#stage'); if (!st || !text) return;
  st.querySelector('.stbanner')?.remove();
  const b = document.createElement('div'); b.className = 'stbanner'; b.style.setProperty('--c', color || 'var(--violet)'); b.textContent = text;
  st.appendChild(b); setTimeout(() => b.remove(), 3000);
}
