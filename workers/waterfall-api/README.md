# waterfall-api (Phase 02A)

Cloudflare Worker + D1. Phase 02A: Owner credential management under Access-aligned `/owner`.

## Local

```bash
cp .dev.vars.example .dev.vars   # OWNER_DEV_TOKEN only — no ACCESS_* for local
npm install
npx wrangler d1 migrations apply waterfall-v3-preview --local -y
npx wrangler d1 execute waterfall-v3-preview --local --file=./seeds/seed.sql -y
npx wrangler d1 execute waterfall-v3-preview --local --file=./seeds/seed.local-credentials.sql -y
npm run verify:cred-manager
npm run verify:local
```

## Owner credentials

| Method | Path | Notes |
|--------|------|-------|
| GET | `/owner/api/credentials` | Access path; metadata only |
| POST | `/owner/api/credentials` | mint; `X-Waterfall-Owner: 1`; token once; `no-store` |
| POST | `/owner/api/credentials/:id/rotate` | D-1 same id new hash |
| POST | `/owner/api/credentials/:id/revoke` | keep row |
| GET | `/owner/api/me` | Owner identity (Access path; not `/v1/me`) |
| — | `/v1/credentials*` | **410 moved** |

Auth: remote Owner = Access JWT + `OWNER_EMAIL_ALLOWLIST` only. `OWNER_DEV_TOKEN` only if `WATERFALL_ENV=local`.  
D-4: independent revoke then mint (no batch reissue).

Console: `GET /owner`. Templates: `executor` / `readonly`. Reserved scopes never granted.

## MCP (Phase 02B)

- Remote: `POST https://waterfall-v3-preview.ezelxixineight.workers.dev/mcp` with `Authorization: Bearer <agent>`  
- Tools (7): `list_tasks`, `get_task_context`, `claim_task`, `update_task`, `add_evidence`, `add_handoff`, `request_approval`  
- Local verify: `npm run verify:mcp`  
- Cursor example: `cursor-mcp.example.json` (placeholders only)  
- Optional stdio: `scripts/mcp-stdio.mjs` → same `/mcp`

## Remote

https://waterfall-v3-preview.ezelxixineight.workers.dev

Deploy same free Worker+D1 (no reseed). Keep `kanban.muki.work` untouched. Access gates `/owner*` only; `/mcp` and `/v1/*` use Agent Bearer.
