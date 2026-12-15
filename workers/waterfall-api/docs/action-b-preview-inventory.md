# waterfall-action-b-preview · resource inventory

**Purpose:** Isolated Stage B Preview for Owner Action loop (**reuse for C/D later**; C not implemented yet).  
**Created:** 2026-12-15 (Asia/Shanghai)  
**Config:** `wrangler.action-b.toml`  
**Forbidden targets:** `waterfall-v3-preview` / D1 `0b3fecc9-8364-4dcc-9251-7dd1ce1c2b5a` / `kanban.muki.work`

| Resource | Value |
|---|---|
| Worker name | `waterfall-action-b-preview` |
| Worker URL | `https://waterfall-action-b-preview.ezelxixineight.workers.dev` |
| MCP URL | `https://waterfall-action-b-preview.ezelxixineight.workers.dev/mcp` |
| D1 name | `waterfall-action-b-preview` |
| D1 id | `52b035da-7ee8-4201-b4a9-c57162c276be` |
| Binding | `DB` |
| Migrations | `0001_init` + `0002_owner_actions` applied remote ✅ |
| Seed | `seeds/seed.action-b-preview.sql` (no credentials) |
| Pilot credential id | `agent_cursor_action_b` (**pending** Access mint) |
| Secrets | none yet — Owner must `secret put` ACCESS_* + allowlist |
| Deploy | `npx wrangler deploy -c wrangler.action-b.toml` |
| Migrate | `npx wrangler d1 migrations apply waterfall-action-b-preview --remote -y -c wrangler.action-b.toml` |
| Mint pilot | `npm run mint:action-b-pilot` (needs `CF_ACCESS_JWT`) |
| Remote accept | `npm run verify:action-b-preview` |

## Verify before every remote mutate

```bash
npx wrangler d1 info waterfall-action-b-preview -c wrangler.action-b.toml
# expect uuid 52b035da-7ee8-4201-b4a9-c57162c276be
# NEVER run --remote against waterfall-v3-preview for Action B work
```
