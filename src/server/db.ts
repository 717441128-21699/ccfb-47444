import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export type DB = DatabaseSync;

let db: DB | null = null;

export function getDb(): DB {
  if (db) return db;
  const file = process.env.DB_FILE ?? path.join(process.cwd(), 'data', 'dragonboat.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  migrate(db);
  const hasData = (db.prepare('SELECT COUNT(*) AS n FROM members').get() as { n: number }).n;
  if (hasData === 0 && process.env.DB_FILE) {
    // 测试库：自动灌示例数据，保证 e2e 有活动可用
    seedTestData(db);
  }
  return db;
}

export function closeDb(): void {
  db?.close();
  db = null;
}

function migrate(d: DB): void {
  d.exec(`
    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      weight_kg REAL NOT NULL,
      height_cm INTEGER NOT NULL,
      habitual_side TEXT NOT NULL CHECK (habitual_side IN ('L','R','both')),
      stroke_rate INTEGER NOT NULL DEFAULT 30,
      can_lead INTEGER NOT NULL DEFAULT 0,
      is_woman INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      start_at TEXT NOT NULL,
      signup_deadline TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','locked','done')),
      race_division TEXT NOT NULL DEFAULT 'men' CHECK (race_division IN ('men','mixed')),
      weight_tolerance_kg REAL NOT NULL DEFAULT 5,
      mixed_min_women INTEGER NOT NULL DEFAULT 4,
      paddle_long_min_height_cm INTEGER NOT NULL DEFAULT 172,
      leader_rows INTEGER NOT NULL DEFAULT 1,
      no_slow_front_rows INTEGER NOT NULL DEFAULT 3,
      slow_stroke_rate_max INTEGER NOT NULL DEFAULT 27,
      allow_empty_seats INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS signups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'in' CHECK (status IN ('in','sub')),
      attended INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE (event_id, member_id)
    );

    CREATE TABLE IF NOT EXISTS plans (
      event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
      version INTEGER NOT NULL DEFAULT 0,
      rows_json TEXT NOT NULL,
      drummer_id INTEGER,
      coxswain_id INTEGER,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_signups_event ON signups(event_id);
  `);
  const seedFlag = d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'").get();
  if (!seedFlag) {
    d.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)');
  }
}

/** 仅供测试/演示用的最小数据集：24 人、1 场活动 */
export function seedTestData(d: DB): void {
  const names = [
    '甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸',
    '子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉',
    '甲女', '乙女', '丙女', '丁女',
  ];
  const insM = d.prepare(
    'INSERT INTO members (name, weight_kg, height_cm, habitual_side, stroke_rate, can_lead, is_woman, notes) VALUES (?,?,?,?,?,?,?,?)',
  );
  for (let i = 0; i < names.length; i++) {
    const isWoman = i >= 20;
    const side = i % 3 === 0 ? 'both' : i % 2 === 0 ? 'L' : 'R';
    insM.run(
      names[i]!,
      58 + (i % 12) * 3,
      160 + (i % 10) * 3,
      side,
      29 + (i % 4),
      i < 4 ? 1 : 0,
      isWoman ? 1 : 0,
      '',
    );
  }
  const e = d.prepare(
    'INSERT INTO events (name, start_at, signup_deadline, location, status, race_division, weight_tolerance_kg, mixed_min_women, paddle_long_min_height_cm, leader_rows, no_slow_front_rows, slow_stroke_rate_max, allow_empty_seats) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
  );
  const now = Date.now();
  e.run('测试赛', new Date(now + 86400000).toISOString(), new Date(now - 3600000).toISOString(), '码头', 'open', 'mixed', 5, 4, 172, 1, 3, 27, 1);
  const insS = d.prepare('INSERT INTO signups (event_id, member_id, status, attended, created_at) VALUES (?,?,?,?,?)');
  const all = d.prepare('SELECT id FROM members').all() as Array<{ id: number }>;
  for (const m of all) {
    insS.run(1, m.id, m.id % 5 === 0 ? 'sub' : 'in', 1, new Date(now - 7200000).toISOString());
  }
}
