# Waterfall 3.0 · Phase 01B Acceptance — Data Foundation

**Status:** **PASS (local D1)** · **PASS (remote D1 + Worker Preview)** · **BLOCKED (Access bind)**  
**Basis:** PR #2 / `docs/CONNECTIVITY-SPIKE.md`  
**Code:** `workers/waterfall-api/`  
**Local evidence:** `workers/waterfall-api/results/verify-local.json` (**21/21**)  
**Remote resources (independent free):** D1 `waterfall-v3-preview` · Worker `waterfall-v3-preview`

---

## Decisions applied

| Decision | Implementation |
|----------|----------------|
| Free independent D1 + Worker Preview | Project scaffolded as `waterfall-v3-preview`; does not touch `kanban.muki.work` |
| Human auth → Cloudflare Access first | JWT path via `Cf-Access-Jwt-Assertion` + JWKS when `ACCESS_TEAM_DOMAIN` / `ACCESS_AUD` set; local/preview owner via `OWNER_DEV_TOKEN` Worker secret |
| Agent credentials | SHA-256 hashed in D1; scopes; revoke endpoint; GPT seed read-only |
| GPT read-only now | scopes: `tasks:read`, `evidence:read`, `handoff:read` only |
| Future GPT writes | Reserved scopes documented: `planning:write`, `review:write` (not granted) |
| Sites / Issues | Deferred (Phase 02+) |

---

## Delivered

1. **D1 schema + migration** — `migrations/0001_init.sql` (tasks w/ `claim_expires_at`, credentials, evidence, handoffs, approvals, events).  
2. **Worker REST** — `/health`, `/v1/me`, tasks CRUD-ish, claim/renew, evidence, handoff, approvals, credential revoke, OpenAPI stub.  
3. **AuthZ in Worker** — owner vs agent scopes; revoked → 401.  
4. **Review fixes from 01A**  
   - Strict claim-holder for agent updates/evidence/handoff  
   - Approval lock blocks ordinary PATCH status/priority/blocked  
   - Claim lease + renew + expired reclaim (conditional `UPDATE`)  
   - `agentBrief` char budget + **requirements** always included  
5. **Local verification** on real **local D1** (not in-memory mock): concurrency, persistence, authz, revoke, approval gate.  
6. **Remote** — `wrangler d1 create` → migrate/seed → `wrangler deploy` on free Workers.dev preview (token injected in agent env).

---

## Verification matrix

| Check | Result |
|-------|--------|
| Local migrate + seed + Worker | PASS |
| Concurrent claim → single winner / 409 | PASS |
| Strict not_claim_holder on update | PASS |
| Evidence + handoff persistence in D1 | PASS |
| agentBrief ≤ 1800 chars w/ requirements | PASS |
| GPT read-only cannot claim | PASS (local + remote smoke) |
| Approval lock blocks PATCH | PASS |
| Agent cannot approve; owner can | PASS |
| Expired lease reclaim + renew | PASS |
| Credential revoke → 401 | PASS |
| Remote `wrangler d1 create` / migrate / seed | **PASS** — D1 `waterfall-v3-preview` (`0b3fecc9-…`) |
| Remote `wrangler deploy` | **PASS** — Worker `waterfall-v3-preview` |
| HTTPS Preview `/health` | **PASS** — `200` `{"status":"ok",…}` |
| Remote agent auth (seed GPT token list + claim) | **PASS** — list `200`; claim `403` `forbidden_scope` |
| Cloudflare Access app on preview host | **BLOCKED** — needs dashboard + secrets after Preview URL exists |
| Did not bind / mutate `kanban.muki.work` | **PASS** (Workers.dev only; no custom route) |

---

## Preview URL

**https://waterfall-v3-preview.ezelxixineight.workers.dev**

Smoke:

- `GET /health` → 200  
- `GET /v1/tasks` without auth → 401  
- `GET /v1/tasks` with seed GPT bearer → 200  
- `POST …/claim` with GPT bearer → 403 `forbidden_scope`

Owner secret `OWNER_DEV_TOKEN` is set on the Worker (value not stored in git). Rotate via `wrangler secret put OWNER_DEV_TOKEN` if needed.

---

## Human actions required (remaining)

1. **Create Cloudflare Access application** for `waterfall-v3-preview.ezelxixineight.workers.dev` (or `*.ezelxixineight.workers.dev` policy as preferred).  
2. Set Worker secrets `ACCESS_TEAM_DOMAIN` + `ACCESS_AUD` from that Access app; optionally rotate/remove reliance on `OWNER_DEV_TOKEN` for human paths once Access JWT works.  
3. Confirm free-plan D1/Workers usage remains within free limits (no paid upgrade).  
4. Do **not** attach this Worker to `kanban.muki.work` (v2.5 production stays untouched).

---

## Out of scope (kept)

- No v2.5 production code changes  
- No real history import  
- No full UI  
- No paid resources  
- No secrets in git (`.dev.vars` gitignored; DB stores hashes only)
