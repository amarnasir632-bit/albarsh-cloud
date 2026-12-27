-- البرش كلاود D1 — يُطبق بعد موافقة بكري على حسابه
CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS albums(id TEXT PRIMARY KEY, name TEXT NOT NULL, created_by TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS photos(id TEXT PRIMARY KEY, album_id TEXT, title TEXT, place TEXT, taken_at TEXT,
  r2_key TEXT NOT NULL, uploaded_by TEXT, created_at TEXT NOT NULL, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY, photo_id TEXT NOT NULL, member_id TEXT, text TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS likes(photo_id TEXT NOT NULL, member_id TEXT NOT NULL, PRIMARY KEY(photo_id, member_id));
CREATE INDEX IF NOT EXISTS idx_photos_taken ON photos(taken_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_photo ON comments(photo_id);
