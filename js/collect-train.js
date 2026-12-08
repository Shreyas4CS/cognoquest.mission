'use strict';
/* Cogno AI-Vision Mission · collect (Step 1) and train (Step 4) */
/* =====================================================================
   COLLECT (Step 1)
   ===================================================================== */
let selId = LS.get('sel', null);
const Shoot = {
  on:false, t:0, n:0, btn:null,
  start(btn){
    const c = Data.byId(selId); if (!c){ toast('Add or pick an object first', 'warn'); return; }
    if (Source.kind === 'none'){ toast('Turn on a camera first: laptop or robot camera', 'warn'); return; }
    if (Data.count(c.id) >= MAX_PICS){ toast(`${c.name} already has ${MAX_PICS} photos`, 'warn'); return; }
    this.on = true; this.n = 0; this.btn = btn || $('#capBtn'); this.btn?.classList.add('on');
    this.one(); this.t = setInterval(() => this.one(), 200); renderMode();
  },
  async one(){
    const c = Data.byId(selId), f = grab(); if (!c || !f) return;
    if (Data.count(c.id) >= MAX_PICS){ this.stop(); return; }
    // the rectangle the student drew, fitted into the AI's 224 × 224 square on plain grey (never stretched)
    const b = zoneBox(f.width, f.height), cv = document.createElement('canvas'); cv.width = cv.height = 224;
    const cx = cv.getContext('2d'), k = 224/Math.max(b.w, b.h), dw = b.w*k, dh = b.h*k;
    cx.fillStyle = '#808080'; cx.fillRect(0, 0, 224, 224); cx.drawImage(f, b.x, b.y, b.w, b.h, (224 - dw)/2, (224 - dh)/2, dw, dh);
    const url = cv.toDataURL('image/jpeg', .85), e = AI.ready ? AI.embed(cv, {x:0, y:0, s:224}) : null;
    const r = await Data.addImage(c.id, url, e); this.n++;
    addGalleryItem(r, true); renderSelCount();
  },
  stop(){
    if (!this.on) return; this.on = false; clearInterval(this.t); this.btn?.classList.remove('on');
    renderObjects(); renderStepper(); renderMode();
  }
};
function renderCollect(){ renderOffList(); renderSel(); renderObjects(); }
function renderOffList(){
  const off = LS.get('adm.objects', []).filter(n => !Data.byName(n));
  $('#offWrap').hidden = !off.length;
  $('#offList').innerHTML = off.slice(0, 80).map(n => `<button data-off="${esc(n)}">+ ${esc(n)}</button>`).join('') + (off.length > 1 ? `<button data-offall style="background:var(--ink);color:#fff;border-style:solid">Add all ${off.length}</button>` : '');
}
function renderObjects(){
  const real = Data.real(), all = [Data.bg(), ...real];
  $('#oCount').textContent = `${real.length} object${real.length === 1 ? '' : 's'}`;
  $('#cTotal').textContent = `${Data.total()} photos`;
  $('#objList').innerHTML = all.map(c => {
    const n = Data.count(c.id), last = Data.list(c.id).at(-1), lv = n >= GOOD_PICS ? 'ok' : n >= MIN_PICS ? 'mid' : '';
    return `<button class="obj${c.bg ? ' bg' : ''}${c.id === selId ? ' sel' : ''}" data-id="${c.id}" style="--c:${c.color}"><span class="th">${last ? `<img src="${last.url}" alt="">` : icon(c.bg ? 'i-eye' : 'i-cam')}</span><span style="min-width:0"><b>${esc(c.name)}</b><small><i class="${lv}"></i>${n} photo${n === 1 ? '' : 's'}</small></span></button>`;
  }).join('');
  renderNext();
}
function renderSel(){
  const c = Data.byId(selId), box = $('#selCard');
  if (!c){ box.innerHTML = `<div class="pb" style="padding:1.6rem;text-align:center"><b style="font-family:var(--f-d);font-size:1.2rem">No object selected</b><p class="hint" style="margin-top:.3rem">Add an object above, or pick one from the list below.</p></div>`; return; }
  box.style.setProperty('--c', c.color);
  box.innerHTML = `<div class="selhead"><span class="sw"></span><input id="selName" value="${esc(c.name)}" maxlength="28" ${c.bg ? 'readonly' : ''} aria-label="Object name"><div class="row">
      <button class="ibtn" id="selUp" title="Upload photos">${icon('i-img')}</button>${c.bg ? '' : `<button class="ibtn danger" id="selDel" title="Delete object">${icon('i-trash')}</button>`}</div></div>
    <div class="capzone"><button class="capbtn" id="capBtn" title="Click for one photo, hold for a burst (or hold C)"></button>
      <div class="capinfo grow"><b id="selCount">0</b><small id="selHint"></small><div class="meter"><i id="selMeter"></i></div></div>
      <button class="btn btn--sm btn--ghost" id="selClear">Clear photos</button></div>
    ${c.bg ? '<p class="hint" style="padding:0 1.15rem .8rem">Photos of things that are <b>not</b> objects: empty track, walls, the QR cards. This stops the robot from guessing.</p>' : `<div class="aiopts">
      <p class="hint">${icon('i-sparkle')}<span>Take photos in <b>2 or 3 different places</b> (table, floor, the track), so the AI learns the object, not what is behind it.</span></p>
      <div class="tgrow"><span><b>Ignore colour</b><small>Learn the shape only: a pink one and a yellow one count as the same.</small></span><button class="toggle ${c.gray ? 'on' : ''}" id="selGray" role="switch" aria-checked="${c.gray ? 'true' : 'false'}" aria-label="Ignore colour"></button></div>
      <div class="txtopt"><label for="selText"><b>Read text</b><small>Is there a word on it, like HOSPITAL? Type it. The robot then also finds it by the word, in any colour.</small></label>
        <div class="row"><input class="inp" id="selText" maxlength="24" placeholder="e.g. HOSPITAL" value="${esc(c.text || '')}" autocomplete="off" spellcheck="false"><button class="btn btn--sm" id="selFind" title="Look for a word in this object's photos">${icon('i-eye')}Find in photos</button></div></div>
    </div>`}
    <div class="gallery" id="gallery"></div>`;
  const g = $('#gallery'), l = Data.list(c.id);
  g.innerHTML = l.length ? '' : '<div class="gempty">No photos yet. Hold the shutter while the camera looks at the object.</div>';
  [...l].reverse().forEach(r => addGalleryItem(r, false));
  renderSelCount();
}
function addGalleryItem(r, fresh){
  const g = $('#gallery'); if (!g || r.cls !== selId) return;
  g.querySelector('.gempty')?.remove();
  const d = document.createElement('div'); d.className = 'gi'; d.dataset.id = r.id; d.innerHTML = `<img src="${r.url}" alt=""><button title="Delete photo">${icon('i-x')}</button>`;
  fresh ? g.prepend(d) : g.appendChild(d);
}
function renderSelCount(){
  const c = Data.byId(selId); if (!c || !$('#selCount')) return;
  const n = Data.count(c.id); $('#selCount').textContent = n;
  $('#selHint').textContent = n < MIN_PICS ? `photos · ${MIN_PICS - n} more to train` : n < GOOD_PICS ? `photos · aim for ${GOOD_PICS}+ from many angles` : 'photos · great!';
  $('#selMeter').style.width = Math.min(100, n/GOOD_PICS*100) + '%';
  $('#cTotal').textContent = `${Data.total()} photos`;
}
async function selectObj(id){ if (Shoot.on) Shoot.stop(); selId = id; LS.set('sel', id); renderSel(); $$('#objList .obj').forEach(o => o.classList.toggle('sel', o.dataset.id === id)); renderDet(); }
async function addObj(name){ const c = await Data.add(name); if (!c){ if (clean(name)) toast('That object already exists', 'warn'); return null; } return c; }
const Upload = {
  open(){ if (!selId) return; $('#upFile').value = ''; $('#upFile').click(); },
  async files(list){
    const c = Data.byId(selId); if (!c || !list.length) return;
    let n = 0; toast(`Adding ${list.length} photo${list.length > 1 ? 's' : ''}…`);
    for (const file of list){
      if (Data.count(c.id) >= MAX_PICS) break;
      try {
        const url = URL.createObjectURL(file), im = new Image(); im.src = url; await im.decode(); URL.revokeObjectURL(url);
        const s = Math.min(im.width, im.height)*.92, cv = document.createElement('canvas'); cv.width = cv.height = 224;
        cv.getContext('2d').drawImage(im, (im.width - s)/2, (im.height - s)/2, s, s, 0, 0, 224, 224);
        const r = await Data.addImage(c.id, cv.toDataURL('image/jpeg', .85), AI.ready ? AI.embed(cv, {x:0, y:0, s:224}) : null); addGalleryItem(r, true); n++;
      } catch (e) { console.warn(e); }
    }
    renderSelCount(); renderObjects(); renderStepper(); toast(n ? `${c.name}: +${n} photos` : 'No photos could be read', n ? 'ok' : 'bad');
  }
};

/* =====================================================================
   TRAIN (Step 2) render
   ===================================================================== */
function renderTrain(){
  const ready = Data.ready(), objs = ready.filter(c => !c.bg), M = Brain.model;
  $('#dsObj').textContent = objs.length; $('#dsImg').textContent = ready.reduce((a, c) => a + Data.count(c.id), 0);
  $('#dsAcc').textContent = M ? Math.round(M.acc*100) + '%' : '—';
  const few = Data.real().filter(c => Data.count(c.id) < MIN_PICS), weak = Data.real().filter(c => Data.count(c.id) >= MIN_PICS && Data.count(c.id) < 15);
  $('#dsWarn').innerHTML = [
    ...few.slice(0, 6).map(c => `<span class="tag bad">${esc(c.name)}: ${Data.count(c.id)}/${MIN_PICS} photos, skipped</span>`),
    ...weak.slice(0, 4).map(c => `<span class="tag warn">${esc(c.name)}: few photos</span>`),
    Data.count('bg') < MIN_PICS ? '<span class="tag warn">Add floor / background photos for fewer false guesses</span>' : ''
  ].join('');
  const tag = $('#trTag'); tag.className = 'tag ' + (!M ? '' : Brain.stale() ? 'warn' : 'ok'); tag.textContent = !M ? 'Not trained' : Brain.stale() ? 'Data changed · retrain' : 'Model ready';
  const b = $('#trainBtn'), need = objs.length < 2; b.disabled = Brain.running || need;
  b.innerHTML = Brain.running ? '<i class="spin"></i>Training…' : icon(need ? 'i-lock' : 'i-brain') + (need ? `Need ${2 - objs.length} more object${2 - objs.length === 1 ? '' : 's'} to train` : M ? 'Train again' : 'Train model');
  if (!Brain.running){
    if (need){
      const short = few.map(c => `${c.name} (${Data.count(c.id)}/${MIN_PICS})`).slice(0, 3).join(', ');
      tLog(`Training needs at least 2 objects with ${MIN_PICS}+ photos each. Ready now: ${objs.length}.` + (short ? ` Add more photos to: ${short}.` : ' Go to Step 1 · Collect data and add objects.'));
    } else if (!M) tLog(`Ready: ${objs.length} objects. Press Train model.`);
  }
  if (!Brain.running && !M){ setPipe(-1); $('#tBar').style.width = '0'; }
  if (M && !Brain.running && $('#resPanel').hidden) renderResults(false);
  renderSend(); renderNext();
}
function renderResults(animate){
  const M = Brain.model; if (!M) return;
  $('#resPanel').hidden = false;
  const per = M.cls.map((c, i) => ({c, a:M.per?.[i]?.[1] ? M.per[i][0]/M.per[i][1] : 1})).sort((a, b) => a.a - b.a);
  const conf = Object.entries(M.conf || {}).sort((a, b) => b[1] - a[1]).slice(0, 5);
  $('#resBox').innerHTML = `<div class="acc"><div class="ring"><svg viewBox="0 0 120 120"><circle class="tr" cx="60" cy="60" r="50"/><circle class="vl" id="accRing" cx="60" cy="60" r="50" pathLength="100"/></svg><div><span><b id="accVal">0%</b><small>ACCURACY</small></span></div></div>
    <div><p class="hint">Trained on <b>${M.n}</b> photos of <b>${M.cls.length}</b> classes · ${new Date(M.at).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</p>
    ${conf.length ? `<div class="confs">${conf.map(([k, n]) => `<div>${icon('i-warn')}${esc(k)}<span class="mono" style="margin-left:auto">${n}×</span></div>`).join('')}</div>` : '<p class="hint" style="margin-top:.5rem;color:var(--mint-d)"><b>No mix-ups</b> on the hidden photos. Nice data!</p>'}</div></div>
    <div class="pcl">${per.map(x => `<div><span>${esc(x.c.name)}</span><span class="t"><i data-w="${Math.round(x.a*100)}" style="background:${x.c.color}"></i></span><span>${Math.round(x.a*100)}%</span></div>`).join('')}</div>
    ${per[0]?.a < .8 ? `<p class="hint" style="margin-top:.7rem">Lowest scores first. Collect more varied photos of <b>${esc(per[0].c.name)}</b>, then train again.</p>` : ''}`;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    $('#accRing').style.strokeDashoffset = 100 - M.acc*100;
    animate ? countUp($('#accVal'), M.acc*100, v => Math.round(v) + '%', 1200) : ($('#accVal').textContent = Math.round(M.acc*100) + '%');
    $$('#resBox [data-w]').forEach(i => i.style.width = i.dataset.w + '%');
  }));
}
function renderSend(){
  const M = Brain.model, on = !!Link.conn?.open, b = $('#sendBtn');
  if (!b || $('#sendCard').classList.contains('sending')) return;
  b.disabled = !M || Brain.running; b.innerHTML = icon('i-send') + (Brain.sent?.at === M?.at ? 'Send again' : 'Send');
  $('#sendTxt').innerHTML = !M ? 'Train first, then send the model to the phone on the robot.' : Brain.sent?.at === M.at ? `<b style="color:var(--mint-d)">On the robot camera ✓</b> The phone shows live labels too.` : on ? 'The robot camera is connected. Send the model so it can label what it sees.' : 'Connect the robot camera (top bar), then send.';
}
let predT = 0;
function renderPreds(){
  const now = performance.now(); if (now - predT < 150 || Page.cur !== 'train') return; predT = now;
  const el = $('#preds');
  if (Source.kind === 'none'){ el.innerHTML = '<p class="hint">Turn on a camera to test the model live.</p>'; return; }
  if (!Brain.model){ el.innerHTML = '<p class="hint">Train the model to test it live on the camera.</p>'; return; }
  if (!AI.ready){ el.innerHTML = '<p class="hint"><i class="spin" style="width:13px;height:13px;vertical-align:-2px"></i> Loading the AI…</p>'; return; }
  const r = Engine.res, top = (r?.list || []).slice(0, 4);
  el.innerHTML = `<div class="row" style="justify-content:space-between"><b style="font-family:var(--f-d);font-size:1.05rem">${r?.c ? esc(r.c.name) : 'Nothing sure'}</b><span class="tag ${r?.c ? 'ok' : ''}">${r?.c ? Math.round(r.conf*100) + '% sure' : esc(r?.why || '')}</span></div>`
    + top.map(x => `<div class="pr"><span>${esc(x.c.name)}</span><span class="t"><i style="width:${Math.round(x.p*100)}%;background:${x.c.color}"></i></span><span>${Math.round(x.p*100)}%</span></div>`).join('');
}

/* =====================================================================
   PHOTO BOX (Collect) · drag inside to move, drag a corner or an edge to
   resize, double-click to reset. Works with mouse and touch.
   ===================================================================== */
(() => {
  const cb = $('#cropBox'); if (!cb) return;
  let d = null;
  cb.addEventListener('pointerdown', e => {
    if (!proc.width) return;
    e.preventDefault(); e.stopPropagation(); try { cb.setPointerCapture(e.pointerId); } catch {}
    const st = $('#stage'), rc = contentRect(st.clientWidth, st.clientHeight, proc.width, proc.height);
    let m = e.target.dataset.h || 'move';
    if (S.mirror) m = m.replace(/[ew]/g, c => c === 'e' ? 'w' : 'e');  // the picture is shown mirrored
    d = {m, x0:e.clientX, y0:e.clientY, c:{...cropOf()}, rw:rc.w, rh:rc.h}; cb.classList.add('drag');
  });
  cb.addEventListener('pointermove', e => {
    if (!d) return;
    let dx = (e.clientX - d.x0)/d.rw; const dy = (e.clientY - d.y0)/d.rh; if (S.mirror) dx = -dx;
    const c = {...d.c}, M = .1, m = d.m;
    if (m === 'move'){ c.x = clamp(c.x + dx, 0, 1 - c.w); c.y = clamp(c.y + dy, 0, 1 - c.h); }
    else {
      if (m.includes('w')){ const nx = clamp(c.x + dx, 0, c.x + c.w - M); c.w += c.x - nx; c.x = nx; }
      if (m.includes('e')) c.w = clamp(c.w + dx, M, 1 - c.x);
      if (m.includes('n')){ const ny = clamp(c.y + dy, 0, c.y + c.h - M); c.h += c.y - ny; c.y = ny; }
      if (m.includes('s')) c.h = clamp(c.h + dy, M, 1 - c.y);
    }
    S.crop = c;
  });
  const end = () => { if (!d) return; d = null; cb.classList.remove('drag'); saveS(); };
  cb.addEventListener('pointerup', end); cb.addEventListener('pointercancel', end);
  cb.addEventListener('click', e => e.stopPropagation());                 // not a tap-to-focus
  cb.addEventListener('dblclick', e => { e.stopPropagation(); S.crop = {...CROP_DEF}; saveS(); toast('Photo box reset', 'ok'); });
})();
