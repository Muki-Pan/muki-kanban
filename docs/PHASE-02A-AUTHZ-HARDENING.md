# Phase 02A Patch — AuthZ Hardening (post PR #5)

**Status:** **PASS (local)** · **BLOCKED (remote deploy — needs `CLOUDFLARE_API_TOKEN` + Muki `OWNER_EMAIL_ALLOWLIST`)**  
**Preview:** https://waterfall-v3-preview.ezelxixineight.workers.dev（保留 Access / D1，不 reseeds）

## Changes

| # | Requirement | Implementation |
|---|-------------|----------------|
| 1 | Remote never elevates via `OWNER_DEV_TOKEN` | Only when `WATERFALL_ENV=local\|dev\|development` |
| 2 | Access JWT Owner whitelist | `OWNER_EMAIL_ALLOWLIST` required; empty → deny |
| 3 | Console identity under Access path | `GET /owner/api/me` (not `/v1/me`) |
| 4 | No partial batch reissue | Removed `/owner/api/credentials/reissue-lost`; use revoke + mint |

## Local evidence

- `verify:cred-manager`
- `verify:auth-jwt`（含 allowlist）
- `verify:local`

## Muki 人工验收

1. 在 Worker Secrets 设置 `OWNER_EMAIL_ALLOWLIST=`你的登录邮箱  
2. 确认 **未** 设置 `WATERFALL_ENV=local`  
3. Access path 覆盖 `/owner*`（含 `/owner/api/*`）  
4. Access 登录 `/owner` → 页面用 `/owner/api/me` 显示身份  
5. 独立撤销旧 live，再独立签发新 id；明文只存密码管理器  
6. 用 DEV token 打远程管理 API 应失败（`unauthorized` / `access_owner_required`）
