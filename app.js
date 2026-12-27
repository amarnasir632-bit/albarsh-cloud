'use strict';
/* البرش كلاود — خاص بالحسابات، الصور R2 خاص، البيانات والميتاداتا D1.
   EXIF كامل يُحفظ في قاعدة البيانات، وGPS للمصرح لهم فقط (المدير وصاحب الصورة). */
const $ = s => document.querySelector(s);
let photos = [], tab = 'home', calCursor = new Date(), me = null;
const esc = s => String(s ?? '').replace(/[&<>\"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = d => d ? new Date(d).toLocaleDateString('ar-EG', {day:'numeric',month:'long',year:'numeric'}) : 'بلا تاريخ';
const LOCALITIES = ['الخرطوم','أم درمان','بحري','شرق النيل','أمبدة','كرري','جبل أولياء'];
const LOC_POS = {'الخرطوم':[215,185],'أم درمان':[150,150],'بحري':[245,120],'شرق النيل':[310,150],'أمبدة':[95,205],'كرري':[140,70],'جبل أولياء':[185,300]};

async function api(path, opts = {}) {
  const r = await fetch(path, { credentials: 'same-origin', ...opts });
  if (r.status === 401 && !path.includes('login')) { showLogin(); throw new Error('login'); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
  return r.json();
}
function showLogin(msg) {
  $('#nav').innerHTML = ''; $('#q').style.display = 'none';
  document.querySelector('header').style.display = 'none';
  $('#view').innerHTML = `<section class="glass login"><h1>البرش كلاود</h1>
    <p class="sub">ذكرياتنا خاصة بأصحابنا — سجّل دخولك</p><div style="height:14px"></div>
    <input id="lu" placeholder="اسم المستخدم" autocomplete="username" dir="ltr">
    <input id="lp" type="password" placeholder="كلمة السر" autocomplete="current-password" dir="ltr">
    <p class="err" id="lerr">${esc(msg || '')}</p><button class="btn" id="lgo">دخول</button>
    <p class="note" style="margin-top:12px">ما عندك حساب؟ اطلب دعوة من عمار أو بكري.</p></section>`;
  const go = async () => { try {
      me = (await api('/api/login', { method:'POST', headers:{'content-type':'application/json'},
        body: JSON.stringify({ username: $('#lu').value.trim(), password: $('#lp').value }) })).member;
      await start();
    } catch (e) { $('#lerr').textContent = 'اسم المستخدم أو كلمة السر غلط'; } };
  $('#lgo').onclick = go;
  $('#lp').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
}
async function loadPhotos() {
  const d = await api('/api/photos');
  photos = d.photos.map(p => ({ ...p, date: p.taken_at, img: '/api/photos/' + p.id + '/image' }));
}
async function start() {
  document.querySelector('header').style.display = ''; $('#q').style.display = '';
  await loadPhotos(); render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
async function processFile(file, meta) {
  const buf = await file.arrayBuffer();
  const metadata = parseFullExif(buf);               // ميتاداتا كاملة تُحفظ في D1
  metadata.file_name = file.name; metadata.file_size = file.size; metadata.file_type = file.type;
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * scale); cv.height = Math.round(bmp.height * scale);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .85));
  const taken = metadata.taken_at
    ? metadata.taken_at.replace(/^(\d{4}):(\d{2}):(\d{2}) /, '$1-$2-$3T')
    : new Date(file.lastModified).toISOString();
  const fd = new FormData();
  fd.append('file', blob, 'photo.jpg');
  fd.append('title', meta.title || file.name.replace(/\.[^.]+$/, ''));
  fd.append('album', meta.album || 'ذكريات عامة');
  fd.append('place', meta.place || '');
  fd.append('taken_at', taken);
  fd.append('metadata', JSON.stringify(metadata));
  await api('/api/photos', { method:'POST', body: fd });
}
const TABS = [['home','⌂','الرئيسية'],['timeline','◷','الزمني'],['upload','+','رفع'],['calendar','▦','التقويم'],['map','◎','الخريطة']];
function renderNav() { $('#nav').innerHTML = TABS.map(([k,i,l]) =>
  k === 'upload' ? `<button class="plus" data-tab="upload" aria-label="رفع صور">+</button>`
  : `<button data-tab="${k}" class="${tab===k?'on':''}"><span class="ico">${i}</span>${l}</button>`).join('');
  document.querySelectorAll('#nav button').forEach(b => b.onclick = () => {
    if (b.dataset.tab === 'upload') return uploadDialog();
    tab = b.dataset.tab; render(); }); }
function card(p) { return `<article class="glass card" data-open="${p.id}"><img src="${p.img}" alt="" loading="lazy">
  <div class="b"><b>${esc(p.title)}</b><div class="muted">${fmt(p.date)}${p.place ? ' · ' + esc(p.place) : ''}</div></div></article>`; }
function bindOpen() { document.querySelectorAll('[data-open]').forEach(el => el.onclick = () => detail(el.dataset.open)); }

function khartoumMap(list) {
  const placed = list.filter(p => p.place);
  const pins = placed.map((p, i) => {
    const base = LOC_POS[LOCALITIES.find(l => p.place.includes(l))] || [200, 180];
    const x = base[0] + ((i * 23) % 41) - 20, y = base[1] + ((i * 17) % 31) - 26;
    return `<g class="pin2" data-open="${p.id}"><clipPath id="cp${i}"><circle cx="${x}" cy="${y}" r="17"/></clipPath>
      <image href="${p.img}" x="${x-17}" y="${y-17}" width="34" height="34" preserveAspectRatio="xMidYMid slice" clip-path="url(#cp${i})"/>
      <circle cx="${x}" cy="${y}" r="17" fill="none" stroke="#fff" stroke-width="3"/></g>`; }).join('');
  const labels = LOCALITIES.map(l => { const [x,y] = LOC_POS[l];
    return `<g class="loc" data-loc="${l}"><circle cx="${x}" cy="${y}" r="4" fill="#b98d4f"/><text x="${x}" y="${y+20}" text-anchor="middle">${l}</text></g>`; }).join('');
  return `<div class="glass mapwrap"><svg viewBox="0 0 400 360" role="img" aria-label="خريطة ولاية الخرطوم">
    <path d="M70 30 L330 20 L370 120 L340 250 L260 340 L120 335 L45 240 L40 110 Z" fill="#e9ecd9" stroke="#c9cfae" stroke-width="2"/>
    <path d="M205 20 C215 70 225 110 218 160 C214 190 205 240 198 340" fill="none" stroke="#7fb3c8" stroke-width="13" stroke-linecap="round" opacity=".85"/>
    <path d="M300 25 C285 70 255 120 222 158" fill="none" stroke="#7fb3c8" stroke-width="10" stroke-linecap="round" opacity=".85"/>
    <path d="M218 162 C235 205 250 260 262 338" fill="none" stroke="#7fb3c8" stroke-width="12" stroke-linecap="round" opacity=".7"/>
    <text x="196" y="105" font-size="11" fill="#4d7d94" font-weight="700" transform="rotate(84 196 105)">النيل الأبيض</text>
    <text x="282" y="80" font-size="11" fill="#4d7d94" font-weight="700" transform="rotate(52 282 80)">النيل الأزرق</text>
    <text x="238" y="255" font-size="11" fill="#4d7d94" font-weight="700" transform="rotate(76 238 255)">نهر النيل</text>
    <text x="200" y="352" text-anchor="middle" font-size="13" font-weight="800" fill="#7a6c58">ولاية الخرطوم</text>
    ${labels}${pins}</svg></div>`;
}

function render() {
  if (!me) return;
  renderNav();
  const list = Albarsh.searchPhotos(photos, $('#q').value);
  const v = $('#view');
  if (tab === 'home') {
    const otd = Albarsh.onThisDay(list, new Date());
    const hero = otd[0] || list.slice().sort((a,b) => new Date(b.date) - new Date(a.date))[0];
    const yrs = hero ? new Date().getFullYear() - new Date(hero.date).getFullYear() : 0;
    v.innerHTML = (hero ? `<article class="glass hero" data-open="${hero.id}"><img src="${hero.img}" alt="">
      <div class="cap"><div class="kicker">${otd.length ? `في مثل هذا اليوم · قبل ${yrs} ${yrs===1?'سنة':'سنوات'}` : 'أحدث ذكرى'}</div>
      <h2>${esc(hero.title)}</h2><div class="muted">${fmt(hero.date)}${hero.place ? ' · ' + esc(hero.place) : ''}</div></div></article>` : '')
      + `<h3 class="sec">الألبومات</h3>` + (list.length
        ? Albarsh.albumsOf(list).map(a => `<h3 class="sec" style="font-size:16px">${esc(a.name)} <span class="muted">(${a.items.length})</span></h3><div class="grid">${a.items.map(card).join('')}</div>`).join('')
        : `<div class="glass empty">لسه ما في ذكريات هنا.<br>اضغط + وارفع أول صورة من لمتكم.</div>`)
      + `<p class="note" style="margin-top:18px;text-align:center">داخل باسم ${esc(me.name)} · <a href="#" id="logout">خروج</a>${me.role === 'admin' ? ' · <a href="#" id="invite">دعوة صاحب</a>' : ''}</p>`;
    $('#logout').onclick = async e => { e.preventDefault(); await api('/api/logout', {method:'POST'}).catch(()=>{}); me = null; photos = []; showLogin(); };
    const inv = $('#invite'); if (inv) inv.onclick = e => { e.preventDefault(); inviteDialog(); };
  } else if (tab === 'timeline') {
    const g = Albarsh.groupByYear(list);
    v.innerHTML = `<h3 class="sec">الخط الزمني</h3><div class="tl">` + Object.keys(g).sort().reverse().map(y =>
      `<div class="yr">${esc(y)}</div>` + g[y].map(p => `<div class="glass row" data-open="${p.id}"><img src="${p.img}" alt="" loading="lazy">
      <div><b>${esc(p.title)}</b><div class="muted">${fmt(p.date)} · ${esc(p.album)}${p.place ? ' · ' + esc(p.place) : ''}</div></div></div>`).join('')).join('') + `</div>`;
  } else if (tab === 'calendar') {
    const y = calCursor.getFullYear(), m = calCursor.getMonth();
    const days = new Date(y, m + 1, 0).getDate(), start = (new Date(y, m, 1).getDay() + 6) % 7;
    const has = new Set(list.filter(p => p.date).map(p => { const d = new Date(p.date); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }));
    let cells = ''; for (let i = 0; i < start; i++) cells += '<div></div>';
    for (let d = 1; d <= days; d++) { const k = y + '-' + m + '-' + d, today = new Date().toDateString() === new Date(y, m, d).toDateString();
      cells += `<div class="${has.has(k) ? 'has' : ''} ${today ? 'today' : ''}">${d}</div>`; }
    v.innerHTML = `<h3 class="sec">التقويم</h3><div class="chips">
      <button class="chip" id="prev">‹ الشهر السابق</button>
      <span class="chip on">${calCursor.toLocaleDateString('ar-EG', {month:'long', year:'numeric'})}</span>
      <button class="chip" id="next">الشهر التالي ›</button></div>
      <div class="glass cal">${cells}</div><p class="note" style="margin-top:12px">الأيام المميزة فيها ذكريات بتاريخ التقاطها من ميتاداتا الصورة.</p>`;
    $('#prev').onclick = () => { calCursor = new Date(y, m - 1, 1); render(); };
    $('#next').onclick = () => { calCursor = new Date(y, m + 1, 1); render(); };
  } else if (tab === 'map') {
    const placed = list.filter(p => p.place);
    v.innerHTML = `<h3 class="sec">خريطة ذكرياتنا — ولاية الخرطوم</h3>` + khartoumMap(list)
      + `<p class="note" style="margin-top:12px">اضغط محلية عشان تبحث بيها. إحداثيات GPS محفوظة في قاعدة البيانات ولا تظهر إلا للمدير وصاحب الصورة.</p>`
      + (placed.length ? `<div class="grid" style="margin-top:12px">${placed.map(card).join('')}</div>`
        : `<div class="glass empty" style="margin-top:12px">ما في أماكن مكتوبة لسه — اكتب المحلية عند رفع الصورة وتظهر هنا.</div>`);
    document.querySelectorAll('[data-loc]').forEach(el => el.onclick = () => { $('#q').value = el.dataset.loc; render(); });
  }
  bindOpen();
}

const META_LABELS = {make:'الشركة المصنعة',model:'الهاتف/الكاميرا',software:'البرنامج',taken_at:'زمن الالتقاط',
  digitized_at:'زمن الرقمنة',datetime:'تاريخ الملف',pixel_width:'العرض',pixel_height:'الارتفاع',iso:'ISO',
  exposure_time:'زمن التعريض',f_number:'فتحة العدسة',focal_length:'البعد البؤري',focal_35mm:'البعد البؤري 35مم',
  flash:'الفلاش',file_name:'اسم الملف',file_size:'حجم الملف'};
function metaHtml(p) {
  const m = p.metadata || {};
  const rows = Object.keys(META_LABELS).filter(k => m[k] !== undefined && m[k] !== '')
    .map(k => `<div class="comment"><b>${META_LABELS[k]}:</b> <span dir="auto">${esc(m[k])}</span></div>`).join('');
  const gps = m.gps ? `<div class="comment"><b>الموقع GPS (للمصرح لهم):</b>
    <a href="https://www.google.com/maps?q=${m.gps.lat},${m.gps.lng}" target="_blank" rel="noopener" dir="ltr">${Number(m.gps.lat).toFixed(6)}, ${Number(m.gps.lng).toFixed(6)}</a>${m.gps.altitude !== undefined ? ' · ارتفاع ' + Math.round(m.gps.altitude) + 'م' : ''}</div>` : '';
  return (rows || gps) ? `<h3 class="sec" style="font-size:16px">بيانات الصورة الوصفية</h3>${gps}${rows}` : '';
}
function detail(id) {
  const p = photos.find(x => x.id === id); if (!p) return;
  const d = $('#dlg');
  d.innerHTML = `<div class="dlg"><img class="big" src="${p.img}" alt="">
    <h2 style="margin:14px 0 4px">${esc(p.title)}</h2>
    <div class="muted">${fmt(p.date)} · ${esc(p.album)}${p.place ? ' · ' + esc(p.place) : ''} · رفعها ${esc(p.uploader || '')}</div>
    <div style="margin:14px 0"><button class="chip" id="like">♥ ${p.likes || 0}</button></div>
    <div id="comments">${(p.comments || []).map(c => `<div class="comment"><b>${esc(c.by)}</b> — ${esc(c.text)}</div>`).join('') || '<p class="note">ما في تعليقات لسه.</p>'}</div>
    <input id="ctext" placeholder="اكتب تعليقًا…">
    <button class="btn" id="cadd">أضف التعليق</button>
    ${metaHtml(p)}
    ${(me.role === 'admin' || p.uploaded_by === me.id) ? '<button class="btn ghost" id="del">حذف الذكرى</button>' : ''}
    <button class="btn ghost" onclick="document.querySelector('#dlg').close()">إغلاق</button></div>`;
  d.showModal();
  $('#like').onclick = async () => { await api(`/api/photos/${id}/like`, {method:'POST'}); await loadPhotos(); detail(id); };
  $('#cadd').onclick = async () => { const t = $('#ctext').value.trim(); if (!t) return;
    await api(`/api/photos/${id}/comments`, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({text:t}) });
    await loadPhotos(); detail(id); };
  const del = $('#del'); if (del) del.onclick = async () => { if (!confirm('تحذف الذكرى دي؟')) return;
    await api(`/api/photos/${id}`, {method:'DELETE'}); await loadPhotos(); d.close(); render(); };
}
function inviteDialog() {
  const d = $('#dlg');
  d.innerHTML = `<div class="dlg"><h2>دعوة صاحب</h2>
    <p class="note" style="margin:8px 0">اعمل حساب لصاحبك وادّيهو اسم المستخدم وكلمة السر بنفسك.</p>
    <label>الاسم<input id="iname" placeholder="اسم صاحبنا"></label>
    <label>اسم المستخدم<input id="iuser" dir="ltr" placeholder="username"></label>
    <label>كلمة سر مؤقتة<input id="ipass" dir="ltr"></label>
    <p class="err" id="ierr"></p><button class="btn" id="igo">اعمل الحساب</button>
    <button class="btn ghost" onclick="document.querySelector('#dlg').close()">إلغاء</button></div>`;
  d.showModal();
  $('#igo').onclick = async () => { try {
      await api('/api/members', { method:'POST', headers:{'content-type':'application/json'},
        body: JSON.stringify({ name: $('#iname').value.trim(), username: $('#iuser').value.trim(), password: $('#ipass').value }) });
      d.close(); alert('اتعمل الحساب، ادّي صاحبك البيانات يدخل بيها.');
    } catch (e) { $('#ierr').textContent = e.message; } };
}
function uploadDialog() {
  const d = $('#dlg');
  d.innerHTML = `<div class="dlg"><h2>رفع ذكريات</h2>
    <p class="note" style="margin:8px 0 4px">بيانات الصورة الوصفية كاملة (الزمن والهاتف والموقع) تُحفظ في قاعدة البيانات، والموقع لا يظهر إلا للمدير وصاحب الصورة.</p>
    <label>العنوان (اختياري)<input id="utitle" placeholder="لمة البرش…"></label>
    <label>الألبوم<input id="ualbum" placeholder="ذكريات عامة"></label>
    <label>المحلية في ولاية الخرطوم (اختياري)<input id="uplace" list="locs" placeholder="بحري">
    <datalist id="locs">${LOCALITIES.map(l => `<option value="${l}">`).join('')}</datalist></label>
    <button class="btn" id="pick">اختر الصور</button>
    <button class="btn ghost" onclick="document.querySelector('#dlg').close()">إلغاء</button></div>`;
  d.showModal();
  $('#pick').onclick = () => { const meta = { title: $('#utitle').value.trim(), album: $('#ualbum').value.trim(), place: $('#uplace').value.trim() };
    const f = $('#file'); f.onchange = async () => { d.close();
      for (const file of f.files) await processFile(file, meta);
      f.value = ''; await loadPhotos(); tab = 'home'; render(); };
    f.click(); };
}
$('#q').addEventListener('input', render);
(async () => { try { me = (await api('/api/me')).member; await start(); } catch (e) { /* login shown */ } })();
