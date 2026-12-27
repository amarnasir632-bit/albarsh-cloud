const assert = require('assert');
const { parseExif, onThisDay, searchPhotos, groupByYear, albumsOf } = require('../logic.js');
let pass = 0; const t = (name, fn) => { fn(); pass++; console.log('ok', name); };

// JPEG مصطنع فيه EXIF: DateTimeOriginal + GPS IFD
function fakeJpeg() {
  const buf = new ArrayBuffer(400), v = new DataView(buf), u8 = new Uint8Array(buf);
  v.setUint16(0, 0xffd8); v.setUint16(2, 0xffe1);
  const segLen = 200; v.setUint16(4, segLen);
  u8.set([0x45,0x78,0x69,0x66,0,0], 6); // Exif\0\0
  const T = 12; // TIFF
  v.setUint16(T, 0x4949, true); v.setUint16(T+2, 42, true); v.setUint32(T+4, 8, true); // IFD0 at 8
  const ifd0 = T+8; v.setUint16(ifd0, 2, true);
  // ExifIFD pointer -> offset 38, GPS pointer -> offset 60
  v.setUint16(ifd0+2, 0x8769, true); v.setUint16(ifd0+4, 4, true); v.setUint32(ifd0+6, 1, true); v.setUint32(ifd0+10, 38, true);
  v.setUint16(ifd0+14, 0x8825, true); v.setUint16(ifd0+16, 4, true); v.setUint32(ifd0+18, 1, true); v.setUint32(ifd0+22, 60, true);
  const ex = T+38; v.setUint16(ex, 1, true);
  v.setUint16(ex+2, 0x9003, true); v.setUint16(ex+4, 2, true); v.setUint32(ex+6, 20, true); v.setUint32(ex+10, 80, true);
  const s = '2021:12:27 18:30:00\0'; for (let i=0;i<s.length;i++) u8[T+80+i] = s.charCodeAt(i);
  return buf;
}
t('EXIF date + GPS presence, no coordinates read', () => {
  const r = parseExif(fakeJpeg());
  assert.strictEqual(new Date(r.date).getFullYear(), 2021);
  assert.strictEqual(new Date(r.date).getMonth(), 11);
  assert.strictEqual(r.hasGps, true);
  assert.ok(!('lat' in r) && !('lng' in r));
});
t('non-JPEG safe', () => assert.deepStrictEqual(parseExif(new ArrayBuffer(8)), {date:null, hasGps:false}));
const photos = [
  {title:'لمة البرش', album:'لمات', place:'الخرطوم', date:'2021-12-27T10:00:00'},
  {title:'رحلة', album:'رحلات', place:'بحري', date:'2024-05-01T10:00:00'},
  {title:'عيد', album:'لمات', place:'', date:'2025-12-27T10:00:00'},
];
t('onThisDay past years only', () => {
  const r = onThisDay(photos, new Date('2026-12-27T12:00:00'));
  assert.strictEqual(r.length, 2); assert.strictEqual(r[0].title, 'عيد');
});
t('search title/place/year', () => {
  assert.strictEqual(searchPhotos(photos, 'بحري').length, 1);
  assert.strictEqual(searchPhotos(photos, '2021').length, 1);
  assert.strictEqual(searchPhotos(photos, '').length, 3);
});
t('groupByYear + albumsOf', () => {
  assert.deepStrictEqual(Object.keys(groupByYear(photos)).sort(), ['2021','2024','2025']);
  const a = albumsOf(photos); assert.strictEqual(a.find(x=>x.name==='لمات').items.length, 2);
});
console.log(`\n${pass} pass, 0 fail`);
