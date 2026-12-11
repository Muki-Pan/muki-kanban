# Waterfall 3.0 · Phase 01B Acceptance — Data Foundation

**Status:** **PASS (local D1)** · **PASS (JWT fail-closed unit)** · **PASS (remote Preview host up)** · **BLOCKED (remote fixture revoke + redeploy — this session lacks `CLOUDFLARE_API_TOKEN`)** · **BLOCKED (Access bind)**  
**Basis:** PR #2 / `docs/CONNECTIVITY-SPIKE.md`  
**Code:** `workers/waterfall-api/`  
**Preview:** https://waterfall-v3-preview.ezelxixineight.workers.dev  
**Evidence:** `results/verify-local.json` (21/21) · `results/verify-auth-jwt.json` (12/12)

---

## P0 security (this update)

| Item | Status |
|------|--------|
| Access JWT fail-closed (sig + iss + aud + exp + identity; JWKS fail/no kid → deny) | **PASS** (unit) — `src/auth.js` |
| Fixture credentials removed from shared `seeds/seed.sql`; local-only `seed.local-credentials.sql` | **PASS** (code) |
| Remote revoke fixtures + random live credentials + redeploy | **BLOCKED** — agent VM has no `CLOUDFLARE_API_TOKEN` (secrets inject only at session start) |
| Negative remote security suite | Ready: `npm run verify:remote-security` (needs rotate first) |
| Access path vs Agent Bearer non-blocking | Designed: invalid Access JWT never grants owner; valid Agent Bearer still works |

---

## Auth path contract (Access ⨯ Agent)

1. If `Cf-Access-Jwt-Assertion` present **and** `ACCESS_TEAM_DOMAIN`+`ACCESS_AUD` set → verify fail-closed; success ⇒ owner.  
2. Failure / missing Access config → **do not** grant owner; continue to Bearer.  
3. Bearer: `OWNER_DEV_TOKEN` (owner) or agent token hash lookup.  
4. Therefore configuring Access does not disable Agent API; Agent API does not require Access.

---

## Verification matrix (cumulative)

| Check | Result |
|-------|--------|
| Local D1 suite | **PASS** 21/21 |
| JWT unit negatives (JWKS down, kid miss, bad iss/aud/exp/sig, no identity) | **PASS** 12/12 |
| Remote fixture tokens rejected after rotation | **PENDING** (blocked on token) |
| Remote live agent auth + GPT readonly | **PENDING** |
| Junk Access header does not block Agent Bearer | **PENDING** (scripted) |
| Cloudflare Access app bind | **BLOCKED** (human) |

---

## Human actions remaining

1. **Start a new Cloud Agent session** (so `CLOUDFLARE_API_TOKEN` injects), then ask it to run on PR #3:  
   `cd workers/waterfall-api && npm run rotate:remote && npm run deploy && npm run verify:remote-security`  
   Retrieve live tokens only from gitignored `results/remote-agent-tokens.json` (never commit).  
2. Confirm repo fixture tokens (`wf_agent_*_01b_local`) return **401** on Preview.  
3. **Then** create Cloudflare Access for `waterfall-v3-preview.ezelxixineight.workers.dev`; set Worker secrets `ACCESS_TEAM_DOMAIN` + `ACCESS_AUD`.  
4. Keep v2.5 / `kanban.muki.work` untouched.

---

## Out of scope (kept)

No v2.5 code changes · no history import · no full UI · no paid/extra CF resources · no secrets in git.
