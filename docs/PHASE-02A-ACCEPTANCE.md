# Waterfall 3.0 · Phase 02A Acceptance — Agent Credential Management

**Status:** **PASS (local)** · **PASS (remote Preview deploy + live rotate)** · **HUMAN (password-manager storage for new live tokens; Access console login)**  
**Basis:** `docs/PHASE-02-ROADMAP.md` §2 · §6 defaults  
**Code:** `workers/waterfall-api/`  
**Preview:** https://waterfall-v3-preview.ezelxixineight.workers.dev  
**Console:** `/owner` (Cloudflare Access edge gate observed)  
**Evidence:** `results/verify-local.json` (38/38) · `results/verify-auth-jwt.json` (12/12) · `results/verify-remote-security.json` (10/10) · `results/verify-phase02a-remote.json` (13/13)

---

## Delivered

| Item | Status |
|------|--------|
| `GET/POST /v1/credentials` list + mint | **PASS** (local + remote Owner Bearer) |
| `POST /v1/credentials/:id/rotate` same-id hash rotate | **PASS** (local + remote `rotate:remote-live`) |
| `POST /v1/credentials/:id/revoke` | **PASS** (local) |
| Plaintext only in mint/rotate response; D1 hash-only | **PASS** |
| Scope templates `executor` / `readonly`; reject reserved + readonly+write | **PASS** |
| Minimal Owner Console at `GET /owner` | **PASS** (code); Preview edge returns Access login |
| Access JWT header **or** `CF_Authorization` cookie → owner | **PASS** (code); edge Access on `/owner` |
| Agent cannot manage credentials (`403 owner_only`) | **PASS** |
| GPT scopes **not** expanded | **PASS** |
| Secrets omitted from verify JSON / git / chat | **PASS** (checklist) |

---

## Acceptance matrix (roadmap A1–A10)

| # | Criterion | Result |
|---|-----------|--------|
| A1 | Owner list/mint/rotate/revoke | **PASS** local + remote Owner Bearer |
| A2 | Agent Bearer cannot write creds | **PASS** remote |
| A3 | Unauth → 401 | **PASS** |
| A4 | Mint/rotate one-time `token`; list has no token/hash | **PASS** |
| A5 | Schema hash-only | **PASS** (unchanged `0001_init.sql`) |
| A6 | Old live revoke + re-issue | **PASS** remote — old live tokens → 401; new issued |
| A7 | New executor auth; GPT readonly no claim | **PASS** remote |
| A8 | No secrets in repo/logs/chat | **PASS** |
| A9 | `/owner` console; `/v1/*` Agent Bearer intact | **PASS** — Access gates `/owner`; Agent `/v1` unblocked (junk Access JWT does not block Agent) |
| A10 | Local suite covers cred lifecycle | **PASS** — 38/38 |

---

## §6 defaults applied

| ID | Default used |
|----|----------------|
| D-1 | Rotate **same id**, new hash |
| D-2 | Preview still allows `OWNER_DEV_TOKEN` bootstrap; Access preferred for humans |
| D-3 | Worker-embedded `/owner` HTML |
| D-4 | Live ids (`agent_*_live`) rotated in place |
| D-5/D-6 | N/A for 02A |

---

## Remote deploy (token-capable session) — done

1. `npx wrangler deploy` → same Preview Worker+D1 (no new CF resources)  
2. `OWNER_DEV_TOKEN=… npm run rotate:remote-live` → rotated `agent_cursor_live` / `agent_codex_live` / `agent_gpt_live`  
3. One-time plaintext written only to gitignored `results/remote-agent-tokens.json`  
4. Confirmed: old plaintext → **401**; new executor `/v1/me` **200**; GPT claim → **403**; Access junk header does not block Agent Bearer  

---

## Human actions remaining

1. Copy new live agent tokens from gitignored `results/remote-agent-tokens.json` into a **password manager**, then delete the local file.  
2. Complete Access login UX for `/owner` (edge already shows Access sign-in); ensure Worker secrets `ACCESS_TEAM_DOMAIN` + `ACCESS_AUD` match the Access app if Owner JWT-in-Worker is required beyond edge gate.  
3. Keep `kanban.muki.work` / v2.5 untouched.

---

## Out of scope (confirmed)

Full Dashboard · GPT scope expansion · MCP (02B) · Issues sync
