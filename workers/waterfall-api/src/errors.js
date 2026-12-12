/**
 * Phase 02C — stable Agent Loop error codes (REST + MCP map to the same strings).
 * Clients should branch on `error`, not English message text.
 */
export const AGENT_LOOP_ERRORS = Object.freeze({
  task_not_found: { http: 404, meaning: 'Task id does not exist' },
  task_blocked: { http: 409, meaning: 'Task is blocked (often awaiting approval)' },
  task_done: { http: 409, meaning: 'Done tasks cannot be claimed' },
  already_claimed: {
    http: 409,
    meaning: 'Another agent holds an active lease; includes claimHolder / claimExpiresAt',
  },
  not_claim_holder: {
    http: 403,
    meaning: 'Caller is not the active claim holder (or lease expired)',
  },
  claim_expired: { http: 409, meaning: 'Holder tried to renew after lease expiry' },
  invalid_status: { http: 400, meaning: 'Unknown kanban status' },
  approval_lock_active: {
    http: 403,
    meaning: 'Pending approval or blocked task blocks status/priority/risk mutations',
  },
  high_risk_requires_human_approval: {
    http: 403,
    meaning: 'High-risk task status changes require an approved approval row',
  },
  approval_already_pending: { http: 409, meaning: 'Duplicate approval request' },
  approval_not_found: { http: 404, meaning: 'Unknown approval id' },
  already_decided: { http: 409, meaning: 'Approval already approved/rejected' },
  agent_cannot_approve: { http: 403, meaning: 'Only owner may decide approvals' },
  forbidden_scope: { http: 403, meaning: 'Bearer lacks required scope' },
  unauthorized: { http: 401, meaning: 'Missing/invalid credential' },
});

export const AGENT_LOOP_ERROR_CODES = Object.freeze(Object.keys(AGENT_LOOP_ERRORS));
