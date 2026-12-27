// البرش كلاود — منطق نقي قابل للاختبار (متصفح + Node)
(function (root) {
  'use strict';
  // قراءة EXIF من JPEG: تاريخ الالتقاط + وجود GPS (لا نقرأ الإحداثيات أصلًا)
  function parseExif(buffer) {
    const out = { date: null, hasGps: false };
    try {
      const v = new DataView(buffer);
      if (v.getUint16(0) !== 0xffd8) return out;
      let off = 2;
      while (off + 4 <= v.byteLength) {
        const marker = v.getUint16(off), len = v.getUint16(off + 2);
        if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) { // Exif
          const t = off + 10; // TIFF header
          const le = v.getUint16(t) === 0x4949;
          const u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le);
          const readIfd = (ifdOff, wanted) => {
            const found = {}; if (!ifdOff) return found;
            const n = u16(t + ifdOff);
            for (let i = 0; i < n; i++) {
              const e = t + ifdOff + 2 + i * 12, tag = u16(e);
              if (wanted.includes(tag)) found[tag] = { type: u16(e + 2), count: u32(e + 4), valOff: e + 8, val: u32(e + 8) };
            } return found;
          };
          const ifd0 = readIfd(u32(t + 4), [0x8769, 0x8825, 0x0132]);
          if (ifd0[0x8825]) out.hasGps = true;
          let dt = null;
          if (ifd0[0x8769]) { const ex = readIfd(ifd0[0x8769].val, [0x9003, 0x9004]); dt = ex[0x9003] || ex[0x9004]; }
          dt = dt || ifd0[0x0132];
          if (dt) {
            const start = dt.count > 4 ? t + dt.val : dt.valOff;
            let s = ''; for (let i = 0; i < Math.min(dt.count, 20); i++) { const c = v.getUint8(start + i); if (!c) break; s += String.fromCharCode(c); }
            const m = s.match(/(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
            if (m) out.date = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).toISOString();
          }
          return out;
        }
        if (len < 2) break; off += 2 + len;
      }
    } catch (e) { /* صورة بلا EXIF سليم */ }
    return out;
  }
  const dayKey = d => { const x = new Date(d); return (x.getMonth() + 1) + '-' + x.getDate(); };
  function onThisDay(photos, now) {
    const k = dayKey(now || new Date());
    return photos.filter(p => p.date && dayKey(p.date) === k && new Date(p.date).getFullYear() < new Date(now || Date.now()).getFullYear())
      .sort((a, b) => new Date(b.date) - new Date(a.date));
  }
  function searchPhotos(photos, q) {
    q = (q || '').trim().toLowerCase(); if (!q) return photos.slice();
    return photos.filter(p => [p.title, p.album, p.place, p.date && String(new Date(p.date).getFullYear())]
      .some(s => s && String(s).toLowerCase().includes(q)));
  }
  function groupByYear(photos) {
    const g = {};
    photos.slice().sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
      .forEach(p => { const y = p.date ? new Date(p.date).getFullYear() : 'بلا تاريخ'; (g[y] = g[y] || []).push(p); });
    return g;
  }
  function albumsOf(photos) {
    const m = new Map();
    photos.forEach(p => { const a = p.album || 'ذكريات عامة'; if (!m.has(a)) m.set(a, []); m.get(a).push(p); });
    return [...m.entries()].map(([name, items]) => ({ name, items, cover: items[0] }));
  }
  const api = { parseExif, onThisDay, searchPhotos, groupByYear, albumsOf };
  if (typeof module !== 'undefined') module.exports = api; else root.Albarsh = api;
})(typeof window !== 'undefined' ? window : globalThis);
