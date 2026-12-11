# waterfall-api (Phase 01B)

Cloudflare Worker + D1 data foundation for Waterfall 3.0 preview.

## Local

```bash
cp .dev.vars.example .dev.vars   # set OWNER_DEV_TOKEN
npm install
npx wrangler d1 migrations apply waterfall-v3-preview --local -y
npx wrangler d1 execute waterfall-v3-preview --local --file=./seeds/seed.sql -y
npm run verify:local
# or: npm run dev  → http://127.0.0.1:8788/health
```

Fixture agent tokens (local only; DB stores SHA-256 hashes):

- `wf_agent_cursor_01b_local`
- `wf_agent_codex_01b_local`
- `wf_agent_gpt_readonly_01b_local` (read-only; reserved scopes `planning:write` / `review:write` not granted)

## Remote preview (requires your Cloudflare token)

```bash
export CLOUDFLARE_API_TOKEN=...   # Workers Scripts Edit + D1 Edit + Account read
npx wrangler d1 create waterfall-v3-preview
# paste database_id into wrangler.toml
npx wrangler d1 migrations apply waterfall-v3-preview --remote -y
npx wrangler d1 execute waterfall-v3-preview --remote --file=./seeds/seed.sql -y
npx wrangler secret put OWNER_DEV_TOKEN
npx wrangler deploy
```

Cloudflare Access (human): create Access app for `*.waterfall-v3-preview.workers.dev` (or custom preview host), then set secrets `ACCESS_TEAM_DOMAIN` + `ACCESS_AUD`.

Does **not** bind to `kanban.muki.work`.
