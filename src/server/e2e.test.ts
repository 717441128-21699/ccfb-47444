// 端到端：起一个临时服务，两个 WS 客户端，验证一改座位另一端立刻收到。
// 运行：npx tsx --test src/server/e2e.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';

const PORT = 3311;
const BASE = `http://localhost:${PORT}`;

async function json<T>(path: string, init?: RequestInit, port = PORT): Promise<T> {
  const res = await fetch(`http://localhost:${port}` + path, { headers: { 'Content-Type': 'application/json' }, ...init });
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return (await res.json()) as T;
}

function waitOpen(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
}

interface Waiter { predicate: (m: any) => boolean; resolve: (m: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
function attachQueue(ws: WebSocket) {
  const buffer: any[] = [];
  const waiters: Waiter[] = [];
  ws.on('message', (data: any) => {
    let msg: any;
    try { msg = JSON.parse(String(data)); } catch { return; }
    const idx = waiters.findIndex((w) => w.predicate(msg));
    if (idx >= 0) {
      const w = waiters.splice(idx, 1)[0]!;
      clearTimeout(w.timer);
      w.resolve(msg);
    } else {
      buffer.push(msg);
    }
  });
  return (predicate: (m: any) => boolean, timeoutMs = 3000): Promise<any> => {
    const foundIdx = buffer.findIndex(predicate);
    if (foundIdx >= 0) {
      const m = buffer.splice(foundIdx, 1)[0];
      return Promise.resolve(m);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = waiters.findIndex((w) => w.resolve === resolve);
        if (i >= 0) waiters.splice(i, 1);
        reject(new Error('等待消息超时'));
      }, timeoutMs);
      waiters.push({ predicate, resolve, reject, timer });
    });
  };
}

test('座位改动通过 WebSocket 推送到公示页', async (t) => {
  // 启动服务（独立端口 + 临时库）
  process.env.PORT = String(PORT);
  process.env.DB_FILE = './data/test-e2e.db';
  const { createApp } = await import('./app.js');
  const { server } = createApp();
  await new Promise<void>((r) => server.listen(PORT, () => r()));
  t.after(() => server.close());

  const eventId = 1;
  const boardWs = new WebSocket(`ws://localhost:${PORT}/ws?role=public&eventId=${eventId}`);
  const boardNext = attachQueue(boardWs);
  const coachWs = new WebSocket(`ws://localhost:${PORT}/ws?role=coach&eventId=${eventId}`);
  await Promise.all([waitOpen(boardWs), waitOpen(coachWs)]);
  t.after(() => {
    boardWs.close();
    coachWs.close();
  });

  // 等初始 board 推送
  await boardNext((m) => m.type === 'board');

  // 自动排座
  const arranged = await json<any>(`/api/events/${eventId}/auto-arrange`, { method: 'POST', body: JSON.stringify({ actor: '教练' }) });
  assert.ok(arranged.validation.paddlerCount > 0);

  // 公示页应收到 plan:changed 和新的 board
  const changed = await boardNext((m) => m.type === 'plan:changed');
  assert.equal(changed.eventId, eventId);
  const updated = await boardNext((m) => m.type === 'board' && m.board.planVersion === changed.planVersion);
  assert.equal(updated.board.rows.length, 10);

  // 手动交换两个人，公示端再次收到
  const rows = arranged.rows;
  const before = rows[0].leftMemberId;
  const after = rows[0].rightMemberId;
  const edited = rows.map((r: any) => ({ ...r }));
  edited[0].leftMemberId = after;
  edited[0].rightMemberId = before;
  const prevVersion = arranged.planVersion;
  await json(`/api/events/${eventId}/plan`, { method: 'PUT', body: JSON.stringify({ rows: edited, actor: '教练' }) });
  const again = await boardNext((m) => m.type === 'board' && m.board.planVersion > prevVersion);
  assert.ok(again.board.planVersion > prevVersion);
});

test('报名后公示页立即收到 signups:changed', async (t) => {
  process.env.PORT = String(PORT + 1);
  process.env.DB_FILE = '';
  const { createApp } = await import('./app.js');
  const { server } = createApp();
  await new Promise<void>((r) => server.listen(PORT + 1, () => r()));
  t.after(() => server.close());

  const eventId = 1;
  const ws = new WebSocket(`ws://localhost:${PORT + 1}/ws?role=public&eventId=${eventId}`);
  const next = attachQueue(ws);
  await waitOpen(ws);
  t.after(() => ws.close());
  await next(() => true);

  const members = await json<any[]>(`/api/members`, undefined, PORT + 1);
  const memberId = members[0].id;
  await json(`/api/events/${eventId}/signup/${memberId}`, { method: 'DELETE' }, PORT + 1);
  const msg = await next((m) => m.type === 'signups:changed');
  assert.equal(msg.eventId, eventId);
});
