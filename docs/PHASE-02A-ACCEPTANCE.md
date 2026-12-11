# Waterfall 3.0 · Phase 02A Acceptance — Agent Credential Management

**Status:** **PASS (local)** · **BLOCKED (remote Access-Owner reissue — needs Muki Access login / Access JWT + deploy)**  
**Basis:** `docs/PHASE-02-ROADMAP.md` §6 **locked**  
**Code:** `workers/waterfall-api/`  
**Preview:** https://waterfall-v3-preview.ezelxixineight.workers.dev  
**Console / API:** `/owner` · `/owner/api/credentials*`（Access 路径对齐）  
**Evidence:** `results/verify-local.json` · `results/verify-auth-jwt.json` · `results/verify-cred-manager.json`

---

## §6 应用

| ID | 实现 |
|----|------|
| D-1 | `POST .../rotate` 同 id 条件 UPDATE 换 hash |
| D-2 | Access 已配置时仅 `auth === cloudflare_access`；`owner_dev_token` 仅本地 |
| D-3 | Worker 内嵌 `/owner` |
| D-4 | 遗失 live：revoke 保留行 + mint **新 id**（`id_retired_use_new_id`） |
| D-5/D-6 | 本阶段不实施（已记录） |

---

## 验收矩阵

| # | 标准 | 结果 |
|---|------|------|
| A1 | Owner list/mint/rotate/revoke | **PASS** 本地（`owner_dev_token`）；远程 Access Owner **BLOCKED**（本会话无 Access JWT / CF token） |
| A2 | Agent 不能管凭证 | **PASS** 本地 |
| A3 | 未认证 → 401；无 CSRF → 403 | **PASS** 本地 |
| A4 | mint/rotate 一次性 `token`；list 无 token/hash；`no-store` | **PASS** 本地 |
| A5 | D1 仅 hash | **PASS** |
| A6a | 撤销后 list 状态 = `revoked`（审计行保留） | **PASS** 本地 |
| A6b | **持有**旧明文再请求 → 401 | **PASS** 本地（rotate/revoke 后立即用旧 token 复测） |
| A6c | 远程遗失 live 的「旧明文请求」验证 | **BLOCKED** — 本会话不持有远程旧明文；**不**将历史 peer 结果计为本轮 PASS |
| A7 | 新 executor 可认证；GPT readonly 不可 claim | **PASS** 本地 |
| A8 | 无密钥入 git/日志/聊天 | **PASS** |
| A9 | `/owner` + `/owner/api/*`；`/v1/credentials` → 410；Agent `/v1/*` 仍 Bearer | **PASS** 本地；远程 Access 门闩需 Muki 在 Console 签发 |
| A10 | 本地套件 + `verify-cred-manager` | **PASS** |

---

## 远程说明（诚实）

上一轮 peer 曾用 `OWNER_DEV_TOKEN` 在 `/v1/credentials` 做同 id rotate。本轮按批准决策改为：

1. 管理面迁至 `/owner/api/*`  
2. 远程拒绝 DEV token（需 `cloudflare_access`）  
3. 遗失 live 改为 **revoke + 新 id**  

因此：**旧远程验收不能直接沿用为本轮 PASS**。重新部署 + Access Owner 签发前，远程标 **BLOCKED**。

---

## 需要 Muki 做的事

1. 合并/部署本 PR 后，用 Access 登录 `https://waterfall-v3-preview.ezelxixineight.workers.dev/owner`  
2. 在 Console 对 `agent_cursor_live` / `agent_codex_live` / `agent_gpt_live`：**撤销**，再签发新 id（如 `agent_*_02a`），明文存密码管理器  
3. 确认 Worker secrets `ACCESS_TEAM_DOMAIN` + `ACCESS_AUD` 已配置  
4. Access 应用 path 覆盖 `/owner*`（含 `/owner/api/*`）  
5. 若仍持有任何旧 live 明文：自行请求 `/v1/me` 应 401；**不要**把密钥贴到聊天  

---

## 本轮不做

02B MCP · 02C · 02D · 完整 Dashboard · 扩大 GPT scopes · 新付费资源
