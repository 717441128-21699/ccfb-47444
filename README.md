# 🐲 龙舟排座系统

给村里龙舟队用的报名 + 自动排座 + 实时公示系统。教练不用再在码头上拿纸算：
队员在手机上报「来不来、体重、身高、会划哪边」，教练端按到场的人自动排一版座位，
拖着人就能调，左右重量差当场显示；教练一发布，所有打开的公示页、队员页立刻跟着变。

## 快速开始

```bash
npm install
npm run seed        # 生成 40 名示例队员 + 3 场活动
npm run build:web   # 打包前端到 public/app.js
npm run dev         # 开发模式（http://localhost:3000）
```

生产运行：

```bash
npm run build && npm run build:web
npm start
```

三个页面：

| 页面 | 地址 | 谁用 |
| --- | --- | --- |
| 队员报名 | `/signup` | 队员手机上报到、体重、身高、习惯边，并查看自己的座位 |
| 教练排座 | `/coach` | 教练自动排座、拖拽调整、看左右差 |
| 座位公示 | `/board` | 码头上大屏/群里链接，实时跟随教练的改动 |

都是同一份 `public/app.js`，按路径分发页面。

## 规则实现（需求 1）

全部在 `src/server/core/arrange.ts` 中，纯函数、有单元测试（`npm test`）：

1. **左右配平**：左右桨手体重视差 ≤ `weightToleranceKg`（默认 5kg）。空格按 0kg 计入，
   所以人不满 20 时留空位也会参与配平。
2. **单边限制**：只会划左/右的人绝不被排到另一侧（`SIDE_MISMATCH`）。
3. **领桨排**：第 1 排只允许 `canLead` 的人（`LEADER_ROW`）。
4. **慢桨不进前排**：`strokeRate < slowStrokeRateMax`（默认 27）的人不得排在前 3 排（`SLOW_FRONT_ROW`）。
5. **混合组女队员下限**：`raceDivision = mixed` 时女队员 ≥ `minWomen`（`WOMEN_SHORTAGE`）。

自动排座算法：

- 先挑领桨（左右各一，优先教练指定、优先高桨频）。
- 再选名单：混合组先保女队员下限 → 单边队员优先 → 两端可划者补满 20 人。
- 两端可划者用「重量 + 人数双约束的 0/1 背包 DP」分左右，尽量让左右总量相等；
  单边超员时也会挑掉最碍平衡的人。
- 最后局部搜索（同侧换人 / 左右换位 / 从重的一侧撤人留空）继续压差。
- 落座时快桨在前、慢桨从第 `noSlowFrontRows + 1` 排开始。

## 需求 2 的实现

- **截止后报名只能当替补**：`POST /api/events/:id/signup` 比对 `signupDeadline`，
  超时自动写 `status='sub'`；替补不会进自动排座，教练可在替补池里手工拖上船。
- **男子组 / 混合组**：活动上带 `raceDivision`，教练页可一键切换。
  混合组的女子下限直接进入校验与自动排座。
- **长 / 短桨按身高**：`heightCm >= paddleLongMinHeightCm`（默认 172）分长桨，
  教练页和公示页每个人都会显示长/短桨。
- **示例数据**：`npm run seed` 生成 40 人（8 名女队员、5 名领桨、单边/两端可划/慢桨齐全，
  体重 52–96kg、身高 158–188cm），以及 3 场活动：一场已截止（含 3 名截止后报名者）、
  一场报名中、一场混合组比赛。

## 实时同步

`ws://<host>/ws?role=coach|public|member&eventId=N`。
任何座位/报名/配置变更都会广播：

- `plan:changed`：版本号 + 操作人，公示页据此高亮刷新。
- `board`：完整公示数据（座位、鼓手/舵手、左右重量、替补）。
- `signups:changed`：某人报名状态变动。

队员页也订阅同一通道，所以「教练改了座位队员那边马上跟着变」。

## 接口速查

```
GET  /api/events                          活动列表
GET  /api/members                         队员名册
GET  /api/events/:id/plan                 教练视图（含校验）
GET  /api/events/:id/board                公示视图
GET  /api/events/:id/signups              报名列表
POST /api/events/:id/signup               报名（截止后自动替补）
DELETE /api/events/:id/signup/:memberId   取消报名
PATCH /api/signups/:signupId              教练改状态（转正/替补/到场）
POST /api/events/:id/auto-arrange         自动排座并存库
PUT  /api/events/:id/plan                 提交整版座位（教练拖拽后发布）
POST /api/events/:id/validate             只校验不落库
PATCH /api/events/:id                    改活动配置（组别/差重上限/截止时间等）
```

## 测试

```bash
npm test                              # 排座规则单元测试（14 项）
npx tsx --test src/server/e2e.test.ts # WebSocket 端到端（自动起临时库）
```

## 目录

```
src/
  shared/types.ts        前后端共用类型
  server/
    core/arrange.ts      排座算法 + 校验（纯函数）
    core/arrange.test.ts 规则测试
    app.ts               Express + WebSocket 装配
    routes.ts            REST 接口
    store.ts             SQLite 读写与视图组装
    db.ts                schema 与示例数据
    scripts/seed.ts      种子数据
  web/
    client.tsx           入口（按路径分发）
    lib.ts               API/WebSocket/本地校验/拖拽状态操作
    components.ts        船体视图、平衡条、问题列表
    pages/{signup,coach,board,home}.tsx
public/                  静态页 + 打包产物
data/                    SQLite 数据库（git 忽略）
```

## 数据说明

- 数据库使用 Node 内置 `node:sqlite`，不需要编译原生模块（要求 Node ≥ 22.5）。
- 默认库文件 `data/dragonboat.db`，可用 `DB_FILE` 环境变量改路径；测试会自动建临时库并灌数据。
- 示例队员的姓名、体重、身高、习惯边均为虚构，仅用于演示。
