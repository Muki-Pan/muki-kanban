# Waterfall 3.0 · Phase 02D Acceptance — GPT Read-only Bridge

**Status:** **PASS (D1–D4 local)** · **D5 BLOCKED** (no real ChatGPT client in agent env)  
**Basis:** `docs/PHASE-02-ROADMAP.md` §5  
**Code:** `src/openapi-readonly.js` · `GET /v1/openapi.readonly.json` · MCP scope-filtered `tools/list` · `scripts/verify-gpt-readonly.mjs`  
**Evidence:** `workers/waterfall-api/results/verify-gpt-readonly.json`  
**Tracker:** WAT-13

---

## Delivered

| Item | Status |
|------|--------|
| Readonly OpenAPI for ChatGPT Actions | **PASS** |
| Scope template locked: `tasks:read`, `evidence:read`, `handoff:read` | **PASS** |
| Write paths → `403 forbidden_scope` for readonly | **PASS** |
| MCP `tools/list` filtered for readonly | **PASS** |
| No secret examples in OpenAPI / results | **PASS** |
| Real GPT / ChatGPT Actions client (D5) | **BLOCKED** |

---

## Acceptance matrix

| # | Criterion | Result |
|---|-----------|--------|
| D1 | Readonly token: GET me / list / context | **PASS** local |
| D2 | Readonly token: all write paths `forbidden_scope` | **PASS** local |
| D3 | OpenAPI read-only + security notes; no real tokens | **PASS** |
| D4 | Matches 02A `readonly` template; no scope drift | **PASS** |
| D5 | ≥1 real GPT client verification | **BLOCKED** |

### D5 BLOCKED (explicit)

This Cloud Agent **cannot** operate ChatGPT Custom GPT / Actions UI. Automated REST/MCP checks **do not** satisfy D5.

**Human unblock checklist**

1. Owner Console → mint/use **readonly** credential; store in password manager only.  
2. Custom GPT → Actions → import  
   `https://waterfall-v3-preview.ezelxixineight.workers.dev/v1/openapi.readonly.json`  
3. Auth: Bearer Authentication → paste readonly token (never into Git/chat).  
4. Ask GPT to list Ready tasks and fetch one `agentBrief`.  
5. Confirm claim/update are **not** available in Actions.  
6. Tell coordinator; optional: re-run `WATERFALL_GPT_CLIENT_EVIDENCE=pass npm run verify:gpt-readonly` after attestation.

---

## Out of scope / deferred

- Expanding GPT scopes · `planning:write` / `review:write`  
- Sites + MCP productization · Issues mirror → **Phase 03+**  
- Desktop Cursor MCP green (network) — still out of band  

---

## Peer

Deploy Preview after merge (no credential reseed). Expect `/health.phase === "02D"` and `/v1/openapi.readonly.json` live.
