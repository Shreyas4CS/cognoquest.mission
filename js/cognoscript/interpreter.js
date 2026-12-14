/* CognoScript · interpreter (walks the syntax tree; never uses eval).

   A program is either one script ({script}) or cards:
     {setup:'var cones = 0', rules:[{id, name, src, on}], def:'stop()'}

   Every tick:
     1. the AI frame updates see / seen_new / count / last_seen
     2. every enabled rule runs, top to bottom (so variables always update)
     3. motor actions: the TOP rule that called one wins; inside a rule the LAST call wins
     4. no rule drove → the Default card drives
     5. a timed action (stop(2), turn_left(90), forward(50, 1)) holds the motors until it ends;
        new motor actions are ignored meanwhile (variables still update)

   frame = {t: seconds since start, preds:[{label, conf}], keys:['w'], sensors:{front: 23}} */
(function (root) {
  const CS = root.CognoScript = root.CognoScript || {};
  const { CSRuntimeError, BUILTINS, compile, normLabel, show } = CS;

  const truthy = v => !(v === false || v === null || v === undefined || v === 0 || v === '');
  const typeName = v => v === null ? 'null' : typeof v === 'string' ? 'text' : typeof v === 'boolean' ? 'true/false' : 'a number';

  class Runtime {
    constructor(program, opts = {}) {
      this.opts = opts;
      this.minConf = opts.minConf ?? 0.6;
      this.budget = opts.budget ?? 5000;
      this.msPerDeg = opts.msPerDeg ?? 8;
      this.turnSpeed = opts.turnSpeed ?? 70;
      this.speed = opts.speed ?? 50;
      this.program = program;
      this.compileAll();
    }

    compileAll() {
      const P = this.program, o = { labels: this.opts.labels || [], sensors: this.opts.sensors };
      this.diags = {};
      if (P.script !== undefined) {
        const c = compile(P.script, 'script', o);
        this.diags.main = c.diags; this.setupAst = c.ast ? c.ast.body : null;
        this.cards = c.ast?.loop ? [{ id: 'main', name: 'loop', ast: { type: 'Program', body: c.ast.loop }, on: true }] : [];
        this.defCard = null; this.vars0 = c.ast?.declared ? [...c.ast.declared] : [];
      } else {
        const s = compile(P.setup || '', 'setup', o);
        this.diags.setup = s.diags; this.setupAst = s.ast ? s.ast.body : null;
        const vars = s.ast?.declared || new Set();
        this.cards = (P.rules || []).filter(r => r.on !== false).map(r => { const c = compile(r.src || '', 'rule', { ...o, vars }); this.diags[r.id] = c.diags; return { id: r.id, name: r.name || r.id, ast: c.ast, on: true }; });
        const d = compile(P.def ?? '', 'default', { ...o, vars });
        this.diags.default = d.diags; this.defCard = d.ast ? { id: 'default', name: 'Default', ast: d.ast } : null;
        this.vars0 = [...vars];
      }
      this.ok = Object.values(this.diags).every(l => !l.some(d => d.sev === 'error'));
      return this.ok;
    }

    /* first error, as {cardId, line, msg} */
    firstError() {
      for (const [id, l] of Object.entries(this.diags)) { const d = l.find(x => x.sev === 'error'); if (d) return { cardId: id, line: d.line, msg: d.msg }; }
      return null;
    }

    start(frame = {}) {
      this.vars = new Map(); this.track = new Map(); this.timers = new Map(); this.warned = new Set();
      this.busy = null; this.lastCmd = null; this.paused = false; this.error = null; this.now = 0; this.events = [];
      this.cool = new Map(); this.zone = null; this.boost = null; this.capT = null; this.dt = 0.1;
      this.frame = this.readFrame(frame); this.ctx = null; this.steps = 0;
      if (!this.ok) { this.fail(this.firstError()); return this.result(null, []); }
      try { this.execBlock(this.setupAst || [], { id: 'setup', motor: null, lines: [] }); }
      catch (e) { this.catch(e, 'setup'); }
      return this.result(null, []);
    }

    readFrame(f) {
      const conf = new Map(); let top = '', topName = '', topConf = 0;
      for (const p of f.preds || []) { const k = normLabel(p.label); conf.set(k, Math.max(conf.get(k) || 0, +p.conf || 0)); if ((+p.conf || 0) > topConf) { topConf = +p.conf; top = k; topName = p.label; } }
      return { conf, top, topName, topConf, keys: new Set((f.keys || []).map(k => String(k).toLowerCase())), sensors: Object.fromEntries(Object.entries(f.sensors || {}).map(([k, v]) => [k.toLowerCase(), v])) };
    }

    /* seen_new / count / last_seen bookkeeping (debounced: gone ≥ 1 s before it counts again) */
    updateTrack() {
      const f = this.frame, vis = f.top && f.topConf >= this.minConf ? f.top : '';
      if (vis && !this.track.has(vis)) this.track.set(vis, { present: false, goneSince: null, lastSeen: null, count: 0, edge: false });
      for (const [k, e] of this.track) {
        e.edge = false;
        if (k === vis) {
          e.lastSeen = this.now;
          if (!e.present) { if (e.goneSince === null || this.now - e.goneSince >= 1 - 1e-9) { e.count++; e.edge = true; } e.present = true; }
        } else if (e.present) { e.present = false; e.goneSince = this.now; }
      }
    }

    tick(frame = {}) {
      this.events = [];
      if (this.paused) return this.result({ kind: 'stop', speed: 0 }, []);
      const t = +frame.t || 0; this.dt = Math.max(0.02, Math.min(1, t - this.now || 0.1));
      this.now = t; this.frame = this.readFrame(frame); this.updateTrack(); this.steps = 0;
      const ran = [];
      let win = null, def = null;
      try {
        for (const c of this.cards) {
          const ctx = this.runCard(c); ran.push(ctx);
          if (ctx.motor && !win) win = ctx;
        }
        const z = this.zone;
        if (z && this.now > z.until + 1e-9) this.endZone(z.timed ? 'time is up' : 'safety limit (60 s)');
        else if (z && !z.timed && (z.free || z.calls >= 2) && this.now - z.lastCall > Math.max(0.35, this.dt * 2.5)) this.endZone('its condition is no longer true');
        if (this.defCard) { def = this.runCard(this.defCard); ran.push(def); }
      } catch (e) { this.catch(e, this.ctx?.id); return this.result({ kind: 'stop', speed: 0 }, ran); }
      this.ctx = null;
      /* a timed action (or a sequence of them) holds the motors */
      if (this.busy) {
        const b = this.busy;
        while (b.i < b.steps.length) {
          const st = b.steps[b.i];
          const rel = (st.untilGone && !this.visible(st.untilGone)) || (st.untilSee && this.visible(st.untilSee));
          if (!rel && this.now < b.end - 1e-9) break;
          b.i++; if (b.i < b.steps.length) b.end = (rel ? this.now : b.end) + b.steps[b.i].secs;
        }
        if (b.i < b.steps.length) {
          if (win && win.id !== b.id) win.ignored = true;
          return this.result(this.current(), ran, b.id, true);
        }
        this.busy = null;
      }
      /* top card that drives wins; else the auto / parking zone drives; else Default */
      let cmd = null, by = null;
      if (win) { cmd = win.motor; by = win.id; }
      else if (this.zone && (this.zone.kind === 'auto' || this.zone.kind === 'park')) {
        const z = this.zone, dir = z.kind === 'park' ? z.dir : 'forward';
        cmd = dir === 'still' ? { kind: 'stop', speed: 0, secs: 0 } : { kind: dir, speed: z.speed, secs: 0 }; by = z.by;
      } else if (def?.motor) { cmd = def.motor; by = 'default'; }
      if (!cmd) return this.result(null, ran);
      if (cmd.secs > 0) {
        const steps = cmd.kind === 'seq' ? cmd.steps : [cmd];
        this.busy = { id: by, steps, i: 0, end: this.now + steps[0].secs, name: cmd.kind === 'seq' ? cmd.name : '' };
        this.lastCmd = cmd;
        return this.result(this.current(), ran, by, false);
      }
      this.lastCmd = cmd;
      return this.result(this.capped(cmd), ran, by, false);
    }

    /* the step of a timed action / sequence that runs now */
    current() {
      const b = this.busy, st = b.steps[b.i];
      return this.capped({ ...st, name: b.name || st.name || '', part: b.steps.length > 1 ? `${b.i + 1}/${b.steps.length}` : '' });
    }
    capLimit() {
      let c = 100;
      if (this.zone?.kind === 'limit') c = Math.min(c, this.zone.speed);
      if (this.capT && this.now < this.capT.until) c = Math.min(c, this.capT.speed);
      return c;
    }
    capped(c) {
      const k = this.capLimit();
      return c && k < 100 && ['forward', 'backward', 'curve_left', 'curve_right'].includes(c.kind) && c.speed > k ? { ...c, speed: k, capped: true } : c;
    }
    curSpeed() { return this.boost && this.now < this.boost.until ? this.boost.speed : this.speed; }
    visible(label) { const f = this.frame; return f.top === normLabel(label) && f.topConf >= this.minConf; }

    /* zones: auto (keys off, drives itself) · park (keys off, creeps) · limit (keys on, speed capped) */
    /* How long a zone lasts:
         with seconds                → that long (or until end_zone() / parked())
         in a when: card, called once (e.g. seen_new) → until end_zone() / parked() (safety: 60 s)
         in a plain if card, or called every tick → while that line keeps running */
    setZone(kind, o) {
      const z = this.zone, by = this.ctx?.id || 'setup', same = z && z.kind === kind && z.by === by;
      if (same) {
        const every = this.now - z.lastCall <= Math.max(0.35, this.dt * 2.5);
        z.lastCall = this.now; if (every) z.calls++;
        if (o.secs > 0 && !z.timed) { z.timed = true; z.until = this.now + o.secs; }
        return;
      }
      if (z) this.endZone('a new zone started');
      const timed = o.secs > 0;
      this.zone = { kind, speed: o.speed, dir: o.dir || 'forward', until: this.now + (timed ? o.secs : 60), timed, by, name: this.ctx?.name || 'Zone', t0: this.now, lastCall: this.now, calls: 1, free: !!this.ctx?.free };
      this.event({ type: 'zone', on: true, kind, speed: o.speed, dir: o.dir, name: this.zone.name });
    }
    endZone(why) {
      const z = this.zone; if (!z) return null;
      this.zone = null;
      this.event({ type: 'zone', on: false, kind: z.kind, name: z.name, why, secs: +(this.now - z.t0).toFixed(1) });
      return z;
    }

    runCard(c) {
      const ctx = this.ctx = { id: c.id, name: c.name, motor: null, motors: [], fired: false, lines: [], ignored: false, free: !c.ast?.when };
      if ((this.cool.get(c.id) || 0) > this.now + 1e-9) { ctx.cooling = true; return ctx; }      // ignore_for(): resting
      const a = c.ast;
      if (a.when) {
        ctx.lines.push(a.whenLine);
        if (truthy(this.eval(a.when))) { ctx.fired = true; this.execBlock(a.doBody, ctx); }
      } else this.execBlock(a.body, ctx);
      ctx.motor = this.combine(ctx.motors);
      if (ctx.motor) ctx.fired = true;
      return ctx;
    }

    execBlock(body, ctx) { for (const n of body) this.exec(n, ctx); }

    exec(n, ctx) {
      this.step(n.line);
      ctx.lines.push(n.line);
      switch (n.type) {
        case 'Var': this.vars.set(n.name, this.eval(n.expr)); return;
        case 'Assign': {
          if (!this.vars.has(n.name)) throw new CSRuntimeError(`"${n.name}" is not a variable yet`, n.line);
          const v = this.eval(n.expr), old = this.vars.get(n.name);
          if (n.op === '=') this.vars.set(n.name, v);
          else this.vars.set(n.name, this.arith(n.op[0], old, v, n.line));
          return;
        }
        case 'If': {
          for (const b of n.branches) {
            if (b !== n.branches[0]) ctx.lines.push(b.line);
            if (truthy(this.eval(b.test))) { ctx.fired = true; this.execBlock(b.body, ctx); return; }
          }
          if (n.orelse) { ctx.lines.push(n.elseLine); this.execBlock(n.orelse, ctx); }
          return;
        }
        case 'Repeat': {
          let k = this.eval(n.count);
          if (typeof k !== 'number') throw new CSRuntimeError(`repeat needs a number, but got ${typeName(k)}`, n.line);
          k = Math.max(0, Math.min(20, Math.floor(k)));
          for (let i = 0; i < k; i++) this.execBlock(n.body, ctx);
          return;
        }
        case 'Pass': return;
        case 'Expr': this.eval(n.expr); return;
      }
    }

    step(line) {
      if (++this.steps > this.budget) throw new CSRuntimeError(`too much work in one tick (over ${this.budget} steps). Use fewer or smaller repeat blocks.`, line);
    }

    eval(e) {
      this.step(e.line);
      switch (e.type) {
        case 'Lit': return e.v;
        case 'Name':
          if (!this.vars.has(e.name)) throw new CSRuntimeError(`"${e.name}" is not a variable yet`, e.line);
          return this.vars.get(e.name);
        case 'Un': {
          const v = this.eval(e.e);
          if (e.op === 'not') return !truthy(v);
          if (typeof v !== 'number') throw new CSRuntimeError(`cannot put - in front of ${typeName(v)}`, e.line);
          return -v;
        }
        case 'Bin': {
          if (e.op === 'and') return truthy(this.eval(e.l)) ? truthy(this.eval(e.r)) : false;
          if (e.op === 'or') return truthy(this.eval(e.l)) ? true : truthy(this.eval(e.r));
          const l = this.eval(e.l), r = this.eval(e.r);
          /* text compares ignore UPPER/lower case and extra spaces:  mode == "School"  matches "school" */
          const same = (typeof l === 'string' && typeof r === 'string') ? normLabel(l) === normLabel(r) : l === r;
          if (e.op === '==') return same;
          if (e.op === '!=') return !same;
          if (['<', '>', '<=', '>='].includes(e.op)) {
            if (l === null || r === null) return false;                       // e.g. a sensor with no reading
            if (typeof l !== typeof r || (typeof l !== 'number' && typeof l !== 'string')) throw new CSRuntimeError(`cannot compare ${typeName(l)} with ${typeName(r)}`, e.line);
            return e.op === '<' ? l < r : e.op === '>' ? l > r : e.op === '<=' ? l <= r : l >= r;
          }
          return this.arith(e.op, l, r, e.line);
        }
        case 'Call': {
          const B = BUILTINS[e.name];
          if (!B) throw new CSRuntimeError(`there is no function called ${e.name}()`, e.line);
          const args = e.args.map(a => this.eval(a));
          return B.fn(this, args, e.line);
        }
      }
      throw new CSRuntimeError('something went wrong reading this line', e.line);
    }

    arith(op, l, r, line) {
      if (op === '+' && (typeof l === 'string' || typeof r === 'string')) return show(l) + show(r);
      if (typeof l !== 'number' || typeof r !== 'number') throw new CSRuntimeError(`cannot do ${op} with ${typeName(l)} and ${typeName(r)}`, line);
      if ((op === '/' || op === '%') && r === 0) throw new CSRuntimeError('cannot divide by zero', line);
      const v = op === '+' ? l + r : op === '-' ? l - r : op === '*' ? l * r : op === '/' ? l / r : l % r;
      return Math.round(v * 1e9) / 1e9;
    }

    /* called by the motor built-ins: the last one in a rule wins */
    /* timed actions in one card run one after another (a sequence); among untimed ones the last wins */
    motor(cmd, line) {
      if (!this.ctx || this.ctx.id === 'setup') throw new CSRuntimeError('motor actions only work inside a rule (or inside loop:), not in setup', line);
      this.ctx.motors.push({ ...cmd, line });
      return null;
    }
    combine(list) {
      if (!list.length) return null;
      const timed = list.filter(c => c.secs > 0);
      if (!timed.length) return list[list.length - 1];
      if (timed.length === 1) return timed[0];
      const steps = timed.flatMap(c => c.kind === 'seq' ? c.steps.map(x => ({ ...x, name: x.name || c.name })) : [c]);
      return { kind: 'seq', steps, secs: +steps.reduce((a, x) => a + x.secs, 0).toFixed(3), name: '', line: timed[0].line };
    }
    /* what the robot is doing at the end of the actions so far (for wait()) */
    lastMotion() {
      const m = this.ctx?.motors, l = m && m.length ? m[m.length - 1] : this.lastCmd;
      if (!l) return { kind: 'stop', speed: 0 };
      return l.kind === 'seq' ? l.steps[l.steps.length - 1] : l;
    }
    event(ev) { this.events.push({ ...ev, card: this.ctx?.id || 'setup' }); }
    warnOnce(key, msg, line) { if (this.warned.has(key)) return; this.warned.add(key); this.event({ type: 'warn', text: msg, line }); }

    catch(e, cardId) {
      if (!(e instanceof CSRuntimeError)) { console.error(e); e = new CSRuntimeError(String(e.message || e)); }
      this.fail({ cardId: cardId || this.ctx?.id || '?', line: e.line, msg: e.msg });
    }
    fail(err) {
      this.paused = true; this.busy = null; this.error = err;
      this.events.push({ type: 'error', text: err ? `${err.line ? `Line ${err.line}: ` : ''}${err.msg}` : 'error', card: err?.cardId, line: err?.line });
    }

    /* what the app needs after a tick */
    result(cmd, ran, controller = null, held = false) {
      return {
        cmd: this.paused ? { kind: 'stop', speed: 0 } : cmd, controller: this.paused ? null : controller, held,
        cards: Object.fromEntries(ran.map(c => [c.id, { fired: c.fired, motor: c.motor, lines: [...new Set(c.lines)], ignored: !!c.ignored, cooling: !!c.cooling }])),
        vars: Object.fromEntries(this.vars || []), events: this.events, steps: this.steps, paused: this.paused, error: this.error,
        busyLeft: this.busy ? Math.max(0, +((this.busy.end - this.now) + this.busy.steps.slice(this.busy.i + 1).reduce((a, x) => a + x.secs, 0)).toFixed(2)) : 0,
        zone: this.zone ? { kind: this.zone.kind, speed: this.zone.speed, dir: this.zone.dir, name: this.zone.name, by: this.zone.by } : null,
        cap: this.paused ? 100 : this.capLimit(),
      };
    }
  }

  CS.Runtime = Runtime;
  CS.truthy = truthy;
  if (typeof module !== 'undefined' && module.exports) module.exports = CS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
