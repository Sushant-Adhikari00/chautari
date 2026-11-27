// Zero-dependency server: static site + JSON menu API + admin auth. Run: node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
// Local dev falls back to a default password; in production (NODE_ENV=production) ADMIN_PASSWORD must be set.
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || (process.env.NODE_ENV === 'production' ? '' : 'chautari123');
if (!ADMIN_PASSWORD) { console.error('Set the ADMIN_PASSWORD environment variable before starting in production.'); process.exit(1); }
const PUB = path.join(__dirname, 'public');
const MENU = path.join(__dirname, 'data', 'menu.json');
const MSGS = path.join(__dirname, 'data', 'messages.json');
// Stateless signed session token (survives restarts); changing ADMIN_PASSWORD invalidates all sessions.
const sign = exp => crypto.createHmac('sha256', ADMIN_PASSWORD).update('admin' + exp).digest('hex');

const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJSON = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2));
const send = (res, code, body, type = 'application/json', extra = {}) => {
  res.writeHead(code, { 'Content-Type': type, ...extra });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const body = (req, limit = 8e6) => new Promise((ok, no) => {
  let n = 0; const c = [];
  req.on('data', d => { n += d.length; if (n > limit) { no(new Error('too large')); req.destroy(); } else c.push(d); });
  req.on('end', () => { try { ok(JSON.parse(Buffer.concat(c).toString() || '{}')); } catch (e) { no(e); } });
});
const safeEq = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const authed = req => {
  const m = /(?:^|; )tok=(\d+)\.([a-f0-9]{64})/.exec(req.headers.cookie || '');
  return !!m && +m[1] > Date.now() && safeEq(m[2], sign(m[1]));
};

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/api/menu' && req.method === 'GET') return send(res, 200, readJSON(MENU, { dishes: [] }));

    if (p === '/api/login' && req.method === 'POST') {
      const { password = '' } = await body(req);
      if (!safeEq(String(password), ADMIN_PASSWORD)) return send(res, 401, { error: 'wrong password' });
      const exp = Date.now() + 7 * 864e5;
      return send(res, 200, { ok: true }, 'application/json', { 'Set-Cookie': `tok=${exp}.${sign(exp)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${7 * 86400}` });
    }
    if (p === '/api/me') return send(res, 200, { admin: authed(req) });

    if (p === '/api/contact' && req.method === 'POST') {
      const m = await body(req, 2e4);
      const list = readJSON(MSGS, []);
      list.unshift({ at: new Date().toISOString(), name: String(m.name || '').slice(0, 100), phone: String(m.phone || '').slice(0, 40),
        email: String(m.email || '').slice(0, 100), message: String(m.message || '').slice(0, 2000) });
      writeJSON(MSGS, list.slice(0, 500));
      return send(res, 200, { ok: true });
    }

    if (p.startsWith('/api/') && !authed(req)) return send(res, 401, { error: 'login required' });

    if (p === '/api/menu' && req.method === 'PUT') {
      const m = await body(req);
      if (!Array.isArray(m.dishes)) return send(res, 400, { error: 'dishes[] required' });
      writeJSON(MENU, m);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/messages') return send(res, 200, readJSON(MSGS, []));
    if (p === '/api/upload' && req.method === 'POST') {
      const { data = '' } = await body(req);
      const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(data);
      if (!m) return send(res, 400, { error: 'png/jpeg/webp only' });
      const name = crypto.randomBytes(8).toString('hex') + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
      fs.writeFileSync(path.join(PUB, 'uploads', name), Buffer.from(m[2], 'base64'));
      return send(res, 200, { url: '/uploads/' + name });
    }

    // static
    let f = path.normalize(path.join(PUB, p === '/' ? 'index.html' : p === '/admin' ? 'admin.html' : p));
    if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 404, 'Not found', 'text/plain');
    const type = MIME[path.extname(f).toLowerCase()] || 'application/octet-stream';
    const size = fs.statSync(f).size, m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) { // Range support: browsers need it to seek in <video>
      const start = m[1] ? +m[1] : size - +m[2], end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
      if (start > end || start >= size) return send(res, 416, '', 'text/plain', { 'Content-Range': `bytes */${size}` });
      res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
      return fs.createReadStream(f, { start, end }).pipe(res);
    }
    send(res, 200, fs.readFileSync(f), type, { 'Accept-Ranges': 'bytes' });
  } catch (e) { send(res, 400, { error: e.message }); }
}).listen(PORT, () => console.log(`Chautari running → http://localhost:${PORT}  (admin: /admin, password: ${ADMIN_PASSWORD === 'chautari123' ? 'chautari123 [default]' : 'set'})`));
