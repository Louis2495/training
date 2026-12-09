import { createServer } from 'node:http';
import { createReadStream, mkdirSync, statSync } from 'node:fs';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { samples } from './samples.js';
import { videoDetails, videoLimit, videoTypes } from './video-media.js';
import { assignmentSelection } from './assignments.js';

const root = dirname(fileURLToPath(import.meta.url));
const dbPath = resolve(process.env.UPTRACK_DB || '.uptrack/data.sqlite');
const port = Number(process.env.PORT || 3000);
const allowedOrigin = process.env.UPTRACK_PAGES_ORIGIN;
const adminEmail = 'louisanderson477@gmail.com';
const derive = promisify(scrypt);
const sessionLifetime = 12 * 60 * 60 * 1000;
const attempts = new Map();

mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
const db = new DatabaseSync(dbPath);
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK (role IN ('admin', 'learner')), password TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL,
    url TEXT NOT NULL, cover INTEGER NOT NULL, duration REAL NOT NULL, created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS video_media (
    video_id TEXT PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
    thumbnail TEXT NOT NULL, youtube TEXT, content_type TEXT, bytes BLOB
  );
  CREATE TABLE IF NOT EXISTS assignments (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, video_id)
  );
  CREATE TABLE IF NOT EXISTS progress (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
    entry TEXT NOT NULL, PRIMARY KEY (user_id, video_id)
  );
`);

async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  const hash = await derive(password, salt, 64);
  return salt + ':' + hash.toString('hex');
}
const fakePassword = await passwordHash(randomBytes(32).toString('hex'));
const tokenHash = token => createHash('sha256').update(token).digest('hex');

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    fail(400, 'Use a password of 12 to 128 characters.');
  }
}
if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
  const bootstrap = process.env.UPTRACK_ADMIN_PASSWORD;
  if (!bootstrap) throw new Error('Set UPTRACK_ADMIN_PASSWORD to initialize the administrator account.');
  validatePassword(bootstrap);
  const password = await passwordHash(bootstrap);
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
      db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?)').run(
        randomUUID(), 'Louis Anderson', adminEmail, 'admin', password,
      );
      const insert = db.prepare('INSERT INTO videos VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
      samples.forEach(([id, title, description, duration], cover) => {
        insert.run(id, title, '', description, `./videos/${id}.mp4`, cover, duration, -cover);
      });
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}
async function body(req, limit = 65536) {
  if (!req.headers['content-type']?.startsWith('application/json')) fail(415, 'Send JSON data.');
  if (Number(req.headers['content-length']) > limit) fail(413, 'Request is too large.');
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) fail(413, 'Request is too large.');
    chunks.push(chunk);
  }
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString());
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error();
    return input;
  } catch {
    fail(400, 'Request data is invalid.');
  }
}
function rateLimit(address) {
  const now = Date.now();
  for (const [key, entry] of attempts) {
    if (entry.until <= now) attempts.delete(key);
  }
  if (!attempts.has(address)) {
    if (attempts.size >= 10000) fail(429, 'Too many sign-in attempts. Try again later.');
    attempts.set(address, { count: 0, until: now + 15 * 60 * 1000 });
  }
  if (++attempts.get(address).count > 20) fail(429, 'Too many sign-in attempts. Try again later.');
}
async function login(req, res) {
  const input = await body(req);
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' && input.password.length <= 128 ? input.password : '';
  const address = req.socket.remoteAddress;
  rateLimit(address);
  const person = db.prepare('SELECT id, password FROM users WHERE email = ?').get(email);
  const expected = person?.password || fakePassword;
  const actual = await passwordHash(password, expected.split(':')[0]);
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(actual)) || !person) {
    fail(401, 'Email or password is incorrect.');
  }
  attempts.delete(address);
  const token = randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
  const inserted = db.prepare(`
    INSERT INTO sessions SELECT ?, id, ? FROM users WHERE id = ? AND password = ?
  `).run(tokenHash(token), Date.now() + sessionLifetime, person.id, expected);
  if (!inserted.changes) fail(401, 'Account changed. Please sign in again.');
  json(res, 200, { token });
}
function session(req) {
  const token = req.headers.authorization?.match(/^Bearer ([\w-]{43})$/)?.[1];
  if (!token) fail(401, 'Sign in to continue.');
  const hash = tokenHash(token);
  const person = db.prepare(`
    SELECT users.id, name, email, role FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE token_hash = ? AND expires > ?
  `).get(hash, Date.now());
  if (!person) fail(401, 'Your session expired. Sign in again.');
  return { person, hash };
}
function workspace(person) {
  const admin = person.role === 'admin';
  const users = admin ? db.prepare('SELECT id, name, email, role FROM users ORDER BY name').all() : [person];
  const videos = db.prepare(`
    SELECT id, title, description, url, cover, duration, thumbnail, youtube,
      content_type IS NOT NULL AS uploaded
    FROM videos LEFT JOIN video_media ON video_id = id ORDER BY created DESC
  `).all();
  const rows = admin ? db.prepare('SELECT * FROM progress').all() :
    db.prepare('SELECT * FROM progress WHERE user_id = ?').all(person.id);
  const progress = {};
  for (const { user_id, video_id, entry } of rows) (progress[user_id] ||= {})[video_id] = JSON.parse(entry);
  const assignedRows = admin ? db.prepare('SELECT user_id, video_id FROM assignments').all() :
    db.prepare('SELECT user_id, video_id FROM assignments WHERE user_id = ?').all(person.id);
  const assignments = {};
  for (const { user_id, video_id } of assignedRows) (assignments[user_id] ||= []).push(video_id);
  return {
    users, videos, progress, required: assignments[person.id] || [], active: person.id,
    ...(admin ? { assignments } : {}),
  };
}
function text(input, max) {
  if (typeof input !== 'string' || !input.trim() || input.length > max) fail(400, 'Check the required fields.');
  return input.trim();
}
async function saveUser(input, id, authorize) {
  const name = text(input.name, 80);
  const email = text(input.email, 160).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email.');
  if (!['admin', 'learner'].includes(input.role)) fail(400, 'Choose an account role.');
  if (!id || input.password) validatePassword(input.password);
  const password = !id || input.password ? await passwordHash(input.password) : null;
  authorize();
  const existing = id && db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (id && !existing) fail(404, 'Account not found.');
  const duplicate = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (duplicate && duplicate.id !== id) fail(409, 'This email already belongs to an account.');
  if (existing?.role === 'admin' && input.role !== 'admin' &&
      db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count === 1) {
    fail(400, 'Keep at least one administrator.');
  }
  if (existing) {
    db.prepare('UPDATE users SET name = ?, email = ?, role = ?, password = ? WHERE id = ?')
      .run(name, email, input.role, password || existing.password, id);
    if (password) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  } else {
    db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?)').run(randomUUID(), name, email, input.role, password);
  }
}
function writeVideo(input) {
  const { title, description, thumbnail, youtube } = videoDetails(input);
  const file = input.file;
  if (Boolean(file) === Boolean(youtube)) fail(400, 'Choose a video file or enter a valid YouTube link.');
  let bytes = null;
  if (file) {
    if (!videoTypes.includes(file.type) || typeof file.bytes !== 'string' ||
        !/^[A-Za-z0-9+/]+=*$/.test(file.bytes)) fail(400, 'Choose an MP4 or WebM file up to 32 MB.');
    bytes = Buffer.from(file.bytes, 'base64');
    if (!bytes.length || bytes.length > videoLimit) fail(400, 'Choose an MP4 or WebM file up to 32 MB.');
  }
  const id = randomUUID();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('INSERT INTO videos VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      id, title, '', description, '', 0, 0, Date.now(),
    );
    db.prepare('INSERT INTO video_media VALUES (?, ?, ?, ?, ?)').run(id, thumbnail, youtube, file?.type || null, bytes);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
function saveProgress(person, id, input) {
  const video = db.prepare('SELECT duration FROM videos WHERE id = ?').get(id);
  if (!video) fail(404, 'Video not found.');
  const duration = video.duration || input.duration;
  if (!Number.isFinite(duration) || duration <= 0 || duration > 86400 ||
      !Number.isFinite(input.resume) || !Array.isArray(input.ranges) || input.ranges.length > 2000) {
    fail(400, 'Watch progress could not be read.');
  }
  const valid = range => Array.isArray(range) && range.length === 2 && range.every(Number.isFinite) &&
    range[0] >= 0 && range[0] < range[1] && range[1] <= duration + 0.01;
  if (!input.ranges.every(valid)) fail(400, 'Watch ranges are invalid.');
  const previous = db.prepare('SELECT entry FROM progress WHERE user_id = ? AND video_id = ?').get(person.id, id);
  const ordered = [...(previous ? JSON.parse(previous.entry).ranges : []), ...input.ranges]
    .sort((left, right) => left[0] - right[0]);
  const ranges = [];
  for (const [start, end] of ordered) {
    const last = ranges.at(-1);
    if (last && start <= last[1] + 0.001) last[1] = Math.min(duration, Math.max(end, last[1]));
    else ranges.push([start, Math.min(duration, end)]);
  }
  const complete = ranges.length === 1 && ranges[0][0] <= 0.01 && ranges[0][1] >= duration - 0.01;
  const entry = { ranges, duration, resume: Math.max(0, Math.min(duration, input.resume)), complete };
  db.prepare(`INSERT INTO progress VALUES (?, ?, ?) ON CONFLICT(user_id, video_id) DO UPDATE SET entry = excluded.entry`)
    .run(person.id, id, JSON.stringify(entry));
  if (!video.duration) db.prepare('UPDATE videos SET duration = ? WHERE id = ?').run(duration, id);
}

const assetTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp', '.ttf': 'font/ttf', '.mp4': 'video/mp4',
};
const assets = new Set(['index.html', 'app.js', 'config.js', 'style.css', 'transcripts.js', 'covers.webp', 'browser-accounts.js', 'samples.js', 'assignments.js', 'local-media.js', 'video-media.js', 'youtube-player.js',
  'fonts/dm-sans.ttf', 'fonts/space-grotesk.ttf', ...samples.map(([id]) => `videos/${id}.mp4`)]);
function serveAsset(req, res, pathname) {
  const asset = pathname === '/' ? 'index.html' : pathname.slice(1);
  if (!['GET', 'HEAD'].includes(req.method) || !assets.has(asset)) fail(404, 'Page not found.');
  if (asset === 'config.js') {
    res.writeHead(200, { 'Content-Type': assetTypes['.js'], 'Cache-Control': 'no-store' });
    return res.end(req.method === 'HEAD' ? undefined : "export const apiOrigin = ''; export const browserLocal = false;");
  }
  const file = resolve(root, asset);
  const size = statSync(file).size;
  const headers = { 'Content-Type': assetTypes[extname(file)], 'Accept-Ranges': 'bytes' };
  const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  const start = range ? Number(range[1]) : 0;
  const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start > end) return res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
  headers['Content-Length'] = end - start + 1;
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD') return res.end();
  createReadStream(file, { start, end }).pipe(res);
}
function requireAdmin(req) {
  const { person } = session(req);
  if (person.role !== 'admin') fail(403, 'Administrator access is required.');
}
async function api(req, res, path) {
  const method = req.method;
  if (method === 'POST' && path === '/api/login') return login(req, res);
  const { person, hash } = session(req);
  const mediaId = path.match(/^\/api\/media\/([a-z0-9-]+)$/)?.[1];
  if (method === 'GET' && mediaId) {
    const media = db.prepare('SELECT content_type, bytes FROM video_media WHERE video_id = ?').get(mediaId);
    if (!media?.bytes) fail(404, 'Video file not found.');
    res.writeHead(200, { 'Content-Type': media.content_type, 'Content-Length': media.bytes.length, 'Cache-Control': 'no-store' });
    return res.end(media.bytes);
  }
  if (method === 'GET' && path === '/api/workspace') return json(res, 200, workspace(person));
  if (method === 'POST' && path === '/api/logout') db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
  else if (method === 'PUT' && path === '/api/password') {
    const input = await body(req);
    validatePassword(input.password);
    const expected = db.prepare('SELECT password FROM users WHERE id = ?').get(person.id).password;
    const current = typeof input.current === 'string' && input.current.length <= 128 ? input.current : '';
    const actual = await passwordHash(current, expected.split(':')[0]);
    if (!timingSafeEqual(Buffer.from(expected), Buffer.from(actual))) fail(400, 'Current password is incorrect.');
    const password = await passwordHash(input.password);
    session(req);
    const updated = db.prepare('UPDATE users SET password = ? WHERE id = ? AND password = ?').run(password, person.id, expected);
    if (!updated.changes) fail(409, 'Your account changed. Please retry.');
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(person.id, hash);
  } else {
    const target = path.match(/^\/api\/(users|videos|progress|assignments)(?:\/([a-z0-9-]+))?$/);
    if (!target) fail(404, 'Operation not found.');
    const [, resource, id] = target;
    if (resource === 'progress' && id && method === 'PUT') {
      const input = await body(req);
      saveProgress(session(req).person, id, input);
    } else {
      requireAdmin(req);
      if (resource === 'users' && ((method === 'POST' && !id) || (method === 'PUT' && id))) {
        await saveUser(await body(req), id, () => requireAdmin(req));
      } else if (resource === 'users' && id && method === 'PATCH') {
        const { password } = await body(req);
        validatePassword(password);
        const hashed = await passwordHash(password);
        requireAdmin(req);
        db.exec('BEGIN IMMEDIATE');
        try {
          const changed = db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashed, id);
          if (!changed.changes) fail(404, 'Account not found.');
          db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      } else if (resource === 'assignments' && method === 'POST' && !id) {
        const input = await body(req);
        requireAdmin(req);
        db.exec('BEGIN IMMEDIATE');
        try {
          const people = db.prepare('SELECT id FROM users').all().map(row => row.id);
          const videos = db.prepare('SELECT id FROM videos').all().map(row => row.id);
          const { recipients, selected } = assignmentSelection(input, people, videos);
          const insert = db.prepare('INSERT OR IGNORE INTO assignments VALUES (?, ?)');
          for (const userId of recipients) {
            for (const videoId of selected) insert.run(userId, videoId);
          }
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      } else if (resource === 'videos' && method === 'POST' && !id) {
        const input = await body(req, Math.ceil(videoLimit / 3) * 4 + 300000);
        requireAdmin(req);
        writeVideo(input);
      } else if (resource === 'videos' && method === 'DELETE' && id) {
        db.prepare('DELETE FROM videos WHERE id = ?').run(id);
      } else fail(404, 'Operation not found.');
    }
  }
  json(res, 200, { ok: true });
}
createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  try {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (!pathname.startsWith('/api/')) return serveAsset(req, res, pathname);
    res.setHeader('Vary', 'Origin');
    const origin = req.headers.origin;
    if (origin && origin === allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    await api(req, res, pathname);
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) json(res, error.status || 500, { error: error.status ? error.message : 'Uptrack could not complete the request.' });
    else res.end();
  }
}).listen(port, process.env.HOST || '0.0.0.0', () => console.log(`Uptrack is listening on port ${port}.`));
