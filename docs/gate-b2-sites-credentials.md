# Gate B2 · Sites 适配层接 Preview 只读 API

**状态：** 计划 / 开发指令（本轮**不改** plugin 代码；默认只出文档）  
**日期：** 2026-12-12（Asia/Shanghai）  
**前置：** Gate B1 = **PASS**（见 `docs/chatgpt-integration-reassessment.md`）  
**环境：** 复用现有 Preview — **不**扩大 scopes、**不**开放写权限、**不**重建数据库  
**Preview 基址：** `https://waterfall-v3-preview.ezelxixineight.workers.dev`

> **明确声明：** Gate B1 已证明 Sites Personal Plugin 可被普通对话真实调用，但 **尚未连接真实 Waterfall API**。B2 通过前不得宣称 Integration 验收完成。

---

## 0. 约束与复用原则

| 做 | 不做 |
|----|------|
| 复用 Owner 已签发的 **`readonly`** 模板凭证（密码管理器） | 新签 executor / 扩大 scopes |
| 复用 Preview Worker + 现有 D1 种子数据 | 重建 D1、reseed、新建 Worker |
| Sites **服务端**存凭证，经 HTTPS 调 Preview | 把 token 放进前端、聊天、Git、MCP 工具描述 |
| MCP 工具仅映射只读 REST（或等价只读 MCP 调用） | 暴露 claim / PATCH / evidence|handoff write / Owner API |
| 失败时结构化错误、可撤销凭证 | 静默吞错、用 mock 冒充真 API |

代码索引：`workers/waterfall-api/src/openapi-readonly.js` · `credentials.js` · `mcp.js` · `tasks.js` · `chatgpt-actions.example.md`（Actions **已废弃**，仅对照契约）。

---

## 1. 最适合测试的现有只读 API endpoint

### 推荐主探针（B2 冒烟必过）

| 字段 | 值 |
|------|-----|
| **方法 / 路径** | `GET /v1/tasks` |
| **完整 URL** | `https://waterfall-v3-preview.ezelxixineight.workers.dev/v1/tasks` |
| **建议查询** | `?status=Ready`（可选；也可不加 filter） |
| **所需 scope** | `tasks:read` |
| **为何首选** | 单次调用即可证明：鉴权成功 + D1 SoT 有数据 + 响应非 mock；比 `/v1/me` 更能证明「读到了任务」，比 `context` 少一步 taskId 依赖 |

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

**负向期望（证明仍是只读）：** 同一 token 对 `POST /v1/tasks/{id}/claim` → **403** `{ "error": "forbidden_scope", "required": "tasks:claim" }`。

### 配套探针（建议作为第 2、第 3 个 MCP tool）

| 优先级 | 方法 / 路径 | 用途 | 成功形状要点 |
|--------|-------------|------|----------------|
| 认证自检 | `GET /v1/me` | 确认 actor 与 scopes | `{ "actor": { "kind": "agent", "id", "name", "scopes": ["tasks:read","evidence:read","handoff:read"], "auth": "agent_credential" } }` |
| 上下文 | `GET /v1/tasks/{taskId}/context?mode=brief` | 规划/审查用 agentBrief | `{ "agentBrief": { "taskId", "title", "status", "priority", "blocked", "blockedReason", "claimHolder", "claimExpiresAt", "requirements", "bodyExcerpt", "latestHandoff", "evidenceSummaries" } }` |

**备援（同契约、非首选）：** Worker 已有 `POST /mcp`，readonly 凭证下 `tools/list` 仅见 `list_tasks` / `get_task_context`。Sites 适配层**优先走 REST**（契约清晰、易测）；若要复用 `/mcp`，仍须服务端持有同一 Bearer，且不得暴露写工具。

**无鉴权冒烟（可选）：** `GET /health` → `{ "status": "ok", "phase": "02D", "sot": "d1", ... }` — 仅证明 Preview 存活，**不能**代替 B2。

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
          → HTTPS GET Preview /v1/tasks | /v1/me | /v1/tasks/{id}/context
              → Cloudflare Worker + D1（现有 Preview，不重建）
```

- **不要**让浏览器或模型直接持有 token。  
- **不要**改回 Custom GPT Actions。  
- **不要**新建数据库或第二套任务 SoT。

### 3.2 服务端安全存凭证

1. 从密码管理器取出**现有** readonly 明文（若无：Owner 经 Access 打开 `/owner`，template=`readonly` 新签一枚；旧 executor 勿复用）。  
2. 写入 Sites **server-only secret**，建议名：`WATERFALL_READONLY_TOKEN`。  
3. 另存只读配置（非秘密）：`WATERFALL_API_BASE=https://waterfall-v3-preview.ezelxixineight.workers.dev`。  
4. 启动自检（服务端，非工具）：`GET {BASE}/v1/me`；断言 `actor.kind === "agent"` 且 scopes ⊆ readonly 三件套；失败则**拒绝启动对外 MCP**（或所有 tool 直接返回配置错误）。  
5. 日志只记 `actor.id`、HTTP status、error code；**永不**记 Authorization 头或 token 子串超过固定前缀策略（建议完全不记）。

### 3.3 HTTPS 调用规范

- 仅 `https://`；超时建议 10–15s；跟随重定向须仍落在同一 Preview host（或直接禁止 redirect）。  
- 每个上游请求设置：  
  - `Authorization: Bearer ${WATERFALL_READONLY_TOKEN}`  
  - `Accept: application/json`  
  - `User-Agent: waterfall-sites-connector/b2`（或等价）  
- **允许的方法：** 仅 `GET`。任何 `POST`/`PATCH`/`PUT`/`DELETE` 在适配层硬拒绝（即使模型要求 claim）。  
- **允许的路径前缀白名单：** `/v1/me`、`/v1/tasks`、`/v1/tasks/*/context`、可选 `/health`。拒绝 `/owner/*`、`/v1/credentials*`、`/*/claim*`、`/*/evidence`、`/*/handoff`、`/*/approvals`。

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

可选 **`get_me`**：便于用户/模型确认身份与 scopes。

从 `tools/list` **删除**写工具与 B1 mock `list_projects`（或保留但 description 标明废弃且调用返回明确错误）。

### 3.5 失败时行为（适配层必须遵守）

| 上游 / 情况 | MCP 工具应返回 |
|-------------|----------------|
| 缺 secret / 未配置 | 明确错误：`config_missing`；**不要**回落 mock 数据 |
| 401 `unauthorized` / `credential_revoked` | 原样传递 error；提示 Owner 轮换/重签 readonly（不在对话中贴 token） |
| 403 `forbidden_scope` | 传递 error；视为配置错误（误用了 executor 以外的错误模板或 scopes 被改） |
| 404 `task_not_found` | 传递 error；工具调用失败，不编造任务 |
| 5xx / 网络超时 | `upstream_unavailable` + HTTP status（若有）；可重试 1 次后失败 |
| 模型请求写操作 | 适配层拒绝：`write_path_blocked`（本地策略），**不发**上游写请求 |

失败响应须为结构化 JSON（或 MCP error），且 **`mock` 不得为 true**。B2 验收对话中若再出现 `mock: true`，视为 **B2 FAIL**。

### 3.6 本轮代码策略

- **默认：只改 Sites 侧适配层**（他仓 / Sites 工程）；本 `muki-kanban` 仓库 **无需**为 B2 改 Worker，除非发现 Preview 契约 bug。  
- 若需改本仓 plugin 脚手架：先提案；仅当已有明确 B2 脚手架且改动极小时才动代码。  
- 当前本仓**无** Sites Connector 源码；B1 mock Plugin 不在本仓库。

---

## 4. 安全验收标准与失败退出条件

### 4.1 Gate B2 = PASS（全部满足）

1. **真 API：** 普通 ChatGPT 对话调用 Sites Plugin 的 `list_tasks`（或等价），返回 Preview D1 任务 JSON，**无** `mock: true`。  
2. **鉴权：** `get_me` 或响应可证明 `kind=agent` 且 scopes 仅为 readonly 三件套（或与之等价的上游断言）。  
3. **只读硬边界：** 适配层无写 tool；若强行测 claim（REST 或误配），得 403 `forbidden_scope` 或适配层 `write_path_blocked`。  
4. **密钥：** token 仅在 Sites server secret + 密码管理器；PR/日志/工具描述/聊天无明文。  
5. **无扩权 / 无重建：** 未改 scope 模板、未开放写、未重建 D1、未新建付费依赖。  
6. **可重复：** 至少两次独立对话或两次 tool 调用得到一致的非空 `tasks`（或与 Preview 当前种子一致的稳定集合）。

### 4.2 失败退出（任一触发 → B2 FAIL / 停扩）

| ID | 退出条件 | 立即动作 |
|----|----------|----------|
| X1 | 工具仍返回 `mock: true` 或伪造项目列表冒充成功 | 判定 FAIL；禁止宣称接真 API |
| X2 | token 出现在 Git、Site 前端包、聊天或公开日志 | **立即 revoke** 该凭证；轮换后重配 secret；事故记录 |
| X3 | 适配层或误配导致写成功（claim/update/evidence/handoff） | **立即 revoke**；回滚发布；在修复前禁用 Plugin |
| X4 | 为「跑通」而扩大 scopes / 改用 executor token | FAIL；恢复 readonly；删除越权配置 |
| X5 | Preview 持续 5xx / D1 不可用且超过约定窗口无法恢复 | 暂停 B2；不新建库「绕过」；先修 Preview |
| X6 | 要求升级 Business 才能继续只读冒烟 | **不退出安全底线**；记录为产品限制；本路径以 Plus 为准（用户暂不考虑 Business） |
| X7 | 回退到 Custom GPT Actions 作为主路径 | 拒绝；Actions 保持废弃 |

### 4.3 B2 通过后仍未完成的事项（防范围膨胀）

- 完整 Integration 验收（多工具稳定性、轮换演练、监控告警、生产域名等）→ **后续 Gate**。  
- Issues 镜像、Kanban UI、executor 经 ChatGPT 写路径 → **不做**（写仍归 Cursor/Codex）。  
- **再次强调：B1 PASS + 本文档 ≠ 已接真 API；B2 实测通过前 Integration 未完成。**

---

## 5. 人工操作清单（Owner）

1. 确认 Preview `/health` → `phase: "02D"`。  
2. Access 登录 `/owner`，确认或签发 **readonly** 凭证 → 密码管理器。  
3. 将 token 配入 Sites server secret（不贴聊天）。  
4. 部署/更新 Connector：去掉 mock `list_projects` 成功路径；实现 §3 tools。  
5. 新开普通 ChatGPT 对话：调用 `list_tasks` → 核对无 mock、有真实 tasks。  
6. 负向：确认无 claim 类 tool；必要时用独立脚本以同 token 打 `POST .../claim` 期望 403。  
7. 将结果回写本评估文档 / 验收记录；**仅当 §4.1 全过** 才标 Gate B2 = PASS。

---

## 6. 四点摘要（给用户）

1. **Endpoint：** `GET https://waterfall-v3-preview.ezelxixineight.workers.dev/v1/tasks`（建议 `?status=Ready`）；200 → `{ tasks: [ … ] }`。  
2. **认证：** Bearer + Owner 签发的 **`readonly`** token；scopes 仅 `tasks:read` · `evidence:read` · `handoff:read`。  
3. **Sites 指令：** 服务端 secret 存 token → HTTPS 只读白名单 → MCP 暴露 `list_tasks` / `get_task_context`；失败返回结构化错误，**禁止** mock 回落。  
4. **安全：** 无 mock、无泄密、无写成功、无扩权；泄密或误写 → 立即 revoke 并停扩。  

**尚未接真 API** — 当前文档为 B2 计划与指令，等待 Sites 适配层实施与实测。
