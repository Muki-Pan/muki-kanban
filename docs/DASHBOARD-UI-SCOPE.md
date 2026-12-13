# Dashboard UI · Scope（align）

**Status:** Scope locked for MVP implementation (no full UI build in this docs PR)  
**Date:** 2026-12-12 (Asia/Shanghai)  
**Basis:** Phase 00 audit `docs/WATERFALL-V3-AUDIT.md` · Preview SoT `workers/waterfall-api/` · Owner WAT-21  
**Canonical plan (Project store):** `plans/dashboard-ui.plan.md` · `docs/dashboard-ui-scope.md`

---

## Goal

Ship a **minimal Owner-visible readonly board** on Preview that reuses the **v2.5 visual shell** but maps columns to **D1 workflow status** (not v2.5 priority columns). Leave `kanban.muki.work` untouched.

---

## Field map (UI ← API)

| UI | `GET /v1/tasks` / D1 |
|----|----------------------|
| Column | `status`: `Backlog` · `Ready` · `In Progress` · `Review` · `Done` |
| Card title | `title` (v2.5 used `content`) |
| Priority | badge from `priority` (`P0`/`P1`/`P2` in seed) — **not** a column |
| Done | task sits in **Done** (v2.5 used `todo`/`done` inside a priority column) |
| Detail | `body`, `acceptance[]`, `requirements[]`, `blocked`(+reason), `risk`, `claimHolder`, `claimExpiresAt` |

Auth for MVP: Cloudflare Access Owner under `/owner*` calling `GET /v1/tasks` (Owner has `scopes: ['*']`). Do **not** embed Agent Bearer in the page.

---

## MVP in / out

**In:** Access-gated readonly five-column board + card detail; single Preview project (`proj_waterfall_v3`); v2.5 dark tokens.

**Out:** Live v2.5 changes; browser claim/write; Prompt board; multi-project SaaS; GPT scope expansion; Business upgrade; D1 rebuild.

---

## Acceptance (MVP)

| # | Criterion |
|---|-----------|
| A1 | Access required to open the board |
| A2 | Five columns match API `STATUSES` / MCP `list_tasks` enum |
| A3 | Ready shows seed tasks aligned with Gate B2 (`task_impl_claim`, `task_lease_recovery`) |
| A4 | Priority is a badge, not the column axis |
| A5 | Detail shows body + acceptance/requirements for a seed task |
| A6 | No Agent token in frontend; no write actions |
| A7 | Zero functional change to `kanban.muki.work` / root v2.5 app in the UI PR (or explicit empty diff) |
| A8 | No authz/scopes/D1 migration expansion |

---

## Recommended next implementation slice

Readonly status board + detail drawer on `/owner/board` (or Console Tasks tab). Write-path UI and `GET /v1/projects` are separate tasks.
