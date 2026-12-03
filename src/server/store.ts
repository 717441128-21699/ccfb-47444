import { getDb } from './db.js';
import type {
  BoatConfig,
  EventInfo,
  Member,
  PlanRow,
  PlanState,
  PublicBoard,
  PublicSeat,
  SeatValidation,
  Side,
  Signup,
  SignupStatus,
} from '../shared/types.js';
import { paddleFor, rowsToAssignments, validateSeats } from './core/arrange.js';

const now = () => new Date().toISOString();

interface EventRow {
  id: number;
  name: string;
  start_at: string;
  signup_deadline: string;
  location: string;
  status: 'open' | 'locked' | 'done';
  race_division: 'men' | 'mixed';
  weight_tolerance_kg: number;
  mixed_min_women: number;
  paddle_long_min_height_cm: number;
  leader_rows: number;
  no_slow_front_rows: number;
  slow_stroke_rate_max: number;
  allow_empty_seats: number;
}

interface MemberRow {
  id: number;
  name: string;
  weight_kg: number;
  height_cm: number;
  habitual_side: 'L' | 'R' | 'both';
  stroke_rate: number;
  can_lead: number;
  is_woman: number;
  notes: string;
}

interface SignupRow {
  id: number;
  event_id: number;
  member_id: number;
  status: SignupStatus;
  attended: number;
  created_at: string;
}

export function toMember(r: MemberRow): Member {
  return {
    id: r.id,
    name: r.name,
    weightKg: r.weight_kg,
    heightCm: r.height_cm,
    habitualSide: r.habitual_side,
    strokeRate: r.stroke_rate,
    canLead: r.can_lead === 1,
    isWoman: r.is_woman === 1,
    notes: r.notes,
  };
}

export function eventConfig(e: EventRow): BoatConfig {
  const minWomen = e.race_division === 'mixed' ? e.mixed_min_women : 0;
  return {
    raceDivision: e.race_division,
    weightToleranceKg: e.weight_tolerance_kg,
    mixedMinWomen: e.mixed_min_women,
    minWomen,
    paddleLongMinHeightCm: e.paddle_long_min_height_cm,
    leaderRows: e.leader_rows,
    noSlowFrontRows: e.no_slow_front_rows,
    slowStrokeRateMax: e.slow_stroke_rate_max,
    maxPaddlers: 20,
    lateSubOnly: true,
    allowEmptySeats: e.allow_empty_seats === 1,
  };
}

export function toEventInfo(e: EventRow): EventInfo {
  return {
    id: e.id,
    name: e.name,
    startAt: e.start_at,
    signupDeadline: e.signup_deadline,
    location: e.location,
    status: e.status,
    boat: eventConfig(e),
  };
}

export function listEvents(): EventInfo[] {
  const rows = getDb().prepare('SELECT * FROM events ORDER BY start_at ASC').all() as unknown as EventRow[];
  return rows.map(toEventInfo);
}

export function getEventRow(id: number): EventRow | null {
  const row = getDb().prepare('SELECT * FROM events WHERE id = ?').get(id) as unknown as EventRow | undefined;
  return row ?? null;
}

export function getEvent(id: number): EventInfo | null {
  const e = getEventRow(id);
  return e ? toEventInfo(e) : null;
}

export function listMembers(): Member[] {
  const rows = getDb().prepare('SELECT * FROM members ORDER BY id').all() as unknown as MemberRow[];
  return rows.map(toMember);
}

export function getMember(id: number): Member | null {
  const row = getDb().prepare('SELECT * FROM members WHERE id = ?').get(id) as unknown as MemberRow | undefined;
  return row ? toMember(row) : null;
}

export function listSignups(eventId: number): Signup[] {
  const rows = getDb()
    .prepare(
      `SELECT s.*, m.name, m.weight_kg, m.height_cm, m.habitual_side, m.stroke_rate, m.can_lead, m.is_woman, m.notes
       FROM signups s JOIN members m ON m.id = s.member_id
       WHERE s.event_id = ? ORDER BY s.created_at ASC`,
    )
    .all(eventId) as unknown as Array<SignupRow & MemberRow>;

  return rows.map((r) => ({
    id: r.id,
    eventId: r.event_id,
    memberId: r.member_id,
    status: r.status,
    attended: r.attended === 1,
    createdAt: r.created_at,
    // 注意：联表时 s.id 与 m.id 同名列，这里必须用 member_id 重建 Member
    member: toMember({ ...r, id: r.member_id }),
  }));
}

export function getSignup(eventId: number, memberId: number): Signup | null {
  return listSignups(eventId).find((s) => s.memberId === memberId) ?? null;
}

/**
 * 报名：截止时间前为正式（in）；截止后自动成为替补（sub）。
 * 重复报名更新体重/身高/习惯边等信息（报名表里可改自己的数据）。
 */
export function signUp(input: {
  eventId: number;
  memberId: number;
  weightKg?: number;
  heightCm?: number;
  habitualSide?: Side | 'both';
}): { signup: Signup; late: boolean } | { error: string } {
  const db = getDb();
  const event = getEventRow(input.eventId);
  if (!event) return { error: '活动不存在' };
  if (event.status === 'done') return { error: '活动已结束' };

  const member = getMember(input.memberId);
  if (!member) return { error: '队员不存在' };

  const deadline = new Date(event.signup_deadline).getTime();
  const late = Date.now() > deadline;
  const lateSubOnly = eventConfig(event).lateSubOnly;

  const existing = getSignup(input.eventId, input.memberId);
  let status: SignupStatus;
  if (existing) {
    // 已报名不改状态；只有在“截止后报名只能当替补”且新报名时降级
    status = existing.status;
  } else {
    status = late && lateSubOnly ? 'sub' : 'in';
  }

  if (input.weightKg !== undefined || input.heightCm !== undefined || input.habitualSide !== undefined) {
    db.prepare(
      `UPDATE members SET weight_kg = COALESCE(?, weight_kg), height_cm = COALESCE(?, height_cm),
       habitual_side = COALESCE(?, habitual_side) WHERE id = ?`,
    ).run(
      input.weightKg ?? null,
      input.heightCm ?? null,
      input.habitualSide ?? null,
      input.memberId,
    );
  }

  if (existing) {
    db.prepare('UPDATE signups SET status = ?, attended = 1 WHERE id = ?').run(status, existing.id);
  } else {
    db.prepare('INSERT INTO signups (event_id, member_id, status, attended, created_at) VALUES (?,?,?,?,?)').run(
      input.eventId,
      input.memberId,
      status,
      1,
      now(),
    );
  }

  const signup = getSignup(input.eventId, input.memberId);
  return signup ? { signup, late } : { error: '报名写入失败' };
}

export function setSignupStatus(signupId: number, status: SignupStatus): Signup | null {
  const db = getDb();
  db.prepare('UPDATE signups SET status = ? WHERE id = ?').run(status, signupId);
  const row = db.prepare('SELECT event_id, member_id FROM signups WHERE id = ?').get(signupId) as
    | { event_id: number; member_id: number }
    | undefined;
  return row ? getSignup(row.event_id, row.member_id) : null;
}

export function setAttended(signupId: number, attended: boolean): Signup | null {
  const db = getDb();
  db.prepare('UPDATE signups SET attended = ? WHERE id = ?').run(attended ? 1 : 0, signupId);
  const row = db.prepare('SELECT event_id, member_id FROM signups WHERE id = ?').get(signupId) as
    | { event_id: number; member_id: number }
    | undefined;
  return row ? getSignup(row.event_id, row.member_id) : null;
}

export function updateEventConfig(
  eventId: number,
  patch: Partial<{
    raceDivision: 'men' | 'mixed';
    weightToleranceKg: number;
    mixedMinWomen: number;
    paddleLongMinHeightCm: number;
    noSlowFrontRows: number;
    slowStrokeRateMax: number;
    status: 'open' | 'locked' | 'done';
    signupDeadline: string;
  }>,
): EventInfo | null {
  const db = getDb();
  const sets: string[] = [];
  const vals: Array<string | number> = [];
  const map: Record<string, string> = {
    raceDivision: 'race_division',
    weightToleranceKg: 'weight_tolerance_kg',
    mixedMinWomen: 'mixed_min_women',
    paddleLongMinHeightCm: 'paddle_long_min_height_cm',
    noSlowFrontRows: 'no_slow_front_rows',
    slowStrokeRateMax: 'slow_stroke_rate_max',
    status: 'status',
    signupDeadline: 'signup_deadline',
  };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    const col = map[k];
    if (!col) continue;
    sets.push(`${col} = ?`);
    vals.push(v as string | number);
  }
  if (sets.length > 0) {
    db.prepare(`UPDATE events SET ${sets.join(', ')} WHERE id = ?`).run(...vals, eventId);
  }
  return getEvent(eventId);
}

// ---------------------------------------------------------------------------
// 计划（座位）存取
// ---------------------------------------------------------------------------

export interface StoredPlan {
  eventId: number;
  version: number;
  rows: PlanRow[];
  drummerId: number | null;
  coxswainId: number | null;
  updatedAt: string;
  updatedBy: string;
}

export function getStoredPlan(eventId: number): StoredPlan | null {
  const row = getDb().prepare('SELECT * FROM plans WHERE event_id = ?').get(eventId) as
    | {
        event_id: number;
        version: number;
        rows_json: string;
        drummer_id: number | null;
        coxswain_id: number | null;
        updated_at: string;
        updated_by: string;
      }
    | undefined;
  if (!row) return null;
  return {
    eventId: row.event_id,
    version: row.version,
    rows: JSON.parse(row.rows_json) as PlanRow[],
    drummerId: row.drummer_id,
    coxswainId: row.coxswain_id,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  };
}

export function savePlan(
  eventId: number,
  rows: PlanRow[],
  opts: { drummerId?: number | null; coxswainId?: number | null; updatedBy: string },
): StoredPlan | null {
  const db = getDb();
  const prev = getStoredPlan(eventId);
  const version = (prev?.version ?? 0) + 1;
  const at = now();
  db.prepare(
    `INSERT INTO plans (event_id, version, rows_json, drummer_id, coxswain_id, updated_at, updated_by)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(event_id) DO UPDATE SET version = excluded.version, rows_json = excluded.rows_json,
       drummer_id = excluded.drummer_id, coxswain_id = excluded.coxswain_id,
       updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  ).run(
    eventId,
    version,
    JSON.stringify(rows),
    opts.drummerId ?? prev?.drummerId ?? null,
    opts.coxswainId ?? prev?.coxswainId ?? null,
    at,
    opts.updatedBy,
  );
  return getStoredPlan(eventId);
}

// ---------------------------------------------------------------------------
// 组合视图
// ---------------------------------------------------------------------------

export function buildPlanState(eventId: number, updatedBy = ''): PlanState | null {
  const event = getEvent(eventId);
  if (!event) return null;
  const signups = listSignups(eventId);
  const stored = getStoredPlan(eventId);
  const rows = stored?.rows ?? emptyRows();
  const inSignups = signups.filter((s) => s.status === 'in' && s.attended);
  const subs = signups.filter((s) => s.status === 'sub' || !s.attended);
  const validation = validatePlan(rows, inSignups, event.boat);

  return {
    event,
    signups,
    planVersion: stored?.version ?? 0,
    planUpdatedAt: stored?.updatedAt ?? null,
    planUpdatedBy: stored?.updatedBy ?? null,
    rows,
    drummerId: stored?.drummerId ?? null,
    coxswainId: stored?.coxswainId ?? null,
    validation,
    substitutes: subs,
  };
}

export function emptyRows(): PlanRow[] {
  return Array.from({ length: 10 }, (_, i) => ({
    seatNo: i + 1,
    leftMemberId: null,
    rightMemberId: null,
    leftIsLeader: false,
    rightIsLeader: false,
  }));
}

export function validatePlan(rows: PlanRow[], inSignups: Signup[], config: BoatConfig): SeatValidation {
  const memberById = new Map(inSignups.map((s) => [s.memberId, s.member]));
  const seats = rowsToAssignments(rows);
  return validateSeats({
    seats,
    members: [...memberById.values()],
    attendedMemberIds: new Set(inSignups.map((s) => s.memberId)),
    substituteMemberIds: new Set(),
    config,
  });
}

export function buildPublicBoard(eventId: number): PublicBoard | null {
  const event = getEvent(eventId);
  if (!event) return null;
  const stored = getStoredPlan(eventId);
  const rows = stored?.rows ?? emptyRows();
  const signups = listSignups(eventId);
  const byId = new Map(signups.map((s) => [s.memberId, s]));

  const seatOf = (memberId: number | null, seatNo: number, side: Side, isLeader: boolean): PublicSeat | null => {
    if (memberId === null) return null;
    const s = byId.get(memberId);
    if (!s) return null;
    return {
      seatNo,
      side,
      memberId,
      name: s.member.name,
      weightKg: s.member.weightKg,
      heightCm: s.member.heightCm,
      paddle: paddleFor(s.member, event.boat),
      isLeader,
      isWoman: s.member.isWoman,
    };
  };

  const seats: PublicSeat[] = [];
  const rowViews = rows.map((r) => {
    const left = seatOf(r.leftMemberId, r.seatNo, 'L', r.leftIsLeader);
    const right = seatOf(r.rightMemberId, r.seatNo, 'R', r.rightIsLeader);
    if (left) seats.push(left);
    if (right) seats.push(right);
    return { seatNo: r.seatNo, left, right };
  });

  const leftWeightKg = seats.filter((s) => s.side === 'L').reduce((a, s) => a + s.weightKg, 0);
  const rightWeightKg = seats.filter((s) => s.side === 'R').reduce((a, s) => a + s.weightKg, 0);

  const drummerSignup = stored?.drummerId ? byId.get(stored.drummerId) : null;
  const coxSignup = stored?.coxswainId ? byId.get(stored.coxswainId) : null;

  const substitutes = signups
    .filter((s) => s.status === 'sub' || !s.attended)
    .map((s) => ({
      name: s.member.name,
      signedUpAt: s.createdAt,
      note: s.status === 'sub' ? '截止后报名/替补' : '未到场',
    }));

  return {
    event,
    planVersion: stored?.version ?? 0,
    planUpdatedAt: stored?.updatedAt ?? null,
    planUpdatedBy: stored?.updatedBy ?? null,
    seats,
    rows: rowViews,
    coxswain: coxSignup ? { memberId: coxSignup.memberId, name: coxSignup.member.name } : null,
    drummer: drummerSignup ? { memberId: drummerSignup.memberId, name: drummerSignup.member.name } : null,
    leftWeightKg: round1(leftWeightKg),
    rightWeightKg: round1(rightWeightKg),
    weightDiffKg: round1(Math.abs(leftWeightKg - rightWeightKg)),
    substitutes,
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
