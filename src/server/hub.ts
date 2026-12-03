import type { WebSocket } from 'ws';
import type { ServerMessage } from '../shared/types.js';

interface Client {
  ws: WebSocket;
  role: 'public' | 'coach' | 'member';
  eventId: number | null;
  memberId: number | null;
}

const clients = new Set<Client>();

export function addClient(ws: WebSocket, role: Client['role'], eventId: number | null, memberId: number | null) {
  clients.add({ ws, role, eventId, memberId });
  ws.on('close', () => {
    for (const c of clients) if (c.ws === ws) clients.delete(c);
  });
}

export function clientCount(): number {
  return clients.size;
}

function send(c: Client, msg: ServerMessage) {
  if (c.ws.readyState === 1) {
    c.ws.send(JSON.stringify(msg));
  }
}

/** 发给所有观察某个活动的页面；公开页面与教练页都能收到 */
export function broadcast(eventId: number, msg: ServerMessage) {
  for (const c of clients) {
    if (c.eventId === null || c.eventId === eventId) send(c, msg);
  }
}

export function broadcastAll(msg: ServerMessage) {
  for (const c of clients) send(c, msg);
}
