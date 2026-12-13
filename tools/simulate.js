#!/usr/bin/env node
/* Try a CognoScript program without the robot.
     node tools/simulate.js tools/examples/traffic.json
   The JSON file holds: {labels, secs, rate, opts, program:{setup, rules:[{name, src}], def} | script, timeline:[...]}
   timeline rows: {from, to, see:'red_light', conf:0.9, keys:['w'], sensors:{front:15}} (seconds) */
const fs = require('fs');
const path = require('path');
const CS = require('../js/cognoscript');

const file = process.argv[2];
if (!file) { console.log('Usage: node tools/simulate.js <scenario.json>'); process.exit(1); }
const sc = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
const program = sc.script !== undefined ? { script: Array.isArray(sc.script) ? sc.script.join('\n') : sc.script }
  : { setup: [].concat(sc.program.setup || '').join('\n'), def: [].concat(sc.program.def ?? 'stop()').join('\n'),
      rules: sc.program.rules.map((r, i) => ({ id: r.id || 'r' + (i + 1), name: r.name || 'Rule ' + (i + 1), on: r.on !== false, src: [].concat(r.src).join('\n') })) };
const opts = { labels: sc.labels || [], ...(sc.opts || {}) };

const rt = new CS.Runtime(program, opts);
const problems = Object.entries(rt.diags).flatMap(([id, l]) => l.map(d => `${id} · Line ${d.line}: ${d.msg}${d.sev === 'warning' ? ' (warning)' : ''}`));
if (problems.length) console.log('Check:\n  ' + problems.join('\n  ') + '\n');
if (!rt.ok) process.exit(2);

const frames = CS.framesFrom(sc.timeline || [], sc.secs || 10, sc.rate || 10);
const sim = CS.simulate(program, frames, opts);
console.log('  time  motors                     (rule in control)');
console.log(CS.report(sim));
const last = sim.log.at(-1);
console.log('\nVariables at the end:', JSON.stringify(last?.vars || {}));
