// 示例数据：40 名队员、3 场比赛/训练、若干次报名。
// 这是“编出来”的数据，方便直接演示：体重 52–96kg、身高 158–188cm、
// 8 名女队员、5 名领桨、若干只划单边的人、若干桨频偏慢的人。
//
// 用法：npm run seed           （若已有数据则跳过）
//      npm run seed -- --reset（清空后重新生成）

import { getDb, closeDb } from '../db.js';

interface MemberSeed {
  name: string;
  weightKg: number;
  heightCm: number;
  side: 'L' | 'R' | 'both';
  strokeRate: number;
  canLead: boolean;
  isWoman: boolean;
  notes: string;
}

const MEMBERS: MemberSeed[] = [
  // 领桨 / 骨干
  { name: '陈永福', weightKg: 78.5, heightCm: 178, side: 'both', strokeRate: 36, canLead: true, isWoman: false, notes: '队长，二十年老桨' },
  { name: '李国强', weightKg: 84.0, heightCm: 181, side: 'L', strokeRate: 35, canLead: true, isWoman: false, notes: '左舷领桨，力量大' },
  { name: '王建军', weightKg: 80.2, heightCm: 176, side: 'R', strokeRate: 35, canLead: true, isWoman: false, notes: '右舷领桨，节拍稳' },
  { name: '赵志明', weightKg: 74.6, heightCm: 172, side: 'both', strokeRate: 34, canLead: true, isWoman: false, notes: '退伍兵，节奏感好' },
  { name: '孙德海', weightKg: 88.3, heightCm: 183, side: 'L', strokeRate: 33, canLead: false, isWoman: false, notes: '左舷主力，臂力强' },

  // 左舷单边
  { name: '刘春生', weightKg: 72.4, heightCm: 173, side: 'L', strokeRate: 32, canLead: false, isWoman: false, notes: '只划左边' },
  { name: '周文斌', weightKg: 68.9, heightCm: 169, side: 'L', strokeRate: 33, canLead: false, isWoman: false, notes: '只划左边' },
  { name: '吴大海', weightKg: 91.2, heightCm: 186, side: 'L', strokeRate: 28, canLead: false, isWoman: false, notes: '体格壮，桨频偏慢' },
  { name: '郑建平', weightKg: 76.8, heightCm: 175, side: 'L', strokeRate: 31, canLead: false, isWoman: false, notes: '只划左边' },
  { name: '冯志刚', weightKg: 83.5, heightCm: 179, side: 'L', strokeRate: 30, canLead: false, isWoman: false, notes: '只划左边' },
  { name: '陈木生', weightKg: 65.0, heightCm: 166, side: 'L', strokeRate: 34, canLead: false, isWoman: false, notes: '轻量级' },
  { name: '黄阿强', weightKg: 79.7, heightCm: 177, side: 'L', strokeRate: 29, canLead: false, isWoman: false, notes: '只划左边' },

  // 右舷单边
  { name: '林伟东', weightKg: 77.1, heightCm: 174, side: 'R', strokeRate: 32, canLead: false, isWoman: false, notes: '只划右边' },
  { name: '何水生', weightKg: 69.4, heightCm: 170, side: 'R', strokeRate: 33, canLead: false, isWoman: false, notes: '只划右边' },
  { name: '高长胜', weightKg: 86.6, heightCm: 182, side: 'R', strokeRate: 30, canLead: false, isWoman: false, notes: '只划右边' },
  { name: '罗志强', weightKg: 74.9, heightCm: 171, side: 'R', strokeRate: 31, canLead: false, isWoman: false, notes: '只划右边' },
  { name: '梁满仓', weightKg: 93.0, heightCm: 187, side: 'R', strokeRate: 27, canLead: false, isWoman: false, notes: '体重最大，桨频偏慢' },
  { name: '宋金水', weightKg: 71.2, heightCm: 168, side: 'R', strokeRate: 33, canLead: false, isWoman: false, notes: '只划右边' },
  { name: '唐阿福', weightKg: 80.5, heightCm: 176, side: 'R', strokeRate: 30, canLead: false, isWoman: false, notes: '只划右边' },

  // 两端可划
  { name: '许志文', weightKg: 75.6, heightCm: 172, side: 'both', strokeRate: 31, canLead: false, isWoman: false, notes: '左右都行' },
  { name: '邓春林', weightKg: 82.1, heightCm: 178, side: 'both', strokeRate: 30, canLead: false, isWoman: false, notes: '左右都行' },
  { name: '曹建勋', weightKg: 67.8, heightCm: 168, side: 'both', strokeRate: 32, canLead: false, isWoman: false, notes: '左右都行' },
  { name: '彭水生', weightKg: 73.3, heightCm: 170, side: 'both', strokeRate: 31, canLead: false, isWoman: false, notes: '左右都行' },
  { name: '曾阿祥', weightKg: 87.4, heightCm: 184, side: 'both', strokeRate: 28, canLead: false, isWoman: false, notes: '个大，桨频偏慢' },
  { name: '苏志刚', weightKg: 63.2, heightCm: 165, side: 'both', strokeRate: 34, canLead: false, isWoman: false, notes: '轻量，灵活' },
  { name: '韩进财', weightKg: 78.8, heightCm: 174, side: 'both', strokeRate: 32, canLead: false, isWoman: false, notes: '左右都行' },

  // 女队员（8 人）
  { name: '张秀兰', weightKg: 58.4, heightCm: 163, side: 'L', strokeRate: 32, canLead: false, isWoman: true, notes: '女，只划左边' },
  { name: '李桂英', weightKg: 62.0, heightCm: 166, side: 'R', strokeRate: 31, canLead: false, isWoman: true, notes: '女，只划右边' },
  { name: '王玉梅', weightKg: 55.3, heightCm: 160, side: 'both', strokeRate: 33, canLead: false, isWoman: true, notes: '女，左右都行' },
  { name: '陈小芳', weightKg: 54.1, heightCm: 158, side: 'L', strokeRate: 34, canLead: false, isWoman: true, notes: '女，只划左边，节奏好' },
  { name: '刘丽娟', weightKg: 60.7, heightCm: 164, side: 'R', strokeRate: 30, canLead: false, isWoman: true, notes: '女，只划右边' },
  { name: '周海燕', weightKg: 57.9, heightCm: 162, side: 'both', strokeRate: 32, canLead: false, isWoman: true, notes: '女，左右都行，可当鼓手' },
  { name: '吴巧云', weightKg: 52.6, heightCm: 159, side: 'L', strokeRate: 33, canLead: false, isWoman: true, notes: '女，只划左边' },
  { name: '郑雪梅', weightKg: 59.8, heightCm: 165, side: 'R', strokeRate: 32, canLead: false, isWoman: true, notes: '女，只划右边' },

  // 其余队员
  { name: '胡长贵', weightKg: 81.3, heightCm: 177, side: 'R', strokeRate: 29, canLead: false, isWoman: false, notes: '只划右边' },
  { name: '杨春和', weightKg: 70.5, heightCm: 169, side: 'L', strokeRate: 30, canLead: false, isWoman: false, notes: '只划左边' },
  { name: '蔡阿龙', weightKg: 77.9, heightCm: 175, side: 'both', strokeRate: 31, canLead: false, isWoman: false, notes: '左右都行' },
  { name: '潘水金', weightKg: 66.7, heightCm: 167, side: 'R', strokeRate: 32, canLead: false, isWoman: false, notes: '只划右边' },
  { name: '谢天成', weightKg: 85.1, heightCm: 180, side: 'L', strokeRate: 28, canLead: false, isWoman: false, notes: '只划左边，桨频偏慢' },
  { name: '邹海波', weightKg: 72.0, heightCm: 172, side: 'both', strokeRate: 31, canLead: false, isWoman: false, notes: '左右都行' },
];

function iso(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

function seed(reset: boolean) {
  const db = getDb();
  const has = db.prepare('SELECT COUNT(*) AS n FROM members').get() as { n: number };
  if (!reset && has.n > 0) {
    console.log(`数据库已有 ${has.n} 名队员，跳过（用 --reset 重新生成）`);
    closeDb();
    return;
  }

  db.exec(`
    DELETE FROM signups; DELETE FROM plans; DELETE FROM events; DELETE FROM members;
    DELETE FROM sqlite_sequence WHERE name IN ('signups','plans','events','members');
  `);

  const insMember = db.prepare(`
    INSERT INTO members (name, weight_kg, height_cm, habitual_side, stroke_rate, can_lead, is_woman, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const memberIds: number[] = [];
  for (const m of MEMBERS) {
    const r = insMember.run(m.name, m.weightKg, m.heightCm, m.side, m.strokeRate, m.canLead ? 1 : 0, m.isWoman ? 1 : 0, m.notes);
    memberIds.push(Number(r.lastInsertRowid));
  }

  const insEvent = db.prepare(`
    INSERT INTO events (name, start_at, signup_deadline, location, status, race_division,
      weight_tolerance_kg, mixed_min_women, paddle_long_min_height_cm, leader_rows, no_slow_front_rows,
      slow_stroke_rate_max, allow_empty_seats)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
  `);

  // 1) 第一次集训：已截止（用于演示“截止后报名只能当替补”）
  const e1 = Number(
    insEvent.run('端午集训 · 第一练', iso(1 * DAY), iso(-6 * HOUR), '村口码头', 'open', 'men', 5, 4, 172, 1, 3, 27, 1)
      .lastInsertRowid,
  );
  // 2) 第二次集训：报名中
  const e2 = Number(
    insEvent.run('端午集训 · 第二练', iso(3 * DAY), iso(2 * DAY), '村口码头', 'open', 'men', 5, 4, 172, 1, 3, 27, 1)
      .lastInsertRowid,
  );
  // 3) 混合组比赛：报名中
  const e3 = Number(
    insEvent.run('镇龙舟赛 · 混合组', iso(6 * DAY), iso(5 * DAY), '镇河湾赛场', 'open', 'mixed', 5, 5, 172, 1, 3, 27, 1)
      .lastInsertRowid,
  );

  const insSignup = db.prepare('INSERT INTO signups (event_id, member_id, status, attended, created_at) VALUES (?,?,?,?,?)');

  // 第一练：34 人按时报名，另有 3 人截止后才报名（进入替补）
    const late = [3, 9, 20]; // 索引
  for (let i = 0; i < MEMBERS.length; i++) {
    if (i === 5 || i === 12 || i === 27) continue; // 这几位本次没来
    const isLate = late.includes(i);
    insSignup.run(
      e1,
      memberIds[i],
      isLate ? 'sub' : 'in',
      1,
      iso(isLate ? -2 * HOUR : -2 * DAY),
    );
  }

  // 第二练：30 人报名，4 人未报名
  const absent2 = new Set([7, 14, 22, 33]);
  for (let i = 0; i < MEMBERS.length; i++) {
    if (absent2.has(i)) continue;
    insSignup.run(e2, memberIds[i], 'in', 1, iso(-1 * DAY));
  }

  // 混合组：8 名女队员全部报名，男队员按需要报名
  for (let i = 0; i < MEMBERS.length; i++) {
    const isWoman = MEMBERS[i]!.isWoman;
    const idx = i >= 26 ? i - 26 : i; // 女队员在数组 26..33
    if (!isWoman && idx % 2 !== 0) continue; // 男队员各报一半，共约 21 人
    insSignup.run(e3, memberIds[i], 'in', 1, iso(-12 * HOUR));
  }

  console.log(`已生成 ${MEMBERS.length} 名队员、3 场活动：`);
  console.log(`  活动 ${e1} 第一练（已截止）、${e2} 第二练、${e3} 混合组比赛`);
  closeDb();
}

seed(process.argv.includes('--reset'));
