// البرش كلاود — Cloudflare Worker: حسابات خاصة، صور R2 خاص، ميتاداتا EXIF في D1
// GPS لا يُرسل إلا للمدير وصاحب الصورة. الملفات الثابتة تُحقن وقت النشر.
const FILES = __FILES__;
const TYPES = { '/': 'text/html; charset=utf-8', '/index.html': 'text/html; charset=utf-8',
  '/app.js': 'text/javascript; charset=utf-8', '/logic.js': 'text/javascript; charset=utf-8',
  '/exif.js': 'text/javascript; charset=utf-8', '/sw.js': 'text/javascript; charset=utf-8',
  '/manifest.json': 'application/manifest+json; charset=utf-8' };
const json = (o, s = 200, h = {}) => new Response(JSON.stringify(o),
  { status: s, headers: { 'content-type': 'application/json; charset=utf-8', ...h } });
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function sha256(s) { return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))); }
async function hashPass(password, saltHex) {
  const salt = Uint8Array.from(saltHex.match(/../g).map(h => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  return hex(bits);
}
async function sessionMember(req, env) {
  const cookie = req.headers.get('cookie') || '';
  const m = cookie.match(/albarsh_session=([a-f0-9]{64})/);
  if (!m) return null;
  const row = await env.DB.prepare(
    'SELECT members.* FROM sessions JOIN members ON members.id=sessions.member_id WHERE sessions.token_hash=? AND sessions.expires_at>?')
    .bind(await sha256(m[1]), new Date().toISOString()).first();
  return row || null;
}
const pub = m => ({ id: m.id, username: m.username, name: m.name, role: m.role });

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname;
    if (FILES[path] !== undefined && req.method === 'GET')
      return new Response(FILES[path], { headers: { 'content-type': TYPES[path] || 'text/plain', 'cache-control': 'no-cache' } });
    if (!path.startsWith('/api/')) return json({ error: 'غير موجود' }, 404);
    if (!env.DB || !env.BUCKET) return json({ error: 'الربط غير مكتمل' }, 503);

    if (path === '/api/login' && req.method === 'POST') {
      const { username, password } = await req.json().catch(() => ({}));
      const m = username && await env.DB.prepare('SELECT * FROM members WHERE username=?')
        .bind(String(username).toLowerCase()).first();
      if (!m || await hashPass(String(password || ''), m.salt) !== m.pass_hash)
        return json({ error: 'بيانات الدخول غلط' }, 401);
      const token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
      const exp = new Date(Date.now() + 30 * 864e5).toISOString();
      await env.DB.prepare('INSERT INTO sessions(token_hash,member_id,expires_at) VALUES(?,?,?)')
        .bind(await sha256(token), m.id, exp).run();
      return json({ member: pub(m) }, 200,
        { 'set-cookie': `albarsh_session=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${30 * 86400}` });
    }

    const me = await sessionMember(req, env);
    if (!me) return json({ error: 'سجّل دخولك أولًا' }, 401);

    if (path === '/api/logout' && req.method === 'POST') {
      const m = (req.headers.get('cookie') || '').match(/albarsh_session=([a-f0-9]{64})/);
      if (m) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(m[1])).run();
      return json({ ok: true }, 200, { 'set-cookie': 'albarsh_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0' });
    }
    if (path === '/api/me') return json({ member: pub(me) });

    if (path === '/api/members' && req.method === 'POST') {
      if (me.role !== 'admin') return json({ error: 'للمدير فقط' }, 403);
      const { username, name, password, role } = await req.json().catch(() => ({}));
      if (!username || !name || !password || String(password).length < 6)
        return json({ error: 'الاسم واسم المستخدم وكلمة سر 6+ مطلوبة' }, 400);
      const salt = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
      try {
        await env.DB.prepare('INSERT INTO members(id,username,name,role,pass_hash,salt,created_at) VALUES(?,?,?,?,?,?,?)')
          .bind(crypto.randomUUID(), String(username).toLowerCase(), name, role === 'admin' ? 'admin' : 'member',
            await hashPass(String(password), salt), salt, new Date().toISOString()).run();
      } catch (e) { return json({ error: 'اسم المستخدم مستعمل' }, 409); }
      return json({ ok: true }, 201);
    }

    if (path === '/api/photos' && req.method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT photos.id,photos.album,photos.title,photos.place,photos.taken_at,photos.uploaded_by,photos.metadata,
         members.name AS uploader, (SELECT COUNT(*) FROM likes WHERE likes.photo_id=photos.id) AS likes
         FROM photos LEFT JOIN members ON members.id=photos.uploaded_by
         WHERE photos.deleted_at IS NULL ORDER BY photos.taken_at DESC LIMIT 500`).all();
      const { results: comments } = await env.DB.prepare(
        `SELECT comments.photo_id,comments.text,members.name AS by FROM comments
         LEFT JOIN members ON members.id=comments.member_id ORDER BY comments.created_at`).all();
      for (const p of results) {
        p.comments = comments.filter(c => c.photo_id === p.id).map(c => ({ by: c.by || 'صاحبنا', text: c.text }));
        let meta = {}; try { meta = JSON.parse(p.metadata || '{}'); } catch (e) {}
        // GPS للمصرح لهم فقط: المدير وصاحب الصورة
        if (me.role !== 'admin' && p.uploaded_by !== me.id) { delete meta.gps; if (meta.raw) for (const k of Object.keys(meta.raw)) if (k.startsWith('gps:')) delete meta.raw[k]; }
        p.metadata = meta;
      }
      return json({ photos: results });
    }

    if (path === '/api/photos' && req.method === 'POST') {
      const fd = await req.formData().catch(() => null);
      const file = fd && fd.get('file');
      if (!file || typeof file === 'string') return json({ error: 'ما في صورة' }, 400);
      if (file.size > 15 * 1024 * 1024) return json({ error: 'الصورة أكبر من 15MB' }, 413);
      let metadata = String(fd.get('metadata') || '{}');
      try { JSON.parse(metadata); } catch (e) { metadata = '{}'; }
      if (metadata.length > 100000) metadata = '{}';
      const id = crypto.randomUUID(), key = `photos/${id}.jpg`;
      await env.BUCKET.put(key, file.stream(), { httpMetadata: { contentType: 'image/jpeg' } });
      await env.DB.prepare('INSERT INTO photos(id,album,title,place,taken_at,r2_key,uploaded_by,metadata,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
        .bind(id, fd.get('album') || 'ذكريات عامة', fd.get('title') || '', fd.get('place') || '',
          fd.get('taken_at') || new Date().toISOString(), key, me.id, metadata, new Date().toISOString()).run();
      return json({ id }, 201);
    }

    const m = path.match(/^\/api\/photos\/([\w-]+)(\/(image|comments|like))?$/);
    if (m) {
      const row = await env.DB.prepare('SELECT * FROM photos WHERE id=? AND deleted_at IS NULL').bind(m[1]).first();
      if (!row) return json({ error: 'غير موجودة' }, 404);
      if (m[3] === 'image' && req.method === 'GET') {
        const obj = await env.BUCKET.get(row.r2_key);
        if (!obj) return json({ error: 'الملف مفقود' }, 404);
        return new Response(obj.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600' } });
      }
      if (m[3] === 'comments' && req.method === 'POST') {
        const { text } = await req.json().catch(() => ({}));
        if (!text?.trim()) return json({ error: 'تعليق فارغ' }, 400);
        await env.DB.prepare('INSERT INTO comments(id,photo_id,member_id,text,created_at) VALUES(?,?,?,?,?)')
          .bind(crypto.randomUUID(), m[1], me.id, text.trim(), new Date().toISOString()).run();
        return json({ ok: true }, 201);
      }
      if (m[3] === 'like' && req.method === 'POST') {
        await env.DB.prepare('INSERT OR IGNORE INTO likes(photo_id,member_id) VALUES(?,?)').bind(m[1], me.id).run();
        return json({ ok: true });
      }
      if (!m[3] && req.method === 'DELETE') {
        if (me.role !== 'admin' && row.uploaded_by !== me.id) return json({ error: 'ما عندك صلاحية' }, 403);
        await env.DB.prepare('UPDATE photos SET deleted_at=? WHERE id=?').bind(new Date().toISOString(), m[1]).run();
        await env.BUCKET.delete(row.r2_key);
        return json({ ok: true });
      }
    }
    return json({ error: 'مسار غير معروف' }, 404);
  }
};
