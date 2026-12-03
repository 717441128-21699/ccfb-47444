// 共享类型：服务端、浏览器端共用（只放类型，不放运行时代码）

export type Side = 'L' | 'R'; // 船头朝前看：L=左舷(左桨)，R=右舷(右桨)
export type Paddle = 'long' | 'short';
export type Division = 'men' | 'mixed';
export type SignupStatus = 'in' | 'sub'; // in=正选；sub=替补（报名截止后/超员/被教练设替补）

export interface Member {
  id: number;
  name: string;
  weightKg: number;
  heightCm: number;
  habitualSide: 'L' | 'R' | 'both';
  strokeRate: number; // 习惯桨频（桨/分钟），低于配置阈值视为“桨频慢”
  canLead: boolean; // 教练标记的领桨
  isWoman: boolean;
  notes: string;
}

export interface Signup {
  id: number;
  eventId: number;
  memberId: number;
  status: SignupStatus;
  attended: boolean;
  createdAt: string;
  member: Member;
}

export interface Seat {
  seatNo: number; // 1..20，1 为最前排
  side: Side;
  memberId: number | null;
  isLeader: boolean; // 该座由教练/自动设为领桨位
}

export interface BoatConfig {
  raceDivision: Division;
  weightToleranceKg: number; // 左右差上限
  mixedMinWomen: number; // 混合组女队员最少人数
  minWomen: number; // 实际要求（= 混合组 ? max(赛事规定, 配置) : 0）
  paddleLongMinHeightCm: number; // 身高 ≥ 此值分长桨
  leaderRows: number; // 前 N 排只准领桨（这里 N=1）
  noSlowFrontRows: number; // 桨频慢的人不得排在前 N 排（默认 3）
  slowStrokeRateMax: number; // 桨频低于此值算“慢”
  maxPaddlers: number; // 固定 20
  lateSubOnly: boolean; // 截止后报名只能是替补
  allowEmptySeats: boolean; // 人不够时留空位（仍须满足重量差）
}

export interface SeatValidationIssue {
  code:
    | 'SIDE_MISMATCH'
    | 'WEIGHT_IMBALANCE'
    | 'LEADER_ROW'
    | 'SLOW_FRONT_ROW'
    | 'WOMEN_SHORTAGE'
    | 'MISSING_SEAT'
    | 'DUPLICATE_MEMBER'
    | 'NOT_ATTENDED'
    | 'IS_SUBSTITUTE'
    | 'PADDLE_HEIGHT';
  severity: 'error' | 'warning';
  message: string;
  seatNo?: number;
  side?: Side;
  memberId?: number;
}

export interface SeatValidation {
  ok: boolean; // 无 error
  weightDiffKg: number;
  leftWeightKg: number;
  rightWeightKg: number;
  toleranceKg: number;
  paddlerCount: number;
  womenCount: number;
  womenRequired: number;
  emptySeats: number;
  issues: SeatValidationIssue[];
}

export interface PlanRow {
  seatNo: number;
  leftMemberId: number | null;
  rightMemberId: number | null;
  leftIsLeader: boolean;
  rightIsLeader: boolean;
}

export interface EventInfo {
  id: number;
  name: string;
  startAt: string; // ISO
  signupDeadline: string; // ISO
  location: string;
  status: 'open' | 'locked' | 'done';
  boat: BoatConfig;
}

export interface PlanState {
  event: EventInfo;
  signups: Signup[];
  planVersion: number;
  planUpdatedAt: string | null;
  planUpdatedBy: string | null;
  rows: PlanRow[]; // 10 排，每排左右
  drummerId: number | null;
  coxswainId: number | null;
  validation: SeatValidation;
  substitutes: Signup[]; // 替补/未到场者列表（按报名时间）
}

export interface PublicSeat {
  seatNo: number;
  side: Side;
  memberId: number;
  name: string;
  weightKg: number;
  heightCm: number;
  paddle: Paddle;
  isLeader: boolean;
  isWoman: boolean;
}

export interface PublicBoard {
  event: EventInfo;
  planVersion: number;
  planUpdatedAt: string | null;
  planUpdatedBy: string | null;
  seats: PublicSeat[];
  rows: { seatNo: number; left: PublicSeat | null; right: PublicSeat | null }[];
  coxswain: { memberId: number; name: string } | null;
  drummer: { memberId: number; name: string } | null;
  leftWeightKg: number;
  rightWeightKg: number;
  weightDiffKg: number;
  substitutes: { name: string; signedUpAt: string; note: string }[];
}

// ---- WebSocket 协议 ----
export type ServerMessage =
  | { type: 'hello'; role: 'public' | 'coach' | 'member'; version: number }
  | { type: 'plan:changed'; eventId: number; planVersion: number; actor: string; at: string }
  | { type: 'signups:changed'; eventId: number; signupId: number; memberName: string; status: SignupStatus }
  | { type: 'board'; board: PublicBoard }
  | { type: 'plan'; state: PlanState }
  | { type: 'error'; message: string }
  | { type: 'pong' };
