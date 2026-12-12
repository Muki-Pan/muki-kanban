# Waterfall 3.0 · Phase 02B Acceptance — Remote MCP

**Status:** **PASS (local)** · **PENDING (Preview deploy — needs `CLOUDFLARE_API_TOKEN` peer)**  
**Basis:** `docs/PHASE-02-ROADMAP.md` §3 · D-5 Bearer first  
**Code:** `workers/waterfall-api/src/mcp.js` · `POST/GET /mcp`  
**Evidence:** `workers/waterfall-api/results/verify-mcp.json`

---

## Delivered

| Item | Status |
|------|--------|
| Streamable HTTP JSON MCP at `/mcp` | **PASS** local |
| Exactly 7 tools (spike-aligned) | **PASS** |
| Bearer → same D1 SoT / scopes as REST | **PASS** |
| Unauth / bad token → 401 | **PASS** |
| Concurrent claim via MCP → one winner | **PASS** |
| GPT readonly cannot `claim_task` | **PASS** |
| stdio adapter + `cursor-mcp.example.json` (placeholders) | **PASS** |
| No OAuth / no Sites / no GPT scope expansion | **PASS** (out of scope) |

---

## Acceptance matrix (B1–B5)

| # | Criterion | Result |
|---|-----------|--------|
| B1 | `tools/list` stable names | **PASS** local |
| B2 | `tools/call` → D1; claim mutex | **PASS** local |
| B3 | no/bad token rejected | **PASS** local |
| B4 | GPT readonly cannot write tools | **PASS** local |
| B5 | Cursor MCP example without real secrets | **PASS** |

---

## Human / peer

1. Deploy same Preview Worker (no reseed): `npx wrangler deploy`  
2. Cursor MCP: follow [`docs/CURSOR-MCP-SETUP.md`](./CURSOR-MCP-SETUP.md) — **local wrangler first** (CN → `workers.dev` hang); then Preview with executor `agent_cursor_02a` or readonly smoke (`agent_gpt_02a_readonly`) from password manager (`cursor-mcp.example.json`)  
3. Confirm Access still only gates `/owner*` — Agent `/mcp` stays Bearer-open  
4. Do not claim desktop remote MCP PASS without a tools-list screenshot from Muki’s Mac  

---

## Out of scope

02C Agent-loop harden · 02D GPT real client · OAuth · full dashboard
