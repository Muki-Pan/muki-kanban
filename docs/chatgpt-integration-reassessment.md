# ChatGPT × Waterfall Integration · 路径再评估

**仓库：** `Muki-Pan/muki-kanban`（Waterfall 3.0 Preview，**不是** mukipan.com）  
**文档状态：** 正式落档（持续更新进度）  
**更新日期：** 2026-12-12（Asia/Shanghai）  
**相关：** `docs/PHASE-02D-ACCEPTANCE.md` · `docs/gate-b2-sites-credentials.md` · `workers/waterfall-api/`

---

## 1. 结论摘要

| 项 | 状态 |
|----|------|
| **Gate B1** | **PASS**（2026-12-12） |
| **Gate B2.0** | **PASS**（能力/契约就绪 · 2026-12-12） |
| **Gate B2.1 · Connector rev6 MCP smoke** | **PASS**（用户普通对话实测 · 2026-12-12） |
| **独立 D1 SoT 交叉核对** | **PASS**（非 REST；见 Project store baseline） |
| **独立 Preview REST 基线** | **PASS**（2026-12-12 21:15 Asia/Shanghai · `WATERFALL_READONLY_TOKEN`） |
| **Gate B2 正式 PASS** | **PASS**（REST + Connector↔REST↔D1 交叉核对 · 2026-12-12） |
| 可行路径 | ChatGPT **Plus** + Work / Sites **私有部署** Personal Connector Plugin（MCP） |
| Business 升级 | **暂不考虑 / 延期** |
| Custom GPT / Actions | **废弃 / abandoned**（不再作为集成主路径） |
| 真实 Waterfall API（Sites → Preview） | **已接通**（Connector + 独立 REST 基线） |
| 完整 Integration 验收 | **未通过** — **不得宣称 Integration acceptance**（B3+） |

---

## 2. Gate B1 验收事实（用户实测 · 必须保留）

以下为 2026-12-12 用户验收确认，不得弱化或改写为「理论可行」：

1. **Gate B1 = PASS**（日期：2026-12-12）。
2. 使用 **ChatGPT Plus** 个人账户，经 **Work / Sites** **私有部署** Waterfall Connector Plugin。
3. 在**另一个普通 ChatGPT 对话**中，实际**发现并调用** MCP 工具 `list_projects`，返回**结构化 JSON**（含 `mock: true` 与项目 `womens-image` / `lyric-pool` / `waterfall`）。
4. 该调用**不是** Site 预览、**也不是**模型模拟；是 Plugin/MCP 工具真实执行结果。
5. 因此：**Plus + Sites-hosted Personal Plugin** 路径已**实测可行**。
6. **暂不考虑升级 Business**。
7. **Custom GPT / Actions** 路径保持**废弃**（OpenAPI Actions 仅作历史/对照；新工作不得依赖 Actions 导入）。
8. B1 当时**未**连接真实 Waterfall API（仍为 mock）。**不要把 B1 通过等同于完整 Integration 验收通过。**

### B1 证明了什么 / 没证明什么

| 已证明 | 未证明（B1 当时） |
|--------|-------------------|
| Plus 账户可私有安装 Sites 托管的 Connector Plugin | （B1）只读 token 经 Sites 调通 Preview |
| 普通对话可发现并调用 MCP tools | （B1）工具结果来自 D1 SoT |
| 返回值为真实工具 JSON（非预览/非幻觉） | 写路径、executor scopes、Business 能力 |
| 无需 Business 即可走 Personal Plugin 路径 | 完整 Integration / 生产就绪 |

> B2.1 Connector rev6 已另证真 API；见 §3。B1 历史事实保持不变。

---

## 3. Gate B2 进度（2026-12-12 · Asia/Shanghai）

**Gate B2 正式 PASS = PASS**（2026-12-12 21:15 Asia/Shanghai）。仍 **≠** 完整 Integration（B3+）。禁止宣称 Integration acceptance。

### 3.1 已确认（Confirmed）

| 项 | 事实 |
|----|------|
| B1 | 仍为 **PASS**（不变） |
| B2.0 | **PASS** — Sites server-only secrets、outbound HTTPS、Preview `/health`、只读安全契约就绪 |
| Sites → Preview 真 API（Connector） | **revision 6** 普通对话调用 `get_me` / `list_tasks` / `get_task_context` → **结构化真数据、无 mock** |
| `get_me`（Connector + REST） | `actor.id=agent_gpt_02a_readonly`；scopes = `tasks:read`,`evidence:read`,`handoff:read` |
| `list_tasks(status=Ready)` / REST Ready | 稳定：`task_impl_claim` / Atomic claim on D1 / Ready；`task_lease_recovery` / Claim lease expiry recovery / Ready |
| 只读工具面（Connector） | 仅 list/get_me/context；无写 tool；缺凭证 → `config_missing` |
| 独立 D1 SoT 交叉核对 | Ready 两行 id/title/status 与 Connector **一致** |
| **独立 Preview REST 基线** | **PASS** — Cloud Agent secret `WATERFALL_READONLY_TOKEN`；`GET /v1/me` + `GET /v1/tasks`（含 Ready） |
| REST 只读负向 | `POST …/claim` → 403 `forbidden_scope`；`PATCH …/tasks/:id` → 403 `forbidden_scope` |
| Preview `/health` | HTTP 200，`phase=02D`，`sot=d1` |
| **Gate B2 正式 PASS** | **PASS** — §4.1 全过（含 REST↔Connector↔D1） |

### 3.2 仍未完成（非 B2 阻塞）

| 项 | 说明 |
|----|------|
| 完整 Integration（B3+） | 多工具稳定性、凭证轮换演练、监控告警、生产域名等 — **未开始** |
| Plus Secret 配置 UI | Owner 可选确认项（Connector 已持有 secret） |
| Business / Actions / 写路径经 ChatGPT | **deferred / abandoned / 不做** |

### 3.3 路径决策（锁定 · 本轮不变）

| 路径 | 决策 |
|------|------|
| Business | **延期（deferred）** |
| Custom GPT / Actions | **abandoned** |
| Worker / D1 / scopes / 生产 `kanban.muki.work` | **硬冻结** |

详细安全白名单、禁止 redirect、真数据交叉核对见 `docs/gate-b2-sites-credentials.md`。  
Project store 证据：`gate-b2-connector-evidence.md` · `gate-b2-acceptance-baseline.md`。

### 3.4 REST 交叉核对摘要（2026-12-12 21:15 Asia/Shanghai）

| id | Connector | REST | D1 | 结果 |
|----|-----------|------|----|------|
| `task_impl_claim` | Atomic claim on D1 / Ready | Atomic claim on D1 / Ready | Atomic claim on D1 / Ready | **PASS** |
| `task_lease_recovery` | Claim lease expiry recovery / Ready | Claim lease expiry recovery / Ready | Claim lease expiry recovery / Ready | **PASS** |

---

## 4. 路径决策（锁定）

| 路径 | 决策 | 说明 |
|------|------|------|
| **Sites + Personal MCP Plugin（Plus）** | **主路径** | B1 PASS；B2.1 Connector + 独立 REST → **Gate B2 PASS** |
| ChatGPT Business / Enterprise | **暂缓 / deferred** | 用户明确暂不考虑升级 |
| Custom GPT + Actions（`/v1/openapi.readonly.json`） | **废弃 / abandoned** | 02D 曾交付只读 OpenAPI 与本地 D1–D4；战略上不再推进 Actions 客户端验收（原 D5） |
| 经典 Plugins 目录 | **不做** | 与 Sites/Plugin + MCP 方向不一致 |
| 直连 Worker `/mcp`（无 Sites 适配层） | **可选备援** | Cursor/Codex 主用；ChatGPT 侧优先 Sites 托管 Plugin |

历史 Actions 说明文件 `workers/waterfall-api/chatgpt-actions.example.md` **仅作归档对照**，不代表现行集成路径。

---

## 5. 与 Phase 02D 的关系

- 02D 已交付：Preview Worker 只读 REST OpenAPI、`readonly` scope 模板、MCP `tools/list` 对 readonly 过滤、本地 verify（见 `docs/PHASE-02D-ACCEPTANCE.md`）。
- 02D **D5**（真实 ChatGPT Actions 客户端）以 **Sites Personal Plugin** 替代；Actions **abandoned**。
- B1 = ChatGPT ↔ Sites Plugin 调用面；B2.1 = Plugin ↔ Preview 真 API（Connector）；独立 REST 基线已填 → **Gate B2 PASS**（仍 ≠ Integration）。

---

## 6. Gate 定义（Integration 闸门）

| Gate | 目标 | 状态 |
|------|------|------|
| **B1** | Plus + Sites 私有 Plugin：普通对话可真实调用 MCP tool | **PASS**（2026-12-12） |
| **B2.0** | Sites 能力确认 + Preview 连通性 + 只读安全契约就绪 | **PASS**（2026-12-12） |
| **B2.1** | Connector rev6：普通对话真 API MCP（无 mock） | **PASS**（2026-12-12） |
| **B2 PASS** | B2.1 + **独立 REST/Console 基线** + id/title/status 交叉核对 | **PASS**（2026-12-12 21:15 Asia/Shanghai） |
| **B3+** | 完整 Integration（多工具、稳定凭证轮换、失败演练、文档化运维等） | **未开始**；**不得**因 B2 PASS 宣称完成 |

---

## 7. 角色分工（锁定）

| 角色 | 职责 |
|------|------|
| **ChatGPT Work（Sites）** | 实施 Sites 适配层（server-only secret、精确 endpoint 白名单、只读 MCP、部署） |
| **普通 ChatGPT 对话** | 独立调用验收（真实 tool 调用） |
| **Cursor 项目智能体** | 维护 Integration 状态与验收记录；独立 REST/D1 交叉核对（本仓 `docs/`） |

细节与暂停条件见 `docs/gate-b2-sites-credentials.md` §0.1–§0.2。

---

## 8. 安全与范围边界（持续有效）

- 不把 token 写入 Git、聊天、OpenAPI 示例或 Site 前端源码。
- GPT / Sites 侧默认仅 `readonly`：`tasks:read` · `evidence:read` · `handoff:read`。
- 禁止扩大 GPT scopes；禁止 Sites 适配层暴露 claim / update / evidence:write / handoff:write / approvals。
- 出站仅 **精确** 白名单 Preview host + 只读路径；**禁止跟随跨 host 的 3xx redirect**。
- **无真正 server-only secret → 暂停接入**真 API。
- Sites 输出须与 Owner Console / 直接 REST 对 **实际存在**任务的 id/title/status **交叉核对**；本轮 REST↔Connector↔D1 Ready 两行已 **PASS**。
- 负向测试优先复用**已有鉴权测试记录或隔离测试数据**。
- 不重建 D1；不改 `kanban.muki.work`；不升级付费计划；**不改 Worker**。

---

## 9. 文档出处说明

本文件在主仓 `docs/` **新建并持续更新**。检索时未在本仓库历史、Portfolio Agent Store 或其他路径发现既有 `chatgpt-integration-reassessment.md`；若他处曾有草稿，以本仓本文件为 SoT。
