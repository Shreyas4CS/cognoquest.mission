/* Unit tests for CognoScript.   Run:  node --test tests/cognoscript.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const CS = require('../js/cognoscript');

const LABELS = ['red_light', 'green_light', 'cone', 'school_zone'];
const errs = (src, mode = 'script', opts = {}) => CS.compile(src, mode, { labels: LABELS, ...opts }).diags.filter(d => d.sev === 'error');
const see = (label, conf = 0.9) => ({ preds: [{ label, conf }] });
const run = (program, frames, opts) => CS.simulate(program, frames, { labels: LABELS, ...opts });
const cards = (rules, setup = '', def = 'stop()') => ({ setup, def, rules: rules.map((src, i) => ({ id: 'r' + (i + 1), name: 'Rule ' + (i + 1), src, on: true })) });

/* ---------------- parsing ---------------- */
test('parses a valid script with setup and loop', () => {
  const src = `# setup
var cones = 0
var mode = "normal"

loop:
    if see("red_light") and confidence("red_light") > 0.85:
        stop(2)
    elif see("school_zone"):
        speed(30)
    elif see("cone") and count("cone") == 3:
        turn_left(90)
    else:
        forward()
`;
  assert.deepEqual(errs(src), []);
  const ast = CS.parse(src, 'script');
  assert.equal(ast.body.length, 2);
  assert.equal(ast.loop[0].type, 'If');
  assert.equal(ast.loop[0].branches.length, 3);
});

test('parses a when / do rule card (block and one-line forms)', () => {
  assert.deepEqual(errs('when:\n    see("cone") and confidence("cone") > 0.8\ndo:\n    stop(2)\n', 'rule'), []);
  assert.deepEqual(errs('when see("cone"):\ndo:\n    stop(2)\n', 'rule'), []);
  const a = CS.parse('when:\n    see("cone")\ndo:\n    stop(2)\n    beep(2)\n', 'rule');
  assert.equal(a.doBody.length, 2);
});

test('invalid programs give friendly line-numbered errors', () => {
  assert.equal(errs('loop:\n    if see("cone"):\n        stop(\n')[0].line, 3);
  assert.match(errs('loop:\n    if see("red_lite"):\n        stop()\n')[0].msg, /"red_lite" is not one of your objects\. Did you mean "red_light"\?/);
  assert.match(errs('loop:\n    fowrard()\n')[0].msg, /Did you mean forward\(\)\?/);
  assert.match(errs('loop:\n    cones += 1\n')[0].msg, /not a variable yet/);
  assert.match(errs('while true:\n    stop()\n')[0].msg, /while loops are not allowed/);
  assert.match(errs('when:\n    see("cone")\n', 'rule')[0].msg, /needs a do: block/);
  assert.match(errs('var x = 1\n', 'rule')[0].msg, /Variables & setup/);
  assert.match(errs('forward()\n', 'setup')[0].msg, /cannot go in Variables & setup/);
  assert.match(errs('loop:\n    print("hi"\n')[0].msg, /missing its closing \)/);
  assert.match(errs('loop:\n    stop(1, 2)\n')[0].msg, /stop\(\) takes 0 to 1 value/);
  assert.match(errs('when:\n    stop()\ndo:\n    stop()\n', 'rule')[0].msg, /is an action/);
  assert.match(errs('loop:\n    stop(count(70))\n')[0].msg, /count\(\) needs a name in quotes/);
});

test('forgiving: any case, optional colons, = in if, && || !, curly quotes, var optional in setup', () => {
  const labels = ['Red signal', 'cone'];
  const ok = (src, mode, vars) => { const c = CS.compile(src, mode, { labels, vars: new Set(vars || []) }); assert.ok(c.ok, JSON.stringify(c.diags)); return c; };
  ok('My_Speed = 50\nMode = "normal"\ndone = FALSE\nvar turns = 0\nturns += 1\n', 'setup');
  assert.deepEqual(CS.declaredVars('My_Speed = 50\nvar turns = 0\nturns = 3\n'), ['my_speed', 'turns']);
  ok('If See("RED_SIGNAL") && mode = "School"\n    Stop(2)\nelse if mode == "x"\n    FORWARD(MY_SPEED)\nElse\n    forward()\n', 'rule', ['my_speed', 'mode']);
  ok('When see("cone")\nDo\n    stop(1)\n', 'rule');
  ok('if !see(\u201Ccone\u201D) || 1 === 1:\n    stop()\n', 'rule');
  const c = CS.compile('if see("cone"):\n    cones += 1\n', 'rule', { labels, vars: new Set() });
  assert.deepEqual(c.diags[0].fix, { create: 'cones' });
  const sim = CS.simulate({ setup: 'Mode = "School"', rules: [{ id: 'a', name: 'a', on: true, src: 'if mode == "school":\n    forward(30)' }], def: 'stop()' }, CS.framesFrom([], 1, 5), { labels });
  assert.equal(sim.log.at(-1).text, 'forward 30%');
});

test('indentation errors', () => {
  const e = errs('loop:\n    if see("cone"):\n        stop()\n      forward()\n');
  assert.equal(e[0].line, 4); assert.match(e[0].msg, /indented differently/);
  assert.match(errs('loop:\nstop()\n')[0].msg, /lines under loop must start with 4 spaces/);
  assert.match(errs('var a = 1\n    a = 2\n')[0].msg, /nothing above it opens a block/);
  assert.deepEqual(errs('loop:\n\tif see("cone"):\n\t\tstop()\n'), []);   // tabs are fine
});

/* ---------------- evaluation ---------------- */
test('operator precedence and maths', () => {
  const sim = run({ script: 'var a = 0\nvar b = false\nvar c = ""\nloop:\n    a = 2 + 3 * 4 - 10 / 5 % 3\n    b = not 1 > 2 and 3 == 3 or false\n    c = "n" + 1 + 2\n' }, [{ t: 0 }]);
  assert.equal(sim.log[0].vars.a, 12);
  assert.equal(sim.log[0].vars.b, true);
  assert.equal(sim.log[0].vars.c, 'n12');
  const s2 = run({ script: 'var a = 0\nloop:\n    a = -(2 + 3) * 2\n' }, [{ t: 0 }]);
  assert.equal(s2.log[0].vars.a, -10);
});

test('variables keep their values across ticks', () => {
  const frames = CS.framesFrom([], 0.4);
  const sim = run(cards(['ticks += 1\n'], 'var ticks = 0'), frames);
  assert.deepEqual(sim.log.map(r => r.vars.ticks), [1, 2, 3, 4, 5]);
});

test('count() is debounced: the object must be gone 1 s to count again', () => {
  const tl = [
    { from: 0.0, to: 0.5, see: 'cone' },      // 1
    { from: 0.7, to: 1.0, see: 'cone' },      // flicker (gone 0.2 s) → same cone
    { from: 2.5, to: 3.0, see: 'cone' },      // gone 1.5 s → 2
  ];
  const sim = run(cards(['n = count("cone")\n'], 'var n = 0'), CS.framesFrom(tl, 3.5));
  const at = t => sim.log.find(r => Math.abs(r.t - t) < 1e-6).vars.n;
  assert.equal(at(0.1), 1); assert.equal(at(0.8), 1); assert.equal(at(2.0), 1); assert.equal(at(2.6), 2);
});

test('seen_new() is true only on the first tick of each appearance', () => {
  const tl = [{ from: 0.2, to: 0.6, see: 'cone' }, { from: 0.8, to: 1.0, see: 'cone' }, { from: 2.2, to: 2.5, see: 'cone' }];
  const sim = run(cards(['if seen_new("cone"):\n    hits += 1\n'], 'var hits = 0'), CS.framesFrom(tl, 3));
  const rising = sim.log.filter((r, i) => i && r.vars.hits > sim.log[i - 1].vars.hits).map(r => r.t);
  assert.deepEqual(rising, [0.2, 2.2]);
});

test('see() needs the top guess above the minimum confidence', () => {
  const p = cards(['when see("cone"):\ndo:\n    stop()\n'], '', 'forward()');
  const sim = run(p, [{ t: 0, ...see('cone', 0.5) }, { t: 0.1, ...see('cone', 0.7) }, { t: 0.2, preds: [{ label: 'cone', conf: 0.7 }, { label: 'red_light', conf: 0.8 }] }]);
  assert.deepEqual(sim.log.map(r => r.cmd.kind), ['forward', 'stop', 'forward']);
  const s2 = run(p, [{ t: 0, ...see('cone', 0.7) }], { minConf: 0.8 });
  assert.equal(s2.log[0].cmd.kind, 'forward');
});

test('timed actions block new motor commands until they end, variables keep updating', () => {
  const p = cards(['when see("red_light"):\ndo:\n    stop(1)\n', 'ticks += 1\nforward()\n'], 'var ticks = 0');
  const tl = [{ from: 0, to: 0.2, see: 'red_light' }];
  const sim = run(p, CS.framesFrom(tl, 1.5));
  const k = t => sim.log.find(r => Math.abs(r.t - t) < 1e-6);
  assert.equal(k(0).cmd.kind, 'stop'); assert.equal(k(0.5).cmd.kind, 'stop'); assert.equal(k(0.5).by, 'r1'); assert.equal(k(0.5).held, true);
  assert.equal(k(0.9).cmd.kind, 'stop');
  assert.equal(k(1.0).cmd.kind, 'forward');
  assert.equal(k(1.0).vars.ticks, 11);                       // rule 2 kept counting while held
});

test('turns are timed from degrees and the ms-per-degree setting', () => {
  const sim = run(cards(['when see("cone"):\ndo:\n    turn_left(90)\n'], '', 'forward()'), CS.framesFrom([{ from: 0, to: 0.1, see: 'cone' }], 1.2), { msPerDeg: 10 });
  assert.equal(sim.log[0].cmd.kind, 'left'); assert.equal(sim.log[0].cmd.secs, 0.9);
  assert.equal(sim.log.find(r => r.t === 0.8).cmd.kind, 'left');
  assert.equal(sim.log.find(r => r.t === 0.9).cmd.kind, 'forward');
});

test('last action in a rule wins; top rule wins across rules; Default when none', () => {
  const p = cards(['when see("cone"):\ndo:\n    forward()\n    backward(40)\n', 'when see("cone"):\ndo:\n    stop()\n'], '', 'turn_right(10)');
  let sim = run(p, [{ t: 0, ...see('cone') }]);
  assert.equal(sim.log[0].cmd.kind, 'backward'); assert.equal(sim.log[0].cmd.speed, 40); assert.equal(sim.log[0].by, 'r1');
  sim = run(cards(['when see("red_light"):\ndo:\n    stop()\n'], '', 'forward(60)'), [{ t: 0, ...see('cone') }]);
  assert.equal(sim.log[0].cmd.kind, 'forward'); assert.equal(sim.log[0].by, 'default');
});

test('lower rules still update variables when a higher rule drives', () => {
  const p = cards(['when see("cone"):\ndo:\n    stop()\n', 'when seen_new("cone"):\ndo:\n    cones += 1\n', 'if cones == 2:\n    beep(3)\n'], 'var cones = 0');
  const sim = run(p, CS.framesFrom([{ from: 0, to: 0.3, see: 'cone' }, { from: 1.5, to: 1.8, see: 'cone' }], 2));
  assert.equal(sim.log.at(-1).vars.cones, 2);
  assert.ok(sim.events.some(e => e.type === 'beep' && e.n === 3));
});

test('the instruction budget stops the robot with an error', () => {
  const p = { script: 'var a = 0\nloop:\n    repeat 20:\n        repeat 20:\n            repeat 20:\n                a += 1\n    forward()\n' };
  const sim = run(p, [{ t: 0 }, { t: 0.1 }], { budget: 5000 });
  assert.equal(sim.log[0].paused, true);
  assert.equal(sim.log[0].cmd.kind, 'stop');
  assert.match(sim.events.find(e => e.type === 'error').text, /Line \d+: too much work in one tick/);
});

test('runtime errors stop the robot and pause the script with the line', () => {
  const sim = run({ script: 'var a = 0\nvar b = "x"\nloop:\n    forward()\n    a = b - 1\n' }, [{ t: 0 }, { t: 0.1 }]);
  assert.equal(sim.log.length, 1); assert.equal(sim.log[0].cmd.kind, 'stop');
  assert.equal(sim.rt.error.line, 5); assert.match(sim.rt.error.msg, /cannot do -/);
  const s2 = run({ script: 'var a = 0\nloop:\n    a = 1 / a\n' }, [{ t: 0 }]);
  assert.match(s2.rt.error.msg, /divide by zero/);
});

test('sensor() returns null with a warning when the robot sends nothing', () => {
  const p = cards(['when sensor("front") < 20:\ndo:\n    stop()\n'], '', 'forward()');
  const sim = run(p, [{ t: 0 }, { t: 0.1, sensors: { front: 12 } }, { t: 0.2, sensors: { front: 50 } }], { sensors: ['front'] });
  assert.deepEqual(sim.log.map(r => r.cmd.kind), ['forward', 'stop', 'forward']);
  assert.equal(sim.events.filter(e => e.type === 'warn').length, 1);
});

test('key(), timer(), elapsed() and reset_timer()', () => {
  const p = cards(['if key("w"):\n    forward()\n', 'if elapsed("lap") > 0.5:\n    laps += 1\n    reset_timer("lap")\n'], 'var laps = 0\nreset_timer("lap")', 'stop()');
  const sim = run(p, CS.framesFrom([{ from: 0, to: 0.3, keys: ['W'] }], 1.2));
  assert.equal(sim.log[0].cmd.kind, 'forward'); assert.equal(sim.log[5].cmd.kind, 'stop');
  assert.equal(sim.log.at(-1).vars.laps, 2);
});

test('repeat is capped at 20', () => {
  const sim = run({ script: 'var n = 0\nvar k = 50\nloop:\n    repeat k:\n        n += 1\n' }, [{ t: 0 }]);
  assert.equal(sim.log[0].vars.n, 20);
});

test('speed() keeps the robot going the same way at the new speed', () => {
  const p = cards(['when see("school_zone"):\ndo:\n    speed(30)\n'], '', 'forward()');
  const sim = run(p, [{ t: 0 }, { t: 0.1, ...see('school_zone') }, { t: 0.2 }]);
  assert.deepEqual(sim.log.map(r => [r.cmd.kind, r.cmd.speed]), [['forward', 50], ['forward', 30], ['forward', 30]]);
});

test('no-variables mode: functions only, between() and seen_ever()', () => {
  const labels = ['School zone', 'School zone end', 'cone'], o = { labels, noVars: true };
  assert.match(CS.compile('cones = 0\n', 'rule', o).diags[0].msg, /no variables/);
  assert.match(CS.compile('if see(cone):\n    stop()\n', 'rule', o).diags[0].msg, /put the name in quotes/);
  assert.ok(CS.compile('if between("School zone", "School zone end") and not seen_ever("cone"):\n    forward(30)\n', 'rule', o).ok);
  const prog = { setup: '', rules: [{ id: 'z', name: 'z', on: true, src: 'if between("School zone", "School zone end"):\n    forward(30)\n' }], def: 'forward(60)' };
  const frames = CS.framesFrom([{ from: 1, to: 1.5, see: 'School zone' }, { from: 3, to: 3.5, see: 'School zone end' }], 5, 10);
  const log = CS.simulate(prog, frames, { labels }).log, at = t => log.find(l => l.t >= t).text;
  assert.equal(at(0.5), 'forward 60%'); assert.equal(at(2), 'forward 30%'); assert.equal(at(4), 'forward 60%');
});

test('Rule Builder actions as functions: sequences, stop until, zones, caps, rest', () => {
  const labels = ['Red signal', 'Green signal', 'School zone', 'School zone end', 'Parking', 'Stop sign'];
  const go = (rules, def, tl, secs) => CS.simulate({ setup: '', def, rules: rules.map((src, i) => ({ id: 'c' + (i + 1), name: 'c' + (i + 1), src, on: true })) },
    CS.framesFrom(tl.map(([see, from, to]) => ({ see, from, to })), secs, 10), { labels, msPerDeg: 8 }).log;
  const at = (log, t) => log.find(l => l.t >= t - 1e-9);
  let log = go(['when:\n    seen_new("Red signal")\ndo:\n    stop_until("Green signal")'], 'forward(50)', [['Red signal', 1, 1.5], ['Green signal', 3, 3.3]], 4);
  assert.equal(at(log, 2.5).text, 'stop 30s'); assert.equal(at(log, 3.1).text, 'forward 50%');
  log = go(['when:\n    seen_new("Stop sign")\ndo:\n    forward(40)\n    wait(1)\n    turn_left()'], 'stop()', [['Stop sign', 1, 1.2]], 3);
  assert.equal(at(log, 1.5).cmd.kind, 'forward'); assert.equal(at(log, 2.2).cmd.kind, 'left'); assert.equal(at(log, 2.9).cmd.kind, 'stop');
  log = go(['if between("School zone", "School zone end"):\n    auto_zone(30)'], 'forward(60)', [['School zone', 1, 1.3], ['School zone end', 3, 3.3]], 4);
  assert.equal(at(log, 2).text, 'forward 30%'); assert.equal(at(log, 2).by, 'c1'); assert.equal(at(log, 3.8).text, 'forward 60%');
  log = go(['when:\n    seen_new("Parking")\ndo:\n    parking_mode(25, "backward")', 'when:\n    seen_new("Stop sign")\ndo:\n    parked()'], 'forward(50)', [['Parking', 1, 1.2], ['Stop sign', 3, 3.2]], 4);
  assert.equal(at(log, 2.5).text, 'backward 25%'); assert.ok(log.some(l => l.events.some(e => e.type === 'parked')));
  log = go(['when:\n    seen_new("School zone")\ndo:\n    speed_zone(30, 1)'], 'forward()', [['School zone', 1, 1.2]], 3);
  assert.equal(at(log, 1.5).cmd.speed, 30); assert.equal(at(log, 2.5).cmd.speed, 50);
  log = go(['when:\n    see("Stop sign")\ndo:\n    honk()\n    ignore_for(2)'], 'forward(50)', [['Stop sign', 1, 1.6]], 3.5);
  assert.equal(log.flatMap(l => l.events).filter(e => e.type === 'beep').length, 1);
});
