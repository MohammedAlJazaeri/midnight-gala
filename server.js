// The Midnight Gala: a tiny zero-dependency server.
// Serves the game page and syncs each room's state live between two players
// using Server-Sent Events (server -> browser) and POST (browser -> server).
// State lives in memory: it resets when the server restarts or sleeps.

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const INDEX = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
const IMAGES = {
  '/couple.webp': ['image/webp', fs.readFileSync(path.join(__dirname, 'public', 'couple.webp'))],
  '/kindle.webp': ['image/webp', fs.readFileSync(path.join(__dirname, 'public', 'kindle.webp'))],
  '/dress.jpg': ['image/jpeg', fs.readFileSync(path.join(__dirname, 'public', 'dress.jpg'))],
};

// When Carly locks in a reward: log it (visible in Render's Logs tab) and,
// if NTFY_TOPIC is set, push it to the ntfy app on Moke's phone.
const REWARD_LABELS = { amsterdam: 'a fully paid Amsterdam date', kindle: 'the Kindle', dress: 'the lace gown' };
function announce(choice) {
  const msg = `Carly chose ${REWARD_LABELS[choice]}`;
  console.log(`[gala] ${msg}`);
  const topic = process.env.NTFY_TOPIC;
  if (topic && /^[A-Za-z0-9_-]{8,64}$/.test(topic)) {
    fetch(`https://ntfy.sh/${topic}`, { method: 'POST', body: msg, headers: { Title: 'The Midnight Gala', Tags: 'gift' } })
      .then(async r => console.log(`[gala] ntfy replied ${r.status}${r.ok ? '' : ': ' + (await r.text()).slice(0, 200)}`))
      .catch(err => console.log(`[gala] ntfy failed: ${err.message}`));
  }
}

const MAX_ROOMS = 500;
const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
const DOC_RE = /^(game|seat-[ab]|g\d{1,4}-reward|g\d{1,4}-r\d{1,2}-(a|b|judge))$/;

const rooms = new Map(); // code -> { docs, clients:Set<res>, touched }

function getRoom(code) {
  let r = rooms.get(code);
  if (!r) {
    if (rooms.size >= MAX_ROOMS) prune(true);
    r = { docs: {}, clients: new Set(), touched: Date.now() };
    rooms.set(code, r);
  }
  r.touched = Date.now();
  return r;
}

function prune(force) {
  const now = Date.now();
  for (const [code, r] of rooms) {
    if (r.clients.size === 0 && (force || now - r.touched > ROOM_TTL_MS)) rooms.delete(code);
  }
}
setInterval(prune, 60 * 60 * 1000).unref();

function broadcast(r) {
  const msg = `data: ${JSON.stringify(r.docs)}\n\n`;
  for (const res of r.clients) res.write(msg);
}

const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

// Only accept the exact shapes the game writes.
function clean(id, d) {
  if (id === 'game') {
    if (!int(d.game, 1, 9999) || !int(d.round, 0, 99) || typeof d.ended !== 'boolean') return null;
    return { game: d.game, round: d.round, ended: d.ended };
  }
  if (id.startsWith('seat-')) {
    if (typeof d.name !== 'string' || !d.name.trim()) return null;
    return { name: d.name.trim().slice(0, 24) };
  }
  if (id.endsWith('-reward')) {
    if (!Object.hasOwn(REWARD_LABELS, d.choice)) return null;
    return { choice: d.choice };
  }
  if (id.endsWith('-judge')) {
    if (![0, 1, 2].includes(d.points)) return null;
    return { points: d.points };
  }
  if (typeof d.text !== 'string' || !d.text.trim()) return null;
  return { text: d.text.trim().slice(0, 280) };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const m = url.pathname.match(/^\/api\/rooms\/([a-z0-9]{4,12})\/(events|docs)$/);

  if (m) {
    const r = getRoom(m[1]);

    if (m[2] === 'events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(`retry: 3000\ndata: ${JSON.stringify(r.docs)}\n\n`);
      r.clients.add(res);
      const ping = setInterval(() => res.write(': ping\n\n'), 25000);
      req.on('close', () => { clearInterval(ping); r.clients.delete(res); });
      return;
    }

    if (m[2] === 'docs' && req.method === 'POST') {
      let body = '', tooBig = false;
      req.on('data', chunk => {
        body += chunk;
        if (body.length > 4096 && !tooBig) { tooBig = true; res.writeHead(413).end(); req.destroy(); }
      });
      req.on('end', () => {
        if (tooBig) return;
        try {
          const { id, data } = JSON.parse(body);
          if (typeof id !== 'string' || !DOC_RE.test(id) || !data || typeof data !== 'object') throw 0;
          const doc = clean(id, data);
          if (!doc) throw 0;
          const isNewReward = id.endsWith('-reward') && r.docs[id]?.choice !== doc.choice;
          r.docs[id] = doc;
          broadcast(r);
          if (isNewReward) announce(doc.choice);
          res.writeHead(204).end();
        } catch {
          res.writeHead(400).end();
        }
      });
      return;
    }

    res.writeHead(405).end();
    return;
  }

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(INDEX);
    return;
  }
  if (req.method === 'GET' && Object.hasOwn(IMAGES, url.pathname)) {
    const [type, body] = IMAGES[url.pathname];
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' });
    res.end(body);
    return;
  }
  if (url.pathname === '/healthz') { res.writeHead(200).end('ok'); return; }

  res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
});

server.listen(PORT, () => console.log(`The Midnight Gala is open on port ${PORT}`));
