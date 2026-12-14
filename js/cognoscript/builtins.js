/* CognoScript · built-in functions.
   Each entry: min/max args, group, sig + doc (for the editor's reference and
   autocomplete), label (1st arg is an object name), motor (it drives the
   robot: "top rule wins"), setupOk (allowed in Variables & setup), fn. */
(function (root) {
  const CS = root.CognoScript = root.CognoScript || {};
  const { CSRuntimeError, normLabel } = CS;

  const num = (v, name, line) => {
    if (typeof v !== 'number' || !isFinite(v)) throw new CSRuntimeError(`${name} needs a number, but got ${CS.show(v)}`, line);
    return v;
  };
  const str = (v, name, line) => {
    if (typeof v !== 'string') throw new CSRuntimeError(`${name} needs text in quotes, e.g. ${name}("cone")`, line);
    return v;
  };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const NEVER = 9999;
  const SIDES = ['left', 'right'], SOUNDS = ['chime', 'siren', 'alarm', 'win'];
  const turn = (dir, deg, rt) => ({ kind: dir, speed: rt.turnSpeed, deg, secs: +(deg * rt.msPerDeg / 1000).toFixed(3) });
  const drive = (speed, secs) => ({ kind: 'forward', speed, secs });
  const seq = (name, steps) => ({ kind: 'seq', name, steps: steps.map(x => ({ ...x, name })), secs: +steps.reduce((a, x) => a + x.secs, 0).toFixed(3) });
  const side = (v, name, line, def) => { const x = v === undefined ? def : String(str(v, name, line)).toLowerCase(); if (!SIDES.includes(x)) throw new CSRuntimeError(`${name}() takes "left" or "right"`, line); return x === 'left' ? ['left', 'right'] : ['right', 'left']; };
  const speedArg = (rt, v, name, line, def) => v === undefined ? (def ?? rt.curSpeed()) : clamp(num(v, name, line), 0, 100);
  const secArg = (v, def, name, line) => v === undefined ? def : clamp(num(v, name, line), 0.1, 600);
  /* speed(), speed_up(), slow_down(): the zone speed inside a zone, else the driving speed; keeps the robot going the same way */
  const setSpeed = (rt, v, line) => {
    v = clamp(Math.round(v), 15, 100);
    if (rt.zone) { rt.zone.speed = v; return null; }
    rt.speed = v; const l = rt.lastCmd;
    if (rt.ctx && l && (l.kind === 'forward' || l.kind === 'backward') && !l.secs) rt.motor({ kind: l.kind, speed: v, secs: 0 }, line);
    return null;
  };

  const B = {
    /* ---- perception ---- */
    see: { min: 1, max: 1, group: 'Perception', label: true, sig: 'see("label")', doc: 'true if this is what the AI sees now (the top guess) and it is sure enough',
      fn: (rt, [l], line) => { const p = rt.frame; return p.top === normLabel(str(l, 'see', line)) && p.topConf >= rt.minConf; } },
    confidence: { min: 1, max: 1, group: 'Perception', label: true, sig: 'confidence("label")', doc: 'how sure the AI is about this object right now, from 0 to 1',
      fn: (rt, [l], line) => rt.frame.conf.get(normLabel(str(l, 'confidence', line))) || 0 },
    seen_new: { min: 1, max: 1, group: 'Perception', label: true, sig: 'seen_new("label")', doc: 'true only on the first tick the object appears (it must be gone 1 s before it is new again)',
      fn: (rt, [l], line) => !!rt.track.get(normLabel(str(l, 'seen_new', line)))?.edge },
    count: { min: 1, max: 1, group: 'Perception', label: true, sig: 'count("label")', doc: 'how many separate times the object has appeared this mission',
      fn: (rt, [l], line) => rt.track.get(normLabel(str(l, 'count', line)))?.count || 0 },
    last_seen: { min: 1, max: 1, group: 'Perception', label: true, sig: 'last_seen("label")', doc: `seconds since the object was last seen (${NEVER} if never)`,
      fn: (rt, [l], line) => { const e = rt.track.get(normLabel(str(l, 'last_seen', line))); return e && e.lastSeen !== null ? +(rt.now - e.lastSeen).toFixed(2) : NEVER; } },
    between: { min: 2, max: 2, group: 'Perception', label: 2, sig: 'between("start", "end")', doc: 'true after you saw the first object and before you see the second, e.g. between("School zone", "School zone end")',
      fn: (rt, [a, b], line) => {
        const ea = rt.track.get(normLabel(str(a, 'between', line))), eb = rt.track.get(normLabel(str(b, 'between', line)));
        if (!ea || ea.lastSeen === null) return false;
        return !eb || eb.lastSeen === null || eb.lastSeen < ea.lastSeen;
      } },
    seen_ever: { min: 1, max: 1, group: 'Perception', label: true, sig: 'seen_ever("label")', doc: 'true once the object has been seen at least once this mission',
      fn: (rt, [l], line) => { const e = rt.track.get(normLabel(str(l, 'seen_ever', line))); return !!e && e.lastSeen !== null; } },
    top: { min: 0, max: 0, group: 'Perception', sig: 'top()', doc: 'the name of what the AI sees most right now ("" if nothing)',
      fn: rt => rt.frame.topName || '' },

    /* ---- inputs ---- */
    key: { min: 1, max: 1, group: 'Inputs', sig: 'key("w")', doc: 'true while that key is held (keyboard or on-screen button). Also by what it does: key("forward"), key("back"), key("left"), key("right")',
      fn: (rt, [k], line) => rt.frame.keys.has(String(str(k, 'key', line)).toLowerCase()) },
    sensor: { min: 1, max: 1, group: 'Inputs', sig: 'sensor("front")', doc: 'a robot sensor reading, e.g. distance in cm (null if there is no reading)',
      fn: (rt, [n], line) => {
        const k = String(str(n, 'sensor', line)).toLowerCase(), v = rt.frame.sensors[k];
        if (v === undefined || v === null) { rt.warnOnce('sensor:' + k, `sensor("${k}") has no reading. Is it added in Code and is the robot connected?`, line); return null; }
        return v;
      } },
    timer: { min: 0, max: 0, group: 'Inputs', setupOk: true, sig: 'timer()', doc: 'seconds since the mission (or test) started',
      fn: rt => +rt.now.toFixed(2) },
    elapsed: { min: 1, max: 1, group: 'Inputs', sig: 'elapsed("name")', doc: 'seconds since reset_timer("name") (or since the start)',
      fn: (rt, [n], line) => { const t0 = rt.timers.get(normLabel(str(n, 'elapsed', line))); return +(rt.now - (t0 ?? 0)).toFixed(2); } },
    reset_timer: { min: 1, max: 1, group: 'Inputs', setupOk: true, sig: 'reset_timer("name")', doc: 'start (or restart) a named stopwatch',
      fn: (rt, [n], line) => { rt.timers.set(normLabel(str(n, 'reset_timer', line)), rt.now); return null; } },

    /* ---- stop ---- */
    stop: { min: 0, max: 1, group: 'Stop', motor: true, sig: 'stop(seconds?)', doc: 'Stop and wait: stop the motors; with seconds it holds the stop that long',
      fn: (rt, a, line) => rt.motor({ kind: 'stop', speed: 0, secs: a.length ? clamp(num(a[0], 'stop', line), 0, 30) : 0 }, line) },
    stop_until_gone: { min: 1, max: 2, group: 'Stop', motor: true, label: true, sig: 'stop_until_gone("label", max?)', doc: 'Stop until… the object is gone (safety: at most max seconds, 30 if not given)',
      fn: (rt, a, line) => rt.motor({ kind: 'stop', speed: 0, secs: a[1] !== undefined ? clamp(num(a[1], 'stop_until_gone', line), 1, 120) : 30, untilGone: normLabel(str(a[0], 'stop_until_gone', line)), name: 'stop until gone' }, line) },
    stop_until: { min: 1, max: 2, group: 'Stop', motor: true, label: true, sig: 'stop_until("label", max?)', doc: 'Stop until… the AI sees another object, e.g. stop_until("Green signal")',
      fn: (rt, a, line) => rt.motor({ kind: 'stop', speed: 0, secs: a[1] !== undefined ? clamp(num(a[1], 'stop_until', line), 1, 120) : 30, untilSee: normLabel(str(a[0], 'stop_until', line)), name: 'stop until seen' }, line) },

    /* ---- move ---- */
    forward: { min: 0, max: 2, group: 'Move', motor: true, sig: 'forward(speed?, seconds?)', doc: 'Go forward (at your speed, or the one given); with seconds it is a timed move',
      fn: (rt, a, line) => rt.motor({ kind: 'forward', speed: a.length ? clamp(num(a[0], 'forward', line), 0, 100) : rt.curSpeed(), secs: a[1] !== undefined ? clamp(num(a[1], 'forward', line), 0, 30) : 0 }, line) },
    backward: { min: 0, max: 2, group: 'Move', motor: true, sig: 'backward(speed?, seconds?)', doc: 'Reverse; with seconds it is a timed move',
      fn: (rt, a, line) => rt.motor({ kind: 'backward', speed: a.length ? clamp(num(a[0], 'backward', line), 0, 100) : rt.curSpeed(), secs: a[1] !== undefined ? clamp(num(a[1], 'backward', line), 0, 30) : 0 }, line) },
    turn_left: { min: 0, max: 1, group: 'Move', motor: true, sig: 'turn_left(degrees?)', doc: 'spin left on the spot (90 if no number); a timed move',
      fn: (rt, a, line) => rt.motor(turn('left', a.length ? clamp(num(a[0], 'turn_left', line), 1, 720) : 90, rt), line) },
    turn_right: { min: 0, max: 1, group: 'Move', motor: true, sig: 'turn_right(degrees?)', doc: 'spin right on the spot (90 if no number); a timed move',
      fn: (rt, a, line) => rt.motor(turn('right', a.length ? clamp(num(a[0], 'turn_right', line), 1, 720) : 90, rt), line) },
    u_turn: { min: 0, max: 0, group: 'Move', motor: true, sig: 'u_turn()', doc: 'spin round (180°) to face the other way',
      fn: (rt, a, line) => rt.motor({ ...turn('right', 180, rt), name: 'U-turn' }, line) },
    curve_left: { min: 0, max: 2, group: 'Move', motor: true, sig: 'curve_left(speed?, seconds?)', doc: 'drive forward while bending left, like a car on a bend (1 s if no seconds)',
      fn: (rt, a, line) => rt.motor({ kind: 'curve_left', speed: a.length ? clamp(num(a[0], 'curve_left', line), 0, 100) : rt.curSpeed(), secs: a[1] !== undefined ? clamp(num(a[1], 'curve_left', line), 0.1, 30) : 1 }, line) },
    curve_right: { min: 0, max: 2, group: 'Move', motor: true, sig: 'curve_right(speed?, seconds?)', doc: 'drive forward while bending right (1 s if no seconds)',
      fn: (rt, a, line) => rt.motor({ kind: 'curve_right', speed: a.length ? clamp(num(a[0], 'curve_right', line), 0, 100) : rt.curSpeed(), secs: a[1] !== undefined ? clamp(num(a[1], 'curve_right', line), 0.1, 30) : 1 }, line) },
    change_lane: { min: 0, max: 3, group: 'Move', motor: true, choices: { 0: SIDES }, sig: 'change_lane("left", speed?, seconds?)', doc: 'half turn, a short drive, half turn back: moves over one lane ("left" or "right")',
      fn: (rt, a, line) => { const [x, y] = side(a[0], 'change_lane', line, 'left'), sp = speedArg(rt, a[1], 'change_lane', line), sec = secArg(a[2], 0.8, 'change_lane', line);
        return rt.motor(seq('change lane', [turn(x, 45, rt), drive(sp, sec), turn(y, 45, rt)]), line); } },
    go_around: { min: 0, max: 3, group: 'Move', motor: true, choices: { 0: SIDES }, sig: 'go_around("right", speed?, seconds?)', doc: 'drive round an obstacle and back to the same line ("left" or "right")',
      fn: (rt, a, line) => { const [x, y] = side(a[0], 'go_around', line, 'right'), sp = speedArg(rt, a[1], 'go_around', line), sec = secArg(a[2], 0.8, 'go_around', line);
        return rt.motor(seq('go around', [turn(x, 90, rt), drive(sp, sec), turn(y, 90, rt), drive(sp, +(sec * 1.6).toFixed(2)), turn(y, 90, rt), drive(sp, sec), turn(x, 90, rt)]), line); } },
    victory_dance: { min: 0, max: 0, group: 'Move', motor: true, sig: 'victory_dance()', doc: 'wiggle left and right and honk. For the finish line!',
      fn: (rt, a, line) => { rt.event({ type: 'beep', n: 2, line }); const w = d => ({ kind: d, speed: rt.turnSpeed, deg: Math.round(0.22 * 1000 / rt.msPerDeg), secs: 0.22 });
        return rt.motor(seq('victory dance', [w('left'), w('right'), w('left'), w('right'), w('left'), w('right')]), line); } },

    /* ---- speed ---- */
    speed: { min: 1, max: 1, group: 'Speed', motor: true, setupOk: true, sig: 'speed(percent)', doc: 'Change speed: the driving speed (15 to 100) used by forward() and backward(); in a zone, the zone speed',
      fn: (rt, [p], line) => setSpeed(rt, num(p, 'speed', line), line) },
    speed_up: { min: 0, max: 1, group: 'Speed', motor: true, sig: 'speed_up(by?)', doc: 'Speed up by some percent (10 if no number); in a zone, the zone speed',
      fn: (rt, a, line) => setSpeed(rt, (rt.zone ? rt.zone.speed : rt.speed) + (a.length ? num(a[0], 'speed_up', line) : 10), line) },
    slow_down: { min: 0, max: 1, group: 'Speed', motor: true, sig: 'slow_down(by?)', doc: 'Slow down by some percent (10 if no number); in a zone, the zone speed',
      fn: (rt, a, line) => setSpeed(rt, (rt.zone ? rt.zone.speed : rt.speed) - (a.length ? num(a[0], 'slow_down', line) : 10), line) },
    boost: { min: 0, max: 2, group: 'Speed', action: true, sig: 'boost(speed?, seconds?)', doc: 'Boost for a while: a faster driving speed (90) for some seconds (3), then back to normal',
      fn: (rt, a, line) => { rt.boost = { speed: speedArg(rt, a[0], 'boost', line, 90), until: rt.now + secArg(a[1], 3, 'boost', line) }; rt.event({ type: 'info', text: `boost to ${rt.boost.speed}%`, line }); return null; } },
    slow_for: { min: 0, max: 2, group: 'Speed', action: true, sig: 'slow_for(speed?, seconds?)', doc: 'Slow down for a while: caps the speed (40) for some seconds (4), e.g. at a speed breaker. Your keys are capped too',
      fn: (rt, a, line) => { rt.capT = { speed: speedArg(rt, a[0], 'slow_for', line, 40), until: rt.now + secArg(a[1], 4, 'slow_for', line) }; return null; } },

    /* ---- wait ---- */
    wait: { min: 1, max: 1, group: 'Wait', motor: true, sig: 'wait(seconds)', doc: 'keep doing the move before it for some seconds, then do the next action, e.g. forward(40)  wait(2)  turn_left()',
      fn: (rt, [s], line) => { const m = rt.lastMotion(); return rt.motor({ ...m, secs: clamp(num(s, 'wait', line), 0.1, 30), untilGone: undefined, untilSee: undefined, name: 'wait' }, line); } },
    ignore_for: { min: 1, max: 1, group: 'Wait', action: true, sig: 'ignore_for(seconds)', doc: 'Ignore it for a while: this card rests (does not run) for some seconds, so one sign is not counted twice',
      fn: (rt, [s], line) => { rt.cool.set(rt.ctx?.id, rt.now + clamp(num(s, 'ignore_for', line), 0.1, 600)); return null; } },

    /* ---- zones ---- */
    auto_zone: { min: 0, max: 2, group: 'Zones', action: true, sig: 'auto_zone(speed?, seconds?)', doc: 'Auto drive zone: the keyboard is OFF and the robot drives itself (30%). Stays on while its card keeps calling it, for the seconds given, or until end_zone()',
      fn: (rt, a, line) => { rt.setZone('auto', { speed: speedArg(rt, a[0], 'auto_zone', line, 30), secs: a[1] !== undefined ? secArg(a[1], 0, 'auto_zone', line) : 0 }); return null; } },
    speed_zone: { min: 0, max: 2, group: 'Zones', action: true, sig: 'speed_zone(speed?, seconds?)', doc: 'Speed limit zone: you keep driving, but the speed is capped (30%) while the zone is on',
      fn: (rt, a, line) => { rt.setZone('limit', { speed: speedArg(rt, a[0], 'speed_zone', line, 30), secs: a[1] !== undefined ? secArg(a[1], 0, 'speed_zone', line) : 0 }); return null; } },
    parking_mode: { min: 0, max: 3, group: 'Zones', action: true, choices: { 1: ['backward', 'forward', 'still'] }, sig: 'parking_mode(speed?, "backward", seconds?)', doc: 'Parking mode: keyboard OFF, the robot creeps slowly ("backward", "forward" or "still") while your rules make the parking moves. Finish with parked()',
      fn: (rt, a, line) => { const d = a[1] === undefined ? 'backward' : String(str(a[1], 'parking_mode', line)).toLowerCase();
        if (!['backward', 'forward', 'still'].includes(d)) throw new CSRuntimeError('parking_mode() direction is "backward", "forward" or "still"', line);
        rt.setZone('park', { speed: speedArg(rt, a[0], 'parking_mode', line, 25), dir: d, secs: a[2] !== undefined ? secArg(a[2], 0, 'parking_mode', line) : 0 }); return null; } },
    parked: { min: 0, max: 0, group: 'Zones', motor: true, sig: 'parked()', doc: 'Parked! stops the robot, ends parking mode and shows your parking time',
      fn: (rt, a, line) => { const z = rt.zone && rt.zone.kind === 'park' ? rt.endZone('parked') : null; rt.event({ type: 'parked', secs: z ? +(rt.now - z.t0).toFixed(1) : null, line }); return rt.motor({ kind: 'stop', speed: 0, secs: 0.5, name: 'parked' }, line); } },
    end_zone: { min: 0, max: 0, group: 'Zones', action: true, sig: 'end_zone()', doc: 'End the zone: ends any auto, speed or parking zone (the keyboard works again)',
      fn: (rt, a, line) => { rt.endZone('end_zone()'); return null; } },

    /* ---- sound and screen ---- */
    honk: { min: 0, max: 1, group: 'Sound & screen', action: true, setupOk: true, sig: 'honk(times?)', doc: 'sound the horn (2 times if no number, up to 5) and keep going',
      fn: (rt, a, line) => { rt.event({ type: 'beep', n: a.length ? clamp(Math.round(num(a[0], 'honk', line)), 1, 5) : 2, line }); return null; } },
    beep: { min: 0, max: 1, group: 'Sound & screen', action: true, setupOk: true, sig: 'beep(n?)', doc: 'the same as honk(), once if no number',
      fn: (rt, a, line) => { rt.event({ type: 'beep', n: a.length ? clamp(Math.round(num(a[0], 'beep', line)), 1, 5) : 1, line }); return null; } },
    say: { min: 1, max: 4, group: 'Sound & screen', action: true, sig: 'say("text")', doc: 'Say it: the laptop speaks your sentence out loud',
      fn: (rt, a, line) => { rt.event({ type: 'say', text: a.map(CS.show).join(' '), line }); return null; } },
    play_sound: { min: 0, max: 1, group: 'Sound & screen', action: true, choices: { 0: SOUNDS }, sig: 'play_sound("chime")', doc: 'Play a sound: "chime", "siren", "alarm" or "win"',
      fn: (rt, a, line) => { const k = a.length ? String(str(a[0], 'play_sound', line)).toLowerCase() : 'chime'; if (!SOUNDS.includes(k)) throw new CSRuntimeError('play_sound() takes "chime", "siren", "alarm" or "win"', line); rt.event({ type: 'sound', snd: k, line }); return null; } },
    show: { min: 1, max: 4, group: 'Sound & screen', action: true, sig: 'show("text")', doc: 'Show on screen: big words on the camera picture for 3 seconds',
      fn: (rt, a, line) => { rt.event({ type: 'show', text: a.map(CS.show).join(' '), line }); return null; } },
    print: { min: 1, max: 4, group: 'Sound & screen', action: true, setupOk: true, sig: 'print(value)', doc: 'write to the console panel',
      fn: (rt, a, line) => { rt.event({ type: 'print', text: a.map(CS.show).join(' '), line }); return null; } },

    /* ---- mission ---- */
    take_photo: { min: 0, max: 0, group: 'Mission', action: true, sig: 'take_photo()', doc: 'Take a photo: captures the mission photo, like pressing C',
      fn: (rt, a, line) => { rt.event({ type: 'capture', line }); return null; } },
    capture: { min: 0, max: 0, group: 'Mission', action: true, sig: 'capture()', doc: 'the same as take_photo()',
      fn: (rt, a, line) => { rt.event({ type: 'capture', line }); return null; } },
    checkpoint: { min: 0, max: 0, group: 'Mission', action: true, sig: 'checkpoint()', doc: 'Mark a checkpoint: saves a split time (Checkpoint 1, 2, …) in the mission report',
      fn: (rt, a, line) => { rt.event({ type: 'checkpoint', line }); return null; } },
    count_it: { min: 1, max: 1, group: 'Mission', action: true, label: true, sig: 'count_it("label")', doc: 'Count it: shows how many times the object has been seen (the number is also count("label"))',
      fn: (rt, [l], line) => { const k = normLabel(str(l, 'count_it', line)), e = rt.track.get(k); rt.event({ type: 'count', label: l, n: e ? e.count : 0, line }); return null; } },

    /* ---- maths helpers ---- */
    abs: { min: 1, max: 1, group: 'Maths', setupOk: true, sig: 'abs(x)', doc: 'the number without its minus sign', fn: (rt, [x], line) => Math.abs(num(x, 'abs', line)) },
    round: { min: 1, max: 1, group: 'Maths', setupOk: true, sig: 'round(x)', doc: 'the nearest whole number', fn: (rt, [x], line) => Math.round(num(x, 'round', line)) },
    min: { min: 2, max: 2, group: 'Maths', setupOk: true, sig: 'min(a, b)', doc: 'the smaller number', fn: (rt, [a, b], line) => Math.min(num(a, 'min', line), num(b, 'min', line)) },
    max: { min: 2, max: 2, group: 'Maths', setupOk: true, sig: 'max(a, b)', doc: 'the bigger number', fn: (rt, [a, b], line) => Math.max(num(a, 'max', line), num(b, 'max', line)) },
  };

  /* any value as text (for print and messages) */
  CS.show = v => v === null || v === undefined ? 'null' : v === true ? 'true' : v === false ? 'false' : typeof v === 'number' ? String(+v.toFixed(4)) : String(v);
  CS.BUILTINS = B;
  CS.NEVER = NEVER;
  if (typeof module !== 'undefined' && module.exports) module.exports = CS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
