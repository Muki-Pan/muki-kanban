# Waterfall 3.0 · Phase 02 Roadmap（02A–02D）

**Status:** **APPROVED**（§6 已锁定；仅启动 02A 实施）  
**Basis:** PR #2 / `docs/CONNECTIVITY-SPIKE.md` · PR #3 / `docs/PHASE-01B-ACCEPTANCE.md`  
**SoT:** Cloudflare Workers + D1（Preview：`waterfall-v3-preview`）  
**Constraint:** 不改 v2.5 / `kanban.muki.work`；不升级付费；不建完整 Dashboard；**不扩大 GPT scopes**

---

## 0. 背景与强制前提

| 事实 | 含义 |
|------|------|
| 旧 live Agent Token 明文未备份 | 视为**不可恢复**；02A 必须撤销旧 live rows 并重新签发 |
| D1 仅存 `token_hash` | 正确；轮换后旧明文永久失效 |
| Access 已绑 `/owner` 路径 | Owner Console / 凭证 API 必须以 **Access JWT owner** 为唯一生产管理入口 |
| `OWNER_DEV_TOKEN` | 仅本地/bootstrap；生产管理面验收以 Access 为准，dev token 不得作为唯一路径 |
| 已有能力 | `POST /v1/credentials/:id/revoke`（owner）；**缺** list / mint / rotate |

### Phase 02 总目标

把 01B 的「可调用 API」推进为「Owner 可安全管凭证 + Agent 可稳定接入」的最小闭环，为后续 MCP / GPT 只读桥铺路——**仍是 Agent-first 基础设施，不是项目管理 SaaS UI**。

---

## 1. 阶段总览

| 子阶段 | 名称 | 一句话 | 依赖 | 开发范围 |
|--------|------|--------|------|----------|
| **02A** | Agent Credential Management | Owner 签发/列表/轮换/撤销；旧 live 作废重签 | Access Owner；01B API | **优先** · 最小 Owner Console 凭证模块 |
| **02B** | Remote MCP 接入面 | Worker `/mcp` 薄适配同一 REST SoT；Cursor/Codex 可挂 | 02A 新凭证 | MCP ≤7 tools；stdio 可选保留 |
| **02C** | Agent Loop 硬化 | claim/lease/renew、evidence、handoff、approval 在真实 Agent 会话可跑通 | 02A + 02B | 无完整看板；补齐错误契约与验收脚本 |
| **02D** | GPT 只读桥 | OpenAPI / 只读 MCP；规划与审查不执行高危写 | 02A 只读 token | **不**授予 `tasks:claim|update` 等写 scopes |

**明确不做（全 Phase 02）：** 完整 Dashboard、Kanban UI 重做、Issues 双向同步实现、Supabase、生产切流、付费计划、扩大 GPT 权限、把密钥写入 Git/日志/聊天。

---

## 2. Phase 02A · Agent Credential Management（优先）

### 2.1 目标

实现**最小 Owner Console 凭证管理模块**，使 Owner 在 Access 登录后即可：

1. **签发**新 Agent Credential（明文仅此次响应展示一次）  
2. **列表**全部凭证元数据（无明文、无 hash）  
3. **轮换**（revoke 旧 hash + 发新 token；同 id 或新 id — 见决策项）  
4. **撤销**  
5. **安全作废**当前不可恢复的旧 live credentials，并用新旧 token 做正负验证  

### 2.2 建议 API（Owner-only）

所有写路径：`actor.kind === 'owner'` **且** `auth === 'access_jwt'`（Preview 验收强制；本地可用 `owner_dev_token` 跑单测）。

| Method | Path | 行为 |
|--------|------|------|
| `GET` | `/v1/credentials` | 列表：`id, name, scopes, created_at, last_used_at, status`（`active` \| `revoked`） |
| `POST` | `/v1/credentials` | 签发：body `{ name, scopes[] }` → 返回元数据 + **`token` 一次**；D1 只写 hash |
| `POST` | `/v1/credentials/:id/rotate` | 轮换：旧 hash 失效；返回新 `token` 一次；保留 id/name 或按策略新建 |
| `POST` | `/v1/credentials/:id/revoke` | 已有；保持幂等语义（已撤销 → `409 already_revoked`） |

**响应禁令：** 列表/撤销/普通错误体**永不**含 plaintext 或 `token_hash`。  
**日志禁令：** Worker/`console`/verify 脚本不得打印完整 token；允许 `id` + 前缀截断（如 `wf_live_…` 仅用于本地 assert 布尔，仍不入库/不提交）。

### 2.3 Owner Console（最小，非 Dashboard）

挂在 Access 保护路径下，例如：

- `GET /owner` → 极简 HTML/静态页（或 Worker 内嵌单页）  
- 仅一个职责：**凭证管理**（表 + 签发表单 + 轮换/撤销按钮）  
- 签发成功弹层：**明文只显示一次** + 「已复制 / 我已保存到密码管理器」确认后关闭；刷新后不可再取  

UI 列表列：身份（name/id）、权限（scopes）、创建时间、最近使用、状态（active/revoked）。  
**不做：** 任务板、统计、项目切换、多页导航壳。

### 2.4 Scopes 策略（02A）

| 模板 | Scopes | 用途 |
|------|--------|------|
| `executor`（Cursor / Codex） | `tasks:read`, `tasks:claim`, `tasks:update`, `evidence:write`, `handoff:write`, `approvals:request` | 执行 Agent |
| `readonly`（GPT） | `tasks:read`, `evidence:read`, `handoff:read` | 只读；**02A–02D 不扩大** |
| 禁止默认授予 | `planning:write`, `review:write` | 仍为 reserved |

签发 API 应拒绝未知 scope；拒绝给 `readonly` 模板塞写权限（服务端校验）。

### 2.5 旧 live 作废与重签流程

1. Owner Access 登录 Console。  
2. `GET /v1/credentials` 确认存在 `agent_cursor_live` / `agent_codex_live` / `agent_gpt_live`（或等价 rows）。  
3. 对每个旧 live：**revoke**（或 rotate）。  
4. 按模板重新 **mint** 三个身份（名称可沿用；id 可沿用 rotate 或新 id — 见 §6）。  
5. Owner 将三次明文存入**密码管理器**（唯一合法保管处）。  
6. 验证：  
   - 旧明文（若仍持有片段）或已知已失效 token → `401 credential_revoked` / `unauthorized`  
   - 新 executor → `GET /v1/me` 200 + 正确 scopes；可 `claim` 冒烟  
   - 新 readonly → `GET /v1/me` 200；`POST .../claim` → `403 forbidden_scope`  

### 2.6 02A 验收标准

| # | 标准 | 证据形式 |
|---|------|----------|
| A1 | Owner（Access JWT）可 list / mint / rotate / revoke | 远程手工或受控 verify（**不含**明文落库） |
| A2 | Agent Bearer **不能**调用凭证写 API | 负向：`403 owner_only` |
| A3 | 未认证 / 坏 Access → 管理 API `401`；不 fail-open | 负向用例 |
| A4 | Mint/rotate 响应含一次性 `token`；随后 list 无 token/hash | 契约测试 |
| A5 | D1 `agent_credentials` 仅 hash；无 plaintext 列 | schema + SQL 抽检 |
| A6 | 旧 live 全部 `revoked`；新三身份 active | list 状态 |
| A7 | 新 executor 可认证；新 GPT 只读不可 claim | `/v1/me` + claim 负向 |
| A8 | 仓库/PR/CI 日志/聊天无完整密钥 | review checklist |
| A9 | `/owner` 在 Access 后可打开 Console；Agent `/v1/*` 仍直连 Bearer | 路径隔离回归 |
| A10 | 本地单测覆盖 mint/rotate/revoke/list + authz | `verify-local` 扩展 |

**02A Done 定义：** A1–A10 PASS；验收短文 `docs/PHASE-02A-ACCEPTANCE.md`；Owner 已自行保管新明文（Agent 不代存）。

---

## 3. Phase 02B · Remote MCP 接入面

### 3.1 目标

同一 Worker（或同 SoT）暴露远程 MCP（Streamable HTTP `/mcp`），工具为 REST 薄封装；Cursor/Codex 用 **02A 新 Bearer** 接入。

### 3.2 范围

- 工具集 **≤ 7**（建议对齐 spike：`list_tasks`, `get_task_context`, `claim_task`, `update_task`, `add_evidence`, `handoff`, `request_approval`）  
- Auth：MCP 请求携带 Agent Bearer；映射既有 authz  
- 可选保留 stdio adapter 指向 Preview REST（本地开发）  
- **不做：** 无鉴权公网写、Sites 实机安装、完整 OAuth 产品化（若 CF MCP OAuth 必需则单独立项评估）

### 3.3 02B 验收标准

| # | 标准 |
|---|------|
| B1 | `tools/list` 返回稳定工具名；与 OpenAPI 语义一致 |
| B2 | `tools/call` → 同一 D1 状态；双客户端 claim 互斥仍成立 |
| B3 | 无/错 token → MCP 层拒绝；revoked → 拒绝 |
| B4 | GPT readonly token 无法调用写工具 |
| B5 | 文档：`cursor-mcp` 配置示例（**占位** token，不写真实密钥） |

---

## 4. Phase 02C · Agent Loop 硬化

### 4.1 目标

在真实 Cursor/Codex 会话中跑通：领取 → 续租 → 证据 → 交接 →（高危）审批请求；补齐错误码与 lease 边界，**仍无完整任务 UI**。

### 4.2 范围

- claim / renew 过期与并发文档化 + 回归测试  
- `agentBrief` 预算与 requirements 保留回归  
- Owner 审批仍走现有 REST（Access）；Console **可**加「待审批」极简列表（可选，非看板）  
- 验证脚本：`verify:agent-loop` 打 Preview

### 4.3 02C 验收标准

| # | 标准 |
|---|------|
| C1 | 两 Agent 抢同一 Ready 任务：仅一胜；败者明确错误 |
| C2 | lease 过期后可被另一 Agent 合法 reclaim |
| C3 | high-risk / pending approval 阻止普通 status 推进 |
| C4 | handoff 写入后，另一 Agent `context`/`agentBrief` 可见摘要 |
| C5 | 全程无密钥泄漏；凭证仅来自 Owner 密码管理器注入环境 |

---

## 5. Phase 02D · GPT 只读桥

### 5.1 目标

让 GPT（或人类在 ChatGPT）用**只读**凭证消费任务上下文 / `agentBrief` / OpenAPI；**不**执行 claim 与高危写。

### 5.2 范围

- 维持 GPT scopes = `tasks:read` + `evidence:read` + `handoff:read`  
- OpenAPI stub 完善到可导入 Actions（短期）或只读 MCP（中期方向）  
- 文档说明：Sites+MCP 实机、Issues 镜子 → **Phase 03+**  
- **明确禁止：** 授予 `planning:write` / `review:write` / 任何写 task scope

### 5.3 02D 验收标准

| # | 标准 |
|---|------|
| D1 | 只读 token：`GET` context / list / me 成功 |
| D2 | 只读 token：一切写路径 `403 forbidden_scope` |
| D3 | OpenAPI 标明只读安全说明；无示例真实 token |
| D4 | 与 02A 权限矩阵一致；无 scope 漂移 |
| D5 | **至少一次真实 GPT 客户端接入验证**；平台能力不足则标 **BLOCKED**，不得以接口模拟冒充 |

---

## 6. 已锁定决策

| ID | 决策 |
|----|------|
| D-1 | 日常 rotate：**同 id 换 hash** |
| D-2 | `OWNER_DEV_TOKEN` **仅限本地**；远程管理面只允许 Access Owner（`auth === cloudflare_access`） |
| D-3 | Worker **内嵌单页** `/owner` |
| D-4 | 遗失的旧 live：**撤销后新建**（保留 revoked 行）；不复用旧 id |
| D-5 | 02B MCP：**先 Bearer** |
| D-6 | 02C：**允许**极简待审批列表 |

补充：凭证 API → `/owner/api/credentials*`；CSRF + `no-store`；reserved scopes 禁止签发；遗失旧 token 不虚报请求级 PASS。

---

## 7. 实施顺序

```
§6 锁定 → 仅 02A（本轮）→ 02B/02C/02D 另开
```

每子阶段：独立 PR · 独立验收短文 · 不提交 plaintext token。

---

## 8. 风险与缓解

| 风险 | 缓解 |
|------|------|
| `/v1` 未被 Access 覆盖 | 管理 API 仅 `/owner/api/*` |
| 远程误用 DEV token | Access 已配置时拒绝 `owner_dev_token` |
| CSRF / 缓存泄漏 | `X-Waterfall-Owner` + Origin；`Cache-Control: no-store` |
| 签发明文落临时 VM | Console 一次展示 + 密码管理器 |

---

## 9. 审阅结论

- [x] 批准 02A–02D 范围与边界  
- [x] §6 决策已锁定  
- [x] 启动 **仅 02A**  

**批准人 / 日期：** Muki · 2026-12-11

---

## 10. 后续相位建议（2026-12-12 · Gate B2 PASS · Desktop MCP PASS）

**当前：** Phase 02A–02D 代码闸门已交付；ChatGPT Sites 路径 **Gate B2 = PASS**（B1 / B2.0 / B2.1 Connector + 独立 REST 基线 + 交叉核对）。Cursor Desktop → Preview `/mcp` 只读 **PASS**。**仍 ≠** 完整 Integration（B3+）。

| 优先级 | 下一步 | 说明 |
|--------|--------|------|
| **P0（产品可见）** | **Dashboard UI MVP（只读状态板）** | 范围见 `docs/DASHBOARD-UI-SCOPE.md`；复用 v2.5 壳，列轴=D1 `status`；Access `/owner*`；不扩 scopes |
| **P1（下一闸门）** | **B3+ Integration** 规划：多工具稳定性、凭证轮换演练、失败面、文档化运维 | 不扩大 GPT scopes；不改 Worker/D1 除非契约 bug |
| **P1（Agent 侧）** | Cursor MCP 运维文档已有；可选 `SKILL.md`；Local claim/写验收后续 | 见 `docs/CURSOR-MCP-SETUP.md`；写路径不阻塞 Dashboard |
| **Deferred** | Business MCP、Issues 镜像、生产切流、写路径经 ChatGPT | 保持冻结 |

**明确不做（本轮）：** 宣称 Integration acceptance；扩大 GPT scopes；Actions 回归；重建 D1；改 `kanban.muki.work`。
