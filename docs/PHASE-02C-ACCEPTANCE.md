# Waterfall 3.0 · Phase 02C Acceptance — Agent Loop Hardening

**Status:** **PASS (local)** · Preview smoke from Cloud (health + MCP unauth); full remote claim mutex needs executor env tokens (peer/Owner)  
**Basis:** `docs/PHASE-02-ROADMAP.md` §4 · D-6 pending approvals list  
**Code:** `workers/waterfall-api/src/tasks.js` · `src/errors.js` · `GET /owner/api/approvals/pending` · `scripts/verify-agent-loop.mjs`  
**Evidence:** `workers/waterfall-api/results/verify-agent-loop.json`

---

## Delivered

| Item | Status |
|------|--------|
| Stable Agent Loop error catalog (`src/errors.js`) | **PASS** |
| Claim mutex + loser `already_claimed` / `not_claim_holder` | **PASS** |
| Lease expiry reclaim + renew | **PASS** |
| High-risk status requires approved approval; pending → `approval_lock_active` | **PASS** |
| Evidence + handoff → peer `agentBrief` (budget + requirements) | **PASS** |
| Owner pending approvals API + Console list (D-6, not a board) | **PASS** |
| `npm run verify:agent-loop` | **PASS** local |
| No plaintext tokens in results / docs | **PASS** |
| Desktop Cursor MCP | **Out of band** (CN → `workers.dev` network; not a 02C gate) |

---

## Acceptance matrix (C1–C5)

| # | Criterion | Result |
|---|-----------|--------|
| C1 | Two agents claim same Ready task → one winner; loser explicit error | **PASS** local (`already_claimed`) |
| C2 | Expired lease reclaimable by another agent; renew works for holder | **PASS** local |
| C3 | High-risk / pending approval blocks ordinary status advance | **PASS** local |
| C4 | Handoff visible in other agent's `agentBrief` / context | **PASS** local |
| C5 | No secret leakage; fixtures only in local seed / env injection | **PASS** |

---

## Error contract (branch on `error`)

See `workers/waterfall-api/src/errors.js` (`AGENT_LOOP_ERRORS`). Notable codes:

- `already_claimed` (409) · `not_claim_holder` (403) · `claim_expired` (409)
- `approval_lock_active` (403) · `high_risk_requires_human_approval` (403)
- `task_blocked` (409) · `agent_cannot_approve` (403)

---

## Human / peer

1. Deploy Preview Worker (no reseed of credentials): `npx wrangler deploy`  
2. Optional: set `WATERFALL_CURSOR_TOKEN` / `WATERFALL_CODEX_TOKEN` and re-run `verify:agent-loop` for remote claim checks  
3. Desktop MCP remains optional until custom domain or VPN reaches Preview  

---

## Out of scope

02D GPT real client · full dashboard · Sites · GPT scope expansion · desktop MCP green as merge gate
