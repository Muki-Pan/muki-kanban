# Waterfall 3.0 · Phase 00 只读审计

**范围：** `Muki-Pan/muki-kanban`（产品名 Waterfall v2.5）  
**约束：** 本轮不改业务代码、不部署、不迁库、不安装依赖、不创建付费资源、不读取密钥。  
**审计日期：** 2026-12-11  
**仓库现状：** `main` @ `244495b`；线上入口 `https://kanban.muki.work/`

---

## 1. 关键发现（Executive Summary）

1. **v2.5 是纯前端 + 可选本地 Express 壳**，任务与项目数据在浏览器 `localStorage`，**没有服务端数据库、没有认证、没有可用的云同步**。
2. **现有「项目管理」是扁平 Project → Task**，Kanban 列按 **priority（low/medium/high）** 分区，状态仅 **todo / done**；**不存在 Phase / Roadmap / 审批 / 交接 / Agent API**。
3. **Kanban / Prompt UI 与交互可复用为产品壳**，但数据层与 API 需从零建设；`server.js` 的 `/api/sync` 仅为 mock。
4. **历史数据不在仓库或云端**，而在用户浏览器与 JSON/CSV 备份；「迁库」实质是 **导入适配器 + 兼容读旧备份**。
5. **任务源建议：Waterfall 自有库为 SoT，GitHub Issues 为可选桥**（ChatGPT / 公开协作），而非 Issues 做主库。
6. **最小改造路径：** 先落地 Project→Phase→Task schema + 导入旧数据 + REST；再 MCP/Agent claim；再决策/交接/验收/审批；最后 GitHub 桥。

---

## 2. 现有技术栈与目录

### 2.1 技术栈

| 层 | 现状 |
|----|------|
| UI | 单页 `index.html` + 单体 `app.js`（~1390 行），Tailwind 3 + Material Symbols，暗色主题 |
| 运行时 | 浏览器为主；`express@^4` 本地静态托管与 mock API |
| 构建 | 无打包器；`dev:css` 用 Tailwind CLI 生成 `styles.css` |
| 存储 | `localStorage`：`uidb_projects` / `uidb_tasks` / `uidb_theme` / `uidb_last_view` |
| 认证 | 无 |
| 测试 / CI | 仓库内未见测试与 GitHub Actions |
| 包名 | `package.json` 仍为 `ui-debug-board@1.0.0`（与产品名 Waterfall 不一致） |

### 2.2 目录结构（全量）

```
muki-kanban/
├── index.html          # 壳：header / footer / projects template / modal
├── app.js              # Store / Toast / Modal / App（全部业务）
├── styles.css          # 编译后的 Tailwind
├── server.js           # Express：static + /api/health + mock sync + CSV
├── package.json
├── package-lock.json
├── postcss.config.js
├── tailwind.config.js
├── src/tailwind.css
├── waterfall.jpg
└── .gitignore          # node_modules, dist, .env
```

无 `docs/`（本文件为首份）、无 `prisma`/`supabase`/`migrations`、无 MCP、无 auth 中间件。

### 2.3 部署

- GitHub 描述与 homepage 指向 **`https://kanban.muki.work/`**；生产形态为**静态站点**（本审计未改部署配置；历史上曾有 CNAME 增删）。
- `server.js` 监听 `3000`，面向本地开发；**生产不依赖 Express DB**。
- 数据始终在终端用户浏览器；多设备 / Agent 无法共享同一真相源。

---

## 3. 数据模型（事实 schema）

无 SQL schema。等价逻辑模型如下。

### 3.1 Project

```ts
{
  id: string;          // Utils.uuid()
  name: string;
  type: "kanban" | "prompt";  // 缺省按 kanban
  createdAt: string;   // ISO
}
```

### 3.2 Task（两类共用一张表）

**Kanban：**

```ts
{
  id: string;
  projectId: string;
  content: string;
  priority: "low" | "medium" | "high";  // 决定列
  status: "todo" | "done";              // 完成态，非流程列
  createdAt: string;
}
```

**Prompt：**

```ts
{
  id: string;
  projectId: string;
  content: string;
  column?: number;     // 1..5，瀑布流布局用
  createdAt: string;
  // 无 status/priority
}
```

### 3.3 备份格式

`backupAll()` 写出：

```json
{
  "version": "waterfall-1",
  "exportedAt": "<ISO>",
  "projects": [],
  "tasks": []
}
```

CSV 导出另有 Kanban / Prompt 两套列；导入会**新建** project，不合并到现有板。

### 3.4 与 v3 目标模型的缺口

| v3 目标 | v2.5 |
|---------|------|
| Project → Phase → Task | 仅 Project → Task |
| Roadmap | 无 |
| 决策记录 / 交接 / 验收证据 / 人工审批 | 无 |
| Agent 领取任务 / 更新进度 | 无；Prompt 有单卡 `copyPrompt` |
| 跨项目中心 | 多板列表，无跨板视图 / 权限 |
| API / MCP | mock `/api/sync`；无 MCP |

---

## 4. API 与认证

### 4.1 现有 HTTP

| 方法 | 路径 | 行为 |
|------|------|------|
| GET | `/api/health` | `{ status, timestamp }` |
| POST | `/api/sync` | 接收 `userId/projects/tasks`，**仅 console + 假成功** |
| POST | `/api/export-csv` | 服务端拼 CSV（前端实际用本地 export） |

无 REST CRUD、无 webhook、无 API key、无 OAuth、无 RLS。

### 4.2 前端能力（可复用交互）

- 多项目列表（Kanban / Prompt 分区）
- 拖拽改 priority、点击切换 todo/done
- 搜索过滤、进度条、undo/redo（内存快照）
- JSON 全量备份/恢复、CSV 导入导出
- 主题色菜单存在，但 `applyTheme` / `setTheme` **为空实现**

---

## 5. 组件复用评估

| 资产 | 复用建议 | 说明 |
|------|----------|------|
| 视觉语言（暗色 surface、header、modal、toast） | **高** | 作为 v3 UI 壳可保留，降低品牌断裂 |
| Projects 首页分区模式 | **中** | 可扩展为「研发项目 / 遗留 Debug 板 / Prompt 库」 |
| Kanban 三列 UI | **中→改** | 列语义应从 priority 改为 **workflow status**（或双轴：泳道+列）；否则无法表达 Phase/进行中 |
| Prompt 瀑布流 | **高（旁路）** | 可保留为独立「Prompt 库」产品线，不必硬塞进 Phase |
| `Store` localStorage | **低（迁移期）** | 仅作 offline / 导入缓冲；SoT 应迁服务端 |
| Express 骨架 | **中** | 可演进为真实 API；或替换为 Supabase/BFF |
| 单体 `app.js` | **低** | v3 建议拆模块；避免在 1400 行上继续堆 Agent/审批 |

**结论：** 复用「产品壳 + 备份格式兼容 + Prompt 旁路」；不要把现有 priority-Kanban 直接当作研发流程板。

---

## 6. 迁移、权限与历史保留

### 6.1 历史数据在哪

- **不在 Git / 不在现有云库**。
- 在每位用户的 `localStorage` 与其导出的 `waterfall-backup-*.json` / CSV。
- 线上静态站无法由运维「一次性迁库」。

### 6.2 推荐迁移策略（零破坏）

1. **保留 v2.5 只读兼容模式**（或「Legacy Kanban」project type），继续读写旧字段。
2. 提供 **Import waterfall-1**：映射  
   - Project → Project（`legacyType` 保留 kanban/prompt）  
   - Kanban Task → Task（`priority`→标签或字段；`status`→初始阶段）  
   - 无 Phase 时自动建 `Phase: Inbox` 或 `Unphased`。
3. CSV 作为第二导入路径。
4. **默认不删除** localStorage；云端写入成功后再提示「可清理本地」。
5. 备份 `version` 递增为 `waterfall-3`，读取时兼容 `waterfall-1`。

### 6.3 权限隔离（现状 → 目标）

| 现状 | 目标最小集 |
|------|------------|
| 单浏览器、无用户 | 用户账户（或魔法链 / API key） |
| 无多租户 | `owner_id` + 可选协作成员 |
| Agent 无身份 | Agent = 带 scope 的 API token（project 级） |
| 无审计日志 | 任务状态变更与审批写 append-only event |

**风险：** 若先做「开放 MCP 写本地」而无租户边界，会与「跨项目中心」目标冲突；权限应与 schema 同阶段引入。

---

## 7. 任务数据源方案对比

### 7.1 方案 A：Waterfall 自有数据库为 SoT（推荐）

**做法：** Postgres（或同等）存 Project/Phase/Task/Decision/Evidence/Approval；REST + MCP 读写；GitHub Issues **可选镜像**。

| 优点 | 缺点 |
|------|------|
| 完整表达 Phase、审批、证据、交接 | 需新建后端与托管 |
| Agent API 契约可控 | 需设计 auth / 配额 |
| 与 UI Kanban 强一致 | 相对 Issues，ChatGPT 原生集成弱 |
| 可保留 Prompt 库等同库旁路 | — |

**与现有设施：** 账号下已有活跃 Supabase 项目（如 Water Notes / Lyric Pool），**无名为 Waterfall 的项目**；本轮不创建资源。若后续选用 Supabase，属「复用已有账号能力」，需你显式批准新项目或共用库。

### 7.2 方案 B：GitHub Issues 为 SoT

**做法：** 每个 Waterfall Project 绑一个 repo；Phase≈Milestone；Task≈Issue；标签表达状态。

| 优点 | 缺点 |
|------|------|
| ChatGPT / Copilot / 人类已熟悉 | Issues **弱支撑** 决策、验收证据、多 Agent claim、跨 repo 总览 |
| 权限复用 GitHub | 私有工作流受 GitHub 权限与 rate limit 约束 |
| 无需自建任务库 | UI 变成 Issues 前端；与现有 localStorage 模型割裂 |
| — | Prompt 库、非代码项目别扭 |

**定位建议：** **可选桥梁**（同步 subset：title/body/state/labels），不是主库。符合「ChatGPT 协作可选桥梁」原文。

### 7.3 方案 C：仓库内 Markdown（Backlog.md 风格）

| 优点 | 缺点 |
|------|------|
| Git 即审计；Agent 友好 | 跨多 repo 的「中心」弱 |
| 决策/AC 天然是文件 | 与现有浏览器 Kanban 产品形态距离大 |
| 零托管 | 需 CLI/本地服务；在线 kanban.muki.work 难直接延续 |

**建议：** 可吸收其 **Decision / AC / 人工三关卡** 产品思想，不必整仓改成 Markdown SoT。

### 7.4 参考项目启发（取法不取壳）

| 项目 | 可借鉴 | 不必照搬 |
|------|--------|----------|
| [roadmap-skill](https://github.com/shiquda/roadmap-skill) | MCP + 人机共享看板；依赖图；local-first 工具契约 | 纯本地 JSON 无法满足跨设备中心 |
| [Backlog.md](https://github.com/MrLesk/Backlog.md) | Spec→Plan→Code 人工审查点；Decisions；AC/DoD | Markdown-in-repo 作为唯一 SoT |
| [agent-tasks](https://github.com/keshrath/agent-tasks) | Pipeline stages、claim/holder、artifacts（decision/learning）、REST+MCP | 默认单机 SQLite；审批工具面未完全打通 |

**综合推荐：** **方案 A 为主**，产品流程吸收 Backlog 的审查点与 agent-tasks 的 claim/artifact，MCP 形态对齐 roadmap-skill；**GitHub Issues = 可选双向同步适配器**。

---

## 8. 最小可行改造（MVP）与分阶段计划

### 8.1 MVP 定义（建议）

在**不丢掉** v2.5 Kanban/Prompt/备份的前提下，交付：

1. **服务端 SoT：** Project / Phase / Task（Task 含 status 工作流 + 可选 priority 标签）。
2. **兼容导入：** `waterfall-1` JSON + 现有 CSV。
3. **人用 UI：** 项目总览 + Phase 时间线/列表 + 状态 Kanban（复用视觉壳）。
4. **Agent 最小面：** 鉴权 API key；`list context` / `claim task` / `update status` / `add note`；可选 stdio MCP 包装同一 API。
5. **Legacy：** 旧 priority 板可继续作为 `type=kanban_legacy` 或只读导入。

**刻意不做进 MVP：** 完整审批流、证据库、GitHub 双向同步、多成员 RBAC、Graph 依赖视图。

### 8.2 分阶段

| 阶段 | 目标 | 主要交付 | 依赖决策 |
|------|------|----------|----------|
| **00** | 只读审计 | 本文档 | — |
| **01** | 数据与 API 骨架 | Schema、迁移/导入、CRUD REST、保留静态 UI 读新 API | 托管选型（见下） |
| **02** | 层级与 Roadmap UI | Phase CRUD、Roadmap 视图、状态列 Kanban、旧板兼容 | 列语义：status vs priority |
| **03** | Agent 面 | API key、claim、MCP、项目上下文打包（README/约定路径可选） | Agent 身份模型 |
| **04** | 协作治理 | Decision、Handoff、Acceptance evidence、人工 Approval | 审批是否阻塞 Agent |
| **05** | GitHub 桥 | Issue 可选同步、标签映射、ChatGPT 协作说明 | 单 repo 还是多 repo |
| **06** | 硬化 | 权限、审计日志、备份版本 `waterfall-3`、观测与配额 | 多租户范围 |

### 8.3 建议目标 schema（草案，非实现）

```text
users
projects          (owner_id, name, kind: rd|kanban_legacy|prompt, ...)
phases            (project_id, name, order, status, target_date?)
tasks             (project_id, phase_id?, title, body, status, priority?,
                   assignee_agent?, claim_holder?, github_issue_id?)
task_events       (task_id, type, actor, payload, created_at)  -- 审计/进度
decisions         (project_id, title, body, status)
handoffs          (project_id|task_id, from, to, checklist, status)
evidence          (task_id, kind, uri|blob_meta, created_by)
approvals         (subject_type, subject_id, status, reviewer)
api_tokens        (user_id, hash, scopes, project_ids)
```

Legacy Kanban task 导入：`status` 映射 todo→`todo`、done→`done`；`priority` 保留字段；`phase_id` 指向自动 Inbox。

### 8.4 托管与栈选型（待你拍板）

在「优先复用现有基础设施、控制成本」下的候选：

1. **Supabase（Postgres + Auth + RLS）+ 现前端演进 / 轻 BFF** — 与账号内已有项目模式一致；本轮不新建。
2. **继续 Express/Node BFF + 托管 Postgres** — 贴近现有 `server.js`，自主 API/MCP 同进程。
3. **先 local-first（SQLite/JSON）+ MCP，后云同步** — 最快验证 Agent 流程，但偏离「跨设备中心」与现有公网静态站。

**审计倾向：** 中长期选 **1 或 2**；用 **3 仅作 Agent 原型沙盒** 时可并行，避免永久 SoT 分裂。

---

## 9. 风险清单

| ID | 风险 | 影响 | 缓解 |
|----|------|------|------|
| R1 | 无服务端数据，Agent/多端无法共享 | 阻塞 v3 核心 | Phase 01 先建 SoT |
| R2 | Kanban 列=priority，与研发状态流冲突 | 产品语义混乱 | 新板用 status 列；旧板 legacy |
| R3 | 历史只在用户本地 | 「全量迁库」不可运维完成 | 导入工具 + 文档；可选 bookmarklet |
| R4 | 无认证时开放 API | 数据泄露/篡改 | API key + 项目 scope；禁止匿名写 |
| R5 | Issues 做主库 | 审批/证据/跨项目弱 | Issues 仅桥 |
| R6 | 单体 `app.js` 继续膨胀 | 交付慢、难测 | 分模块或新 app 目录，旧板 iframe/路由兼容 |
| R7 | `setTheme` 空实现等债务 | UX 名实不符 | 与 UI 重构一并修 |
| R8 | 包名/版本与产品不一致 | 发布与文档混乱 | Phase 01 对齐命名 `waterfall` / semver 3.x |
| R9 | 参考项目 local-first 惯性 | 再次做成单机工具 | 以「托管中心 + MCP 客户端」为目标架构 |

---

## 10. 建议方案（一句话）

**以新建 Waterfall 数据库为任务真相源，复用 v2.5 UI 壳与备份导入，用 status 工作流重建研发 Kanban，经 REST/MCP 服务 Agent；GitHub Issues 仅作可选同步桥；决策/交接/证据/审批放在 Agent 面之后的治理阶段。**

---

## 11. 需要你决定的问题

1. **托管选型：** Supabase 新项目 / 复用已有 Supabase / 自建 Node+Postgres / 先 local-first？
2. **Kanban 列语义：** 新默认是否改为 Todo → In Progress → Review → Done？（旧 priority 板是否永久保留为 Legacy）
3. **Prompt 库：** 留在同一产品旁路，还是拆出独立工具？
4. **认证强度：** 仅 API key（个人开发者），还是完整用户登录（邮箱/OAuth）？
5. **多租户：** 只服务你本人，还是一开始就按「多独立开发者」设计 RLS？
6. **GitHub 桥优先级：** MVP 就要单向同步，还是放到 Phase 05？
7. **审批是否门禁：** Agent 推进某些 stage 是否必须人工 Approval？（参考 agent-tasks 的 gate 思路）
8. **域名与产品线：** 继续 `kanban.muki.work` 承载 v3，还是新子域（如 `waterfall.muki.work`）并让旧站只读？

---

## 附录 A · 当前 Store / API 锚点

- 存储：`app.js` → `Store`（`uidb_*`）
- 备份：`backupAll` / `restoreBackup`，version `waterfall-1`
- 服务：`server.js` → `/api/health`, `/api/sync`（mock）, `/api/export-csv`
- 产品标识：`index.html` footer「Waterfall v2.5」；仓库 `Muki-Pan/muki-kanban`

## 附录 B · 参考链接

- https://github.com/shiquda/roadmap-skill
- https://github.com/MrLesk/Backlog.md
- https://github.com/keshrath/agent-tasks
- https://github.com/Muki-Pan/muki-kanban
- https://kanban.muki.work/
