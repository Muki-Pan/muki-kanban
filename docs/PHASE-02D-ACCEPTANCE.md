# Waterfall 3.0 · Phase 02D Acceptance — GPT Read-only Bridge

**Status:** **PASS (D1–D4 local)** · **D5（Actions 客户端）废弃 / abandoned** · ChatGPT 路径改由 **Sites Personal Plugin（Gate B1 PASS · B2.0 PASS · B2.1 Connector rev6 PASS · Gate B2 正式 PASS 未达成 / REST BLOCKED）**  
**Basis:** `docs/PHASE-02-ROADMAP.md` §5  
**Code:** `src/openapi-readonly.js` · `GET /v1/openapi.readonly.json` · MCP scope-filtered `tools/list` · `scripts/verify-gpt-readonly.mjs`  
**Evidence:** `workers/waterfall-api/results/verify-gpt-readonly.json`  
**Tracker:** WAT-13  
**路径再评估：** `docs/chatgpt-integration-reassessment.md` · Gate B2：`docs/gate-b2-sites-credentials.md`

---

## Delivered

| Item | Status |
|------|--------|
| Readonly OpenAPI for ChatGPT Actions | **PASS** |
| Scope template locked: `tasks:read`, `evidence:read`, `handoff:read` | **PASS** |
| Write paths → `403 forbidden_scope` for readonly | **PASS** |
| MCP `tools/list` filtered for readonly | **PASS** |
| No secret examples in OpenAPI / results | **PASS** |
| Real GPT / ChatGPT Actions client (D5) | **BLOCKED** |

---

## Acceptance matrix

| # | Criterion | Result |
|---|-----------|--------|
| D1 | Readonly token: GET me / list / context | **PASS** local |
| D2 | Readonly token: all write paths `forbidden_scope` | **PASS** local |
| D3 | OpenAPI read-only + security notes; no real tokens | **PASS** |
| D4 | Matches 02A `readonly` template; no scope drift | **PASS** |
| D5 | ≥1 real GPT client verification | **SUPERSEDED** — Custom GPT / Actions **废弃**；改以 Sites Plugin 验收 |

### D5 SUPERSEDED（Actions 废弃 · 2026-12-12）

原 D5 依赖 Custom GPT **Actions** 导入 OpenAPI。用户已验收 **Gate B1 = PASS**：ChatGPT Plus + Work/Sites **私有部署** Personal Connector Plugin，在普通对话中真实调用 MCP 工具（当时仍为 mock，**未**接 Preview API）。

- **不再**要求人类完成 Actions 导入清单；Actions 保持 **abandoned**。  
- ChatGPT 主路径 = Sites Personal Plugin（Plus）；Business **deferred**。  
- **B1 PASS ≠ 完整 Integration 验收**。B2.0 = **PASS**；B2.1 Connector rev6 MCP smoke = **PASS**；独立 D1 SoT 交叉核对 = **PASS**；**独立 REST 基线 = BLOCKED** → **Gate B2 正式 PASS 未达成**。详见 `docs/gate-b2-sites-credentials.md`。  
- 只读 OpenAPI（`/v1/openapi.readonly.json`）与 readonly scopes **仍保留**为 Worker 契约 / 对照，不作为 ChatGPT 客户端交付路径。  
- 只读安全既有证据：`workers/waterfall-api/results/verify-gpt-readonly.json`（write → `forbidden_scope`；MCP 仅 `list_tasks`/`get_task_context`）、`verify-remote-security.json`、`verify-mcp.json`。

---

## Out of scope / deferred

- Expanding GPT scopes · `planning:write` / `review:write`  
- Sites + MCP productization · Issues mirror → **Phase 03+**  
- Desktop Cursor MCP green (network) — still out of band  

---

## Peer

Deploy Preview after merge (no credential reseed). Expect `/health.phase === "02D"` and `/v1/openapi.readonly.json` live.
