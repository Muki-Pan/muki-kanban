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
| **Gate B2.0** | **IN PROGRESS**（非 PASS） |
| 可行路径 | ChatGPT **Plus** + Work / Sites **私有部署** Personal Connector Plugin（MCP） |
| Business 升级 | **暂不考虑 / 延期** |
| Custom GPT / Actions | **废弃 / abandoned**（不再作为集成主路径） |
| 真实 Waterfall API（Sites → Preview） | **尚未端到端接通** |
| 完整 Integration 验收 | **未通过** — **不得宣称 Integration acceptance** |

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
8. **仍未连接真实 Waterfall API**（B1 工具仍为 mock）。**不要把 B1 通过等同于完整 Integration 验收通过。**

### B1 证明了什么 / 没证明什么

| 已证明 | 未证明 |
|--------|--------|
| Plus 账户可私有安装 Sites 托管的 Connector Plugin | 只读 token 经 Sites 调通 Preview REST/MCP |
| 普通对话可发现并调用 MCP tools | 工具结果来自 D1 SoT（当前仍为 mock） |
| 返回值为真实工具 JSON（非预览/非幻觉） | 写路径、executor scopes、Business 能力 |
| 无需 Business 即可走 Personal Plugin 路径 | 完整 Integration / 生产就绪 |

---

## 3. Gate B2.0 进度（2026-12-12 · Asia/Shanghai）

**状态：IN PROGRESS — 不是 PASS。禁止宣称完整 Integration 验收。**

### 3.1 已确认（Confirmed）

| 项 | 事实 |
|----|------|
| B1 | 仍为 **PASS**（不变） |
| Sites 能力 | 官方支持 **server-only secrets** 与 **outbound HTTPS**（ChatGPT Work 研究结论） |
| Preview `/health` 连通性 | 2026-12-12 **18:42 Asia/Shanghai** → HTTP **200**，`status=ok`，`phase=02D`，`sot=d1` |
| Sites 服务端 Bearer 注入 | **可行**（能力层面；适配层仍待落地） |

### 3.2 尚未确认（Not yet confirmed）

| 项 | 说明 |
|----|------|
| Plus Secret 配置 UI | 当前 Plus 账户是否有**独立 Secret 配置界面** — 未确认（Owner 人工确认） |
| Sites runtime → Preview 网络 | 已部署 Sites 运行时能否出网打到 Preview host — 未确认 |
| 真 readonly token 鉴权 + 任务读 | 真实 Bearer 经 Sites/`/v1/me` + `/v1/tasks` 读到 D1 任务 — 未确认 |

### 3.3 路径决策（锁定 · 本轮不变）

| 路径 | 决策 |
|------|------|
| Business | **延期（deferred）** |
| Custom GPT / Actions | **abandoned** |
| Worker / D1 / scopes / 生产 `kanban.muki.work` | **硬冻结** — B2.0 文档与适配层侧工作不得改这些 |

详细安全白名单、禁止 redirect、真数据交叉核对见 `docs/gate-b2-sites-credentials.md`。

---

## 4. 路径决策（锁定）

| 路径 | 决策 | 说明 |
|------|------|------|
| **Sites + Personal MCP Plugin（Plus）** | **主路径** | B1 已 PASS；B2.0 起接 Preview 只读 API（进行中） |
| ChatGPT Business / Enterprise | **暂缓 / deferred** | 用户明确暂不考虑升级 |
| Custom GPT + Actions（`/v1/openapi.readonly.json`） | **废弃 / abandoned** | 02D 曾交付只读 OpenAPI 与本地 D1–D4；战略上不再推进 Actions 客户端验收（原 D5） |
| 经典 Plugins 目录 | **不做** | 与 Sites/Plugin + MCP 方向不一致 |
| 直连 Worker `/mcp`（无 Sites 适配层） | **可选备援** | Cursor/Codex 主用；ChatGPT 侧优先 Sites 托管 Plugin |

历史 Actions 说明文件 `workers/waterfall-api/chatgpt-actions.example.md` **仅作归档对照**，不代表现行集成路径。

---

## 5. 与 Phase 02D 的关系

- 02D 已交付：Preview Worker 只读 REST OpenAPI、`readonly` scope 模板、MCP `tools/list` 对 readonly 过滤、本地 verify（见 `docs/PHASE-02D-ACCEPTANCE.md`）。
- 02D **D5**（真实 ChatGPT Actions 客户端）在 agent 环境曾标 **BLOCKED**；现以 **Sites Personal Plugin** 替代 Actions 作为 ChatGPT 客户端路径。
- B1 验证的是 **ChatGPT ↔ Sites Plugin ↔ MCP 工具发现/调用**，**不是** Plugin ↔ Waterfall Preview API。
- 当前闸门：**Gate B2.0（IN PROGRESS）** — 在不扩大 scopes、不开放写权限、不重建数据库的前提下，用现有 Preview 只读凭证把 Sites 适配层接到真实 API。详见 `docs/gate-b2-sites-credentials.md`。

---

## 6. Gate 定义（Integration 闸门）

| Gate | 目标 | 状态 |
|------|------|------|
| **B1** | Plus + Sites 私有 Plugin：普通对话可真实调用 MCP tool | **PASS**（2026-12-12） |
| **B2.0** | Sites 能力确认 + Preview 连通性 + 只读安全契约就绪；真 API 适配进行中 | **IN PROGRESS**（2026-12-12） |
| **B2 PASS** | Sites 适配层 + Preview **只读** Waterfall API（无 mock）+ 真数据交叉核对 | **未达成** |
| **B3+** | 完整 Integration（多工具、稳定凭证轮换、失败演练、文档化运维等） | **未开始**；**不得**因 B1 或 B2.0 宣称完成 |

---

## 7. 角色分工（锁定）

| 角色 | 职责 |
|------|------|
| **ChatGPT Work（Sites）** | 实施 Sites 适配层（server-only secret、精确 endpoint 白名单、只读 MCP、部署） |
| **普通 ChatGPT 对话** | 独立调用验收（真实 tool 调用 + 与 Preview 实数据交叉核对） |
| **Cursor 项目智能体** | 维护整体 Integration 状态与验收记录（本仓 `docs/`） |

细节与暂停条件见 `docs/gate-b2-sites-credentials.md` §0.1–§0.2。

---

## 8. 安全与范围边界（持续有效）

- 不把 token 写入 Git、聊天、OpenAPI 示例或 Site 前端源码。
- GPT / Sites 侧默认仅 `readonly`：`tasks:read` · `evidence:read` · `handoff:read`。
- 禁止扩大 GPT scopes；禁止 Sites 适配层暴露 claim / update / evidence:write / handoff:write / approvals。
- 出站仅 **精确** 白名单 Preview host + 只读路径（禁止宽泛前缀匹配）；**禁止跟随跨 host 的 3xx redirect**；固定 base URL。
- **无真正 server-only secret → 暂停接入**真 API。
- Sites 输出须与 Owner Console / 直接 REST 对 Preview **实际存在**任务的 id/title/status **交叉核对一致**。
- 负向测试优先复用**已有鉴权测试记录或隔离测试数据**，避免误修改真实任务。
- 不重建 D1；不改 `kanban.muki.work`（v2.5）；不升级付费计划作为本路径前置；**不改 Worker**。

---

## 9. 文档出处说明

本文件在主仓 `docs/` **新建并持续更新**。检索时未在本仓库历史、Portfolio Agent Store 或其他路径发现既有 `chatgpt-integration-reassessment.md`；若他处曾有草稿，以本仓本文件为 SoT。
