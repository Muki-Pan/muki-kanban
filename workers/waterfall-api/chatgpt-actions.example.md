# ChatGPT Actions · Waterfall GPT read-only (02D)

> **废弃路径（2026-12-12）：** Custom GPT / Actions **不再**作为 ChatGPT 集成主路径。  
> 现行路径：Plus + Sites Personal Plugin（Gate B1 PASS）。见 `docs/chatgpt-integration-reassessment.md`。  
> 下文仅保留只读 OpenAPI **契约对照**；请勿按 Actions 流程新接入。

Import **only** the readonly OpenAPI (no write operations):

```
https://waterfall-v3-preview.ezelxixineight.workers.dev/v1/openapi.readonly.json
```

Local:

```
http://127.0.0.1:8788/v1/openapi.readonly.json
```

## Auth

- Authentication type: **API Key** or **Bearer** (platform-dependent label)
- Header: `Authorization: Bearer <READONLY_TOKEN>`
- Token source: Owner Console → template **`readonly`** → password manager  
- **Never** commit or paste the token into this repo / chat

## Allowed operations（Sites readonly 白名单对照 · Actions 已废弃）

- `GET /health`
- `GET /v1/me`
- `GET /v1/tasks`
- `GET /v1/tasks/{taskId}`（REST 有；OpenAPI readonly 文档当前未列）
- `GET /v1/tasks/{taskId}/context`
- `GET /v1/openapi.readonly.json`

钉死 Preview base；**禁止 follow 3xx 到其他 host**。详见 `docs/gate-b2-sites-credentials.md`。

## Forbidden (must not appear in the imported schema)

Claim, renew, PATCH task, evidence write, handoff write, approvals, Owner credential APIs.

## Scope matrix (02A locked)

`tasks:read` · `evidence:read` · `handoff:read`
