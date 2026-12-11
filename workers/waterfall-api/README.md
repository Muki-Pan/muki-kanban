# waterfall-api (Phase 02A)

Cloudflare Worker + D1 for Waterfall 3.0 preview. Phase 02A adds Owner credential management.

## Local

```bash
cp .dev.vars.example .dev.vars   # set OWNER_DEV_TOKEN
npm install
npx wrangler d1 migrations apply waterfall-v3-preview --local -y
npx wrangler d1 execute waterfall-v3-preview --local --file=./seeds/seed.sql -y
npx wrangler d1 execute waterfall-v3-preview --local --file=./seeds/seed.local-credentials.sql -y
npm run verify:local
# or: npm run dev  → http://127.0.0.1:8788/health  and  /owner
```

Fixture agent tokens (local only; DB stores SHA-256 hashes):

- `wf_agent_cursor_01b_local`
- `wf_agent_codex_01b_local`
- `wf_agent_gpt_readonly_01b_local` (read-only; reserved scopes not granted)

## Owner credentials (02A)

| Method | Path | Who |
|--------|------|-----|
| GET | `/v1/credentials` | Owner |
| POST | `/v1/credentials` | Owner — body `{ name, template\|scopes, id? }` — returns `token` **once** |
| POST | `/v1/credentials/:id/rotate` | Owner — same id, new hash; `token` once |
| POST | `/v1/credentials/:id/revoke` | Owner |

Console: `GET /owner` (minimal; not a dashboard). Prefer Cloudflare Access; local bootstrap may use `sessionStorage.wf_owner_bearer`.

Templates: `executor` · `readonly` (GPT). Never grant `planning:write` / `review:write` by default.

## Remote preview

**https://waterfall-v3-preview.ezelxixineight.workers.dev**

```bash
npx wrangler deploy
# Rotate unrecoverable live agents (Owner bearer required; plaintext → gitignored file once):
OWNER_DEV_TOKEN=… npm run rotate:remote-live
```

Store rotated tokens in a password manager; do not commit `results/remote-agent-tokens.json`.

Access: protect `/owner` (and optionally credential APIs via cookie auth already supported). Secrets: `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `OWNER_DEV_TOKEN`.

Does **not** bind to `kanban.muki.work`.
