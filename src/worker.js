// البرش كلاود — Cloudflare Worker (تجهيز فقط، لا نشر إلا بإذن بكري صاحب الحساب)
// الصور في R2 خاص بلا روابط عامة، البيانات في D1، الدخول بالدعوات فقط.
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8' } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    // بوابة دعوات: رمز عضو في ترويسة، يُتحقق منه في D1. بلا تسجيل مفتوح.
    const memberId = req.headers.get('x-member-id');
    if (url.pathname.startsWith('/api/')) {
      if (!env.DB) return json({ error: 'D1 غير مربوط بعد — بانتظار موافقة بكري' }, 503);
      const member = memberId && await env.DB.prepare('SELECT * FROM members WHERE id=?').bind(memberId).first();
      if (!member) return json({ error: 'دعوة مطلوبة' }, 401);

      if (url.pathname === '/api/photos' && req.method === 'GET') {
        const { results } = await env.DB.prepare(
          'SELECT id,title,place,taken_at,album_id,uploaded_by FROM photos WHERE deleted_at IS NULL ORDER BY taken_at DESC LIMIT 200').all();
        return json({ photos: results });
      }
      if (url.pathname === '/api/photos' && req.method === 'POST') {
        // الرفع: جسم الصورة بعد حذف EXIF في المتصفح، تُحفظ في R2 خاص
        if (!env.BUCKET) return json({ error: 'R2 غير مربوط بعد' }, 503);
        const id = crypto.randomUUID(), key = `photos/${id}.jpg`;
        await env.BUCKET.put(key, req.body, { httpMetadata: { contentType: 'image/jpeg' } });
        const q = url.searchParams;
        await env.DB.prepare('INSERT INTO photos(id,album_id,title,place,taken_at,r2_key,uploaded_by,created_at) VALUES(?,?,?,?,?,?,?,?)')
          .bind(id, q.get('album_id'), q.get('title') || '', q.get('place') || '', q.get('taken_at'), key, member.id, new Date().toISOString()).run();
        return json({ id }, 201);
      }
      const m = url.pathname.match(/^\/api\/photos\/([\w-]+)\/(image|comments)$/);
      if (m && m[2] === 'image' && req.method === 'GET') {
        const row = await env.DB.prepare('SELECT r2_key FROM photos WHERE id=? AND deleted_at IS NULL').bind(m[1]).first();
        if (!row) return json({ error: 'غير موجودة' }, 404);
        const obj = await env.BUCKET.get(row.r2_key);
        if (!obj) return json({ error: 'الملف مفقود' }, 404);
        return new Response(obj.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600' } });
      }
      if (m && m[2] === 'comments' && req.method === 'POST') {
        const { text } = await req.json().catch(() => ({}));
        if (!text?.trim()) return json({ error: 'تعليق فارغ' }, 400);
        const id = crypto.randomUUID();
        await env.DB.prepare('INSERT INTO comments(id,photo_id,member_id,text,created_at) VALUES(?,?,?,?,?)')
          .bind(id, m[1], member.id, text.trim(), new Date().toISOString()).run();
        return json({ id }, 201);
      }
      return json({ error: 'مسار غير معروف' }, 404);
    }
    return json({ name: 'البرش كلاود', status: 'تجهيز — النشر بعد موافقة بكري' });
  }
};
