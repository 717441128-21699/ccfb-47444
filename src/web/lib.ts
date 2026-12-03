import type {
  BoatConfig,
  EventInfo,
  Member,
  PlanRow,
  PlanState,
  PublicBoard,
  PublicSeat,
  SeatValidation,
  SeatValidationIssue,
  ServerMessage,
  Side,
  Signup,
} from '../shared/types.js';

// ---- API ----
async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export const api = {
  events: () => req<EventInfo[]>('/api/events'),
  members: () => req<Member[]>('/api/members'),
  member: (id: number) => req<Member>(`/api/members/${id}`),
  plan: (eventId: number) => req<PlanState & { notes?: string[] }>(`/api/events/${eventId}/plan`),
  board: (eventId: number) => req<PublicBoard>(`/api/events/${eventId}/board`),
  signups: (eventId: number) => req<Signup[]>(`/api/events/${eventId}/signups`),
  autoArrange: (
    eventId: number,
    body: { actor?: string; preferredLeaders?: number[]; mustInclude?: number[]; drummerId?: number | null; coxswainId?: number | null } = {},
  ) =>
    req<PlanState & { notes?: string[] }>(`/api/events/${eventId}/auto-arrange`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  savePlan: (
    eventId: number,
    body: { rows: PlanRow[]; actor?: string; drummerId?: number | null; coxswainId?: number | null },
  ) =>
    req<PlanState>(`/api/events/${eventId}/plan`, { method: 'PUT', body: JSON.stringify(body) }),
  signUp: (eventId: number, body: { memberId: number; weightKg?: number; heightCm?: number; habitualSide?: Side | 'both' }) =>
    req<Signup & { late?: boolean }>(`/api/events/${eventId}/signup`, { method: 'POST', body: JSON.stringify(body) }),
  cancel: (eventId: number, memberId: number) =>
    req<{ ok: true }>(`/api/events/${eventId}/signup/${memberId}`, { method: 'DELETE' }),
  patchSignup: (signupId: number, body: { status?: 'in' | 'sub'; attended?: boolean }) =>
    req<Signup>(`/api/signups/${signupId}`, { method: 'PATCH', body: JSON.stringify(body) }),
  updateEvent: (eventId: number, body: Record<string, unknown>) =>
    req<EventInfo>(`/api/events/${eventId}`, { method: 'PATCH', body: JSON.stringify(body) }),
};

// ---- WebSocket ----
export interface LiveSocket {
  close: () => void;
  online: () => boolean;
}

export function connectLive(opts: {
  role: 'public' | 'coach' | 'member';
  eventId: number | null;
  memberId?: number | null;
  onMessage: (m: ServerMessage) => void;
  onStatus: (online: boolean) => void;
}): LiveSocket {
  let ws: WebSocket | null = null;
  let closed = false;
  let online = false;
  let retry = 0;
  let timer: number | undefined;

  const open = () => {
    if (closed) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const q = new URLSearchParams({ role: opts.role });
    if (opts.eventId !== null) q.set('eventId', String(opts.eventId));
    if (opts.memberId) q.set('memberId', String(opts.memberId));
    ws = new WebSocket(`${proto}://${location.host}/ws?${q}`);
    ws.onopen = () => {
      online = true;
      retry = 0;
      opts.onStatus(true);
    };
    ws.onmessage = (ev) => {
      try {
        opts.onMessage(JSON.parse(ev.data) as ServerMessage);
      } catch {
        /* ignore malformed */
      }
    };
    ws.onclose = () => {
      if (online) {
        online = false;
        opts.onStatus(false);
      }
      if (closed) return;
      retry = Math.min(retry + 1, 6);
      timer = window.setTimeout(open, Math.min(1000 * retry, 8000));
    };
    ws.onerror = () => {
      ws?.close();
    };
  };
  open();

  return {
    close: () => {
      closed = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    },
    online: () => online,
  };
}

// ---- 前端本地校验（拖动时即时反馈，无需等服务器） ----
export interface LocalMemberInfo {
  id: number;
  name: string;
  weightKg: number;
  heightCm: number;
  habitualSide: 'L' | 'R' | 'both';
  strokeRate: number;
  canLead: boolean;
  isWoman: boolean;
  eligible: boolean; // 正式且到场
}

export function memberInfoFromSignups(signups: Signup[]): Map<number, LocalMemberInfo> {
  const map = new Map<number, LocalMemberInfo>();
  for (const s of signups) {
    map.set(s.memberId, {
      id: s.memberId,
      name: s.member.name,
      weightKg: s.member.weightKg,
      heightCm: s.member.heightCm,
      habitualSide: s.member.habitualSide,
      strokeRate: s.member.strokeRate,
      canLead: s.member.canLead,
      isWoman: s.member.isWoman,
      eligible: s.status === 'in' && s.attended,
    });
  }
  return map;
}

export function validateRowsLocal(
  rows: PlanRow[],
  members: Map<number, LocalMemberInfo>,
  config: BoatConfig,
): SeatValidation {
  const issues: SeatValidationIssue[] = [];
  let left = 0;
  let right = 0;
  let women = 0;
  let count = 0;
  let empty = 0;
  const seen = new Set<number>();

  for (const row of rows) {
    for (const side of ['L', 'R'] as Side[]) {
      const memberId = side === 'L' ? row.leftMemberId : row.rightMemberId;
      const isLeaderSeat = side === 'L' ? row.leftIsLeader : row.rightIsLeader;
      void isLeaderSeat;
      if (memberId === null) {
        empty++;
        continue;
      }
      count++;
      const m = members.get(memberId);
      if (!m) {
        issues.push({
          code: 'NOT_ATTENDED',
          severity: 'error',
          message: `第 ${row.seatNo} 排${side === 'L' ? '左' : '右'}边的人不存在`,
          seatNo: row.seatNo,
          side,
        });
        continue;
      }
      if (seen.has(memberId)) {
        issues.push({ code: 'DUPLICATE_MEMBER', severity: 'error', message: `${m.name} 被排了两次`, memberId });
        continue;
      }
      seen.add(memberId);
      if (!m.eligible) {
        issues.push({
          code: 'IS_SUBSTITUTE',
          severity: 'error',
          message: `${m.name} 不是正式到场队员（替补/未到场）`,
          memberId,
          seatNo: row.seatNo,
          side,
        });
      }
      if (m.habitualSide !== 'both' && m.habitualSide !== side) {
        issues.push({
          code: 'SIDE_MISMATCH',
          severity: 'error',
          message: `${m.name} 只会划${m.habitualSide === 'L' ? '左' : '右'}边，却在${side === 'L' ? '左' : '右'}边`,
          memberId,
          seatNo: row.seatNo,
          side,
        });
      }
      if (side === 'L') left += m.weightKg;
      else right += m.weightKg;
      if (m.isWoman) women++;
      if (row.seatNo <= config.leaderRows && !m.canLead) {
        issues.push({
          code: 'LEADER_ROW',
          severity: 'error',
          message: `第 ${row.seatNo} 排是领桨排，${m.name} 不是领桨`,
          memberId,
          seatNo: row.seatNo,
        });
      }
      if (m.strokeRate < config.slowStrokeRateMax && row.seatNo <= config.noSlowFrontRows) {
        issues.push({
          code: 'SLOW_FRONT_ROW',
          severity: 'error',
          message: `${m.name} 桨频偏慢（${m.strokeRate}），不能在前 ${config.noSlowFrontRows} 排`,
          memberId,
          seatNo: row.seatNo,
        });
      }
    }
  }

  const diff = Math.abs(left - right);
  if (diff > config.weightToleranceKg) {
    issues.push({
      code: 'WEIGHT_IMBALANCE',
      severity: 'error',
      message: `左右重量差 ${fmt(diff)}kg，超过上限 ${config.weightToleranceKg}kg`,
    });
  }
  const womenRequired = config.raceDivision === 'mixed' ? config.minWomen : 0;
  if (women < womenRequired) {
    issues.push({
      code: 'WOMEN_SHORTAGE',
      severity: 'error',
      message: `混合组要求女队员 ≥ ${womenRequired} 人，当前 ${women} 人`,
    });
  }

  return {
    ok: issues.every((i) => i.severity !== 'error'),
    weightDiffKg: fmt(diff),
    leftWeightKg: fmt(left),
    rightWeightKg: fmt(right),
    toleranceKg: config.weightToleranceKg,
    paddlerCount: count,
    womenCount: women,
    womenRequired,
    emptySeats: empty,
    issues,
  };
}

export function fmt(n: number): number {
  return Math.round(n * 10) / 10;
}

export function fmtKg(n: number): string {
  return `${fmt(n).toFixed(1)}kg`;
}

// ---- 常用操作 ----
export function placeMember(rows: PlanRow[], memberId: number, target: { seatNo: number; side: Side }): PlanRow[] {
  const next = rows.map((r) => ({ ...r }));
  // 记录被拖走者原来的位置
  const origin = findSeat(next, memberId);
  // 先从原位置移除
  for (const r of next) {
    if (r.leftMemberId === memberId) r.leftMemberId = null;
    if (r.rightMemberId === memberId) r.rightMemberId = null;
  }
  const row = next[target.seatNo - 1];
  if (!row) return next;
  const occupant = target.side === 'L' ? row.leftMemberId : row.rightMemberId;

  if (target.side === 'L') row.leftMemberId = memberId;
  else row.rightMemberId = memberId;

  if (occupant !== null && occupant !== memberId) {
    if (origin) {
      // 换座：把被顶掉的人放回拖走者原来的位置
      const r = next[origin.seatNo - 1]!;
      if (origin.side === 'L') r.leftMemberId = occupant;
      else r.rightMemberId = occupant;
    }
    // 否则（从替补池拖入）被顶掉的人下船
  }
  return next;
}

export function findSeat(rows: PlanRow[], memberId: number): { seatNo: number; side: Side } | null {
  for (const r of rows) {
    if (r.leftMemberId === memberId) return { seatNo: r.seatNo, side: 'L' };
    if (r.rightMemberId === memberId) return { seatNo: r.seatNo, side: 'R' };
  }
  return null;
}

export function removeMember(rows: PlanRow[], memberId: number): PlanRow[] {
  return rows.map((r) => ({
    ...r,
    leftMemberId: r.leftMemberId === memberId ? null : r.leftMemberId,
    rightMemberId: r.rightMemberId === memberId ? null : r.rightMemberId,
  }));
}

export function toggleLeader(rows: PlanRow[], seatNo: number, side: Side): PlanRow[] {
  return rows.map((r) => {
    if (r.seatNo !== seatNo) return r;
    if (side === 'L') return { ...r, leftIsLeader: !r.leftIsLeader };
    return { ...r, rightIsLeader: !r.rightIsLeader };
  });
}

export function rowStrength(row: PlanRow): number {
  const left = row.leftMemberId !== null ? 1 : 0;
  const right = row.rightMemberId !== null ? 1 : 0;
  return left + right;
}

// ---- 格式化时间 ----
export function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function timeLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return '已截止';
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${mins} 分钟后截止`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时后截止`;
  return `${Math.floor(hours / 24)} 天后截止`;
}

export function seatText(seatNo: number, side: Side): string {
  return `第 ${seatNo} 排 · ${side === 'L' ? '左舷' : '右舷'}`;
}
