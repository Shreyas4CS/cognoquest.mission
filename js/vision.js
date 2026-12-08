'use strict';
/* Cogno AI-Vision Mission · sign text reading and the AI engine loop */
/* =====================================================================
   TEXT · reads words on signs (Tesseract), so a HOSPITAL sign is found
   by its word in any colour. Loads the first time a word is set.
   ===================================================================== */
const loadScript = src => new Promise((res, rej) => { const el = document.createElement('script'); el.src = src; el.onload = res; el.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(el); });
const normT = t => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function lev(a, b){ const m = a.length, n = b.length; if (!m) return n; if (!n) return m; let p = Array.from({length:n + 1}, (_, j) => j); for (let i = 1; i <= m; i++){ const q = [i]; for (let j = 1; j <= n; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } return p[n]; }
/* does the text t contain the word k? allows 1 wrong letter (2 for long words) */
function textHas(t, k){
  if (!t || !k || t.length < k.length - 1) return false;
  if (t.includes(k)) return true;
  const tol = k.length >= 8 ? 2 : k.length >= 4 ? 1 : 0; if (!tol) return false;
  for (let L = k.length - 1; L <= k.length + 1; L++) for (let i = 0; i + L <= t.length; i++) if (lev(t.slice(i, i + L), k) <= tol) return true;
  return false;
}
/* black-and-white letters for the reader: each pixel is compared with its neighbourhood, so the sign's colour
   (pink, yellow, blue…) doesn't matter. light = true looks for white letters on a dark sign */
function binarize(x, W, H, light){
  const im = x.getImageData(0, 0, W, H), d = im.data, n = W*H, L = new Uint8ClampedArray(n), I = new Float64Array((W + 1)*(H + 1));
  for (let i = 0, p = 0; i < n; i++, p += 4) L[i] = (d[p]*77 + d[p + 1]*150 + d[p + 2]*29) >> 8;
  for (let y = 0; y < H; y++){ let rs = 0; for (let xx = 0; xx < W; xx++){ rs += L[y*W + xx]; I[(y + 1)*(W + 1) + xx + 1] = I[y*(W + 1) + xx + 1] + rs; } }
  const r = Math.max(8, Math.round(Math.min(W, H)/16)), C = 20;
  for (let y = 0; y < H; y++){ const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
    for (let xx = 0; xx < W; xx++){ const x0 = Math.max(0, xx - r), x1 = Math.min(W, xx + r + 1), a = (y1 - y0)*(x1 - x0);
      const m = (I[y1*(W + 1) + x1] - I[y0*(W + 1) + x1] - I[y1*(W + 1) + x0] + I[y0*(W + 1) + x0])/a, v = L[y*W + xx];
      L[y*W + xx] = (light ? v > m + C : v < m - C) ? 1 : 0; } }
  // tidy up: drop dust specks and hollow frames (a sign's border), which confuse the reader
  const lab = new Int32Array(n), st = new Int32Array(n), big = W*H*.02, comps = [];
  for (let i = 0, id = 0; i < n; i++){
    if (!L[i] || lab[i]) continue; id++; let sp = 0, cnt = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; st[sp++] = i; lab[i] = id; const list = [];
    while (sp){ const q = st[--sp], qx = q % W, qy = (q - qx)/W; list.push(q); cnt++; if (qx < x0) x0 = qx; if (qx > x1) x1 = qx; if (qy < y0) y0 = qy; if (qy > y1) y1 = qy;
      if (qx > 0 && L[q - 1] && !lab[q - 1]){ lab[q - 1] = id; st[sp++] = q - 1; } if (qx < W - 1 && L[q + 1] && !lab[q + 1]){ lab[q + 1] = id; st[sp++] = q + 1; }
      if (qy > 0 && L[q - W] && !lab[q - W]){ lab[q - W] = id; st[sp++] = q - W; } if (qy < H - 1 && L[q + W] && !lab[q + W]){ lab[q + W] = id; st[sp++] = q + W; } }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (cnt < 14 || (bw*bh > big && cnt/(bw*bh) < .22) || bh > H*.6){ for (const q of list) L[q] = 0; continue; }
    comps.push({x0, x1, y0, y1, a:bw*bh, list});
  }
  for (const c of comps) if (c.a > big && comps.filter(o => o !== c && o.x0 > c.x0 && o.x1 < c.x1 && o.y0 > c.y0 && o.y1 < c.y1).length >= 2) for (const q of c.list) L[q] = 0;   // a frame with letters inside
  for (let i = 0, p = 0; i < n; i++, p += 4) d[p] = d[p + 1] = d[p + 2] = L[i] ? 0 : 255;
  x.putImageData(im, 0, 0);
}
const OCR = {
  w:null, loading:null, busy:false, lastT:0, hit:null, cv:null, light:false,
  keys(){ return Data.classes.filter(c => !c.bg && normT(c.text).length >= 2).map(c => ({id:c.id, k:normT(c.text)})); },
  ensure(){
    if (this.w) return Promise.resolve(true);
    if (!this.loading) this.loading = (async () => {
      if (!window.Tesseract) await loadScript(OCR_JS);
      const w = await Tesseract.createWorker('eng');
      await w.setParameters({tessedit_pageseg_mode:'11', tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 '});
      this.w = w; return true;
    })().catch(e => { console.warn(e); this.loading = null; toast('Could not load the text reader. Check the internet connection.', 'bad'); return false; });
    return this.loading;
  },
  /* words (and whole lines) found in a picture, in that picture's pixels */
  async read(src){
    const {data} = await this.w.recognize(src);
    const words = (data.words || []).filter(w => w.confidence > 40 && normT(w.text).length >= 2).map(w => ({t:normT(w.text), b:w.bbox}));
    const lines = (data.lines || []).map(l => ({t:normT(l.text), b:l.bbox})).filter(l => l.t.length >= 2);
    return [...words, ...lines];
  },
  match(found, keys){ for (const {id, k} of keys) for (const f of found) if (textHas(f.t, k)) return {id, k, f}; return null; },
  fresh(){ return this.hit && performance.now() - this.hit.t < 1300 ? this.hit : null; },
  /* about twice a second: read the strip the AI boxes cover (made bigger and grey for the reader) */
  tick(f){
    const now = performance.now(); if (this.busy || now - this.lastT < 450) return;
    if (!this.w){ this.ensure(); return; }
    this.busy = true; this.lastT = now;
    const z = scanZone(f.width, f.height), k = 2, y0 = z.y, h = z.s, W = f.width;
    const cv = this.cv || (this.cv = document.createElement('canvas')); cv.width = W*k; cv.height = h*k;
    const x = cv.getContext('2d', {willReadFrequently:true}); x.drawImage(f, 0, y0, W, h, 0, 0, W*k, h*k);
    this.light = !this.light; binarize(x, cv.width, cv.height, this.light);              // every other look: white letters on a dark sign
    this.read(cv).then(found => {
      const m = this.match(found, this.keys());
      if (m){ const b = m.f.b, bw = (b.x1 - b.x0)/k, bh = (b.y1 - b.y0)/k, s = clamp(Math.max(bw, bh)*1.4, 40, z.s), cx = b.x0/k + bw/2, cy = y0 + b.y0/k + bh/2;
        this.hit = {cid:m.id, word:m.k, t:performance.now(), box:{x:clamp(cx - s/2, 0, f.width - s), y:clamp(cy - s/2, 0, f.height - s), s}}; }
    }).catch(e => console.warn(e)).finally(() => { this.busy = false; });
  },
  /* Collect page: find the word printed on an object from its photos */
  async fromPhotos(c){
    if (!(await this.ensure())) return null;
    const l = Data.list(c.id), pick = l.filter((_, i) => i % Math.max(1, Math.floor(l.length/8)) === 0).slice(0, 8), cnt = {};
    const cv = document.createElement('canvas'); cv.width = cv.height = 448; const x = cv.getContext('2d', {willReadFrequently:true});
    for (const r of pick){
      const im = new Image(); im.src = r.url; await im.decode(); const words = [];
      for (const light of [false, true]){ x.drawImage(im, 0, 0, 448, 448); binarize(x, 448, 448, light); words.push(...await this.read(cv)); }
      const seen = new Set(words.map(w => w.t).filter(t => t.length >= 3 && t.length <= 16 && /[A-Z]/.test(t)));
      for (const t of seen) cnt[t] = (cnt[t] || 0) + 1;
    }
    const best = Object.entries(cnt).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0];
    return best ? {word:best[0], n:best[1], of:pick.length} : null;
  }
};

/* =====================================================================
   ENGINE · frame → AI → steady filter (+ QR scanning)
   ===================================================================== */
const Engine = {
  res:null, cur:null, cand:{id:null, n:0}, unk:0, fps:0, frames:0, fpsT:0, qr:null, qrN:0, lastQR:'', lastQRT:0,
  reset(){ this.res = null; this.cur = null; this.cand = {id:null, n:0}; this.unk = 0; this.qr = null; renderDet(); },
  async loop(){
    while (true){
      const t0 = performance.now();
      if (View.cur === 'app' && Source.kind !== 'none'){ try { this.step(); } catch (e) { console.warn(e); } }
      await sleep(Math.max(10, 85 - (performance.now() - t0)));
    }
  },
  step(){
    const f = grab(); if (!f) return;
    const W = f.width, H = f.height;
    if (window.jsQR && Page.cur === 'mission' && Mission.scanning() && (++this.qrN % 3 === 0)){
      const q = jsQR(pctx.getImageData(0, 0, W, H).data, W, H, {inversionAttempts:'attemptBoth'});
      if (q?.data){ this.qr = {loc:q.location, t:performance.now()}; const now = Date.now(); if (q.data !== this.lastQR || now - this.lastQRT > 4000){ this.lastQR = q.data; this.lastQRT = now; Mission.onQR(q.data); } }
    }
    if (AI.ready && Brain.model && Page.cur !== 'collect'){
      const hit = classifyBoxes((e, eg) => Brain.classify(e, eg), f, scanBoxes(W, H), Brain.hasGray()); let r = hit.r, box = hit.b;
      if (OCR.keys().length){ OCR.tick(f); const t = OCR.fresh(), mc = t && Brain.model.cls.find(c => c.id === t.cid);   // a word on the sign wins, whatever its colour
        if (mc){ r = {c:mc, conf:.97, list:[{c:mc, p:1}], text:t.word}; box = t.box; } }
      this.res = r; this.box = box;
      if (r?.c){ this.unk = 0; this.cand = this.cand.id === r.c.id ? {id:r.c.id, n:this.cand.n + 1} : {id:r.c.id, n:1}; if (this.cand.n >= 3) this.cur = r.c; }
      else { this.cand = {id:null, n:0}; if (++this.unk >= 2) this.cur = null; }
      if (this.cur && Mission.state === 'run' && Mission.m?.cap === 'auto') Mission.autoCapture();
      if (Rules.active()) Rules.onFrame();
    } else { this.res = null; this.cur = null; }
    this.frames++; const now = performance.now();
    if (now - this.fpsT > 1000){ this.fps = Math.round(this.frames*1000/(now - this.fpsT)); this.frames = 0; this.fpsT = now; $('#pFps').textContent = this.fps + ' fps'; }
    renderDet(); renderPreds(); if (Page.cur === 'rules') renderRuleLive();
  }
};
