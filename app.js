'use strict';
/* البرش كلاود — محلي أولًا (IndexedDB)، والمزامنة لاحقًا عبر Cloudflare Workers/D1/R2.
   الخصوصية: نقرأ زمن الالتقاط من EXIF، ولا نقرأ إحداثيات الموقع أصلًا،
   والصورة تُعاد ترميزها عبر canvas قبل الحفظ فيُحذف EXIF كله ومنه GPS. */
const $ = s => document.querySelector(s);
let photos = [], tab = 'home', calCursor = new Date();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-'+Date.now()+'-'+Math.random().toString(36).slice(2));
const fmt = d => d ? new Date(d).toLocaleDateString('ar-EG', {day:'numeric',month:'long',year:'numeric'}) : 'بلا تاريخ';

// --- تخزين محلي: IndexedDB، وبديل localStorage لو تعذر ---
const dbp = Promise.race([new Promise(r => setTimeout(() => r(null), 900)),
  new Promise((res) => { try { const r = indexedDB.open('albarsh-cloud', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('photos', {keyPath:'id'});
  r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch(e){ res(null); } })]);
const lsAll = () => { try { return JSON.parse(localStorage.getItem('albarsh-photos')||'[]'); } catch(e){ return []; } };
const lsSave = a => { try { localStorage.setItem('albarsh-photos', JSON.stringify(a)); } catch(e){} };
async function dbAll(){ const db = await dbp; if(!db) return lsAll();
  return new Promise(res => { const out=[]; const c=db.transaction('photos').objectStore('photos').openCursor();
  c.onsuccess=()=>{ if(c.result){out.push(c.result.value);c.result.continue();} else res(out); }; c.onerror=()=>res(lsAll()); }); }
async function dbPut(p){ const db=await dbp; if(!db){ const a=lsAll().filter(x=>x.id!==p.id); a.push(p); lsSave(a); return; }
  return new Promise(res=>{ const t=db.transaction('photos','readwrite'); t.objectStore('photos').put(p); t.oncomplete=res; t.onerror=res; }); }
async function dbDel(id){ const db=await dbp; if(!db){ lsSave(lsAll().filter(x=>x.id!==id)); return; }
  return new Promise(res=>{ const t=db.transaction('photos','readwrite'); t.objectStore('photos').delete(id); t.oncomplete=res; t.onerror=res; }); }

// صور تجريبية مجردة (مناظر بلا مخلوقات) حتى تُرفع الذكريات الحقيقية
function demoImg(c1,c2){ const s=`<svg xmlns='http://www.w3.org/2000/svg' width='800' height='520'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='${c1}'/><stop offset='1' stop-color='${c2}'/></linearGradient></defs><rect width='800' height='520' fill='url(#g)'/><circle cx='620' cy='120' r='58' fill='rgba(255,255,255,.75)'/><path d='M0 380 Q200 280 400 360 T800 340 V520 H0Z' fill='rgba(90,75,50,.20)'/><path d='M0 440 Q220 360 440 430 T800 420 V520 H0Z' fill='rgba(90,75,50,.30)'/></svg>`;
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(s); }
async function seed(){
  if ((await dbAll()).length) return;
  const now = new Date(), y = now.getFullYear();
  const demo = [
    {title:'لمة البرش الأولى', album:'لمات البرش', place:'الخرطوم', date:new Date(y-5,now.getMonth(),now.getDate()).toISOString(), img:demoImg('#e8d5ae','#c9a86a')},
    {title:'رحلة النيل', album:'رحلات', place:'أم درمان', date:new Date(y-2,4,14).toISOString(), img:demoImg('#cfe0d8','#8fb3a4')},
    {title:'عيد ميلاد صاحبنا', album:'مناسبات', place:'بحري', date:new Date(y-1,9,3).toISOString(), img:demoImg('#ecd9c8','#cfa38a')},
  ];
  for (const d of demo) await dbPut({id:uid(), comments:[], likes:0, demo:true, ...d});
}

// --- الرفع: EXIF زمن فقط + إعادة ترميز تحذف الموقع وكل EXIF ---
async function processFile(file, meta){
  const buf = await file.arrayBuffer();
  const ex = Albarsh.parseExif(buf); // date + hasGps فقط، بلا إحداثيات
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width*scale); cv.height = Math.round(bmp.height*scale);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return { id:uid(), title:meta.title || file.name.replace(/\.[^.]+$/,''),
    album:meta.album || 'ذكريات عامة', place:meta.place || '',
    date: ex.date || new Date(file.lastModified).toISOString(),
    img: cv.toDataURL('image/jpeg', .85), comments:[], likes:0, hadGps: ex.hasGps };
}

const TABS = [['home','⌂','الرئيسية'],['timeline','◷','الزمني'],['upload','+','رفع'],['calendar','▦','التقويم'],['map','◎','الخريطة']];
function renderNav(){ $('#nav').innerHTML = TABS.map(([k,i,l]) =>
  k==='upload' ? `<button class="plus" data-tab="upload" aria-label="رفع صور">+</button>`
  : `<button data-tab="${k}" class="${tab===k?'on':''}"><span class="ico">${i}</span>${l}</button>`).join('');
  document.querySelectorAll('#nav button').forEach(b => b.onclick = () => {
    if (b.dataset.tab==='upload') return uploadDialog();
    tab = b.dataset.tab; render(); }); }

function card(p){ return `<article class="glass card" data-open="${p.id}"><img src="${p.img}" alt="">
  <div class="b"><b>${esc(p.title)}</b><div class="muted">${fmt(p.date)}${p.place?' · '+esc(p.place):''}</div></div></article>`; }
function bindOpen(){ document.querySelectorAll('[data-open]').forEach(el => el.onclick = () => detail(el.dataset.open)); }

function render(){
  renderNav();
  const list = Albarsh.searchPhotos(photos, $('#q').value);
  const v = $('#view');
  if (tab==='home'){
    const otd = Albarsh.onThisDay(list, new Date());
    const hero = otd[0] || list.slice().sort((a,b)=>new Date(b.date)-new Date(a.date))[0];
    const yrs = hero ? new Date().getFullYear() - new Date(hero.date).getFullYear() : 0;
    v.innerHTML = (hero ? `<article class="glass hero" data-open="${hero.id}"><img src="${hero.img}" alt="">
      <div class="cap"><div class="kicker">${otd.length?`في مثل هذا اليوم · قبل ${yrs} ${yrs===1?'سنة':'سنوات'}`:'أحدث ذكرى'}</div>
      <h2>${esc(hero.title)}</h2><div class="muted">${fmt(hero.date)}${hero.place?' · '+esc(hero.place):''}</div></div></article>` : '')
      + `<h3 class="sec">الألبومات</h3>` + (list.length
        ? Albarsh.albumsOf(list).map(a=>`<h3 class="sec" style="font-size:16px">${esc(a.name)} <span class="muted">(${a.items.length})</span></h3><div class="grid">${a.items.map(card).join('')}</div>`).join('')
        : `<div class="glass empty">لسه ما في ذكريات هنا.<br>اضغط + وارفع أول صورة من لمتكم.</div>`);
  } else if (tab==='timeline'){
    const g = Albarsh.groupByYear(list);
    v.innerHTML = `<h3 class="sec">الخط الزمني</h3><div class="tl">` + Object.keys(g).sort().reverse().map(y =>
      `<div class="yr">${esc(y)}</div>` + g[y].map(p=>`<div class="glass row" data-open="${p.id}"><img src="${p.img}" alt="">
      <div><b>${esc(p.title)}</b><div class="muted">${fmt(p.date)} · ${esc(p.album)}${p.place?' · '+esc(p.place):''}</div></div></div>`).join('')).join('') + `</div>`;
  } else if (tab==='calendar'){
    const y=calCursor.getFullYear(), m=calCursor.getMonth();
    const first=new Date(y,m,1), days=new Date(y,m+1,0).getDate(), start=(first.getDay()+6)%7; // الاثنين أولًا
    const has=new Set(list.filter(p=>p.date).map(p=>{const d=new Date(p.date);return d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate();}));
    let cells=''; for(let i=0;i<start;i++) cells+='<div></div>';
    for(let d=1;d<=days;d++){ const k=y+'-'+m+'-'+d, today=new Date().toDateString()===new Date(y,m,d).toDateString();
      cells+=`<div class="${has.has(k)?'has':''} ${today?'today':''}">${d}</div>`; }
    v.innerHTML=`<h3 class="sec">التقويم</h3><div class="chips">
      <button class="chip" id="prev">‹ الشهر السابق</button>
      <span class="chip on">${calCursor.toLocaleDateString('ar-EG',{month:'long',year:'numeric'})}</span>
      <button class="chip" id="next">الشهر التالي ›</button></div>
      <div class="glass cal">${cells}</div><p class="note" style="margin-top:12px">الأيام المميزة فيها ذكريات بتاريخ التقاطها من الصورة نفسها.</p>`;
    $('#prev').onclick=()=>{calCursor=new Date(y,m-1,1);render();};
    $('#next').onclick=()=>{calCursor=new Date(y,m+1,1);render();};
  } else if (tab==='map'){
    const placed=list.filter(p=>p.place);
    v.innerHTML=`<h3 class="sec">خريطة الذكريات</h3><div class="glass map">` + placed.map((p,i)=>{
      const x=12+(i*37)%76, yy=18+(i*29)%62;
      return `<div class="pin" style="right:${x}%;top:${yy}%" data-open="${p.id}"><img src="${p.img}" alt=""><span>${esc(p.place)}</span></div>`;}).join('')
      + `</div><p class="note" style="margin-top:12px">المكان يُكتب يدويًا بموافقة صاحب الصورة فقط. موقع GPS من الصورة لا يُقرأ ولا يُحفظ أبدًا — يُحذف عند الرفع.</p>`
      + (placed.length?'':`<div class="glass empty" style="margin-top:12px">ما في أماكن مكتوبة لسه.</div>`);
  }
  bindOpen();
}

function detail(id){
  const p = photos.find(x=>x.id===id); if(!p) return;
  const d=$('#dlg');
  d.innerHTML=`<div class="dlg"><img class="big" src="${p.img}" alt="">
    <h2 style="margin:14px 0 4px">${esc(p.title)}</h2>
    <div class="muted">${fmt(p.date)} · ${esc(p.album)}${p.place?' · '+esc(p.place):''}${p.demo?' · تجريبية':''}</div>
    <div style="margin:14px 0"><button class="chip" id="like">♥ ${p.likes||0}</button></div>
    <div id="comments">${(p.comments||[]).map(c=>`<div class="comment"><b>${esc(c.by)}</b> — ${esc(c.text)}</div>`).join('')||'<p class="note">ما في تعليقات لسه.</p>'}</div>
    <input id="cby" placeholder="اسمك"><input id="ctext" placeholder="اكتب تعليقًا…">
    <button class="btn" id="cadd">أضف التعليق</button>
    <button class="btn ghost" id="del">حذف الذكرى</button>
    <button class="btn ghost" onclick="document.querySelector('#dlg').close()">إغلاق</button></div>`;
  d.showModal();
  $('#like').onclick=async()=>{ p.likes=(p.likes||0)+1; await dbPut(p); detail(id); };
  $('#cadd').onclick=async()=>{ const t=$('#ctext').value.trim(); if(!t) return;
    p.comments=p.comments||[]; p.comments.push({by:$('#cby').value.trim()||'صاحبنا', text:t, at:new Date().toISOString()});
    await dbPut(p); detail(id); };
  $('#del').onclick=async()=>{ if(!confirm('تحذف الذكرى دي؟')) return; await dbDel(id); photos=photos.filter(x=>x.id!==id); d.close(); render(); };
}

function uploadDialog(){
  const d=$('#dlg');
  d.innerHTML=`<div class="dlg"><h2>رفع ذكريات</h2>
    <p class="note" style="margin:8px 0 4px">نقرأ زمن الالتقاط من الصورة لترتيبها، ونحذف موقع GPS وكل بيانات EXIF قبل الحفظ.</p>
    <label>العنوان (اختياري)<input id="utitle" placeholder="لمة البرش…"></label>
    <label>الألبوم<input id="ualbum" placeholder="ذكريات عامة"></label>
    <label>المكان يدويًا بموافقتك (اختياري)<input id="uplace" placeholder="الخرطوم"></label>
    <button class="btn" id="pick">اختر الصور</button>
    <button class="btn ghost" onclick="document.querySelector('#dlg').close()">إلغاء</button></div>`;
  d.showModal();
  $('#pick').onclick=()=>{ const meta={title:$('#utitle').value.trim(),album:$('#ualbum').value.trim(),place:$('#uplace').value.trim()};
    const f=$('#file'); f.onchange=async()=>{ d.close();
      for(const file of f.files){ const p=await processFile(file,meta); await dbPut(p); photos.push(p); }
      f.value=''; tab='home'; render(); };
    f.click(); };
}

$('#q').addEventListener('input', render);
render();
(async()=>{ try{ await seed(); photos=await dbAll(); }catch(e){ photos=[]; } render();
  if('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{}); })();
