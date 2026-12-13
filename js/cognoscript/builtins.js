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
    key: { min: 1, max: 1, group: 'Inputs', sig: 'key("w")', doc: 'true while that keyboard key is held down',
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

    /* ---- actions (motor: top rule wins) ---- */
    forward: { min: 0, max: 2, group: 'Actions', motor: true, sig: 'forward(speed?, seconds?)', doc: 'drive forward (at your speed, or the one given); with seconds it is a timed move',
      fn: (rt, a, line) => rt.motor({ kind: 'forward', speed: a.length ? clamp(num(a[0], 'forward', line), 0, 100) : rt.speed, secs: a[1] !== undefined ? clamp(num(a[1], 'forward', line), 0, 30) : 0 }, line) },
    backward: { min: 0, max: 2, group: 'Actions', motor: true, sig: 'backward(speed?, seconds?)', doc: 'drive backward; with seconds it is a timed move',
      fn: (rt, a, line) => rt.motor({ kind: 'backward', speed: a.length ? clamp(num(a[0], 'backward', line), 0, 100) : rt.speed, secs: a[1] !== undefined ? clamp(num(a[1], 'backward', line), 0, 30) : 0 }, line) },
    turn_left: { min: 0, max: 1, group: 'Actions', motor: true, sig: 'turn_left(degrees)', doc: 'spin left on the spot (90 if no number); a timed move',
      fn: (rt, a, line) => { const d = a.length ? clamp(num(a[0], 'turn_left', line), 1, 720) : 90; return rt.motor({ kind: 'left', speed: rt.turnSpeed, deg: d, secs: d * rt.msPerDeg / 1000 }, line); } },
    turn_right: { min: 0, max: 1, group: 'Actions', motor: true, sig: 'turn_right(degrees)', doc: 'spin right on the spot (90 if no number); a timed move',
      fn: (rt, a, line) => { const d = a.length ? clamp(num(a[0], 'turn_right', line), 1, 720) : 90; return rt.motor({ kind: 'right', speed: rt.turnSpeed, deg: d, secs: d * rt.msPerDeg / 1000 }, line); } },
    stop: { min: 0, max: 1, group: 'Actions', motor: true, sig: 'stop(seconds?)', doc: 'stop the motors; with seconds it holds the stop that long',
      fn: (rt, a, line) => rt.motor({ kind: 'stop', speed: 0, secs: a.length ? clamp(num(a[0], 'stop', line), 0, 30) : 0 }, line) },
    speed: { min: 1, max: 1, group: 'Actions', motor: true, setupOk: true, sig: 'speed(percent)', doc: 'set the driving speed (15 to 100) used by forward() and backward(); keeps the robot going the same way',
      fn: (rt, [p], line) => { rt.speed = clamp(num(p, 'speed', line), 15, 100); const l = rt.lastCmd; if (rt.ctx && l && (l.kind === 'forward' || l.kind === 'backward') && !l.secs) rt.motor({ kind: l.kind, speed: rt.speed, secs: 0 }, line); return null; } },
    beep: { min: 0, max: 1, group: 'Actions', setupOk: true, sig: 'beep(n?)', doc: 'honk the horn n times (1 to 5)',
      fn: (rt, a, line) => { rt.event({ type: 'beep', n: a.length ? clamp(Math.round(num(a[0], 'beep', line)), 1, 5) : 1, line }); return null; } },
    capture: { min: 0, max: 0, group: 'Actions', sig: 'capture()', doc: 'take the mission photo, like pressing C',
      fn: (rt, a, line) => { rt.event({ type: 'capture', line }); return null; } },
    print: { min: 1, max: 4, group: 'Actions', setupOk: true, sig: 'print(value)', doc: 'write to the console panel',
      fn: (rt, a, line) => { rt.event({ type: 'print', text: a.map(CS.show).join(' '), line }); return null; } },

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
