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
| POST | `/owner/api/credentials/reissue-lost` | D-4 revoke + new ids |
| — | `/v1/credentials*` | **410 moved** |

Auth: `actor.auth === cloudflare_access` when `ACCESS_*` set; local may use `owner_dev_token`.

Console: `GET /owner`. Templates: `executor` / `readonly`. Reserved scopes never granted.

## Remote

https://waterfall-v3-preview.ezelxixineight.workers.dev

Deploy same free Worker+D1. Reissue lost live via Access Console (not DEV token). Keep `kanban.muki.work` untouched.
