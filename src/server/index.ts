import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { randomInt } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { Room, send } from './room.js';
import { ClientMsg, NAME_MAX, ROOM_CODE_RE } from '../shared/protocol.js';
import type { TableSet } from '../shared/rules.js';

const PORT = Number(process.env.PORT ?? 8787);
const STATIC_DIR = resolve(process.env.STATIC_DIR ?? 'dist/client');
const ROOM_IDLE_MS = 30 * 60 * 1000;
const CODE_LETTERS = 'ABCDEFGHJKLMNPRSTUWXYZ'; // bez I, O, Q, V — łatwiej przeczytać i podyktować

const rooms = new Map<string, Room>();
const cryptoRandom = () => randomInt(0, 2 ** 32) / 2 ** 32;

function newCode(): string {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_LETTERS[randomInt(0, CODE_LETTERS.length)];
    if (!rooms.has(c)) return c;
  }
}

// ---------- pliki statyczne ----------

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end(`ok ${rooms.size}`);
    return;
  }
  let file = normalize(join(STATIC_DIR, decodeURIComponent(url.pathname)));
  if (!file.startsWith(STATIC_DIR)) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(STATIC_DIR, 'index.html');
  if (!existsSync(file)) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Brak zbudowanego klienta — uruchom „npm run build”.');
    return;
  }
  const ext = extname(file);
  res.writeHead(200, {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    'cache-control': file.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  createReadStream(file).pipe(res);
});

// ---------- WebSocket ----------

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

wss.on('connection', (ws: WebSocket) => {
  let room: Room | null = null;
  let playerId = '';
  let alive = true;
  ws.on('pong', () => (alive = true));
  const ping = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
  }, 25_000);

  const fail = (reason: string, badSets?: string[]) => send(ws, { t: 'error', reason, badSets });

  ws.on('message', (raw) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return fail('Nieprawidłowa wiadomość');
    }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return fail('Nieprawidłowa wiadomość');

    if (msg.t === 'create' || msg.t === 'join') {
      const token = cleanToken(msg.token);
      const name = cleanName(msg.name);
      if (!token) return fail('Brak identyfikatora przeglądarki');
      if (!name) return fail('Podaj swoje imię');
      let target: Room | undefined;
      if (msg.t === 'create') {
        target = new Room(newCode(), cryptoRandom);
        rooms.set(target.code, target);
      } else {
        const code = String(msg.code ?? '').toUpperCase();
        if (!ROOM_CODE_RE.test(code)) return fail('Kod stołu to 4 litery');
        target = rooms.get(code);
        if (!target) return fail('Nie ma stołu o takim kodzie');
      }
      if (room && room !== target) room.disconnect(playerId, ws);
      const res = target.join(token, name, ws);
      if ('error' in res) return fail(res.error);
      room = target;
      playerId = res.id;
      return;
    }

    if (!room) return fail('Najpierw usiądź przy stole');
    let err: string | null = null;
    switch (msg.t) {
      case 'settings':
        err = room.setSettings(playerId, msg.settings ?? {});
        break;
      case 'start':
        err = room.start(playerId);
        break;
      case 'move': {
        if (!Array.isArray(msg.table) || msg.table.length > 80) return fail('Nieprawidłowy stół');
        const table: TableSet[] = msg.table.map((s) => ({
          id: String(s?.id ?? ''),
          tiles: Array.isArray(s?.tiles) ? s.tiles.slice(0, 13) : [],
          x: Number(s?.x) || 0,
          y: Number(s?.y) || 0,
        }));
        const r = room.move(playerId, Number(msg.seq) || 0, table);
        if (r) err = r.reason;
        break;
      }
      case 'reset':
        err = room.reset(playerId, Number(msg.seq) || 0);
        break;
      case 'end': {
        const r = room.end(playerId);
        if (r) return fail(r.reason, r.badSets);
        break;
      }
      case 'draw':
        err = room.draw(playerId);
        break;
      case 'nextRound':
        err = room.nextRound(playerId);
        break;
      case 'leave':
        room.leave(playerId);
        send(ws, { t: 'left' });
        room = null;
        playerId = '';
        break;
      default:
        err = 'Nieznana akcja';
    }
    if (err) fail(err);
  });

  ws.on('close', () => {
    clearInterval(ping);
    room?.disconnect(playerId, ws);
  });
});

// Sprzątanie pustych stołów
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (room.isEmpty() && now - room.lastActivity > ROOM_IDLE_MS) {
      room.dispose();
      rooms.delete(code);
    }
  }
}, 60_000).unref();

function cleanName(v: unknown): string {
  return String(v ?? '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .trim()
    .slice(0, NAME_MAX);
}

function cleanToken(v: unknown): string {
  const s = String(v ?? '');
  return /^[A-Za-z0-9-]{8,64}$/.test(s) ? s : '';
}

server.listen(PORT, () => {
  console.log(`Kostki: serwer na http://localhost:${PORT}`);
});
