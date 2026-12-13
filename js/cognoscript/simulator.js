/* CognoScript · simulator: feed fake AI frames into a program and log the motor commands.
   Works in Node (tests, tools/simulate.js) and in the browser.

   timeline: [{from:0, to:2, see:'red_light', conf:0.9, keys:['w'], sensors:{front:30}}, ...]
             (seconds; anything not covered sees nothing) */
(function (root) {
  const CS = root.CognoScript = root.CognoScript || {};

  function framesFrom(timeline, secs, rate = 10) {
    const out = [], n = Math.round(secs * rate);
    for (let i = 0; i <= n; i++) {
      const t = +(i / rate).toFixed(3), seg = timeline.filter(s => t >= s.from - 1e-9 && t < s.to - 1e-9);
      const preds = [], keys = [], sensors = {};
      for (const s of seg) {
        if (s.see) preds.push({ label: s.see, conf: s.conf ?? 0.9 });
        if (s.preds) preds.push(...s.preds);
        if (s.keys) keys.push(...s.keys);
        if (s.sensors) Object.assign(sensors, s.sensors);
      }
      out.push({ t, preds, keys, sensors });
    }
    return out;
  }

  const cmdText = c => !c ? 'nothing' : c.kind === 'seq' ? `${c.name || 'sequence'} ${c.secs}s` : c.kind === 'stop' ? `stop${c.secs ? ` ${c.secs}s` : ''}` : c.kind === 'left' || c.kind === 'right' ? `turn_${c.kind} ${c.deg}° (${+c.secs.toFixed(2)}s)` : `${c.kind} ${c.speed}%${c.secs ? ` ${c.secs}s` : ''}`;

  /* run a program over frames; returns {log, rt} where log has one row per tick */
  function simulate(program, frames, opts = {}) {
    const rt = new CS.Runtime(program, opts), log = [];
    const s = rt.start(frames[0] || {});
    const out = s.events.map(e => ({ t: 0, ...e }));
    for (const f of frames) {
      const r = rt.tick(f);
      log.push({ t: f.t, cmd: r.cmd, text: cmdText(r.cmd), by: r.controller, held: r.held, vars: r.vars, events: r.events, paused: r.paused });
      out.push(...r.events.map(e => ({ t: f.t, ...e })));
      if (r.paused && opts.stopOnError !== false) break;
    }
    return { log, rt, events: out };
  }

  /* a short readable report: only the ticks where the command changed */
  function report(sim) {
    const lines = []; let last = '';
    for (const r of sim.log) {
      const k = r.text + '|' + r.by;
      if (k !== last) { lines.push(`${r.t.toFixed(1).padStart(5)}s  ${r.text.padEnd(26)} ${r.by ? `(${r.by}${r.held ? ', held' : ''})` : ''}`); last = k; }
      for (const e of r.events) lines.push(`${''.padStart(7)}${e.type === 'print' ? '> ' + e.text : e.type === 'error' ? '!! ' + e.text : e.type === 'warn' ? '? ' + e.text : e.type}`);
    }
    return lines.join('\n');
  }

  Object.assign(CS, { framesFrom, simulate, report, cmdText });
  if (typeof module !== 'undefined' && module.exports) module.exports = CS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
