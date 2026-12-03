// 排座核心：纯函数，无 IO，便于单元测试。
//
// 需求 1 的全部约束在这里实现：
//  - 左右桨手总体重差 ≤ weightToleranceKg（空格按 0kg 计入）
//  - 只会划一边的人不能被排到另一边
//  - 第 1 排（领桨排）只放 canLead 的人
//  - 桨频慢（strokeRate < slowStrokeRateMax）不得排在前 noSlowFrontRows 排
//  - 混合组：女队员 ≥ minWomen
//  - 人不够 20 时留空位，但仍要满足重量差
//
// 需求 2 的骨干（替补、组别、男女下限、长短桨）也在这里体现。

import type {
  BoatConfig,
  Member,
  Paddle,
  PlanRow,
  SeatValidation,
  SeatValidationIssue,
  Side,
  Signup,
} from '../../shared/types.js';

export const ROWS = 10;
export const SEATS_PER_SIDE = 10;
export const PADDLERS = ROWS * 2; // 20 个桨手位（鼓手、舵手另算）

export interface SeatAssignment {
  seatNo: number;
  side: Side;
  memberId: number | null;
  isLeader: boolean;
}

export function emptySeats(): SeatAssignment[] {
  const out: SeatAssignment[] = [];
  for (let row = 1; row <= ROWS; row++) {
    out.push({ seatNo: row, side: 'L', memberId: null, isLeader: false });
    out.push({ seatNo: row, side: 'R', memberId: null, isLeader: false });
  }
  return out;
}

export function seatIndex(seatNo: number, side: Side): number {
  return (seatNo - 1) * 2 + (side === 'L' ? 0 : 1);
}

export function rowsToAssignments(rows: PlanRow[]): SeatAssignment[] {
  const out = emptySeats();
  for (const row of rows) {
    const l = out[seatIndex(row.seatNo, 'L')];
    const r = out[seatIndex(row.seatNo, 'R')];
    if (l) {
      l.memberId = row.leftMemberId;
      l.isLeader = row.leftIsLeader;
    }
    if (r) {
      r.memberId = row.rightMemberId;
      r.isLeader = row.rightIsLeader;
    }
  }
  return out;
}

export function assignmentsToRows(seats: SeatAssignment[]): PlanRow[] {
  const rows: PlanRow[] = [];
  for (let row = 1; row <= ROWS; row++) {
    const l = seats[seatIndex(row, 'L')];
    const r = seats[seatIndex(row, 'R')];
    rows.push({
      seatNo: row,
      leftMemberId: l?.memberId ?? null,
      rightMemberId: r?.memberId ?? null,
      leftIsLeader: l?.isLeader ?? false,
      rightIsLeader: r?.isLeader ?? false,
    });
  }
  return rows;
}

export function paddleFor(m: Member, config: BoatConfig): Paddle {
  return m.heightCm >= config.paddleLongMinHeightCm ? 'long' : 'short';
}

export function isSlow(m: Member, config: BoatConfig): boolean {
  return m.strokeRate < config.slowStrokeRateMax;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function sideName(s: Side | 'both'): string {
  return s === 'L' ? '左' : s === 'R' ? '右' : s;
}

// ---------------------------------------------------------------------------
// 校验
// ---------------------------------------------------------------------------

export interface ValidateInput {
  seats: SeatAssignment[];
  members: Member[];
  attendedMemberIds: Set<number>;
  substituteMemberIds: Set<number>;
  config: BoatConfig;
  /** 允许把未到场/替补者排上（自动排座结果自检时用） */
  allowIneligible?: boolean;
}

export function validateSeats(input: ValidateInput): SeatValidation {
  const { seats, members, attendedMemberIds, substituteMemberIds, config } = input;
  const memberById = new Map(members.map((m) => [m.id, m]));
  const issues: SeatValidationIssue[] = [];

  const seen = new Set<number>();
  let leftWeightKg = 0;
  let rightWeightKg = 0;
  let womenCount = 0;
  let paddlerCount = 0;
  let emptySeats = 0;

  for (const seat of seats) {
    if (seat.memberId === null) {
      emptySeats++;
      continue;
    }
    paddlerCount++;
    const m = memberById.get(seat.memberId);
    if (seen.has(seat.memberId)) {
      issues.push({
        code: 'DUPLICATE_MEMBER',
        severity: 'error',
        message: `${m?.name ?? '#' + seat.memberId} 被排在多个位置`,
        memberId: seat.memberId,
      });
      continue;
    }
    seen.add(seat.memberId);

    if (!m) {
      issues.push({
        code: 'NOT_ATTENDED',
        severity: 'error',
        message: `第 ${seat.seatNo} 排${sideName(seat.side)}边的人不存在`,
        seatNo: seat.seatNo,
        side: seat.side,
      });
      continue;
    }

    if (!input.allowIneligible) {
      if (substituteMemberIds.has(m.id)) {
        issues.push({
          code: 'IS_SUBSTITUTE',
          severity: 'error',
          message: `${m.name} 是替补，不能排进桨手位`,
          memberId: m.id,
          seatNo: seat.seatNo,
          side: seat.side,
        });
      }
      if (!attendedMemberIds.has(m.id)) {
        issues.push({
          code: 'NOT_ATTENDED',
          severity: 'warning',
          message: `${m.name} 本次未报名/未到场`,
          memberId: m.id,
          seatNo: seat.seatNo,
          side: seat.side,
        });
      }
    }

    if (m.habitualSide !== 'both' && m.habitualSide !== seat.side) {
      issues.push({
        code: 'SIDE_MISMATCH',
        severity: 'error',
        message: `${m.name} 只会划${sideName(m.habitualSide)}边，被排到了${sideName(seat.side)}边`,
        memberId: m.id,
        seatNo: seat.seatNo,
        side: seat.side,
      });
    }

    if (seat.side === 'L') leftWeightKg += m.weightKg;
    else rightWeightKg += m.weightKg;
    if (m.isWoman) womenCount++;

    if (seat.seatNo <= config.leaderRows && !m.canLead) {
      issues.push({
        code: 'LEADER_ROW',
        severity: 'error',
        message: `第 ${seat.seatNo} 排是领桨排，${m.name} 未被标记为领桨`,
        memberId: m.id,
        seatNo: seat.seatNo,
      });
    }
    if (isSlow(m, config) && seat.seatNo <= config.noSlowFrontRows) {
      issues.push({
        code: 'SLOW_FRONT_ROW',
        severity: 'error',
        message: `${m.name} 桨频偏慢（${m.strokeRate} 桨/分），不得排在前 ${config.noSlowFrontRows} 排`,
        memberId: m.id,
        seatNo: seat.seatNo,
      });
    }
  }

  const weightDiffKg = Math.abs(leftWeightKg - rightWeightKg);
  if (weightDiffKg > config.weightToleranceKg) {
    issues.push({
      code: 'WEIGHT_IMBALANCE',
      severity: 'error',
      message: `左右重量差 ${round1(weightDiffKg)}kg，超过上限 ${config.weightToleranceKg}kg`,
    });
  }

  const womenRequired = config.raceDivision === 'mixed' ? config.minWomen : 0;
  if (womenCount < womenRequired) {
    issues.push({
      code: 'WOMEN_SHORTAGE',
      severity: 'error',
      message: `混合组要求女队员 ≥ ${womenRequired} 人，当前 ${womenCount} 人`,
    });
  }

  if (emptySeats > 0 && !config.allowEmptySeats) {
    issues.push({
      code: 'MISSING_SEAT',
      severity: 'warning',
      message: `还有 ${emptySeats} 个空位（人不够时允许留空，但重量差仍须达标）`,
    });
  }

  // 长/短桨只做提示：船上可以换桨，不阻断排座
  for (const seat of seats) {
    if (seat.memberId === null) continue;
    const m = memberById.get(seat.memberId);
    if (!m) continue;
    const expected = paddleFor(m, config);
    if (expected === 'long' && m.heightCm < config.paddleLongMinHeightCm) {
      issues.push({
        code: 'PADDLE_HEIGHT',
        severity: 'warning',
        message: `${m.name} 身高 ${m.heightCm}cm，分短桨`,
        memberId: m.id,
        seatNo: seat.seatNo,
        side: seat.side,
      });
    }
  }

  return {
    ok: issues.every((i) => i.severity !== 'error'),
    weightDiffKg: round1(weightDiffKg),
    leftWeightKg: round1(leftWeightKg),
    rightWeightKg: round1(rightWeightKg),
    toleranceKg: config.weightToleranceKg,
    paddlerCount,
    womenCount,
    womenRequired,
    emptySeats,
    issues,
  };
}

// ---------------------------------------------------------------------------
// 自动排座
// ---------------------------------------------------------------------------

export interface ArrangeInput {
  /** 报名者（含替补；函数自行筛选） */
  candidates: Signup[];
  config: BoatConfig;
  /** 教练优先指定的领桨（会员 id） */
  preferredLeaders?: number[];
  /** 教练指定必须上船的人（会员 id） */
  mustInclude?: number[];
}

export interface ArrangeResult {
  seats: SeatAssignment[];
  validation: SeatValidation;
  roster: Member[];
  substitutes: Member[];
  notes: string[];
  drummerId: number | null;
  coxswainId: number | null;
}

/**
 * 自动排座：
 *  1. 领桨排（左右各 1），优先教练指定、优先高桨频
 *  2. 选名单：混合组先补女队员；单边队员不可替代；两端可划者补满 20
 *  3. 分左右：单边固定；两端可划者用「人数受约束的子集和 DP」使重量差最小
 *  4. 落座：领桨在第 1 排；快桨前排，慢桨只从第 noSlowFrontRows+1 排起
 *  5. 落选者成为替补（可被教练唤回）
 */
export function autoArrange(input: ArrangeInput): ArrangeResult {
  const { config } = input;
  const notes: string[] = [];
  const attend = input.candidates.filter((s) => s.attended && s.status === 'in');
  const prefLeaders = new Set(input.preferredLeaders ?? []);
  const must = new Set(input.mustInclude ?? []);

  if (attend.length === 0) {
    const seats = emptySeats();
    return {
      seats,
      validation: validateSeats({
        seats,
        members: [],
        attendedMemberIds: new Set(),
        substituteMemberIds: new Set(),
        config,
        allowIneligible: true,
      }),
      roster: [],
      substitutes: [],
      notes: ['本次没有正式到场队员'],
      drummerId: null,
      coxswainId: null,
    };
  }

  // --- 1. 领桨 ---
  const leaderPool = attend
    .filter((s) => s.member.canLead)
    .sort((a, b) => {
      const pa = prefLeaders.has(a.memberId) ? 1 : 0;
      const pb = prefLeaders.has(b.memberId) ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return b.member.strokeRate - a.member.strokeRate;
    });
  const leadL = leaderPool.find((s) => s.member.habitualSide === 'L' || s.member.habitualSide === 'both');
  const leadR = leaderPool.find(
    (s) =>
      s.member.id !== leadL?.member.id &&
      (s.member.habitualSide === 'R' || s.member.habitualSide === 'both'),
  );
  if (!leadL) notes.push('左侧没有可用的领桨手，第 1 排左边会空着');
  if (!leadR) notes.push('右侧没有可用的领桨手，第 1 排右边会空着');
  const leaders = [leadL, leadR].filter((s): s is Signup => Boolean(s));
  const leaderIds = new Set(leaders.map((s) => s.memberId));

  // --- 2. 选名单 + 分左右 ---
  // 单边队员只能坐对应侧；某侧单边队员超过 10 个时需要取舍。
  // 两端可划者用来补位/配平；最后做一步局部搜索（换人/换边/撤人）把重量差压到最小。
  const rest = attend.filter((s) => !leaderIds.has(s.memberId));
  const forced: Signup[] = rest.filter((s) => must.has(s.memberId));
  let optional: Signup[] = rest.filter((s) => !must.has(s.memberId));

  // 混合组女队员下限（领桨中的女性也算）
  const womenLeader = leaders.filter((s) => s.member.isWoman).length;
  const womenForced = forced.filter((s) => s.member.isWoman).length;
  const womenNeed = config.raceDivision === 'mixed' ? Math.max(0, config.minWomen - womenLeader - womenForced) : 0;
  if (womenNeed > 0) {
    const women = optional
      .filter((s) => s.member.isWoman)
      .sort((a, b) => b.member.weightKg - a.member.weightKg);
    if (women.length < womenNeed) {
      notes.push(`女队员不足：混合组要求 ${config.minWomen} 人，目前只有 ${womenLeader + womenForced + women.length} 人`);
    }
    for (const w of women.slice(0, womenNeed)) forced.push(w);
    optional = optional.filter((s) => !forced.some((f) => f.memberId === s.memberId));
  }

  // 每侧容量（领桨已占位）
  const capL = SEATS_PER_SIDE - (leadL ? 1 : 0);
  const capR = SEATS_PER_SIDE - (leadR ? 1 : 0);

  const forcedL = forced.filter((s) => s.member.habitualSide === 'L');
  const forcedR = forced.filter((s) => s.member.habitualSide === 'R');
  const forcedBoth = forced.filter((s) => s.member.habitualSide === 'both');
  const optL = optional.filter((s) => s.member.habitualSide === 'L');
  const optR = optional.filter((s) => s.member.habitualSide === 'R');
  const optBoth = optional
    .filter((s) => s.member.habitualSide === 'both')
    .sort((a, b) => b.member.weightKg - a.member.weightKg);

  if (forcedL.length > capL) notes.push(`教练指定的左舷单边队员 ${forcedL.length} 人，超过左侧 ${capL} 个位`);
  if (forcedR.length > capR) notes.push(`教练指定的右舷单边队员 ${forcedR.length} 人，超过右侧 ${capR} 个位`);

  const leadWeightL = weightOf(leadL);
  const leadWeightR = weightOf(leadR);

  // 暂定名单：单边优先，超员部分先放到池子里（局部搜索决定谁下船）
  const rosterL: Signup[] = [...forcedL, ...optL].slice(0, capL);
  const rosterR: Signup[] = [...forcedR, ...optR].slice(0, capR);
  const dropped: Signup[] = [...forcedL, ...optL].slice(capL).concat([...forcedR, ...optR].slice(capR));

  // 两端可划者：用 DP 在剩余容量内分配左右。
  // 若池子大于两侧剩余容量，DP 会因为「所有人必须分配」而无解，
  // 所以先按容量淘汰一批（优先淘汰重量上最“碍事”的），再进 DP。
  const bothPool = [...forcedBoth, ...optBoth];
  const bothCapacity = Math.max(0, capL - rosterL.length) + Math.max(0, capR - rosterR.length);
  const bothBench: Signup[] = [];
  if (bothPool.length > bothCapacity) {
    // 淘汰多余：protect 教练指定；其余按重量从大到小留（大体重更利于配平）
    const protectedBoth = forcedBoth;
    const trimmable = bothPool.filter((s) => !protectedBoth.includes(s));
    trimmable.sort((a, b) => b.member.weightKg - a.member.weightKg);
    const keepCount = Math.max(0, bothCapacity - protectedBoth.length);
    const keep = new Set([...protectedBoth, ...trimmable.slice(0, keepCount)].map((s) => s.memberId));
    for (const s of bothPool) if (!keep.has(s.memberId)) bothBench.push(s);
    notes.push(`${bothBench.length} 名两端可划的队员因座位不足被列为替补（可拖动替换）`);
  }
  const splitPool = bothPool.filter((s) => !bothBench.some((b) => b.memberId === s.memberId));
  const split = splitBoth(
    splitPool,
    leadWeightL + sumWeight(rosterL),
    leadWeightR + sumWeight(rosterR),
    Math.max(0, capL - rosterL.length),
    Math.max(0, capR - rosterR.length),
  );
  const finalL: Signup[] = [...rosterL, ...splitPool.filter((s) => split.leftIds.includes(s.memberId))];
  const finalR: Signup[] = [...rosterR, ...splitPool.filter((s) => split.rightIds.includes(s.memberId))];
  for (const s of splitPool) {
    const placed = split.leftIds.includes(s.memberId) || split.rightIds.includes(s.memberId);
    if (!placed) dropped.push(s);
  }
  dropped.push(...bothBench);
  // 每侧座位数硬上限：超出的人下船（placeSide 塞不下的会静默丢掉，必须提前处理）
  if (finalL.length > capL) {
    dropped.push(...finalL.splice(capL));
  }
  if (finalR.length > capR) {
    dropped.push(...finalR.splice(capR));
  }

  // --- 局部搜索：换人/换边/撤人，继续缩小重量差 ---
  const bench = [...dropped];
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 300) {
    improved = false;
    const diffNow = Math.abs(leadWeightL + sumWeight(finalL) - (leadWeightR + sumWeight(finalR)));
    if (diffNow <= 0.5) break;
    let bestApply: (() => void) | null = null;
    let bestDiff = diffNow;

    const offer = (apply: () => void, diff: number) => {
      if (diff < bestDiff - 1e-9) {
        bestDiff = diff;
        bestApply = apply;
      }
    };
    const lKg = () => leadWeightL + sumWeight(finalL);
    const rKg = () => leadWeightR + sumWeight(finalR);

    // (a) 左舷换人：用船下的候补替换左舷的人
    for (let i = 0; i < finalL.length; i++) {
      const out = finalL[i]!;
      if (must.has(out.memberId) || out.memberId === leadL?.memberId) continue;
      for (let j = 0; j < bench.length; j++) {
        const inn = bench[j]!;
        if (!eligible(inn, 'L')) continue;
        const newDiff = Math.abs(lKg() - out.member.weightKg + inn.member.weightKg - rKg());
        offer(() => {
          finalL[i] = inn;
          bench[j] = out;
        }, newDiff);
      }
    }
    // (b) 右舷换人
    for (let i = 0; i < finalR.length; i++) {
      const out = finalR[i]!;
      if (must.has(out.memberId) || out.memberId === leadR?.memberId) continue;
      for (let j = 0; j < bench.length; j++) {
        const inn = bench[j]!;
        if (!eligible(inn, 'R')) continue;
        const newDiff = Math.abs(lKg() - (rKg() - out.member.weightKg + inn.member.weightKg));
        offer(() => {
          finalR[i] = inn;
          bench[j] = out;
        }, newDiff);
      }
    }
    // (c) 左右对调（两人都能划另一侧）
    for (let i = 0; i < finalL.length; i++) {
      const a = finalL[i]!;
      if (a.member.habitualSide !== 'both' || a.memberId === leadL?.memberId) continue;
      for (let j = 0; j < finalR.length; j++) {
        const b = finalR[j]!;
        if (b.member.habitualSide !== 'both' || b.memberId === leadR?.memberId) continue;
        const newDiff = Math.abs(
          lKg() - a.member.weightKg + b.member.weightKg - (rKg() - b.member.weightKg + a.member.weightKg),
        );
        offer(() => {
          finalL[i] = b;
          finalR[j] = a;
        }, newDiff);
      }
    }
    // (d) 从重的一侧撤人留空位（只在撤人后确实更平衡时才采用）
    const heavyIsL = lKg() > rKg();
    const heavy = heavyIsL ? finalL : finalR;
    for (let i = 0; i < heavy.length; i++) {
      const out = heavy[i]!;
      if (must.has(out.memberId) || out.memberId === leadL?.memberId || out.memberId === leadR?.memberId) continue;
      const newDiff = Math.abs(
        lKg() - (heavyIsL ? out.member.weightKg : 0) - (rKg() - (heavyIsL ? 0 : out.member.weightKg)),
      );
      offer(() => {
        heavy.splice(i, 1);
        bench.push(out);
      }, newDiff);
    }

    if (bestApply) {
      (bestApply as () => void)();
      improved = true;
    }
  }

  if (Math.abs(leadWeightL + sumWeight(finalL) - (leadWeightR + sumWeight(finalR))) > config.weightToleranceKg) {
    notes.push('按当前可用队员无法把左右重量差压进规定范围：可增加两端可划的队员，或放宽差重上限');
  }

  // --- 3. 落座 ---
  const seats = emptySeats();
  setSeat(seats, 1, 'L', leadL?.memberId ?? null, Boolean(leadL));
  setSeat(seats, 1, 'R', leadR?.memberId ?? null, Boolean(leadR));
  placeSide(seats, 'L', finalL, config);
  placeSide(seats, 'R', finalR, config);

  const roster = [...leaders.map((s) => s.member), ...finalL.map((s) => s.member), ...finalR.map((s) => s.member)];
  const rosterIds = new Set(roster.map((m) => m.id));
  // 替补 = 到场但没上船的人（含因截止后报名而 status=sub 的人）
  const substitutes = input.candidates
    .filter((s) => s.attended && !rosterIds.has(s.memberId))
    .map((s) => s.member);

  const validation = validateSeats({
    seats,
    members: roster,
    attendedMemberIds: new Set(attend.map((s) => s.memberId)),
    substituteMemberIds: new Set(substitutes.map((m) => m.id)),
    config,
    allowIneligible: true,
  });

  // 鼓手/舵手不占桨手位：只能从没上船的人里挑（替补/未到场者优先，其次领桨以外的人）
  // 一条船 20 个桨手 + 1 鼓手 + 1 舵手，鼓手和舵手不可以同时是桨手。
  const benchSignups = input.candidates.filter(
    (s) => s.attended && !rosterIds.has(s.memberId) && s.memberId !== leadL?.memberId && s.memberId !== leadR?.memberId,
  );
  const drummerSignups = benchSignups.find((s) => s.member.canLead) ?? benchSignups[0];
  const coxSignups = benchSignups.find((s) => s.member.id !== drummerSignups?.member.id) ?? undefined;

  return {
    seats,
    validation,
    roster,
    substitutes,
    notes,
    drummerId: drummerSignups?.memberId ?? null,
    coxswainId: coxSignups?.memberId ?? null,
  };
}

function eligible(s: Signup, side: Side): boolean {
  return s.member.habitualSide === 'both' || s.member.habitualSide === side;
}

function weightOf(s: Signup | undefined): number {
  return s ? s.member.weightKg : 0;
}

function sumWeight(xs: Signup[]): number {
  return xs.reduce((a, s) => a + s.member.weightKg, 0);
}

function setSeat(seats: SeatAssignment[], seatNo: number, side: Side, memberId: number | null, isLeader: boolean) {
  const seat = seats[seatIndex(seatNo, side)];
  if (seat) {
    seat.memberId = memberId;
    seat.isLeader = isLeader;
  }
}

interface SideSplit {
  leftIds: number[];
  rightIds: number[];
  leftKg: number;
  rightKg: number;
}

/**
 * 把「两端可划」的人分到左右两侧：
 *  - 左侧已用 capL 个位置、右侧 capR 个
 *  - 用 0/1 背包（重量单位 0.5kg，带人数维度）求使 |左重-右重| 最小的组合
 *  - 如果池子较小（n ≤ 20），复杂度 O(n² × 总重量) 完全够用
 */
export function splitBoth(pool: Signup[], baseL: number, baseR: number, capL: number, capR: number): SideSplit {
  const m = pool.length;
  if (m === 0) return { leftIds: [], rightIds: [], leftKg: 0, rightKg: 0 };

  const U = 0.5;
  const wq = pool.map((s) => Math.round(s.member.weightKg / U));
  const total = wq.reduce((a, b) => a + b, 0);
  const baseLq = Math.round(baseL / U);
  const baseRq = Math.round(baseR / U);
  const S = total + 1;
  const C = m + 1;
  const dp = new Uint8Array(C * S);
  const prevS = new Int32Array(C * S).fill(-1);
  const prevC = new Int16Array(C * S).fill(-1);
  const prevI = new Int16Array(C * S).fill(-1);
  dp[0] = 1;

  for (let i = 0; i < m; i++) {
    const wi = wq[i] ?? 0;
    for (let c = m - 1; c >= 0; c--) {
      for (let s = total - wi; s >= 0; s--) {
        if (!dp[c * S + s]) continue;
        const idx = (c + 1) * S + s + wi;
        if (dp[idx]) continue;
        dp[idx] = 1;
        prevS[idx] = s;
        prevC[idx] = c;
        prevI[idx] = i;
      }
    }
  }

  // 可选的左侧人数范围：左侧容不下的人必须去右侧，反之亦然
  const cMin = Math.max(0, m - capR);
  const cMax = Math.min(m, capL);
  // 目标：baseL + x ≈ baseR + (total - x) → 2x ≈ baseR - baseL + total
  const target2 = baseRq - baseLq + total;
  let bestC = -1;
  let bestS = 0;
  let bestCost = Infinity;
  for (let c = cMin; c <= cMax; c++) {
    for (let s = 0; s <= total; s++) {
      if (!dp[c * S + s]) continue;
      const cost = Math.abs(2 * s - target2);
      if (cost < bestCost) {
        bestCost = cost;
        bestC = c;
        bestS = s;
      }
    }
  }
  // 极端情况：没有满足人数约束的组合（池子/容量矛盾），退回全给较空的一侧
  if (bestC < 0) {
    const leftIds = pool.slice(0, Math.max(0, Math.min(capL, m))).map((s) => s.memberId);
    const rightIds = pool.filter((s) => !leftIds.includes(s.memberId)).map((s) => s.memberId);
    return { leftIds, rightIds, leftKg: round1(sumWeight(pool.filter((s) => leftIds.includes(s.memberId)))),
      rightKg: round1(sumWeight(pool.filter((s) => rightIds.includes(s.memberId)))),
    };
  }

  // 回溯出具体的人
  const leftIds: number[] = [];
  let c = bestC;
  let s = bestS;
  while (c > 0 && s >= 0) {
    const idx = c * S + s;
    const i = prevI[idx] ?? -1;
    if (i < 0) break;
    const p = pool[i];
    if (p) leftIds.push(p.memberId);
    const ns = prevS[idx] ?? 0;
    const nc = prevC[idx] ?? 0;
    c = nc;
    s = ns;
  }
  const leftSet = new Set(leftIds);
  const rightIds = pool.filter((x) => !leftSet.has(x.memberId)).map((x) => x.memberId);
  return {
    leftIds,
    rightIds,
    leftKg: round1(sumWeight(pool.filter((x) => leftSet.has(x.memberId)))),
    rightKg: round1(sumWeight(pool.filter((x) => !leftSet.has(x.memberId)))),
  };
}

/** 把某一侧的人排到座位上：第 2 排起，快桨在前，慢桨只从 noSlowFrontRows+1 排开始 */
export function placeSide(seats: SeatAssignment[], side: Side, picks: Signup[], config: BoatConfig) {
  const fast = picks
    .filter((s) => !isSlow(s.member, config))
    .sort((a, b) => b.member.strokeRate - a.member.strokeRate);
  const slow = picks
    .filter((s) => isSlow(s.member, config))
    .sort((a, b) => b.member.strokeRate - a.member.strokeRate);

  let row = 2;
  for (const s of fast) {
    if (row > ROWS) break;
    setSeat(seats, row, side, s.memberId, false);
    row++;
  }
  // 慢桨不得进入前 noSlowFrontRows 排
  row = Math.max(row, config.noSlowFrontRows + 1);
  for (const s of slow) {
    if (row > ROWS) break;
    setSeat(seats, row, side, s.memberId, false);
    row++;
  }
}
