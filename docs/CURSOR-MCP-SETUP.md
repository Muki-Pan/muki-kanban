# Cursor MCP setup (Waterfall Preview / local)

**Audience:** Muki on Cursor Desktop (day-2 friendly)  
**Not this guide:** ChatGPT Sites / Custom GPT Actions — those are browser connectors, not Cursor Settings MCP.  
**Scope:** config + connectivity only. No D1 schema, Business upgrade, or Actions restore.

---

## Which token?

| Goal | Credential | Env name (recommended) | Tools you get |
|------|------------|------------------------|---------------|
| Smoke / read-only | Preview `agent_gpt_02a_readonly` (password manager) | `WATERFALL_AGENT_TOKEN` or `WATERFALL_READONLY_TOKEN` | `list_tasks`, `get_task_context` |
| Write path (claim / update / evidence) | Preview executor `agent_cursor_02a` | `WATERFALL_AGENT_TOKEN` | all 7 MCP tools |
| Local wrangler only | Fixture `wf_agent_cursor_01b_local` (executor) or `wf_agent_gpt_readonly_01b_local` | `WATERFALL_AGENT_TOKEN` | same as above, against local D1 |

Never paste tokens into git, PR, or chat. Owner Console (`/owner`, Access) shows plaintext **once**.

---

## China connectivity (read first)

From a Mac in China, `*.workers.dev` (including Preview) often **hangs without VPN**.

**Recommended order:**

1. **Local wrangler** → `http://127.0.0.1:8788/mcp` (works offline from workers.dev)
2. **VPN** then Preview remote URL
3. **Custom domain** (later) pointing at the same Worker

Do **not** treat desktop remote MCP as proven until your Cursor machine gets a real tools list. Cloud-agent Preview smoke ≠ desktop reachability.

---

## A. Local wrangler (preferred)

In a terminal:

```bash
cd workers/waterfall-api
npm install
npm run migrate:local
npm run seed:local
npm run dev
# → http://127.0.0.1:8788
```

Optional local proof (no Cursor UI needed):

```bash
npm run verify:mcp
```

Set a shell env (restart Cursor after changing env if you use `${env:...}`):

```bash
# local fixture executor — write smoke
export WATERFALL_AGENT_TOKEN=wf_agent_cursor_01b_local
# or readonly smoke:
# export WATERFALL_AGENT_TOKEN=wf_agent_gpt_readonly_01b_local
```

---

## B. Exact Cursor Settings steps

This is **Cursor IDE**, not ChatGPT.

1. Open **Cursor** on your Mac.
2. Open MCP config (pick one):
   - **Settings** (gear / `Cmd+,`) → search **MCP** → **Edit in settings** / open `mcp.json`, **or**
   - Sidebar **Customize** → **MCP** → add / edit servers, **or**
   - Create/edit `~/.cursor/mcp.json` (all projects) or project `.cursor/mcp.json`.
3. Copy **one** server block from [`workers/waterfall-api/cursor-mcp.example.json`](../workers/waterfall-api/cursor-mcp.example.json).
   - Start with **`waterfall-local`** (URL `http://127.0.0.1:8788/mcp`).
   - Keep only one Waterfall server enabled at first.
4. Put the Bearer in env (`WATERFALL_AGENT_TOKEN`) referenced as `${env:WATERFALL_AGENT_TOKEN}`, **or** paste `Bearer <token>` only into your **private** `mcp.json` (never commit).
5. Save → **fully quit and reopen Cursor** so env + MCP reload.
6. In chat / Agent, confirm tools appear:
   - readonly → `list_tasks`, `get_task_context`
   - executor → those plus `claim_task`, `update_task`, `add_evidence`, `add_handoff`, `request_approval`
7. Ask: “用 list_tasks 列出 Ready 任务” and expand the tool call to verify a real response.

Debug: **Output** panel → **MCP Logs**.

---

## C. Preview remote (optional)

Only after local works, **and** you have VPN or a non-`workers.dev` URL:

- URL: `https://waterfall-v3-preview.ezelxixineight.workers.dev/mcp`
- Header: `Authorization: Bearer <agent_cursor_02a or readonly>`
- Example keys: `waterfall-preview-remote` / `waterfall-preview-stdio` in the example JSON

stdio adapter: `workers/waterfall-api/scripts/mcp-stdio.mjs` (same tools; needs Node + env).

---

## Smoke evidence (this repo / Cloud Agent)

| Check | Result | Auth used |
|-------|--------|-----------|
| `npm run verify:mcp` (local wrangler) | **PASS** 9/9 | local fixtures `wf_agent_cursor_01b_local` (+ peer tokens) |
| Preview `POST /mcp` `tools/list` | **PASS** → `list_tasks`, `get_task_context` | `WATERFALL_READONLY_TOKEN` → `agent_gpt_02a_readonly` |
| Preview `tools/call` `list_tasks(Ready)` | **PASS** → `task_impl_claim`, `task_lease_recovery` | same readonly |
| Preview `claim_task` | **PASS** denial → `forbidden_scope` / `tasks:claim` | same readonly |
| Desktop Cursor → Preview without VPN | **Not claimed** (CN hang risk) | — |

Write-path desktop with `agent_cursor_02a` is Owner’s password-manager step after connectivity works.

---

## Out of scope

- Expanding agent scopes · Business plan · restoring GPT Actions  
- Changing D1 / production `kanban.muki.work`  
- Claiming Integration complete
