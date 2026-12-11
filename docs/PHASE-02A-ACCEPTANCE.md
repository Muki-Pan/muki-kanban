# Waterfall 3.0 · Phase 02A Acceptance — Agent Credential Management

**Status:** **PASS (local)** · **PENDING (remote Preview rotate — needs `CLOUDFLARE_API_TOKEN` / Owner bearer peer)**  
**Basis:** `docs/PHASE-02-ROADMAP.md` §2 · §6 defaults  
**Code:** `workers/waterfall-api/`  
**Preview:** https://waterfall-v3-preview.ezelxixineight.workers.dev  
**Console:** `/owner` (Access-protected path)

---

## Delivered

| Item | Status |
|------|--------|
| `GET/POST /v1/credentials` list + mint | **PASS** (local) |
| `POST /v1/credentials/:id/rotate` same-id hash rotate | **PASS** (local) |
| `POST /v1/credentials/:id/revoke` | **PASS** (local) |
| Plaintext only in mint/rotate response; D1 hash-only | **PASS** |
| Scope templates `executor` / `readonly`; reject reserved + readonly+write | **PASS** |
| Minimal Owner Console at `GET /owner` | **PASS** (local HTML) |
| Access JWT header **or** `CF_Authorization` cookie → owner | **PASS** (code) |
| Agent cannot manage credentials (`403 owner_only`) | **PASS** |
| GPT scopes **not** expanded | **PASS** |
| Secrets omitted from verify JSON / git / chat | **PASS** (checklist) |

---

## Acceptance matrix (roadmap A1–A10)

| # | Criterion | Result |
|---|-----------|--------|
| A1 | Owner list/mint/rotate/revoke | **PASS** local (`OWNER_DEV_TOKEN`); Access path ready for Preview |
| A2 | Agent Bearer cannot write creds | **PASS** |
| A3 | Unauth → 401 | **PASS** |
| A4 | Mint/rotate one-time `token`; list has no token/hash | **PASS** |
| A5 | Schema hash-only | **PASS** (unchanged `0001_init.sql`) |
| A6 | Old live revoke + re-issue | **PENDING** remote (`scripts/remote-rotate-live.mjs`) |
| A7 | New executor auth; GPT readonly no claim | **PASS** local; remote pending rotate |
| A8 | No secrets in repo/logs/chat | **PASS** |
| A9 | `/owner` console; `/v1/*` Agent Bearer intact | **PASS** local; Access bind human |
| A10 | Local suite covers cred lifecycle | **PASS** — see `results/verify-local.json` |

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

## Remote handoff (token-capable peer)

This authoring session **lacked** `CLOUDFLARE_API_TOKEN`. After merge/deploy:

1. `cd workers/waterfall-api && npx wrangler deploy`  
2. `OWNER_DEV_TOKEN=… npm run rotate:remote-live`  
   → rotates `agent_cursor_live` / `agent_codex_live` / `agent_gpt_live`  
   → writes gitignored `results/remote-agent-tokens.json` once  
3. Owner copies plaintext into a **password manager**, then deletes the file  
4. Confirm old plaintext → 401; new executor `/v1/me` 200; GPT claim → 403  
5. Optionally open Access-gated `https://…/owner` and list status  

---

## Out of scope (confirmed)

Full Dashboard · GPT scope expansion · MCP (02B) · Issues sync
