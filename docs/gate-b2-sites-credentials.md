# Gate B2 · Sites 适配层接 Preview 只读 API

**状态：** **B2.0 = PASS** · **B2.1 Connector rev6 smoke = PASS** · **独立 REST 基线 = PASS** · **Gate B2 正式 PASS = PASS**（2026-12-12 21:15 Asia/Shanghai）  
**日期：** 2026-12-12（Asia/Shanghai）  
**前置：** Gate B1 = **PASS**（见 `docs/chatgpt-integration-reassessment.md`）  
**环境：** 复用现有 Preview — **不**扩大 scopes、**不**开放写权限、**不**重建数据库  
**Preview 基址（钉死）：** `https://waterfall-v3-preview.ezelxixineight.workers.dev`

> **明确声明：** Gate B2 = **PASS**（Connector 真 API + 独立 REST + 交叉核对）。**仍 ≠** 完整 Integration acceptance（B3+）。Business **deferred**；Actions **abandoned**；无 Worker/D1/scopes/写权限变更。

---

## 0. B2 进度快照（2026-12-12）

### 已确认

| 项 | 事实 |
|----|------|
| B1 | **PASS** |
| B2.0 | **PASS** — Sites **server-only secrets** + **outbound HTTPS** + Preview `/health` + 只读契约 |
| B2.1 Connector rev6 | **PASS** — `get_me` / `list_tasks(Ready)` / `get_task_context` 返回真数据（非 mock） |
| Preview `/health` | HTTP 200，`status=ok`，`phase=02D`，`sot=d1` |
| 独立 D1 SoT 交叉核对 | Ready 两行 id/title/status 与 Connector **一致** |
| 独立 Preview REST 基线 | **PASS** — `WATERFALL_READONLY_TOKEN`；`GET /v1/me` + `GET /v1/tasks`（Ready：`task_impl_claim`、`task_lease_recovery`） |
| REST 只读负向 | claim / PATCH → **403** `forbidden_scope` |
| **Gate B2 正式 PASS** | **PASS** — §4.1 全过（2026-12-12 21:15 Asia/Shanghai） |

### 仍未完成（非 B2 阻塞）

| 项 | 说明 |
|----|------|
| 完整 Integration（B3+） | 多工具稳定性、轮换演练、监控、生产域名等 |
| Plus Secret UI | Owner 可选确认项（Connector 已持有 secret） |

### 约束与复用原则

| 做 | 不做 |
|----|------|
| 复用 Owner 已签发的 **`readonly`** 模板凭证（密码管理器） | 新签 executor / 扩大 scopes |
| 复用 Preview Worker + 现有 D1 种子数据 | 重建 D1、reseed、新建 Worker |
| Sites **服务端**存凭证，经 HTTPS 调 Preview | 把 token 放进前端、聊天、Git、MCP 工具描述 |
| MCP 工具仅映射只读 REST（或等价只读 MCP 调用） | 暴露 claim / PATCH / evidence|handoff write / Owner API |
| 失败时结构化错误、可撤销凭证 | 静默吞错、用 mock 冒充真 API |
| 钉死 Preview base URL；**禁止跟随 3xx 到其他 host** | 开放 redirect、通配任意 path、写方法 |
| **精确** endpoint 白名单（§1.1 逐条路径） | 宽泛路径前缀匹配（如 `/v1/tasks*`、`/v1/*`） |
| 确认 Sites 具备真正 **server-only secret** 后再接入 | 无真正 server-only secret 时强行塞凭证 / 继续接真 API |

代码索引：`workers/waterfall-api/src/openapi-readonly.js` · `credentials.js` · `mcp.js` · `tasks.js` · `index.js` · `chatgpt-actions.example.md`（Actions **已废弃**，仅对照契约）。

---

## 0.1 角色分工（锁定）

| 角色 | 职责 |
|------|------|
| **ChatGPT Work（Sites）** | 实施 Sites 适配层：确认/使用 server-only secret、精确 endpoint 白名单、只读 MCP tools、私有 Plugin 部署 |
| **普通 ChatGPT 对话** | **独立**调用验收：发现/调用 MCP tools；核对无 mock；与 Preview 实数据交叉核对 id/title/status |
| **Cursor 项目智能体** | 维护整体 Integration 状态、闸门结论与验收记录（本仓 `docs/`）；**不**代替普通对话做 B2 客户端实测 |

约束不变：**不改 Worker、不扩大 scopes、不开放写权限。**

### 0.2 Server-only secret 门闩（暂停条件）

Sites **必须**具备真正的 **server-only secret** 配置机制（密钥仅服务端可读，不可进入前端包 / 工具 schema / 模型可见上下文）。

| 判定 | 动作 |
|------|------|
| 已确认具备 server-only secrets（B2.0 进度表「已确认」） | 允许继续适配层实施 |
| **无法确认**、或仅有客户端/公开 env、或密钥会进入浏览器/对话 | **暂停接入真 API**；不得把 readonly token 写入 Site；B2 保持未 PASS |

Plus 账户若缺少独立 Secret UI，在改用其他经确认的 server-only 通道之前，同样适用本门闩。

---

## 1. 端点白名单（Exact · 仓库核对）

**固定 base（唯一允许的 origin）：**

```
https://waterfall-v3-preview.ezelxixineight.workers.dev
```

适配层实现时必须：

1. 将 `WATERFALL_API_BASE` **精确等于**上表（无尾斜杠，或统一规范化后比较）。  
2. 每个上游请求的最终 URL：`origin ===` 上表 **且** path 命中下表白名单。  
3. **禁止**跟随会把最终 URL 带到其他 host 的 3xx（见 §3.3）。  
4. **禁止**任何写路径、claim、handoff write、Owner / credentials 面。

### 1.1 允许的方法与路径（Sites readonly）

| 方法 | 精确路径模式 | Auth | 仓库依据 | OpenAPI readonly 是否列出 |
|------|----------------|------|----------|---------------------------|
| `GET` | `/health` | 无 | `src/index.js` | 是 |
| `GET` | `/v1/me` | Bearer readonly | `src/index.js` | 是 |
| `GET` | `/v1/tasks` | Bearer + `tasks:read` | `src/index.js` | 是 |
| `GET` | `/v1/tasks/:id` | Bearer + `tasks:read` | `src/index.js`（`GET` 且无 action） | **否**（REST 存在；可选纳入适配层） |
| `GET` | `/v1/tasks/:id/context` | Bearer + `tasks:read` | `src/index.js` | 是 |
| `GET` | `/v1/openapi.readonly.json` | 无（契约对照） | `src/index.js` · `openapi-readonly.js` | 自描述 |

路径匹配规则：

- 使用 **精确路径表**（上表逐行）或等价「方法 + 规范化 path」精确匹配；**禁止**依赖宽泛前缀（例如允许一切以 `/v1/tasks` 开头的 URL）。  
- `:id` = 单个 path segment（`[^/]+`）；**禁止** `..`、额外 segment、编码绕过到白名单外。  
- 允许的 query（仅这些路由）：  
  - `/v1/tasks`：`status`、`projectId`  
  - `/v1/tasks/:id/context`：`mode=brief|full`（默认 `brief`）  
- `/health`、`/v1/me`、`/v1/tasks/:id`、`/v1/openapi.readonly.json`：无业务必需 query；忽略或拒绝未知 query（实现任选，但不得用于绕过）。

### 1.2 明确禁止（非穷尽 · 硬拒绝）

适配层在本地拦截；**不得**向上游发出：

| 类别 | 示例 |
|------|------|
| Claim / 写任务 | `POST /v1/tasks/:id/claim`、`.../claim/renew`、`PATCH /v1/tasks/:id` |
| Evidence / Handoff 写 | `POST /v1/tasks/:id/evidence`、`POST /v1/tasks/:id/handoff` |
| Approvals | `POST /v1/tasks/:id/approvals`、`POST /v1/approvals/:id/*` |
| Owner / 凭证管理 | `/owner/*`、`/v1/credentials*` |
| MCP 写工具 | `claim_task`、`add_evidence`、`add_handoff`、任何 write tool |
| 其他 host / 方法 | 非钉死 base；`POST`/`PUT`/`PATCH`/`DELETE`（除将来明确允许的无鉴权探针外 — **当前一律禁止非 GET**） |

**负向期望：** 同一 readonly token 对 `POST /v1/tasks/{id}/claim` → **403** `{ "error": "forbidden_scope", "required": "tasks:claim" }`（由 Worker 保证；适配层应根本不发此请求）。

### 1.3 推荐主探针（B2 冒烟必过）

| 字段 | 值 |
|------|-----|
| **方法 / 路径** | `GET /v1/tasks` |
| **完整 URL** | `https://waterfall-v3-preview.ezelxixineight.workers.dev/v1/tasks` |
| **建议查询** | `?status=Ready`（可选；也可不加 filter） |
| **所需 scope** | `tasks:read` |
| **为何首选** | 单次调用即可证明：鉴权成功 + D1 SoT 有数据 + 响应非 mock |

**期望成功响应形状（200）：**

```json
{
  "tasks": [
    {
      "id": "string",
      "projectId": "string",
      "phaseId": "string | null-ish",
      "title": "string",
      "body": "string",
      "status": "Backlog | Ready | In Progress | Review | Done",
      "priority": "string",
      "blocked": false,
      "blockedReason": null,
      "claimHolder": "string | null",
      "claimVersion": 0,
      "claimExpiresAt": "ISO-8601 | null",
      "risk": "string",
      "githubIssueId": null,
      "acceptance": [],
      "requirements": [],
      "createdAt": "ISO-8601",
      "updatedAt": "ISO-8601"
    }
  ]
}
```

### 1.4 配套探针

| 优先级 | 方法 / 路径 | 用途 | 成功形状要点 |
|--------|-------------|------|----------------|
| 认证自检 | `GET /v1/me` | 确认 actor 与 scopes | `{ "actor": { "kind": "agent", "id", "name", "scopes": ["tasks:read","evidence:read","handoff:read"], "auth": "agent_credential" } }` |
| 单任务 | `GET /v1/tasks/{taskId}` | 交叉核对 id/title/status | `{ "task": { "id", "title", "status", … } }` |
| 上下文 | `GET /v1/tasks/{taskId}/context?mode=brief` | 规划/审查用 agentBrief | `{ "agentBrief": { "taskId", "title", "status", … } }` |

**备援（同契约、非首选）：** Worker 已有 `POST /mcp`，readonly 凭证下 `tools/list` 仅见 `list_tasks` / `get_task_context`。Sites 适配层**优先走 REST**；若要复用 `/mcp`，仍须服务端持有同一 Bearer，且不得暴露写工具。**注意：** `/mcp` **不在** §1.1 GET 白名单内；若选用 MCP 备援须单独评审，默认 B2 Sites 路径不启。

**无鉴权冒烟（可选）：** `GET /health` → `{ "status": "ok", "phase": "02D", "sot": "d1", ... }` — 仅证明 Preview 存活，**不能**代替 B2 真 API 验收。

---

## 2. 所需认证方式及最小权限范围

### 认证

| 项 | 要求 |
|----|------|
| 机制 | HTTP **`Authorization: Bearer <token>`** |
| Token 形态 | Owner Console 签发的 agent token（前缀通常 `wf_live_…`） |
| 模板 | **`readonly` 仅此一种** |
| 签发入口 | Access 保护的 Owner Console：`/owner` → template=`readonly`；明文**只显示一次**，仅存密码管理器 |
| Sites 存放 | **仅服务端密钥/环境变量**（Sites 平台 secret / server-only env）；请求时注入 Header |
| 禁止 | 前端 JS、工具 schema、系统提示、聊天、Git、截图、日志完整明文 |

### 最小权限（锁定 · 不得扩大）

```
tasks:read
evidence:read
handoff:read
```

与 `SCOPE_TEMPLATES.readonly`（`workers/waterfall-api/src/credentials.js`）一致。  
**明确禁止授予：** `tasks:claim` · `tasks:update` · `evidence:write` · `handoff:write` · `approvals:request` · 一切 Owner / Access 管理面。

### 权限与工具映射（Sites MCP 白名单）

| MCP tool（建议名） | 上游 | 所需 scope |
|--------------------|------|------------|
| `list_tasks` | `GET /v1/tasks` | `tasks:read` |
| `get_task`（可选） | `GET /v1/tasks/{taskId}` | `tasks:read` |
| `get_task_context` | `GET /v1/tasks/{taskId}/context` | `tasks:read` |
| `get_me`（可选） | `GET /v1/me` | 任意有效 agent |

B1 的 mock `list_projects` **不得**在 B2 中继续返回 `mock: true` 冒充成功；应移除或明确标记为 deprecated，并改为真实 `list_tasks`（或并行期强制失败若仍走 mock）。

---

## 3. 可交给 ChatGPT Sites 的适配层开发指令

面向：维护 Waterfall Connector Plugin（Sites 私有部署）的开发者 / Agent。  
目标：在 **Plus + Sites Personal Plugin** 路径上，用服务端持有的 readonly Bearer 调用 Preview 只读 API，并把结果暴露为 MCP tools。

### 3.1 架构

```
普通 ChatGPT 对话
  → Sites-hosted Personal Plugin (MCP)
      → Sites 服务端适配层（唯一持有 WATERFALL_READONLY_TOKEN）
          → HTTPS GET 钉死 Preview base + §1.1 白名单路径
              → Cloudflare Worker + D1（现有 Preview，不重建）
```

- **不要**让浏览器或模型直接持有 token。  
- **不要**改回 Custom GPT Actions。  
- **不要**新建数据库或第二套任务 SoT。  
- **不要**改本仓 Worker / D1 / scopes / 生产域名（硬冻结）。

### 3.2 服务端安全存凭证

1. 从密码管理器取出**现有** readonly 明文（若无：Owner 经 Access 打开 `/owner`，template=`readonly` 新签一枚；旧 executor 勿复用）。  
2. 写入 Sites **server-only secret**，建议名：`WATERFALL_READONLY_TOKEN`。  
3. 另存只读配置（非秘密）：`WATERFALL_API_BASE=https://waterfall-v3-preview.ezelxixineight.workers.dev`（**精确字符串**）。  
4. 启动自检（服务端，非工具）：`GET {BASE}/v1/me`；断言 `actor.kind === "agent"` 且 scopes ⊆ readonly 三件套；失败则**拒绝启动对外 MCP**（或所有 tool 直接返回配置错误）。  
5. 日志只记 `actor.id`、HTTP status、error code；**永不**记 Authorization 头或 token 子串超过固定前缀策略（建议完全不记）。

### 3.3 HTTPS 调用规范（含禁止 redirect）

- 仅 `https://`；超时建议 10–15s。  
- **钉死 base URL：** 请求 URL 的 origin 必须恒等于 `WATERFALL_API_BASE`（规范化后字节级一致）。  
- **Forbid redirects（硬性）：**  
  - HTTP client **`redirect: "manual"`**（或等价：不自动 follow）。  
  - 若收到 **3xx**：视为上游异常 → 返回 `upstream_redirect_forbidden`（或 `upstream_unavailable`），**不得** follow 到 Location（无论同 host 还是跨 host）。  
  - 禁止「先 follow 再校验最终 host」——避免 open-redirect / 中间人把 Bearer 带到第三方。  
- 每个上游请求设置：  
  - `Authorization: Bearer ${WATERFALL_READONLY_TOKEN}`（仅白名单需鉴权路径）  
  - `Accept: application/json`  
  - `User-Agent: waterfall-sites-connector/b2`（或等价）  
- **允许的方法：** 仅 `GET`。任何 `POST`/`PATCH`/`PUT`/`DELETE` 在适配层硬拒绝（即使模型要求 claim）。  
- **允许的路径：** 仅 §1.1；拒绝一切未列出的 path（含 `/owner/*`、`/v1/credentials*`、`/*/claim*`、写 evidence/handoff/approvals）。

### 3.4 暴露为 MCP tools

实现（或替换 mock）至少：

**`list_tasks`**

- 输入：可选 `status`（枚举与 API 一致）、可选 `projectId`。  
- 行为：`GET {BASE}/v1/tasks?...` → 将上游 JSON **原样或薄封装**返回（保留 `tasks` 数组）。  
- 成功判定：HTTP 200 且 body 含 `tasks` 数组；**不得**注入 `mock: true`。

**`get_task_context`**

- 输入：必填 `taskId`；可选 `mode` 默认 `brief`。  
- 行为：`GET {BASE}/v1/tasks/{taskId}/context?mode=...`。  
- 优先 `brief` 以控制 token。

可选 **`get_task`** / **`get_me`**：便于交叉核对与确认身份。

从 `tools/list` **删除**写工具与 B1 mock `list_projects`（或保留但 description 标明废弃且调用返回明确错误）。

### 3.5 真数据交叉核对（B2 PASS 必过）

Sites / MCP 工具输出的任务字段，必须与 **同一 Preview** 上**实际存在**的任务交叉核对（不是文档示例字符串、不是 mock）：

1. Owner Console（Access 保护的 `/owner` 任务视图），或  
2. 直接 REST：`GET /v1/tasks` / `GET /v1/tasks/{id}`（同一 readonly Bearer，人工或脚本）。

**核对字段（至少）：** `id` · `title` · `status`（三者均须与 Preview 实数据一致）。

**种子对照提示（若 Preview 仍为初始 seed，以 live REST/Console 为准）：**  
`workers/waterfall-api/seeds/seed.sql` 含例如 `task_impl_claim` /「Atomic claim on D1」/ `Ready` 等行——验收时必须用 **当时 Preview 实读结果** 核对，不得假设 seed 未变。

| 规则 | 要求 |
|------|------|
| 同 task id | Sites 返回的 `id` 必须出现在 REST/Console **当前**列表中 |
| title / status | 同一 `id` 下三者与 Preview 实数据字符串相等（trim 后） |
| 禁止编造 | 404 / 空列表时不得填充虚构任务行 |
| 记录 | 验收记录保留抽样行（id/title/status）与核对时间（Asia/Shanghai）；**永不**记录 token |

未完成交叉核对 → **不得**标 B2 = PASS。

### 3.5.1 负向测试数据策略（避免误改真实任务）

证明「只读 / 无写 tool / claim→403」时：

| 优先 | 做法 |
|------|------|
| **1（首选）** | 复用**已有鉴权测试记录**：如 `workers/waterfall-api/results/verify-gpt-readonly.json`、`verify-remote-security.json` 及对应 `scripts/verify-*.mjs` 结论（readonly → `forbidden_scope`） |
| **2** | 使用**隔离测试数据** / 本地 D1 + 本地 credentials（`seeds/seed.local-credentials.sql`），不指向需保护的 Preview 任务状态 |
| **3（慎用）** | 对 Preview 仅发 **只读 token** 的负向 `POST .../claim` 期望 403——适配层本就不应暴露写 tool；若必须打上游，只用 readonly（不会改状态），**禁止**用 executor 做「试试看」 |

**禁止：** 为负向演示使用 executor 凭证、或对真实任务执行会变更状态的写操作。

### 3.6 失败时行为（适配层必须遵守）

| 上游 / 情况 | MCP 工具应返回 |
|-------------|----------------|
| 缺 secret / 未配置 | 明确错误：`config_missing`；**不要**回落 mock 数据 |
| 401 `unauthorized` / `credential_revoked` | 原样传递 error；提示 Owner 轮换/重签 readonly（不在对话中贴 token） |
| 403 `forbidden_scope` | 传递 error；视为配置错误（误用了非 readonly 模板或 scopes 被改） |
| 404 `task_not_found` | 传递 error；工具调用失败，不编造任务 |
| 3xx redirect | `upstream_redirect_forbidden`；不 follow |
| 5xx / 网络超时 | `upstream_unavailable` + HTTP status（若有）；可重试 1 次后失败 |
| 模型请求写操作 | 适配层拒绝：`write_path_blocked`（本地策略），**不发**上游写请求 |
| path 不在白名单 | `path_not_allowed`；不发上游 |

失败响应须为结构化 JSON（或 MCP error），且 **`mock` 不得为 true**。B2 验收对话中若再出现 `mock: true`，视为 **B2 FAIL**。

### 3.7 本轮代码策略

- **默认：只改 Sites 侧适配层**（他仓 / Sites 工程）；本 `muki-kanban` 仓库 **无需**为 B2 改 Worker，除非发现 Preview 契约 bug。  
- 若需改本仓 plugin 脚手架：先提案；仅当已有明确 B2 脚手架且改动极小时才动代码。  
- 当前本仓**无** Sites Connector 源码；B1 mock Plugin 不在本仓库。  
- **硬冻结：** 不改 Waterfall Worker 代码、D1 schema、scopes、生产 `kanban.muki.work`；无 deploy。

---

## 4. 安全验收标准与失败退出条件

### 4.1 Gate B2 = PASS（全部满足）

1. **真 API：** 普通 ChatGPT 对话调用 Sites Plugin 的 `list_tasks`（或等价），返回 Preview D1 任务 JSON，**无** `mock: true`。  
2. **鉴权：** `get_me` 或响应可证明 `kind=agent` 且 scopes 仅为 readonly 三件套（或与之等价的上游断言）。  
3. **只读硬边界：** 适配层无写 tool；若强行测 claim（REST 或误配），得 403 `forbidden_scope` 或适配层 `write_path_blocked`。  
4. **密钥：** token 仅在 Sites server secret + 密码管理器；PR/日志/工具描述/聊天无明文。  
5. **白名单 + 无 redirect：** 出站仅 §1.1；3xx 不 follow。  
6. **真数据交叉核对：** §3.5 抽样 id/title/status 与 Console/REST 一致。  
7. **无扩权 / 无重建：** 未改 scope 模板、未开放写、未重建 D1、未新建付费依赖。  
8. **可重复：** 至少两次独立对话或两次 tool 调用得到一致的非空 `tasks`（或与 Preview 当前种子一致的稳定集合）。

> **当前（2026-12-12 21:15 Asia/Shanghai）：** §4.1 **全部满足** → **Gate B2 正式 PASS = PASS**。仍 ≠ Integration（见 §4.3）。

### 4.1.1 B2.1 Connector rev6 验收记录（Connector 侧 · 非 REST）

| 工具 | 结果 | 摘要 |
|------|------|------|
| `get_me` | **PASS** | `agent_gpt_02a_readonly`；readonly 三件套；`auth=agent_credential` |
| `list_tasks(status=Ready)` | **PASS**（×2 稳定） | `task_impl_claim` · Atomic claim on D1 · Ready；`task_lease_recovery` · Claim lease expiry recovery · Ready |
| `get_task_context` | **PASS** | `task_impl_claim` · `mode=brief` · 含 agentBrief |
| 安全面 | **PASS** | 仅只读三工具；无写；缺凭证 → `config_missing`；无 mock 回落 |

Project store：`docs/gate-b2-connector-evidence.md`（用户交付物）。

### 4.1.2 独立核对记录

| 核对 | 结果 | 说明 |
|------|------|------|
| Connector ↔ D1 SoT | **PASS** | `wrangler d1 execute --remote`；同 id title/status 一致 |
| Connector ↔ REST | **PASS** | `WATERFALL_READONLY_TOKEN`；Ready：`task_impl_claim` / `task_lease_recovery` 同 title/status |
| REST 只读负向 | **PASS** | claim → 403 `forbidden_scope`；PATCH → 403 `forbidden_scope` |

Project store：`docs/gate-b2-acceptance-baseline.md`。

### 4.2 失败退出（任一触发 → B2 FAIL / 停扩）

| ID | 退出条件 | 立即动作 |
|----|----------|----------|
| X1 | 工具仍返回 `mock: true` 或伪造项目列表冒充成功 | 判定 FAIL；禁止宣称接真 API |
| X2 | token 出现在 Git、Site 前端包、聊天或公开日志 | **立即 revoke** 该凭证；轮换后重配 secret；事故记录 |
| X3 | 适配层或误配导致写成功（claim/update/evidence/handoff） | **立即 revoke**；回滚发布；在修复前禁用 Plugin |
| X4 | 为「跑通」而扩大 scopes / 改用 executor token | FAIL；恢复 readonly；删除越权配置 |
| X5 | Preview 持续 5xx / D1 不可用且超过约定窗口无法恢复 | 暂停 B2；不新建库「绕过」；先修 Preview |
| X6 | 要求升级 Business 才能继续只读冒烟 | **不退出安全底线**；记录为产品限制；本路径以 Plus 为准（Business deferred） |
| X7 | 回退到 Custom GPT Actions 作为主路径 | 拒绝；Actions 保持 abandoned |
| X8 | 跟随 3xx 至非钉死 base，或请求白名单外 path | FAIL；修复客户端后再测 |
| X9 | Sites 输出与 Console/REST 同 id 的 title/status 不一致且无解释 | FAIL；禁止标 PASS |
| X10 | 无法确认真正的 server-only secret 机制 | **暂停接入**；不配 token；不宣称 B2 进展为可接真 API |
| X11 | 负向测试使用 executor / 改写了 Preview 真实任务 | 立即停测；必要时 revoke；用 §3.5.1 首选路径重测 |

### 4.3 B2 通过后仍未完成的事项（防范围膨胀）

- 完整 Integration 验收（多工具稳定性、轮换演练、监控告警、生产域名等）→ **后续 Gate**。  
- Issues 镜像、Kanban UI、executor 经 ChatGPT 写路径 → **不做**（写仍归 Cursor/Codex）。  
- **再次强调：Gate B2 PASS ≠ 完整 Integration acceptance（B3+）。** 无 Business、无 Actions、无 scopes/写权限扩大、无 Worker/D1/prod 变更。

---

## 5. 人工操作清单（Owner）

### 已完成（2026-12-12）

1. Preview `/health` → `phase: "02D"`。  
2. Sites server-only secret + Connector revision 6 部署。  
3. 普通 ChatGPT 对话：`get_me` / `list_tasks` / `get_task_context` 真 API smoke **PASS**。  
4. 独立 D1 SoT 交叉核对 Ready 两行 **PASS**。  
5. Owner 注入 Cloud Agent secret `WATERFALL_READONLY_TOKEN`（明文未落档）。  
6. 独立 REST：`GET /v1/me` + `GET /v1/tasks`（含 Ready）→ 基线填满；REST↔Connector↔D1 **PASS**。  
7. REST 负向：claim / PATCH → **403** `forbidden_scope`。  
8. **Gate B2 = PASS**（仍 ≠ Integration）。

### 下一阶段（非本 Gate）

1. B3+ Integration（稳定性、轮换演练、监控等）— **未开始**。  
2. Dashboard / Owner UI 可见面（产品偏好）。  
3. 负向继续优先复用 `workers/waterfall-api/results/verify-gpt-readonly.json` 等既有记录（§3.5.1）。

---

## 6. 四点摘要（给用户）

1. **Endpoint 白名单：** 仅钉死 Preview host 上的 **精确** `GET` 路径表（§1.1）；禁止宽泛前缀；**无** write/claim/handoff。  
2. **认证：** Bearer + **`readonly`**；scopes 仅三件套；Sites server-only secret + Cloud Agent `WATERFALL_READONLY_TOKEN`。  
3. **Sites / Connector：** rev6 普通对话真 API smoke **PASS**；失败禁止 mock。  
4. **Gate B2 = PASS** — 独立 REST 基线 + 交叉核对齐；**Integration 未通过**（B3+）。  

**B2.0 = PASS · B2.1 Connector = PASS · Gate B2 正式 PASS = PASS · Integration 未通过。**
