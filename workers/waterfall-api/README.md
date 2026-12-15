# waterfall-api (Phase 02D)

Cloudflare Worker + D1. Agent-first SoT: credentials (02A), MCP `/mcp` (02B), agent loop (02C), GPT read-only bridge (02D).

## Local

```bash
cp .dev.vars.example .dev.vars   # OWNER_DEV_TOKEN only — no ACCESS_* for local
npm install
npx wrangler d1 migrations apply waterfall-v3-preview --local -y
npx wrangler d1 execute waterfall-v3-preview --local --file=./seeds/seed.sql -y
npx wrangler d1 execute waterfall-v3-preview --local --file=./seeds/seed.local-credentials.sql -y
npm run verify:gpt-readonly
npm run verify:agent-loop
npm run verify:mcp
npm run verify:actions
npm run verify:local
```

## Owner Actions (Stage B · local / isolated Preview only)

| Method | Path | Auth | Notes |
|--------|------|------|-------|
| POST | `/v1/actions` | **Agent** Bearer + `actions:suggest` | Suggest → Inbox; DB idempotent on `suggestionKey`; Owner → `403 agent_only` |
| GET | `/owner/api/actions` | Owner (Access / local DEV) | Read actions + projects |
| GET | `/owner/api/dashboard` | Owner | Same payload as `/owner/api/actions` |

- Inbox `user_order` append uses **global** `MAX(user_order)` for `bucket=inbox` (multi-project safe).
- Resume URL: http(s) only; length ≤ 2048; no embedded credentials; rejects control/HTML-special chars. **Stage C must** escape untrusted title/reason/resumeUrl when rendering.
- `npm run verify:actions` uses temp `--persist-to` + `--env-file` (does not wipe `.wrangler/state` or overwrite `.dev.vars`).
- **CI distinction:** Pages/GitHub CI green ≠ Action backend acceptance; use `verify:actions`.

Pilot: only Cursor executor should hold `actions:suggest`. Default `executor` template does **not** include it. Do not apply Stage B credentials to production D1.

## GPT read-only (02D) → Sites path (B1+)

- Readonly OpenAPI (契约保留，Actions **废弃**): `GET /v1/openapi.readonly.json`  
- Actions 对照（勿新接）: `chatgpt-actions.example.md`  
- 路径再评估: `docs/chatgpt-integration-reassessment.md` · B2: `docs/gate-b2-sites-credentials.md`  
- Scopes (locked): `tasks:read`, `evidence:read`, `handoff:read`  
- MCP `tools/list` for readonly credentials → only `list_tasks`, `get_task_context`  
- Gate B1 (**PASS** 2026-12-12): Plus + Sites Personal Plugin 可真实调 MCP  
- Gate B2.0 (**PASS**): Sites server secrets / outbound HTTPS / Preview `/health` / 只读契约  
- Gate B2.1 Connector rev6 (**PASS**): 普通对话真 API `get_me` / `list_tasks` / `get_task_context`（无 mock）  
- Gate B2 正式 PASS: **PASS**（2026-12-12）— 独立 REST 基线 + REST↔Connector↔D1 交叉核对；Integration **未**通过（B3+）

## Agent loop (02C)

| Step | Method | Path |
|------|--------|------|
| Claim | POST | `/v1/tasks/:id/claim` |
| Renew | POST | `/v1/tasks/:id/claim/renew` |
| Evidence | POST | `/v1/tasks/:id/evidence` |
| Handoff | POST | `/v1/tasks/:id/handoff` |
| Request approval | POST | `/v1/tasks/:id/approvals` |
| Decide (owner) | POST | `/v1/approvals/:id/approve\|reject` |
| Pending list (owner) | GET | `/owner/api/approvals/pending` |

Error codes: `src/errors.js`. High-risk **status** changes need an **approved** approval; pending approvals lock status/priority/risk mutations (`approval_lock_active`).

## Owner credentials (02A)

| Method | Path | Notes |
|--------|------|-------|
| GET | `/owner/api/credentials` | Access path; metadata only |
| POST | `/owner/api/credentials` | mint; `X-Waterfall-Owner: 1`; token once; `no-store` |
| POST | `/owner/api/credentials/:id/rotate` | D-1 same id new hash |
| POST | `/owner/api/credentials/:id/revoke` | keep row |
| GET | `/owner/api/me` | Owner identity |
| — | `/v1/credentials*` | **410 moved** |

Auth: remote Owner = Access JWT + `OWNER_EMAIL_ALLOWLIST` only. `OWNER_DEV_TOKEN` only if `WATERFALL_ENV=local`.

Console: `GET /owner` — credentials + pending approvals (not a kanban).

## MCP (02B)

- Endpoint: `POST /mcp` (local `http://127.0.0.1:8788/mcp` or Preview `https://waterfall-v3-preview.ezelxixineight.workers.dev/mcp`) with `Authorization: Bearer <agent>`  
- Tools (7): `list_tasks`, `get_task_context`, `claim_task`, `update_task`, `add_evidence`, `add_handoff`, `request_approval`  
- Renew remains REST (`/claim/renew`) to stay within the 7-tool cap  
- Cursor: `cursor-mcp.example.json` + beginner guide [`docs/CURSOR-MCP-SETUP.md`](../../docs/CURSOR-MCP-SETUP.md)  
- **CN tip:** prefer local wrangler first; `*.workers.dev` often hangs without VPN. Do not assume desktop remote MCP works until you see tools load.  
- Tokens: Preview write = `agent_cursor_02a`; Preview/read smoke = `agent_gpt_02a_readonly`; local fixtures in `seeds/seed.local-credentials.sql` comments.

## Remote

https://waterfall-v3-preview.ezelxixineight.workers.dev

Deploy same free Worker+D1 (no credential reseed). Keep `kanban.muki.work` untouched. Access gates `/owner*` only; `/mcp` and `/v1/*` use Agent Bearer.
