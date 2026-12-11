# Waterfall 3.0 · Phase 01B Acceptance — Data Foundation

**Status:** **PASS (local D1)** · **BLOCKED (HTTPS Preview + Access bind)**  
**Basis:** PR #2 / `docs/CONNECTIVITY-SPIKE.md`  
**Code:** `workers/waterfall-api/`  
**Local evidence:** `workers/waterfall-api/results/verify-local.json` (**21/21**)

---

## Decisions applied

| Decision | Implementation |
|----------|----------------|
| Free independent D1 + Worker Preview | Project scaffolded as `waterfall-v3-preview`; does not touch `kanban.muki.work` |
| Human auth → Cloudflare Access first | JWT path via `Cf-Access-Jwt-Assertion` + JWKS when `ACCESS_TEAM_DOMAIN` / `ACCESS_AUD` set; local owner via `OWNER_DEV_TOKEN` |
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

---

## Verification matrix

| Check | Result |
|-------|--------|
| Local migrate + seed + Worker | PASS |
| Concurrent claim → single winner / 409 | PASS |
| Strict not_claim_holder on update | PASS |
| Evidence + handoff persistence in D1 | PASS |
| agentBrief ≤ 1800 chars w/ requirements | PASS |
| GPT read-only cannot claim | PASS |
| Approval lock blocks PATCH | PASS |
| Agent cannot approve; owner can | PASS |
| Expired lease reclaim + renew | PASS |
| Credential revoke → 401 | PASS |
| Remote `wrangler d1 create` / deploy | **BLOCKED** — no `CLOUDFLARE_API_TOKEN` in this environment (temporary account lacks `d1:write`) |
| Cloudflare Access app on preview host | **BLOCKED** — needs dashboard + secrets after Worker URL exists |
| HTTPS Preview URL | **BLOCKED** (depends on remote deploy) |

---

## Preview URL

**Not available yet.** Local only: `http://127.0.0.1:8788` via `npm run dev` in `workers/waterfall-api`.

---

## Human actions required (batched)

1. **Create API token** (Cloudflare dashboard → My Profile → API Tokens) with at least: Account · Workers Scripts · Edit, Account · D1 · Edit, Account · Account Settings · Read.  
2. **Provide token to this agent environment** as `CLOUDFLARE_API_TOKEN` (Cloud Agent / env secret — do not paste into chat or commit).  
3. After deploy succeeds, **create Cloudflare Access application** for the preview hostname; set Worker secrets `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`; optionally rotate away `OWNER_DEV_TOKEN` for public preview.  
4. Confirm free-plan D1/Workers usage remains within free limits (no paid upgrade).

Once (1)(2) are done, a follow-up can: `d1 create` → fill `database_id` → remote migrate/seed → `wrangler deploy` → record Preview URL in this doc.

---

## Out of scope (kept)

- No v2.5 production code changes  
- No real history import  
- No full UI  
- No paid resources  
- No secrets in git (`.dev.vars` gitignored; DB stores hashes only)
