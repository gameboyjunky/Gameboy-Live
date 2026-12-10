import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type MultiplayerMode = 'link-cable' | 'shared-screen';
type RoomVisibility = 'private' | 'public';
type DeviceKind = 'desktop' | 'mobile';

interface ServerPlayer {
  id: string;
  name: string;
  role: 'host' | 'guest';
  device: DeviceKind;
  ready: boolean;
  romTitle: string | null;
  romHash: string | null;
  joinedAt: number;
  ws: WebSocket;
}

interface ServerRoom {
  code: string;
  mode: MultiplayerMode;
  visibility: RoomVisibility;
  createdAt: number;
  players: Map<string, ServerPlayer>;
}

const MAX_ROOMS = 500;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_REGEX = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;

const rooms = new Map<string, ServerRoom>();
const socketMeta = new Map<
  WebSocket,
  { playerId: string; roomCode: string | null; msgCount: number; windowStart: number; isAlive: boolean }
>();

function generateRoomCode(): string {
  const bytes = crypto.randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i++) {
    raw += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

function sanitizeText(input: unknown, maxLen: number, fallback: string): string {
  if (typeof input !== 'string') return fallback;
  const cleaned = input.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
  return cleaned || fallback;
}

function sanitizeHash(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const cleaned = input.trim().toLowerCase();
  if (!/^[a-f0-9]{8,64}$/.test(cleaned)) return null;
  return cleaned;
}

function normalizeRoomCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const upper = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (upper.length !== 8) return null;
  const formatted = `${upper.slice(0, 4)}-${upper.slice(4, 8)}`;
  return ROOM_CODE_REGEX.test(formatted) ? formatted : null;
}

function serializeRoom(room: ServerRoom) {
  const players = Array.from(room.players.values())
    .sort((a, b) => (a.role === 'host' ? -1 : b.role === 'host' ? 1 : a.joinedAt - b.joinedAt))
    .map((p) => ({
      id: p.id,
      name: p.name,
      role: p.role,
      device: p.device,
      ready: p.ready,
      romTitle: p.romTitle,
      romHash: p.romHash,
      joinedAt: p.joinedAt,
    }));

  const romMatch =
    players.length === 2 &&
    Boolean(players[0].romHash) &&
    players[0].romHash === players[1].romHash;

  return {
    code: room.code,
    mode: room.mode,
    visibility: room.visibility,
    createdAt: room.createdAt,
    players,
    romMatch,
  };
}

function getPublicRoomList() {
  const list: Array<{
    code: string;
    hostName: string;
    mode: MultiplayerMode;
    romTitle: string | null;
    playerCount: number;
    maxPlayers: number;
    createdAt: number;
  }> = [];

  for (const room of rooms.values()) {
    if (room.visibility !== 'public') continue;
    if (room.players.size === 0 || room.players.size >= 2) continue;
    const host = Array.from(room.players.values()).find((p) => p.role === 'host');
    if (!host) continue;
    list.push({
      code: room.code,
      hostName: host.name,
      mode: room.mode,
      romTitle: host.romTitle,
      playerCount: room.players.size,
      maxPlayers: 2,
      createdAt: room.createdAt,
    });
  }

  return list.sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: ServerRoom, payload: unknown, excludePlayerId?: string): void {
  for (const player of room.players.values()) {
    if (excludePlayerId && player.id === excludePlayerId) continue;
    sendJson(player.ws, payload);
  }
}

function broadcastLobbyUpdate(wss: WebSocketServer): void {
  const payload = { type: 'lobby:list', rooms: getPublicRoomList() };
  const serialized = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

function leaveCurrentRoom(ws: WebSocket, wss: WebSocketServer): void {
  const meta = socketMeta.get(ws);
  if (!meta || !meta.roomCode) return;

  const room = rooms.get(meta.roomCode);
  meta.roomCode = null;
  if (!room) return;

  const departing = room.players.get(meta.playerId);
  room.players.delete(meta.playerId);

  if (room.players.size === 0) {
    rooms.delete(room.code);
  } else {
    // Promote remaining guest to host if host disconnected
    if (departing?.role === 'host') {
      const nextHost = room.players.values().next().value;
      if (nextHost) {
        nextHost.role = 'host';
      }
    }
    broadcastRoom(room, {
      type: 'room:state',
      room: serializeRoom(room),
    });
    broadcastRoom(room, {
      type: 'peer:left',
      playerId: meta.playerId,
    });
  }

  broadcastLobbyUpdate(wss);
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size, connectedClients: wss.clients.size });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: getPublicRoomList() });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = normalizeRoomCode(req.params.code);
    if (!code) {
      res.status(400).json({ error: 'Invalid room code format.' });
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    res.json({
      room: {
        code: room.code,
        mode: room.mode,
        visibility: room.visibility,
        playerCount: room.players.size,
        maxPlayers: 2,
      },
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 256 * 1024,
  });

  wss.on('connection', (ws) => {
    const playerId = crypto.randomUUID();
    socketMeta.set(ws, {
      playerId,
      roomCode: null,
      msgCount: 0,
      windowStart: Date.now(),
      isAlive: true,
    });

    ws.on('pong', () => {
      const meta = socketMeta.get(ws);
      if (meta) meta.isAlive = true;
    });

    sendJson(ws, {
      type: 'welcome',
      playerId,
      rooms: getPublicRoomList(),
    });

    ws.on('message', (rawData) => {
      const meta = socketMeta.get(ws);
      if (!meta) return;

      // Basic rate limiting: allow high-throughput relay packets (up to 400/sec)
      const now = Date.now();
      if (now - meta.windowStart > 1000) {
        meta.windowStart = now;
        meta.msgCount = 0;
      }
      meta.msgCount += 1;
      if (meta.msgCount > 450) {
        return;
      }

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        sendJson(ws, { type: 'error', message: 'Malformed message.' });
        return;
      }

      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'ping': {
          sendJson(ws, { type: 'pong', ts: typeof msg.ts === 'number' ? msg.ts : Date.now() });
          break;
        }

        case 'lobby:refresh': {
          sendJson(ws, { type: 'lobby:list', rooms: getPublicRoomList() });
          break;
        }

        case 'room:create': {
          if (rooms.size >= MAX_ROOMS) {
            sendJson(ws, { type: 'error', message: 'Lobby capacity reached. Try again shortly.' });
            return;
          }

          leaveCurrentRoom(ws, wss);

          let code = generateRoomCode();
          while (rooms.has(code)) {
            code = generateRoomCode();
          }

          const mode: MultiplayerMode = msg.mode === 'shared-screen' ? 'shared-screen' : 'link-cable';
          const visibility: RoomVisibility = msg.visibility === 'public' ? 'public' : 'private';
          const device: DeviceKind = msg.device === 'mobile' ? 'mobile' : 'desktop';
          const name = sanitizeText(msg.name, 24, 'Player 1');
          const romTitle = msg.romTitle ? sanitizeText(msg.romTitle, 40, '') || null : null;
          const romHash = sanitizeHash(msg.romHash);

          const player: ServerPlayer = {
            id: meta.playerId,
            name,
            role: 'host',
            device,
            ready: false,
            romTitle,
            romHash,
            joinedAt: Date.now(),
            ws,
          };

          const room: ServerRoom = {
            code,
            mode,
            visibility,
            createdAt: Date.now(),
            players: new Map([[player.id, player]]),
          };

          rooms.set(code, room);
          meta.roomCode = code;

          sendJson(ws, {
            type: 'room:joined',
            playerId: player.id,
            room: serializeRoom(room),
          });
          broadcastLobbyUpdate(wss);
          break;
        }

        case 'room:join': {
          const code = normalizeRoomCode(msg.code);
          if (!code) {
            sendJson(ws, { type: 'error', message: 'Enter a valid 8-character room code.' });
            return;
          }

          const room = rooms.get(code);
          if (!room) {
            sendJson(ws, { type: 'error', message: `Room ${code} does not exist or has closed.` });
            return;
          }

          // Idempotent check if already in room
          if (room.players.has(meta.playerId)) {
            sendJson(ws, {
              type: 'room:joined',
              playerId: meta.playerId,
              room: serializeRoom(room),
            });
            return;
          }

          if (room.players.size >= 2) {
            sendJson(ws, { type: 'error', message: `Room ${code} is already full (2/2 players).` });
            return;
          }

          leaveCurrentRoom(ws, wss);

          const device: DeviceKind = msg.device === 'mobile' ? 'mobile' : 'desktop';
          const name = sanitizeText(msg.name, 24, 'Player 2');
          const romTitle = msg.romTitle ? sanitizeText(msg.romTitle, 40, '') || null : null;
          const romHash = sanitizeHash(msg.romHash);

          const player: ServerPlayer = {
            id: meta.playerId,
            name,
            role: 'guest',
            device,
            ready: false,
            romTitle,
            romHash,
            joinedAt: Date.now(),
            ws,
          };

          room.players.set(player.id, player);
          meta.roomCode = code;

          const serialized = serializeRoom(room);
          sendJson(ws, {
            type: 'room:joined',
            playerId: player.id,
            room: serialized,
          });
          broadcastRoom(
            room,
            {
              type: 'room:state',
              room: serialized,
            },
            player.id
          );
          broadcastRoom(
            room,
            {
              type: 'peer:joined',
              playerId: player.id,
              name: player.name,
            },
            player.id
          );
          broadcastLobbyUpdate(wss);
          break;
        }

        case 'room:leave': {
          leaveCurrentRoom(ws, wss);
          sendJson(ws, { type: 'room:left' });
          break;
        }

        case 'room:update-player': {
          if (!meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room) return;
          const player = room.players.get(meta.playerId);
          if (!player) return;

          if (typeof msg.name === 'string') {
            player.name = sanitizeText(msg.name, 24, player.name);
          }
          if (typeof msg.ready === 'boolean') {
            player.ready = msg.ready;
          }
          if (msg.romTitle !== undefined) {
            player.romTitle = msg.romTitle ? sanitizeText(msg.romTitle, 40, '') || null : null;
          }
          if (msg.romHash !== undefined) {
            player.romHash = sanitizeHash(msg.romHash);
          }

          broadcastRoom(room, {
            type: 'room:state',
            room: serializeRoom(room),
          });
          broadcastLobbyUpdate(wss);
          break;
        }

        case 'room:update-settings': {
          if (!meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room) return;
          const player = room.players.get(meta.playerId);
          if (!player || player.role !== 'host') return;

          if (msg.mode === 'link-cable' || msg.mode === 'shared-screen') {
            room.mode = msg.mode;
          }
          if (msg.visibility === 'private' || msg.visibility === 'public') {
            room.visibility = msg.visibility;
          }

          broadcastRoom(room, {
            type: 'room:state',
            room: serializeRoom(room),
          });
          broadcastLobbyUpdate(wss);
          break;
        }

        case 'room:chat': {
          if (!meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room) return;
          const player = room.players.get(meta.playerId);
          if (!player) return;

          const text = sanitizeText(msg.text, 240, '');
          if (!text) return;

          broadcastRoom(room, {
            type: 'room:chat',
            message: {
              id: crypto.randomUUID(),
              senderId: player.id,
              senderName: player.name,
              text,
              timestamp: Date.now(),
            },
          });
          break;
        }

        // WebRTC Signaling (SDP Offer, Answer, ICE Candidate) — strictly scoped to room peers
        case 'signal:offer':
        case 'signal:answer':
        case 'signal:ice': {
          if (!meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room || !room.players.has(meta.playerId)) return;

          broadcastRoom(
            room,
            {
              type: msg.type,
              from: meta.playerId,
              payload: msg.payload,
            },
            meta.playerId
          );
          break;
        }

        // Automatic fallback relay when strict NAT blocks direct WebRTC ICE
        case 'relay:packet': {
          if (!meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room || !room.players.has(meta.playerId)) return;

          broadcastRoom(
            room,
            {
              type: 'relay:packet',
              from: meta.playerId,
              packet: msg.packet,
            },
            meta.playerId
          );
          break;
        }
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(ws, wss);
      socketMeta.delete(ws);
    });

    ws.on('error', () => {
      leaveCurrentRoom(ws, wss);
      socketMeta.delete(ws);
    });
  });

  // Keep Cloud Run WebSocket connections alive & prune dead clients every 25s
  const heartbeatTimer = setInterval(() => {
    for (const client of wss.clients) {
      const meta = socketMeta.get(client);
      if (!meta) continue;
      if (!meta.isAlive) {
        leaveCurrentRoom(client, wss);
        socketMeta.delete(client);
        client.terminate();
        continue;
      }
      meta.isAlive = false;
      try {
        client.ping();
      } catch {
        // close/error handler will clean up
      }
    }
  }, 25_000);
  heartbeatTimer.unref();

  // Periodic cleanup of stale empty rooms
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - 1000 * 60 * 60 * 6;
    for (const [code, room] of rooms.entries()) {
      if (room.players.size === 0 || room.createdAt < cutoff) {
        rooms.delete(code);
      }
    }
  }, 60_000);
  cleanupTimer.unref();

  const distDir = path.resolve(__dirname, 'dist');
  const distIndex = path.join(distDir, 'index.html');
  const serveProductionDist = process.env.NODE_ENV === 'production' && fs.existsSync(distIndex);

  if (!serveProductionDist) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(distIndex);
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Gameboy Live server running on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    clearInterval(heartbeatTimer);
    clearInterval(cleanupTimer);
    for (const client of wss.clients) {
      client.close(1001, 'Server restarting');
    }
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start Gameboy Live server:', err);
  process.exit(1);
});
