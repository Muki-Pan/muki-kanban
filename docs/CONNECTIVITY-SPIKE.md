# Waterfall 3.0 · Phase 01A Connectivity Spike

**目标：** 验证 Agent-first 接入面（Cursor MCP/REST、双 Agent 共享状态、GPT/Issues 桥可行性），并锁定 **Cloudflare Workers + D1** 架构。  
**约束：** mock 数据 only；不创建云端资源、不部署、不改 v2.5 业务代码、不做完整 UI。  
**原型位置：** `experiments/connectivity-spike/`  
**验证产物：** `experiments/connectivity-spike/results/verify-all.json`（19/19 通过）

本文件不重复 Phase 00 审计正文；架构选型以本轮产品决策为准（Workers+D1 取代原先 Supabase 优先）。

---

## 1. 产品与架构决策（本轮纳入）

| 决策 | 内容 |
|------|------|
| 定位 | Agent-first 研发管理基础设施，不是传统 PM SaaS |
| SoT | Waterfall 自有库；**D1 为唯一任务真相源** |
| 运行时 | **Cloudflare Workers**：静态预览、REST、MCP（同 Worker 或拆分） |
| 权限 | **Worker API 层**鉴权与授权；**不依赖 D1 RLS** |
| 人类登录 | 优先评估 **Cloudflare Access**（Zero Trust Free ≤50 users） |
| Agent | 独立、可撤销、可限制 scope 的凭证 |
| Kanban | `Backlog / Ready / In Progress / Review / Done`；`blocked`、`priority` 为独立属性 |
| 本地 | Wrangler + 本地 D1（本轮仅契约与 mock；`wrangler.spike.toml` 为意图草稿） |
| 旧站 | 保留 `kanban.muki.work`；v3 独立预览环境 |
| 成本 | 优先 Workers/D1/Access **免费额度** |

---

## 2. 本地验证了什么（Verified）

运行：`node experiments/connectivity-spike/scripts/verify-all.mjs`

| # | 能力 | 结果 |
|---|------|------|
| 1 | REST health + Bearer agent 身份 | 通过 |
| 2 | `GET /v1/tasks?status=Ready` 过滤列表 | 通过 |
| 3 | Agent A claim → Agent B claim **409 already_claimed** | 通过 |
| 4 | Evidence 写入 + Handoff 释放 claim | 通过 |
| 5 | Agent B 仅凭 `agentBrief` 读到交接与证据摘要 | 通过 |
| 6 | Handoff 后 Agent B 可重新 claim | 通过 |
| 7 | GPT 桥接只读 token：**可读 context，不可 claim** | 通过 |
| 8 | 高风险任务 blocked 时不可 claim | 通过 |
| 9 | Agent **request** approval OK；Agent **approve → 403** | 通过 |
| 10 | Owner approve OK | 通过 |
| 11 | MCP stdio：`tools/list` + `tools/call` 打到**同一 REST SoT** | 通过 |
| 12 | OpenAPI 3 stub（`/v1/openapi.json`）可导出 | 通过 |

### 2.1 Cursor → MCP / REST 最小路径（已在本机模拟）

```
Cursor (MCP client)
  → stdio MCP adapter (experiments/.../src/mcp-stdio.js)
    → Bearer agent token
      → REST mock (D1-shaped contracts on :8788/:8799)
        → in-memory store (stand-in for D1)
```

工具面（有意保持小以省 Token）：`list_tasks` · `get_task_context` · `claim_task` · `update_task` · `add_evidence` · `add_handoff` · `request_approval`

示例配置：`experiments/connectivity-spike/cursor-mcp.example.json`  
**未在本 Cloud Agent 环境写入真实 Cursor MCP 配置**；stdio JSON-RPC 工具环已验证。

### 2.2 双 Agent 共享状态方案（已验证）

1. **单一 SoT（API 后的库）**，禁止各 Agent 私有任务副本。  
2. **Claim**：`claim_holder` + 递增 `claim_version`；冲突返回 409。  
3. **Handoff**：结构化 `context`（done/next/risks）+ 释放 claim；下一 Agent 读 `agentBrief`，不搬运整段聊天。  
4. **Evidence**：挂在 task 上的摘要 + 可选 URI；验收不依赖 Agent 自述。  
5. **高风险**：Agent 只能 `request_approval`；**approve 仅 owner**。

---

## 3. GPT / Sites / GitHub Issues（Verified vs Theoretical）

| 通路 | 判定 | 说明 |
|------|------|------|
| 只读 Agent token + REST/OpenAPI | **契约已验证**（mock） | 适合「GPT 规划/审查、不执行高风险写」 |
| Cursor/Codex 经 MCP 读写共享任务 | **本地 MCP↔REST 已验证** | 上云后换 Workers `createMcpHandler` + D1 |
| Cloudflare Workers 远程 MCP（Streamable HTTP `/mcp`） | **理论可行（官方文档）** | Agents SDK `createMcpHandler`；状态放 D1，不靠 MCP session |
| ChatGPT **Sites** 托管 MCP → 安装为 Plugin | **理论可行（官方文档）** | Sites 可托管 MCP 并生成可安装 plugin；依赖 Plus/Pro/Biz 资格与工作区设置；**本轮未实机** |
| 经典 ChatGPT **Plugins** 目录生态 | **不作为主路径** | 与当前「Sites/Plugin + MCP」方向不一致 |
| Custom GPT **Actions**（OpenAPI） | **短期可用 / 战略风险** | Actions 仍可对接 REST；但 Custom GPT 正迁向 Plugins，**Actions 不随迁移自动带过**，且退休时间表临近——不宜作为长期 SoT 入口 |
| GitHub Issues Bridge | **理论可行，未实现** | Issue ↔ Task 字段映射（title/body/state/labels）；Waterfall 仍为 SoT；Issues 作 ChatGPT/人类可选镜子。需 PAT/GitHub App + webhook；本轮无适配器代码 |

**建议 GPT 策略（省维护）：**  
短期：人类在 ChatGPT 用**只读**上下文（导出 `agentBrief` / 日后只读 MCP）。  
中期：若 Sites+MCP 账户可用，挂**只读或低危工具**；写路径仍走 Cursor/Codex + claim。  
Issues：Phase 05 再做单向或双向同步，不进 01B 关键路径。

---

## 4. 推荐架构（Connectivity 视角）

```
                 ┌─────────────────────────┐
  Humans         │ Cloudflare Access       │  (preview host auth)
                 └───────────┬─────────────┘
                             │
  Cursor/Codex ──MCP /mcp──► │  Worker(s)
  GPT/Sites   ──MCP/REST───► │   ├─ REST /v1/*
  (optional)                 │   ├─ MCP createMcpHandler
                             │   └─ AuthZ (owner | agent scopes)
                             │
                             ▼
                           D1 (SoT)
                             │
              evidence / handoffs / approvals / events
```

| 层 | 选择 | 理由 |
|----|------|------|
| API | 一套 REST，MCP 为薄适配 | 双运输同契约；测一次、多客户端复用 |
| DB | 单 D1 库（单用户 MVP） | 免费额足够；无 RLS 复杂度 |
| Agent 凭证 | 独立 token + scope + 可撤销 | 与人类 Access 会话分离 |
| 上下文 | `agentBrief` 默认 | 最少 Token；`mode=full` 仅排查时用 |
| 旧数据 | 另阶段导入器读 `waterfall-1` | 本 spike 不碰生产/浏览器数据 |
| 预览 | 独立 Worker/Pages 域名 | 旧站不动 |

### 4.1 免费资源核对（文档级，未创建资源）

| 组件 | Free 要点 | MVP 判断 |
|------|-----------|----------|
| Workers | 免费计划可用 | 够 preview API |
| D1 | 5M reads/day、100k writes/day、5GB、10 DB；单库 Free 上限 500MB | 单用户任务量充足 |
| Access | Zero Trust Free ≤50 users | 单用户登录足够 |
| 远程 MCP | Workers 上可建 | 勿上无鉴权公网写接口 |

Supabase 降为**非首选备援**（若未来要 Postgres 特性再评估）；本阶段不建 Supabase 项目。

### 4.2 Token / 人工 / 维护成本

| 路径 | Token | 人工步骤 | 维护 |
|------|-------|----------|------|
| **A. Worker REST + stdio/remote MCP（推荐）** | 低（brief + 过滤 list） | 一次发凭证；claim/handoff 自动化 | 单契约；与 CF 现有站同源 |
| B. 仅 GitHub Issues 当 SoT | 中高（Issue 噪声） | 标签纪律靠人 | 审批/证据弱；跨项目差 |
| C. ChatGPT Sites 自建第二任务库 | 高（双写） | 多一套 UI/库 | **拒绝**：破坏唯一 SoT |
| D. 每次把看板 CSV 粘进聊天 | 高 | 每轮手动 | 正是 Waterfall 要消灭的 |

---

## 5. 阻塞项与未验证项

| ID | 项 | 类型 | 影响 |
|----|----|------|------|
| B1 | 未创建 CF 账号内 D1/Worker（本轮禁止） | 流程 | 01B 需你批准「免费资源创建」 |
| B2 | 未在真实 Cursor UI 绑定 MCP | 环境 | 需本地 `npm start` + 写入 MCP 配置后点验 |
| B3 | 未实机 ChatGPT Sites / Plugin 安装 | 账户 | GPT 写路径仍属理论；先做只读 |
| B4 | Access vs Workers OAuth（MCP 远程）选型未拍板 | 决策 | 影响 01B auth 实现 |
| B5 | D1 单线程写：高并发 claim 需事务/条件更新 | 技术 | 用 `UPDATE … WHERE claim_holder IS NULL` 保原子性 |
| B6 | Custom GPT 退休/迁移窗口 | 外部 | 勿重仓 Actions；偏向 MCP |

---

## 6. 下一阶段最小开发清单（Phase 01B 建议）

在**仍不改 v2.5 业务代码**、使用**独立预览**的前提下：

1. **批准后**用 Wrangler 创建免费 D1 + Worker preview（非生产域名）。  
2. 将本 spike 的 schema（`src/schema.sql`）与 REST 契约迁到 Worker；claim 用条件 `UPDATE`。  
3. 实现 owner 登录（Access 或等价）+ `agent_credentials`（hash 存储、撤销）。  
4. 挂载远程 MCP `/mcp`（先 authless **仅预览白名单** 或 OAuth/Access 后）；工具集保持 ≤7 个。  
5. 种子数据 + `verify-all` 改为打 preview URL 的 smoke（仍无旧站写入）。  
6. **不做：** 完整 UI、Issues 同步、Supabase、生产切流、付费升级。

### 6.1 建议立即确认的问题

1. Cloudflare 账号是否已有、是否允许本 repo 建 **免费** D1 + Worker preview？  
2. 人类预览认证：Access 是否作为 01B 默认？  
3. GPT：01B 是否只交付只读桥，Sites+MCP 实机放到更后？

---

## 7. 原型文件索引

```
experiments/connectivity-spike/
  fixtures/seed.json          # mock owner / agents / tasks
  src/schema.sql              # proposed D1 schema
  src/store.js                # in-memory SoT + claim/approval rules
  src/api.js                  # REST
  src/server.js
  src/mcp-client.js           # tool runtime → REST
  src/mcp-stdio.js            # minimal MCP stdio
  scripts/verify-all.mjs
  results/verify-all.json     # 19 passed
  cursor-mcp.example.json
  wrangler.spike.toml         # deploy intent only
```

**结论：** Cursor 侧「MCP/REST 读写结构化任务 + 双 Agent 防重复领取 + 证据/交接 + 人类审批门禁」在 mock 上成立；上云首选 Workers+D1+Worker 层 Authz；GPT 以只读/MCP 为可行方向，Issues 与 Sites 写路径留待后续实机验证。
