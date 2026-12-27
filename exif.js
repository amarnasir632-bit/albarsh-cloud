'use strict';
/* قراءة EXIF كاملة في المتصفح: تُحفظ في قاعدة البيانات مع الصورة.
   الصورة نفسها تُعاد ترميزها فتخلو من EXIF، وGPS لا يُعرض إلا للمصرح لهم. */
(function (root) {
  function parseFullExif(buffer) {
    const out = {};
    try {
      const v = new DataView(buffer);
      if (v.getUint16(0) !== 0xffd8) return out;
      let off = 2, t = null;
      while (off + 4 <= v.byteLength) {
        const marker = v.getUint16(off), len = v.getUint16(off + 2);
        if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) { t = off + 10; break; }
        if (len < 2) break; off += 2 + len;
      }
      if (t === null) return out;
      const le = v.getUint16(t) === 0x4949;
      const u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le), i32 = o => v.getInt32(o, le);
      const TYPES = {1:1,2:1,3:2,4:4,5:8,7:1,9:4,10:8};
      function value(e) {
        const type = u16(e + 2), count = u32(e + 4), size = (TYPES[type] || 1) * count;
        const start = size <= 4 ? e + 8 : t + u32(e + 8);
        if (type === 2) { let s = ''; for (let i = 0; i < count; i++) { const c = v.getUint8(start + i); if (!c) break; s += String.fromCharCode(c); } return s.trim(); }
        const nums = [];
        for (let i = 0; i < Math.min(count, 8); i++) {
          if (type === 3) nums.push(u16(start + i * 2));
          else if (type === 4) nums.push(u32(start + i * 4));
          else if (type === 9) nums.push(i32(start + i * 4));
          else if (type === 5) { const d = u32(start + i * 8 + 4); nums.push(d ? u32(start + i * 8) / d : 0); }
          else if (type === 10) { const d = i32(start + i * 8 + 4); nums.push(d ? i32(start + i * 8) / d : 0); }
          else nums.push(v.getUint8(start + i));
        }
        return count === 1 ? nums[0] : nums;
      }
      function ifd(off2) {
        const found = {}; if (!off2) return found;
        const n = u16(t + off2);
        for (let i = 0; i < n; i++) { const e = t + off2 + 2 + i * 12; found[u16(e)] = value(e); }
        return found;
      }
      const ifd0 = ifd(u32(t + 4));
      const ex = ifd(ifd0[0x8769] || 0), gps = ifd(ifd0[0x8825] || 0);
      const pick = (o, tag, key, fmt) => { if (o[tag] !== undefined && o[tag] !== '') out[key] = fmt ? fmt(o[tag]) : o[tag]; };
      pick(ifd0, 0x010f, 'make'); pick(ifd0, 0x0110, 'model'); pick(ifd0, 0x0131, 'software');
      pick(ifd0, 0x0132, 'datetime'); pick(ifd0, 0x0100, 'width'); pick(ifd0, 0x0101, 'height');
      pick(ifd0, 0x0112, 'orientation');
      pick(ex, 0x9003, 'taken_at'); pick(ex, 0x9004, 'digitized_at');
      pick(ex, 0xa002, 'pixel_width'); pick(ex, 0xa003, 'pixel_height');
      pick(ex, 0x8827, 'iso'); pick(ex, 0x829a, 'exposure_time'); pick(ex, 0x829d, 'f_number');
      pick(ex, 0x920a, 'focal_length'); pick(ex, 0xa405, 'focal_35mm');
      pick(ex, 0x9209, 'flash'); pick(ex, 0x9207, 'metering_mode'); pick(ex, 0x9208, 'light_source');
      pick(ex, 0xa217, 'sensing_method'); pick(ex, 0xa401, 'custom_rendered');
      pick(ex, 0xa402, 'exposure_mode'); pick(ex, 0xa403, 'white_balance');
      pick(ex, 0xa406, 'scene_capture'); pick(ex, 0xa420, 'image_unique_id');
      pick(ex, 0x9286, 'user_comment', x => Array.isArray(x) ? x.map(c => String.fromCharCode(c)).join('').replace(/\0/g, '').trim() : x);
      const dms = a => Array.isArray(a) && a.length >= 3 ? a[0] + a[1] / 60 + a[2] / 3600 : null;
      const lat = dms(gps[2]), lng = dms(gps[4]);
      if (lat !== null && lng !== null) {
        out.gps = { lat: (gps[1] === 'S' ? -lat : lat), lng: (gps[3] === 'W' ? -lng : lng) };
        if (gps[6] !== undefined) out.gps.altitude = gps[5] === 1 ? -gps[6] : gps[6];
        if (gps[7]) out.gps.time = gps[7];
        if (gps[0x1d]) out.gps.datestamp = gps[0x1d];
      }
      // كل الوسوم الخام بأرقامها حتى لا يضيع شيء
      const raw = {};
      for (const [name, o] of [['ifd0', ifd0], ['exif', ex], ['gps', gps]])
        for (const k of Object.keys(o)) { const val = o[k]; if (typeof val !== 'object' || Array.isArray(val)) raw[name + ':0x' + (+k).toString(16)] = val; }
      out.raw = raw;
    } catch (e) { /* صورة بلا EXIF */ }
    return out;
  }
  root.parseFullExif = parseFullExif;
  if (typeof module !== 'undefined') module.exports = { parseFullExif };
})(typeof window !== 'undefined' ? window : globalThis);
