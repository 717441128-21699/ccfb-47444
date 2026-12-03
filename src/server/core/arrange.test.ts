// 排座规则测试：npm test
// 这些测试直接对应需求 1 的每一条硬约束。

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoArrange,
  emptySeats,
  rowsToAssignments,
  assignmentsToRows,
  validateSeats,
  splitBoth,
  paddleFor,
  ROWS,
} from './arrange.js';
import type { BoatConfig, Member, Signup, Side } from '../../shared/types.js';

const baseConfig = (over: Partial<BoatConfig> = {}): BoatConfig => ({
  raceDivision: 'men',
  weightToleranceKg: 5,
  mixedMinWomen: 4,
  minWomen: 0,
  paddleLongMinHeightCm: 172,
  leaderRows: 1,
  noSlowFrontRows: 3,
  slowStrokeRateMax: 27,
  maxPaddlers: 20,
  lateSubOnly: true,
  allowEmptySeats: true,
  ...over,
});

let nextId = 1;
function member(over: Partial<Member> = {}): Member {
  return {
    id: nextId++,
    name: `队员${nextId}`,
    weightKg: 75,
    heightCm: 175,
    habitualSide: 'both',
    strokeRate: 32,
    canLead: false,
    isWoman: false,
    notes: '',
    ...over,
  };
}

function signup(m: Member, over: Partial<Signup> = {}): Signup {
  return {
    id: m.id,
    eventId: 1,
    memberId: m.id,
    status: 'in',
    attended: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    member: m,
    ...over,
  };
}

/** 构造一份“干净”的 20 人队伍：左右 10 + 10，重量相等 */
function symmetricTeam(config: BoatConfig): Signup[] {
  const out: Signup[] = [];
  // 领桨：左右各一
  out.push(signup(member({ name: '左领桨', habitualSide: 'L', canLead: true, weightKg: 78, strokeRate: 36 })));
  out.push(signup(member({ name: '右领桨', habitualSide: 'R', canLead: true, weightKg: 78, strokeRate: 36 })));
  for (let i = 0; i < 9; i++) {
    const w = 70 + i * 2;
    out.push(signup(member({ name: `左${i}`, habitualSide: 'L', weightKg: w, strokeRate: 32 })));
    out.push(signup(member({ name: `右${i}`, habitualSide: 'R', weightKg: w, strokeRate: 32 })));
  }
  void config;
  return out;
}

test('20 人左右重量完全相等时，自动排座通过所有校验', () => {
  const config = baseConfig();
  const result = autoArrange({ candidates: symmetricTeam(config), config });
  assert.equal(result.validation.ok, true);
  assert.equal(result.validation.emptySeats, 0);
  assert.equal(result.validation.paddlerCount, 20);
  assert.ok(result.validation.weightDiffKg <= config.weightToleranceKg);
});

test('只划一边的人不会被排到另一边', () => {
  const config = baseConfig();
  const result = autoArrange({ candidates: symmetricTeam(config), config });
  const seats = rowsToAssignments(assignmentsToRows(result.seats));
  const byId = new Map(result.roster.map((m) => [m.id, m]));
  for (const s of seats) {
    if (s.memberId === null) continue;
    const m = byId.get(s.memberId);
    if (!m) continue;
    if (m.habitualSide !== 'both') {
      assert.equal(s.side, m.habitualSide, `${m.name} 被排错边`);
    }
  }
  assert.equal(result.validation.issues.filter((i) => i.code === 'SIDE_MISMATCH').length, 0);
});

test('领桨排只有领桨手', () => {
  const config = baseConfig();
  const result = autoArrange({ candidates: symmetricTeam(config), config });
  const row1 = result.seats.filter((s) => s.seatNo === 1);
  const byId = new Map(result.roster.map((m) => [m.id, m]));
  for (const s of row1) {
    assert.ok(s.memberId !== null, '第 1 排左右都应有人');
    assert.equal(byId.get(s.memberId!)?.canLead, true, '第 1 排必须是领桨手');
  }
});

test('桨频慢的人不排进前三排', () => {
  const config = baseConfig();
  const team = symmetricTeam(config);
  const slow = signup(
    member({ name: '慢桨手', habitualSide: 'L', strokeRate: 24, weightKg: 90 }),
  );
  // 把慢桨手加入左舷（替换一个左舷队员以保持左右平衡的大致结构）
  team.push(slow);
  const result = autoArrange({ candidates: team, config });
  const seat = result.seats.find((s) => s.memberId === slow.memberId);
  if (seat) {
    assert.ok(seat.seatNo >= config.noSlowFrontRows + 1, `慢桨手排在第 ${seat.seatNo} 排`);
  }
  assert.equal(result.validation.issues.filter((i) => i.code === 'SLOW_FRONT_ROW').length, 0);
});

test('人只有 14 个时仍满足左右重量差（空格按 0kg 计）', () => {
  const config = baseConfig();
  const team: Signup[] = [];
  const leftW = [95, 88, 82, 76, 71, 66, 60];
  const rightW = [95, 88, 82, 76, 71, 66, 60];
  leftW.forEach((w, i) => team.push(signup(member({ name: `L${i}`, habitualSide: 'L', weightKg: w }))));
  rightW.forEach((w, i) => team.push(signup(member({ name: `R${i}`, habitualSide: 'R', weightKg: w }))));
  const result = autoArrange({ candidates: team, config });
  assert.equal(result.validation.paddlerCount, 14);
  assert.equal(result.validation.emptySeats, 6);
  assert.ok(
    result.validation.weightDiffKg <= config.weightToleranceKg,
    `左右差 ${result.validation.weightDiffKg} 超限`,
  );
  assert.equal(result.validation.ok, true, JSON.stringify(result.validation.issues));
});

test('单项调整后重量差超限时校验报错', () => {
  const config = baseConfig();
  const seats = emptySeats();
  // 左边 1 个 90kg，右边 1 个 60kg
  seats.find((s) => s.seatNo === 1 && s.side === 'L')!.memberId = 1001;
  seats.find((s) => s.seatNo === 1 && s.side === 'R')!.memberId = 1002;
  const members = [
    member({ id: 1001, name: '甲', weightKg: 90 }),
    member({ id: 1002, name: '乙', weightKg: 60 }),
  ];
  const v = validateSeats({
    seats,
    members,
    attendedMemberIds: new Set([1001, 1002]),
    substituteMemberIds: new Set(),
    config,
  });
  assert.equal(v.weightDiffKg, 30);
  assert.equal(v.ok, false);
  assert.ok(v.issues.some((i) => i.code === 'WEIGHT_IMBALANCE'));
});

test('混合组女队员不足时校验失败，满足时通过', () => {
  const config = baseConfig({ raceDivision: 'mixed', minWomen: 4, mixedMinWomen: 4 });
  const team = symmetricTeam(config);
  // 把 4 名队员改成女性（左右各 2）
  for (let i = 0; i < 4; i++) {
    team[i]!.member.isWoman = true;
  }
  const result = autoArrange({ candidates: team, config });
  assert.ok(result.validation.womenCount >= 4, `女队员 ${result.validation.womenCount}`);
  assert.equal(result.validation.ok, true, JSON.stringify(result.validation.issues));
});

test('混合组只有 2 名女队员时报 WOMEN_SHORTAGE', () => {
  const config = baseConfig({ raceDivision: 'mixed', minWomen: 4, mixedMinWomen: 4 });
  const team = symmetricTeam(config);
  for (let i = 0; i < 2; i++) team[i]!.member.isWoman = true;
  const result = autoArrange({ candidates: team, config });
  assert.ok(result.validation.issues.some((i) => i.code === 'WOMEN_SHORTAGE'));
  assert.equal(result.validation.ok, false);
});

test('截止后报名（status=sub）的人不会被排上船', () => {
  const config = baseConfig();
  const team = symmetricTeam(config);
  const late = signup(member({ name: '迟到的', habitualSide: 'L', weightKg: 75 }), { status: 'sub' });
  team.push(late);
  const result = autoArrange({ candidates: team, config });
  const onBoat = result.seats.some((s) => s.memberId === late.memberId);
  assert.equal(onBoat, false);
  assert.ok(result.substitutes.some((m) => m.id === late.memberId));
});

test('冲好的队伍重排后左右重量差 ≤ 1kg', () => {
  const config = baseConfig();
  const team = symmetricTeam(config);
  // 增加一些不对称：两端可划的人重量各异
  for (let i = 0; i < 6; i++) {
    team.push(signup(member({ name: `B${i}`, habitualSide: 'both', weightKg: 62 + i * 5 })));
  }
  const result = autoArrange({ candidates: team, config });
  assert.equal(result.validation.ok, true, JSON.stringify(result.validation.issues));
  assert.ok(result.validation.weightDiffKg <= 1, `差 ${result.validation.weightDiffKg}kg`);
});

test('splitBoth 在人数受限时仍返回合法容量内的分组', () => {
  const pool: Signup[] = [];
  for (let i = 0; i < 8; i++) {
    pool.push(signup(member({ name: `X${i}`, habitualSide: 'both', weightKg: 60 + i * 4 })));
  }
  const split = splitBoth(pool, 300, 300, 6, 6);
  assert.ok(split.leftIds.length <= 6, '左侧人数不超容量');
  assert.ok(split.rightIds.length <= 6, '右侧人数不超容量');
  assert.equal(split.leftIds.length + split.rightIds.length, pool.length, '所有人都被分配');
  // 不应该出现同一个人同时在两边
  assert.equal(new Set([...split.leftIds, ...split.rightIds]).size, pool.length);
});

test('身高决定长短桨', () => {
  const config = baseConfig({ paddleLongMinHeightCm: 172 });
  assert.equal(paddleFor(member({ heightCm: 172 }), config), 'long');
  assert.equal(paddleFor(member({ heightCm: 171 }), config), 'short');
});

test('rows <-> assignments 往返一致', () => {
  const seats = emptySeats();
  seats[0]!.memberId = 1;
  seats[0]!.isLeader = true;
  seats[3]!.memberId = 2;
  const rows = assignmentsToRows(seats);
  const back = rowsToAssignments(rows);
  assert.deepEqual(back, seats);
  assert.equal(rows.length, ROWS);
});

test('空船校验通过但有 20 个空位', () => {
  const config = baseConfig();
  const v = validateSeats({
    seats: emptySeats(),
    members: [],
    attendedMemberIds: new Set(),
    substituteMemberIds: new Set(),
    config,
  });
  assert.equal(v.emptySeats, 20);
  assert.equal(v.weightDiffKg, 0);
  // 空位只是 warning
  assert.equal(v.ok, true);
});
