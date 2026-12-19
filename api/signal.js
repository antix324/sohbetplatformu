// Hafif WebRTC sinyalleme uç noktası (Vercel Serverless + yerel Node uyumlu)
// - UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN (veya KV_REST_API_*) tanımlıysa Redis kullanır.
// - Tanımlı değilse sınırlı bellek içi (TTL'li) yedek depo kullanır.

const ROOM_TTL_MS = 10 * 60 * 1000; // 10 dk hareketsiz odalar silinir
const PEER_TTL_MS = 45 * 1000; // 45 sn ping atmayan kullanıcı düşer
const MAX_ROOMS = 200;
const MAX_MESSAGES_PER_PEER = 64;
const MAX_BODY_BYTES = 32 * 1024;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{3,64}$/;

const REDIS_URL = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').replace(/\/$/, '');
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
const USE_REDIS = Boolean(REDIS_URL && REDIS_TOKEN);

// Bellek içi depo (sadece Redis yokken kullanılır)
const memoryRooms = new Map();

function cleanupMemory(now = Date.now()) {
  for (const [roomId, room] of memoryRooms) {
    for (const [peerId, info] of room.peers) {
      if (now - info.seen > PEER_TTL_MS) {
        room.peers.delete(peerId);
        room.queues.delete(peerId);
      }
    }
    if (room.peers.size === 0 || now - room.updated > ROOM_TTL_MS) {
      memoryRooms.delete(roomId);
    }
  }
  while (memoryRooms.size > MAX_ROOMS) {
    const oldestKey = memoryRooms.keys().next().value;
    memoryRooms.delete(oldestKey);
  }
}

function getOrCreateMemoryRoom(roomId) {
  let room = memoryRooms.get(roomId);
  if (!room) {
    room = { peers: new Map(), queues: new Map(), updated: Date.now() };
    memoryRooms.set(roomId, room);
  }
  room.updated = Date.now();
  return room;
}

async function redisCmd(command) {
  const res = await fetch(REDIS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${REDIS_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(command)
  });
  if (!res.ok) throw new Error(`Redis hatası: ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(json.error);
  return json.result;
}

async function redisPipeline(commands) {
  const res = await fetch(`${REDIS_URL}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${REDIS_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commands)
  });
  if (!res.ok) throw new Error(`Redis pipeline hatası: ${res.status}`);
  return res.json();
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(payload));
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object') {
      return resolve(req.body);
    }
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function isSafeId(val) {
  return typeof val === 'string' && SAFE_ID_RE.test(val);
}

function sanitizeName(name) {
  if (typeof name !== 'string') return 'Misafir';
  return name.trim().slice(0, 24) || 'Misafir';
}

export default async function handler(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'GET' && url.searchParams.get('mode') === '1') {
    return sendJson(res, 200, {
      ok: true,
      storage: USE_REDIS ? 'redis' : process.env.LOCAL_NODE === '1' ? 'local' : 'memory',
      persistent: USE_REDIS || process.env.LOCAL_NODE === '1'
    });
  }

  try {
    if (req.method === 'POST') {
      const body = await parseBody(req);
      const { room, sender, action, target, data, name } = body || {};
      if (!isSafeId(room) || !isSafeId(sender)) {
        return sendJson(res, 400, { error: 'Geçersiz oda veya kullanıcı kimliği.' });
      }

      const now = Date.now();
      if (USE_REDIS) {
        const peersKey = `ss:r:${room}:peers`;
        if (action === 'join') {
          await redisPipeline([
            ['HSET', peersKey, sender, JSON.stringify({ name: sanitizeName(name), seen: now })],
            ['EXPIRE', peersKey, 600]
          ]);
          const allPeers = await redisCmd(['HGETALL', peersKey]);
          const active = [];
          const stale = [];
          for (let i = 0; i < (allPeers?.length || 0); i += 2) {
            const pid = allPeers[i];
            const info = JSON.parse(allPeers[i + 1]);
            if (now - info.seen > PEER_TTL_MS) {
              stale.push(pid);
            } else {
              active.push({ id: pid, name: info.name });
            }
          }
          if (stale.length) {
            await redisCmd(['HDEL', peersKey, ...stale]);
          }
          return sendJson(res, 200, { ok: true, peers: active });
        }

        if (action === 'send') {
          if (!isSafeId(target) || data === undefined) {
            return sendJson(res, 400, { error: 'Geçersiz mesaj.' });
          }
          const qKey = `ss:r:${room}:q:${target}`;
          const msg = JSON.stringify({ from: sender, data, ts: now });
          await redisPipeline([
            ['RPUSH', qKey, msg],
            ['LTRIM', qKey, -MAX_MESSAGES_PER_PEER, -1],
            ['EXPIRE', qKey, 120]
          ]);
          return sendJson(res, 200, { ok: true });
        }

        if (action === 'leave') {
          const qKey = `ss:r:${room}:q:${sender}`;
          await redisPipeline([
            ['HDEL', peersKey, sender],
            ['DEL', qKey]
          ]);
          return sendJson(res, 200, { ok: true });
        }

        return sendJson(res, 400, { error: 'Geçersiz işlem.' });
      }

      // Bellek içi yedek
      cleanupMemory(now);
      const memRoom = getOrCreateMemoryRoom(room);

      if (action === 'join') {
        memRoom.peers.set(sender, { name: sanitizeName(name), seen: now });
        if (!memRoom.queues.has(sender)) memRoom.queues.set(sender, []);
        const peers = [];
        for (const [pid, info] of memRoom.peers) {
          peers.push({ id: pid, name: info.name });
        }
        return sendJson(res, 200, { ok: true, peers });
      }

      if (action === 'send') {
        if (!isSafeId(target) || data === undefined) {
          return sendJson(res, 400, { error: 'Geçersiz mesaj.' });
        }
        let q = memRoom.queues.get(target);
        if (!q) {
          q = [];
          memRoom.queues.set(target, q);
        }
        q.push({ from: sender, data, ts: now });
        if (q.length > MAX_MESSAGES_PER_PEER) q.splice(0, q.length - MAX_MESSAGES_PER_PEER);
        return sendJson(res, 200, { ok: true });
      }

      if (action === 'leave') {
        memRoom.peers.delete(sender);
        memRoom.queues.delete(sender);
        if (memRoom.peers.size === 0) memoryRooms.delete(room);
        return sendJson(res, 200, { ok: true });
      }

      return sendJson(res, 400, { error: 'Geçersiz işlem.' });
    }

    if (req.method === 'GET') {
      const room = url.searchParams.get('room');
      const peer = url.searchParams.get('peer');
      const name = url.searchParams.get('name');
      if (!isSafeId(room) || !isSafeId(peer)) {
        return sendJson(res, 400, { error: 'Geçersiz oda veya kullanıcı kimliği.' });
      }

      const now = Date.now();
      if (USE_REDIS) {
        const peersKey = `ss:r:${room}:peers`;
        const qKey = `ss:r:${room}:q:${peer}`;
        const results = await redisPipeline([
          ['HSET', peersKey, peer, JSON.stringify({ name: sanitizeName(name), seen: now })],
          ['EXPIRE', peersKey, 600],
          ['LRANGE', qKey, 0, -1],
          ['DEL', qKey],
          ['HGETALL', peersKey]
        ]);
        const rawMsgs = results[2]?.result || [];
        const messages = rawMsgs.map((m) => JSON.parse(m));
        const rawPeers = results[4]?.result || [];
        const peers = [];
        for (let i = 0; i < rawPeers.length; i += 2) {
          const info = JSON.parse(rawPeers[i + 1]);
          if (now - info.seen <= PEER_TTL_MS) {
            peers.push({ id: rawPeers[i], name: info.name });
          }
        }
        return sendJson(res, 200, { messages, peers });
      }

      cleanupMemory(now);
      const memRoom = getOrCreateMemoryRoom(room);
      const existing = memRoom.peers.get(peer);
      memRoom.peers.set(peer, {
        name: name ? sanitizeName(name) : (existing?.name || 'Misafir'),
        seen: now
      });
      const messages = memRoom.queues.get(peer) || [];
      memRoom.queues.set(peer, []);
      const peers = [];
      for (const [pid, info] of memRoom.peers) {
        peers.push({ id: pid, name: info.name });
      }
      return sendJson(res, 200, { messages, peers });
    }

    return sendJson(res, 405, { error: 'Yöntem desteklenmiyor.' });
  } catch (err) {
    if (err.message === 'PAYLOAD_TOO_LARGE') {
      return sendJson(res, 413, { error: 'Veri boyutu çok büyük.' });
    }
    if (err.message === 'INVALID_JSON') {
      return sendJson(res, 400, { error: 'Geçersiz JSON.' });
    }
    console.error('[signal]', err);
    return sendJson(res, 500, { error: 'Sinyalleme sunucusu hatası.' });
  }
}
