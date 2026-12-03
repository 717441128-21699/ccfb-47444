import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { api } from './routes.js';
import { addClient } from './hub.js';
import { getDb } from './db.js';
import { buildPublicBoard, buildPlanState } from './store.js';

export interface DragonApp {
  app: express.Express;
  server: http.Server;
  wss: WebSocketServer;
}

export function createApp(): DragonApp {
  getDb();
  const app = express();
  app.use(express.json());
  app.use('/api', api);

  const publicDir = path.join(process.cwd(), 'public');
  app.use(express.static(publicDir, { index: false }));

  app.get('/', (_req, res) => res.sendFile(path.join(publicDir, 'index.html')));
  app.get('/signup', (_req, res) => res.sendFile(path.join(publicDir, 'signup.html')));
  app.get('/coach', (_req, res) => res.sendFile(path.join(publicDir, 'coach.html')));
  app.get('/board', (_req, res) => res.sendFile(path.join(publicDir, 'board.html')));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url ?? '/ws', 'http://localhost');
    const role = (url.searchParams.get('role') ?? 'public') as 'public' | 'coach' | 'member';
    const eventId = url.searchParams.get('eventId') ? Number(url.searchParams.get('eventId')) : null;
    const memberId = url.searchParams.get('memberId') ? Number(url.searchParams.get('memberId')) : null;

    addClient(ws, role, eventId, memberId);
    ws.send(JSON.stringify({ type: 'hello', role, version: 1 }));

    if (eventId) {
      const board = buildPublicBoard(eventId);
      if (board) ws.send(JSON.stringify({ type: 'board', board }));
      if (role === 'coach') {
        const state = buildPlanState(eventId);
        if (state) ws.send(JSON.stringify({ type: 'plan', state }));
      }
    }

    ws.on('message', (raw) => {
      let msg: { type?: string } = {};
      try {
        msg = JSON.parse(String(raw));
      } catch {
        /* ignore */
      }
      if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
    });
  });

  return { app, server, wss };
}
