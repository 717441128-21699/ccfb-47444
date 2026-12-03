import { Router } from 'express';
import { broadcast, broadcastAll } from './hub.js';
import {
  buildPlanState,
  buildPublicBoard,
  getEvent,
  getMember,
  getSignup,
  listEvents,
  listMembers,
  listSignups,
  savePlan,
  setAttended,
  setSignupStatus,
  signUp,
  updateEventConfig,
  validatePlan,
  getStoredPlan,
  emptyRows,
} from './store.js';
import { autoArrange, assignmentsToRows, rowsToAssignments, validateSeats } from './core/arrange.js';

export const api = Router();

api.get('/health', (_req, res) => {
  res.json({ ok: true });
});

api.get('/events', (_req, res) => {
  res.json(listEvents());
});

api.get('/members', (_req, res) => {
  res.json(listMembers());
});

api.get('/members/:id', (req, res) => {
  const id = Number(req.params.id);
  const m = getMember(id);
  if (!m) return res.status(404).json({ error: '队员不存在' });
  res.json(m);
});

api.get('/events/:id/plan', (req, res) => {
  const id = Number(req.params.id);
  const state = buildPlanState(id);
  if (!state) return res.status(404).json({ error: '活动不存在' });
  res.json(state);
});

api.get('/events/:id/board', (req, res) => {
  const id = Number(req.params.id);
  const board = buildPublicBoard(id);
  if (!board) return res.status(404).json({ error: '活动不存在' });
  res.json(board);
});

api.get('/events/:id/signups', (req, res) => {
  const id = Number(req.params.id);
  if (!getEvent(id)) return res.status(404).json({ error: '活动不存在' });
  res.json(listSignups(id));
});

api.get('/events/:id/me/:memberId', (req, res) => {
  const eventId = Number(req.params.id);
  const memberId = Number(req.params.memberId);
  const event = getEvent(eventId);
  const member = getMember(memberId);
  if (!event || !member) return res.status(404).json({ error: '活动或队员不存在' });
  const signup = getSignup(eventId, memberId);
  res.json({
    event,
    member,
    signup,
    seat: seatOf(eventId, memberId),
  });
});

api.post('/events/:id/signup', (req, res) => {
  const eventId = Number(req.params.id);
  const body = req.body as {
    memberId?: number;
    weightKg?: number;
    heightCm?: number;
    habitualSide?: 'L' | 'R' | 'both';
  };
  if (!body.memberId) return res.status(400).json({ error: '缺少 memberId' });
  const result = signUp({
    eventId,
    memberId: Number(body.memberId),
    weightKg: body.weightKg !== undefined ? Number(body.weightKg) : undefined,
    heightCm: body.heightCm !== undefined ? Number(body.heightCm) : undefined,
    habitualSide: body.habitualSide,
  });
  if ('error' in result) return res.status(400).json(result);
  broadcast(eventId, {
    type: 'signups:changed',
    eventId,
    signupId: result.signup.id,
    memberName: result.signup.member.name,
    status: result.signup.status,
  });
  broadcast(eventId, { type: 'board', board: buildPublicBoard(eventId)! });
  res.json({ ...result.signup, late: result.late });
});

api.delete('/events/:id/signup/:memberId', (req, res) => {
  const eventId = Number(req.params.id);
  const memberId = Number(req.params.memberId);
  const signup = getSignup(eventId, memberId);
  if (!signup) return res.status(404).json({ error: '没有报名记录' });
  // 取消报名 = 标记未到场；教练可恢复
  setAttended(signup.id, false);
  broadcast(eventId, {
    type: 'signups:changed',
    eventId,
    signupId: signup.id,
    memberName: signup.member.name,
    status: 'sub',
  });
  broadcast(eventId, { type: 'board', board: buildPublicBoard(eventId)! });
  res.json({ ok: true });
});

api.patch('/signups/:signupId', (req, res) => {
  const signupId = Number(req.params.signupId);
  const body = req.body as { status?: 'in' | 'sub'; attended?: boolean };
  let updated = null;
  if (body.status) updated = setSignupStatus(signupId, body.status);
  if (body.attended !== undefined) updated = setAttended(signupId, body.attended);
  if (!updated) return res.status(404).json({ error: '报名记录不存在' });
  broadcast(updated.eventId, {
    type: 'signups:changed',
    eventId: updated.eventId,
    signupId: updated.id,
    memberName: updated.member.name,
    status: updated.status,
  });
  broadcast(updated.eventId, { type: 'board', board: buildPublicBoard(updated.eventId)! });
  res.json(updated);
});

api.patch('/events/:id', (req, res) => {
  const id = Number(req.params.id);
  const event = updateEventConfig(id, req.body);
  if (!event) return res.status(404).json({ error: '活动不存在' });
  broadcast(id, { type: 'board', board: buildPublicBoard(id)! });
  broadcastAll({ type: 'board', board: buildPublicBoard(id)! });
  res.json(event);
});

// 自动排座：先按到场正式队员计算一版，存库并广播
api.post('/events/:id/auto-arrange', (req, res) => {
  const id = Number(req.params.id);
  const event = getEvent(id);
  if (!event) return res.status(404).json({ error: '活动不存在' });
  const body = (req.body ?? {}) as {
    actor?: string;
    preferredLeaders?: number[];
    mustInclude?: number[];
    drummerId?: number | null;
    coxswainId?: number | null;
  };

  // 教练本次显式指定的鼓手/舵手：保留，不参与桨手排座（一人不能既划桨又打鼓）。
  // 未指定时由 autoArrange 从没上船的人里挑，避免把领桨误设为船员。
  const explicitCrew = new Set(
    [body.drummerId, body.coxswainId].filter((x): x is number => typeof x === 'number'),
  );

  const signups = listSignups(id);
  const candidates = signups.filter((s) => s.attended && !explicitCrew.has(s.memberId));
  const result = autoArrange({
    candidates,
    config: event.boat,
    preferredLeaders: body.preferredLeaders,
    mustInclude: body.mustInclude?.filter((x) => !explicitCrew.has(x)),
  });

  const drummerId = body.drummerId !== undefined ? body.drummerId : result.drummerId;
  const coxswainId = body.coxswainId !== undefined ? body.coxswainId : result.coxswainId;

  const rows = assignmentsToRows(result.seats);
  const stored = savePlan(id, rows, {
    drummerId,
    coxswainId,
    updatedBy: body.actor || '教练',
  });

  // 校验结果以库里最终版本为准（包含替补/未到场判定）
  const validation = validatePlan(rows, listSignups(id).filter((s) => s.status === 'in' && s.attended), event.boat);

  const state = buildPlanState(id);
  broadcast(id, {
    type: 'plan:changed',
    eventId: id,
    planVersion: stored?.version ?? 0,
    actor: body.actor || '教练',
    at: new Date().toISOString(),
  });
  broadcast(id, { type: 'board', board: buildPublicBoard(id)! });
  if (state) broadcast(id, { type: 'plan', state: state });

  res.json({ ...state, notes: result.notes });
});

// 教练拖动/点选调整座位：提交整版 rows
api.put('/events/:id/plan', (req, res) => {
  const id = Number(req.params.id);
  const event = getEvent(id);
  if (!event) return res.status(404).json({ error: '活动不存在' });
  const body = req.body as {
    rows?: unknown;
    actor?: string;
    drummerId?: number | null;
    coxswainId?: number | null;
  };
  const rows = parseRows(body.rows);
  if (!rows) return res.status(400).json({ error: 'rows 格式不正确' });

  const stored = savePlan(id, rows, {
    drummerId: body.drummerId,
    coxswainId: body.coxswainId,
    updatedBy: body.actor || '教练',
  });
  const state = buildPlanState(id);
  broadcast(id, {
    type: 'plan:changed',
    eventId: id,
    planVersion: stored?.version ?? 0,
    actor: body.actor || '教练',
    at: new Date().toISOString(),
  });
  broadcast(id, { type: 'board', board: buildPublicBoard(id)! });
  if (state) broadcast(id, { type: 'plan', state: state });
  res.json(state);
});

// 只做校验，不落库（前端拖动时高频调用也没问题，但前端主要本地算）
api.post('/events/:id/validate', (req, res) => {
  const id = Number(req.params.id);
  const event = getEvent(id);
  if (!event) return res.status(404).json({ error: '活动不存在' });
  const rows = parseRows((req.body as { rows?: unknown }).rows);
  if (!rows) return res.status(400).json({ error: 'rows 格式不正确' });
  const inSignups = listSignups(id).filter((s) => s.status === 'in' && s.attended);
  res.json(validatePlan(rows, inSignups, event.boat));
});

function parseRows(input: unknown): ReturnType<typeof emptyRows> | null {
  if (!Array.isArray(input) || input.length !== 10) return null;
  const rows = emptyRows();
  for (let i = 0; i < 10; i++) {
    const r = input[i] as Record<string, unknown>;
    if (!r || typeof r !== 'object') return null;
    const seatNo = Number(r.seatNo);
    if (seatNo < 1 || seatNo > 10) return null;
    rows[i] = {
      seatNo,
      leftMemberId: r.leftMemberId === null || r.leftMemberId === undefined ? null : Number(r.leftMemberId),
      rightMemberId: r.rightMemberId === null || r.rightMemberId === undefined ? null : Number(r.rightMemberId),
      leftIsLeader: Boolean(r.leftIsLeader),
      rightIsLeader: Boolean(r.rightIsLeader),
    };
  }
  return rows;
}

function seatOf(eventId: number, memberId: number) {
  const stored = getStoredPlan(eventId);
  const rows = stored?.rows ?? emptyRows();
  const seats = rowsToAssignments(rows);
  const seat = seats.find((s) => s.memberId === memberId);
  if (!seat) return null;
  const event = getEvent(eventId)!;
  const signup = getSignup(eventId, memberId);
  if (!signup) return null;
  return {
    ...seat,
    isLeader: seat.isLeader || signup.member.canLead,
    paddle: signup.member.heightCm >= event.boat.paddleLongMinHeightCm ? 'long' : 'short',
  };
}

// 导出给测试/内部使用
export { validateSeats, rowsToAssignments };
