'use strict';
/* Cogno AI-Vision Mission · settings, storage, data, AI, model */
/* =====================================================================
   Cogno AI-Vision Mission · CognoSpace · for CognoQuest
   Views:  landing · team app (Collect → Train → Mission) · robot camera (phone) · admin
   ===================================================================== */
const APP = 'Cogno AI-Vision Mission';
const PEER_PREFIX = 'cogno-aiv-';
const SVC = '6e400001-b5a3-f393-e0a9-e50e24dcca9e', RXU = '6e400002-b5a3-f393-e0a9-e50e24dcca9e', TXU = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
const MAX_PICS = 200, MIN_PICS = 5, GOOD_PICS = 30;
const VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const DET_MODEL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';   // finds the object inside the AI box
const OCR_JS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';   // reads words on signs (downloads ~5-10 MB the first time)
const FV = 2;   // photo fingerprint version: 2 = object finder + colour-free copies (older photos are fingerprinted again at the next training)
const EMB_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_embedder/mobilenet_v3_small/float32/1/mobilenet_v3_small.tflite';
const PTS = {found:10, order:5, cp:5, full:20, wrong:-8, dup:-2, pushFull:15, pushHalf:7, peek:-5, finish:10, sign:5, signMiss:-5, override:-5, bump:-2, lift:-5};

/* ---------------- helpers ---------------- */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const fmtT = s => { s = Math.max(0, Math.ceil(s)); return String(Math.floor(s/60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const icon = (id, st='') => `<svg class="i" ${st ? `style="${st}"` : ''}><use href="#${id}"/></svg>`;
const clean = s => String(s || '').replace(/[|;~>=]/g, ' ').replace(/\s+/g, ' ').trim();
const LS = {
  get(k, d){ try { const v = localStorage.getItem('cq.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v){ try { localStorage.setItem('cq.' + k, JSON.stringify(v)); } catch {} },
  del(k){ try { localStorage.removeItem('cq.' + k); } catch {} }
};
function toast(msg, kind=''){
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg; $('#toasts').appendChild(t);
  while ($('#toasts').children.length > 4) $('#toasts').firstElementChild.remove();
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 260); }, kind === 'bad' ? 5200 : 3200);
}
function setRange(el){ el.style.setProperty('--p', ((el.value - el.min)/(el.max - el.min)*100) + '%'); }
function modal({title, text='', ok='OK', cancel='Cancel', danger=false, extra='', wide=false, onOpen}){
  return new Promise(res => {
    const m = $('#modal'); $('#mT').textContent = title; $('#mP').innerHTML = text; $('#mExtra').innerHTML = extra;
    $('#mboxEl').classList.toggle('wide', wide);
    $('#mOk').hidden = !ok; $('#mOk').textContent = ok || ''; $('#mOk').className = 'btn ' + (danger ? 'btn--danger' : 'btn--brand');
    $('#mNo').textContent = cancel; $('#mNo').hidden = !cancel;
    m.hidden = false; onOpen?.(m);
    const done = v => { m.hidden = true; m._close = null; $('#mOk').onclick = null; $$('#modal [data-close]').forEach(b => b.onclick = null); res(v); };
    m._close = done;
    $('#mOk').onclick = () => done(true); $$('#modal [data-close]').forEach(b => b.onclick = () => done(false));
  });
}
function download(name, data, type='application/json'){
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], {type})); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
function countUp(el, to, fmt, dur=1000){ const t0 = performance.now(), f = now => { const k = Math.min(1, (now - t0)/dur), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(to*e); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }
const quant = v => { let m = 1e-9; for (const x of v) m = Math.max(m, Math.abs(x)); const o = new Int8Array(v.length); for (let j = 0; j < v.length; j++) o[j] = Math.round(v[j]/m*127); return o; };
const dequant = q => { const e = new Float32Array(q.length); let s = 0; for (let k = 0; k < q.length; k++){ e[k] = q[k]; s += e[k]*e[k]; } s = Math.sqrt(s) || 1; for (let k = 0; k < q.length; k++) e[k] /= s; return e; };

/* =====================================================================
   STORAGE · IndexedDB, on this device only
   ===================================================================== */
const DB = {
  p:null,
  open(){
    if (!this.p) this.p = new Promise((res, rej) => {
      const r = indexedDB.open('cogno-ai-vision', 1);
      r.onupgradeneeded = () => { const d = r.result; for (const s of ['classes', 'images', 'runs']) d.createObjectStore(s, {keyPath:'id'}); d.createObjectStore('kv', {keyPath:'k'}); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return this.p;
  },
  async tx(store, mode, fn){ const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); }); },
  put(st, v){ return this.tx(st, 'readwrite', s => s.put(v)); },
  putMany(st, vs){ return this.tx(st, 'readwrite', s => { vs.forEach(v => s.put(v)); }); },
  del(st, k){ return this.tx(st, 'readwrite', s => s.delete(k)); },
  delMany(st, ks){ return this.tx(st, 'readwrite', s => { ks.forEach(k => s.delete(k)); }); },
  all(st){ return this.tx(st, 'readonly', s => s.getAll()); },
  get(st, k){ return this.tx(st, 'readonly', s => s.get(k)); },
  clear(st){ return this.tx(st, 'readwrite', s => s.clear()); }
};

/* =====================================================================
   DATA · objects and their photos (Step 1)
   ===================================================================== */
const PALETTE = ['#F5821F', '#1E9BFF', '#10C08A', '#FF4F87', '#7C5CFF', '#FFB000', '#0EB5C9', '#E8456B', '#4F7BFF', '#22B35E', '#D946EF', '#FF7A45', '#14B8A6', '#6366F1', '#EAB308', '#EC4899'];
const colorFor = i => i < PALETTE.length ? PALETTE[i] : `hsl(${(i*47) % 360} 74% 50%)`;
const Data = {
  classes:[], imgs:new Map(),
  bg(){ return this.classes.find(c => c.bg); },
  byId(id){ return this.classes.find(c => c.id === id); },
  byName(n){ return this.classes.find(c => norm(c.name) === norm(n)); },
  real(){ return this.classes.filter(c => !c.bg); },
  list(id){ if (!this.imgs.has(id)) this.imgs.set(id, []); return this.imgs.get(id); },
  count(id){ return this.imgs.get(id)?.length || 0; },
  total(){ let n = 0; for (const v of this.imgs.values()) n += v.length; return n; },
  ready(){ return this.classes.filter(c => this.count(c.id) >= MIN_PICS); },
  sig(){ return this.ready().map(c => c.id + ':' + this.count(c.id) + (c.gray ? ':g' : '')).join('|'); },
  async load(){
    try {
      this.classes = (await DB.all('classes')).sort((a, b) => (b.bg - a.bg) || (a.at - b.at));
      this.imgs = new Map();
      for (const r of await DB.all('images')) this.list(r.cls).push({id:r.id, cls:r.cls, url:r.url, at:r.at, e:r.e ? dequant(r.e instanceof Int8Array ? r.e : new Int8Array(r.e)) : null, ea:r.ea ? r.ea.map(q => dequant(q instanceof Int8Array ? q : new Int8Array(q))) : null, fe:r.fe ? dequant(r.fe instanceof Int8Array ? r.fe : new Int8Array(r.fe)) : null, ge:r.ge ? r.ge.map(q => dequant(q instanceof Int8Array ? q : new Int8Array(q))) : null, fv:r.fv || 0});
      for (const v of this.imgs.values()) v.sort((a, b) => a.at - b.at);
    } catch (e) { console.warn(e); this.classes = []; }
    if (!this.bg()){ const b = {id:'bg', name:'Nothing / floor', bg:true, color:'#94A3B8', at:0}; this.classes.unshift(b); DB.put('classes', b).catch(() => {}); }
  },
  async add(name){
    name = clean(name).slice(0, 28); if (!name || this.byName(name)) return null;
    const used = new Set(this.classes.map(c => c.color)); let i = 0; while (used.has(colorFor(i))) i++;
    const c = {id:uid(), name, bg:false, color:colorFor(i), at:Date.now()};
    this.classes.push(c); await DB.put('classes', c); return c;
  },
  async rename(id, name){ const c = this.byId(id); name = clean(name).slice(0, 28); if (!c || c.bg || !name) return false; const o = this.byName(name); if (o && o !== c) return false; c.name = name; await DB.put('classes', c); return true; },
  async remove(id){ const c = this.byId(id); if (!c || c.bg) return; const ids = this.list(id).map(x => x.id); this.imgs.delete(id); this.classes = this.classes.filter(x => x !== c); await DB.delMany('images', ids); await DB.del('classes', id); },
  async addImage(cls, url, e){ const r = {id:uid(), cls, url, at:Date.now(), e}; this.list(cls).push(r); await DB.put('images', {id:r.id, cls, url, at:r.at, e:e ? quant(e) : null}); return r; },
  async delImage(cls, id){ const l = this.list(cls), i = l.findIndex(x => x.id === id); if (i >= 0) l.splice(i, 1); await DB.del('images', id); },
  async clearImages(cls){ const ids = this.list(cls).map(x => x.id); this.imgs.set(cls, []); await DB.delMany('images', ids); },
  async saveEmb(list){ await DB.putMany('images', list.map(r => ({id:r.id, cls:r.cls, url:r.url, at:r.at, e:quant(r.e), fv:r.fv || 0, ...(r.ea ? {ea:r.ea.map(quant)} : {}), ...(r.fe ? {fe:quant(r.fe)} : {}), ...(r.ge ? {ge:r.ge.map(quant)} : {})}))); },
  async setProp(id, k, v){ const c = this.byId(id); if (!c) return; c[k] = v; await DB.put('classes', c); }
};

/* =====================================================================
   AI · MobileNet fingerprints (MediaPipe) + KNN
   ===================================================================== */
const AI = {
  ready:false, loading:null, emb:null, sq:null, sqx:null,
  init(){
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        const {FilesetResolver, ImageEmbedder, ObjectDetector} = await import(VISION);
        const vision = await FilesetResolver.forVisionTasks(WASM);
        const o = d => ({baseOptions:{modelAssetPath:EMB_MODEL, delegate:d}, runningMode:'IMAGE', l2Normalize:true, quantize:false});
        try { this.emb = await ImageEmbedder.createFromOptions(vision, o('GPU')); } catch { this.emb = await ImageEmbedder.createFromOptions(vision, o('CPU')); }
        // object finder: draws a tight box around the thing, so the table or floor behind it matters less
        try { const od = d => ({baseOptions:{modelAssetPath:DET_MODEL, delegate:d}, runningMode:'IMAGE', scoreThreshold:.3, maxResults:6});
          try { this.det = await ObjectDetector.createFromOptions(vision, od('GPU')); } catch { this.det = await ObjectDetector.createFromOptions(vision, od('CPU')); }
        } catch (e) { console.warn('Object finder not loaded, using the whole AI box', e); this.det = null; }
        this.sq = document.createElement('canvas'); this.sq.width = this.sq.height = 224; this.sqx = this.sq.getContext('2d', {willReadFrequently:true});
        this.ready = true; renderMode();
      } catch (e) { console.error(e); this.loading = null; toast('Could not load the AI. Check the internet connection, then try again.', 'bad'); }
    })();
    return this.loading;
  },
  embed(src, b, gray){
    this.sqx.filter = 'none'; this.sqx.fillStyle = '#808080'; this.sqx.fillRect(0, 0, 224, 224);
    if (gray) this.sqx.filter = 'grayscale(1) contrast(1.15)';           // colour-free copy: shape and lettering only
    if (b.w){ const k = 208/Math.max(b.w, b.h), dw = b.w*k, dh = b.h*k; this.sqx.drawImage(src, b.x, b.y, b.w, b.h, (224 - dw)/2, (224 - dh)/2, dw, dh); }   // the found object alone, on plain grey
    else this.sqx.drawImage(src, b.x, b.y, b.s, b.s, 0, 0, 224, 224);
    this.sqx.filter = 'none';
    return Float32Array.from(this.emb.embed(this.sq).embeddings[0].floatEmbedding);
  },
  /* everything the object finder sees in a picture: [{x,y,w,h,s,label}] in the picture's pixels */
  objects(src){
    if (!this.det) return [];
    try { return (this.det.detect(src).detections || []).map(d => ({x:d.boundingBox.originX, y:d.boundingBox.originY, w:d.boundingBox.width, h:d.boundingBox.height, s:d.categories?.[0]?.score || 0, label:d.categories?.[0]?.categoryName || ''})); }
    catch (e) { console.warn(e); return []; }
  }
};
/* the found object inside box b: its own rectangle (w, h) plus a square around it (s) for drawing; null = nothing clear, use the whole box */
const SKIP_LABELS = new Set(['person', 'dining table', 'bed', 'couch']);
function focusIn(dets, b, W, H){
  let best = null; const A = b.s*b.s;
  for (const d of dets){
    if (SKIP_LABELS.has(d.label)) continue;
    const cx = d.x + d.w/2, cy = d.y + d.h/2, a = d.w*d.h;
    if (cx < b.x || cx > b.x + b.s || cy < b.y || cy > b.y + b.s || a < A*.04 || a > A*1.1) continue;
    if (!best || d.s > best.s) best = d;
  }
  if (!best) return null;
  const p = .06, x = clamp(best.x - best.w*p, 0, W - 2), y = clamp(best.y - best.h*p, 0, H - 2), w = Math.min(W - x, best.w*(1 + 2*p)), h = Math.min(H - y, best.h*(1 + 2*p));
  const s = clamp(Math.max(w, h), 40, Math.min(W, H)), cx = x + w/2, cy = y + h/2;
  return {x, y, w, h, s, sx:clamp(cx - s/2, 0, W - s), sy:clamp(cy - s/2, 0, H - s), label:best.label};
}
/* training variations of each photo: zoom in (object bigger, less background), off-centre, mirror, darker, brighter */
const AUG = [{z:.72}, {z:.52}, {z:.72, dx:-.1, dy:.08}, {flip:1}, {f:'brightness(.7) contrast(1.15)'}, {f:'brightness(1.25) saturate(.8)', z:.85}];
function augEmbeds(im, cv, cx, gray){
  const W = im.naturalWidth || 224, H = im.naturalHeight || 224;
  return AUG.map(a => {
    const z = a.z || 1, sw = W*z, sh = H*z, sx = clamp((W - sw)/2 + (a.dx || 0)*W, 0, W - sw), sy = clamp((H - sh)/2 + (a.dy || 0)*H, 0, H - sh);
    cx.save(); cx.filter = a.f || 'none';
    if (a.flip){ cx.translate(224, 0); cx.scale(-1, 1); }
    cx.drawImage(im, sx, sy, sw, sh, 0, 0, 224, 224); cx.restore();
    return AI.embed(cv, {x:0, y:0, s:224}, gray);
  });
}
/* KNN on cosine similarity over a model {cls, E (n×1024), ci, n} */
function classifyWith(M, e, strict=1, eg=null){
  if (!M || !M.n) return null;
  const K = 7, C = M.cls.length, mx = new Float32Array(C).fill(-1), top = [], E = M.E;
  for (let i = 0; i < M.n; i++){
    const v = M.g && M.g[i] ? eg : e; if (!v) continue;
    let d = 0; const o = i*1024; for (let j = 0; j < 1024; j++) d += v[j]*E[o + j];
    const c = M.ci[i]; if (d > mx[c]) mx[c] = d;
    if (top.length < K){ top.push([d, c]); top.sort((a, b) => b[0] - a[0]); }
    else if (d > top[K-1][0]){ top[K-1] = [d, c]; top.sort((a, b) => b[0] - a[0]); }
  }
  if (!top.length) return null;
  const d0 = top[0][0], vote = new Float32Array(C); let tot = 0;
  for (const [d, c] of top){ const w = Math.exp(12*(d - d0)); vote[c] += w; tot += w; }
  const list = [...vote].map((w, c) => ({c:M.cls[c], p:w/tot})).filter(x => x.p > .005).sort((a, b) => b.p - a.p);
  const t = list[0], ti = M.cls.indexOf(t.c), bi = M.cls.findIndex(c => c.bg), bgMx = bi >= 0 ? mx[bi] : -1, m = mx[ti];
  if (t.c.bg) return {c:null, why:'Only floor / background in view', list};
  if (t.p < .6) return {c:null, why:'Not sure which object', list};
  if (m < [.55, .62, .7][strict] || (bgMx > -1 && m - bgMx < .03)) return {c:null, why:'Not close enough to anything trained', list};
  let m2 = bgMx; for (let c = 0; c < C; c++) if (c !== ti && mx[c] > m2) m2 = mx[c];
  if (bgMx < 0 && m - m2 < [.004, .008, .015][strict]) return {c:null, why:'Looks like more than one object. Add “Nothing / floor” photos', list};
  return {c:t.c, conf:clamp(t.p*clamp((m - Math.max(bgMx, m2 - .05, .3))*4 + .55, .5, 1), 0, 1), list};
}

/* =====================================================================
   BRAIN · the trained model (Step 2)
   ===================================================================== */
const S = Object.assign({hornVol:80, team:'', blePrefix:'Cogno', strict:1, zone:70, trim:0, turn:70, speed:50, rot:false, mirror:false, flip:false, assist:true, practice:false, scan:'wide', qeSecs:.7, swapLR:false, invL:false, invR:false, backSteer:false, pwmL:100, pwmR:100}, LS.get('settings', {}));
const saveS = () => LS.set('settings', S);
const Brain = {
  model:null, running:false, sent:null,
  stale(){ return !!this.model && this.model.sig !== Data.sig(); },
  async load(){
    try { const r = await DB.get('kv', 'model'); if (r?.v){ const v = r.v, E = new Float32Array(v.n*1024), q = new Int8Array(v.E); for (let i = 0; i < v.n; i++) E.set(dequant(q.subarray(i*1024, i*1024 + 1024)), i*1024); this.model = {...v, E, ci:new Int16Array(v.ci), g:v.g ? new Uint8Array(v.g) : null}; } } catch (e) { console.warn(e); }
  },
  async save(){
    const M = this.model, q = new Int8Array(M.n*1024);
    for (let i = 0; i < M.n; i++) q.set(quant(M.E.subarray(i*1024, i*1024 + 1024)), i*1024);
    await DB.put('kv', {k:'model', v:{sig:M.sig, at:M.at, acc:M.acc, cls:M.cls, n:M.n, E:q.buffer, ci:M.ci.buffer, g:M.g ? M.g.buffer : null, per:M.per, conf:M.conf}});
  },
  classify(e, eg){ return classifyWith(this.model, e, S.strict, eg); },
  hasGray(){ return !!this.model?.g?.some?.(x => x); },
  async train(){
    if (this.running) return;
    const cls = Data.ready(), objs = cls.filter(c => !c.bg);
    if (objs.length < 2){ toast(`Collect at least ${MIN_PICS} photos for 2 objects first`, 'warn'); return; }
    /* without "Nothing / floor" photos the AI has never seen an empty floor, so every view looks like the closest object (e.g. Zone2 everywhere) */
    if (!cls.some(c => c.bg)){ toast(`First take ${MIN_PICS}+ photos for “Nothing / floor”: empty floor, walls and other places where no object is. Otherwise the robot thinks every place is an object.`, 'warn'); selectObj('bg'); Page.set('collect'); return; }
    this.running = true; renderTrain(); setPipe(0); tLog('Loading the AI…'); $('#tBar').style.width = '3%';
    await AI.init(); if (!AI.ready){ this.running = false; renderTrain(); return; }
    try {
      // 1 read photos
      const all = cls.flatMap(c => Data.list(c.id)); $('#ps0').textContent = all.length + ' photos'; await sleep(350);
      // 2 features
      //   each photo plus zoomed-in, mirrored and darker / brighter copies, so the AI learns the object, not the table it stood on
      setPipe(1); const grayIds = new Set(cls.filter(c => c.gray).map(c => c.id));
      const todo = all.filter(r => !r.e || !r.ea || r.fv !== FV || (grayIds.has(r.cls) && !r.ge)), cv = document.createElement('canvas'); cv.width = cv.height = 224; const cx = cv.getContext('2d');
      const full = {x:0, y:0, s:224};
      for (let i = 0; i < todo.length; i++){
        const r = todo[i], im = new Image(); im.src = r.url; await im.decode();
        cx.drawImage(im, 0, 0, 224, 224); r.e = AI.embed(cv, full);
        const fb = focusIn(AI.objects(cv), full, 224, 224); r.fe = fb ? AI.embed(cv, fb) : null;     // the object alone
        r.ea = augEmbeds(im, cv, cx);
        if (grayIds.has(r.cls)){ cx.drawImage(im, 0, 0, 224, 224); r.ge = [AI.embed(cv, full, true), ...(fb ? [AI.embed(cv, fb, true)] : []), ...augEmbeds(im, cv, cx, true)]; } else r.ge = null;
        r.fv = FV;
        if (i % 4 === 3 || i === todo.length - 1){ $('#tBar').style.width = (5 + 70*(i + 1)/todo.length) + '%'; tLog(`Fingerprinting photo ${i + 1} of ${todo.length} (object finder + ${AUG.length} variations each)`); $('#ps1').textContent = `${i + 1}/${todo.length}`; await sleep(0); }
      }
      if (todo.length) await Data.saveEmb(todo); else { $('#ps1').textContent = 'cached'; $('#tBar').style.width = '75%'; await sleep(300); }
      // 3 learn
      setPipe(2); tLog('Building the memory of every object…'); await sleep(350);
      const mcls = cls.map(c => ({id:c.id, name:c.name, color:c.color, bg:!!c.bg, gray:!!c.gray, text:c.text || ''}));
      const vecs = r => [...[r.e, r.fe, ...(r.ea || [])].filter(Boolean).map(v => [v, 0]), ...(grayIds.has(r.cls) && r.ge ? r.ge.map(v => [v, 1]) : [])];
      const groups = all.map(r => ({c:cls.findIndex(x => x.id === r.cls), r, v:vecs(r)}));
      /* a zoomed-in or object-only copy that ends up looking like plain floor (or like another object) teaches the AI
         "any floor = this object". Keep a copy only if it still looks more like its own photo than like any other class's photos. */
      const dot = (a, b) => { let d = 0; for (let j = 0; j < 1024; j++) d += a[j]*b[j]; return d; };
      let dropped = 0;
      for (const x of groups){
        const own = x.r.e, others = groups.filter(o => o.c !== x.c);
        x.v = x.v.filter(([v, gg]) => {
          if (v === own || gg) return true;
          const mine = dot(v, own); let best = -1;
          for (const o of others){ const d = dot(v, o.r.e); if (d > best){ best = d; if (best >= mine) break; } }
          if (best < mine) return true; dropped++; return false;
        });
      }
      if (dropped) tLog(`Skipped ${dropped} zoomed copies that looked like plain floor or another object`);
      const pack = G => { const n = G.reduce((t, x) => t + x.v.length, 0), E = new Float32Array(n*1024), ci = new Int16Array(n), g = new Uint8Array(n); let k = 0; for (const x of G) for (const [v, gg] of x.v){ E.set(v, k*1024); ci[k] = x.c; g[k] = gg; k++; } return {cls:mcls, E, ci, g, n}; };
      const FULL = pack(groups), n = FULL.n;
      $('#ps2').textContent = `${n} samples`; $('#tBar').style.width = '82%';
      // 4 test on hidden 20% of the photos (all copies of a hidden photo are left out)
      setPipe(3); tLog('Testing on photos it has never seen…');
      const trG = [], teG = [];
      for (let c = 0; c < cls.length; c++){ const gs = groups.filter(x => x.c === c).sort(() => Math.random() - .5), nt = Math.max(1, Math.round(gs.length*.2)); gs.forEach((x, j) => (j < nt ? teG : trG).push(x)); }
      const TM = pack(trG); let ok = 0; const per = mcls.map(() => [0, 0]), conf = {};
      for (let k = 0; k < teG.length; k++){
        const x = teG[k], ge = x.r.ge ? x.r.ge[x.r.fe ? 1 : 0] : null, r = classifyWith(TM, x.r.fe || x.r.e, 0, ge), real = x.c, got = r?.list?.[0] ? mcls.indexOf(r.list[0].c) : -1;
        per[real][1]++; if (got === real){ ok++; per[real][0]++; } else if (got >= 0){ const key = mcls[real].name + ' → ' + mcls[got].name; conf[key] = (conf[key] || 0) + 1; }
        if (k % 30 === 29){ $('#tBar').style.width = (82 + 16*k/teG.length) + '%'; await sleep(0); }
      }
      const te = teG;
      const acc = te.length ? ok/te.length : 0;
      $('#ps3').textContent = `${ok}/${te.length} right`; $('#tBar').style.width = '100%'; setPipe(4);
      this.model = {sig:Data.sig(), at:Date.now(), acc, cls:mcls, n, E:FULL.E, ci:FULL.ci, g:FULL.g.some(x => x) ? FULL.g : null, per, conf};
      await this.save(); this.sent = null;
      tLog(`Done: ${Math.round(acc*100)}% accuracy on ${te.length} hidden photos.`);
      toast(`Model trained · ${Math.round(acc*100)}% accurate`, 'ok');
      renderResults(true);
    } catch (e) { console.error(e); toast('Training failed: ' + e.message, 'bad'); tLog('Training failed. Check the photos and try again.'); }
    this.running = false; renderTrain(); renderStepper();
  },
  async send(){
    const M = this.model; if (!M){ toast('Train the model first', 'warn'); return; }
    if (!Link.conn?.open){ toast('Connect the robot camera first', 'warn'); openPair(); return; }
    const q = new Int8Array(M.n*1024); for (let i = 0; i < M.n; i++) q.set(quant(M.E.subarray(i*1024, i*1024 + 1024)), i*1024);
    $('#sendCard').classList.add('sending'); $('#sendBtn').disabled = true; $('#sendBtn').innerHTML = '<i class="spin"></i>Sending'; $('#sendTxt').textContent = `Sending ${M.cls.length} objects, ${M.n} samples…`;
    const ack = new Promise((res, rej) => { Link.onAck = res; setTimeout(() => rej(new Error('The phone did not answer')), 25000); });
    try {
      Link.send({t:'model', at:M.at, acc:M.acc, cls:M.cls, n:M.n, E:q.buffer, ci:M.ci.buffer.slice(0), g:M.g ? M.g.buffer.slice(0) : null});
      const a = await ack; this.sent = {at:M.at, when:Date.now(), n:a.n};
      toast('Model is on the robot camera', 'ok'); confettiSmall();
    } catch (e) { toast('Send failed: ' + e.message, 'bad'); }
    Link.onAck = null; $('#sendCard').classList.remove('sending'); renderSend();
  }
};
function setPipe(k){ $$('#pipe .pst').forEach((p, i) => { p.classList.toggle('run', i === k); p.classList.toggle('done', i < k); }); }
function tLog(t){ $('#tLog').textContent = t; }
