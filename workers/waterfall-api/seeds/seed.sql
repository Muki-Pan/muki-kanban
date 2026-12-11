-- Fixture seed for local / preview verification (not production history).
-- Agent plaintext tokens live only in .dev.vars / verify scripts; DB stores hashes.

INSERT INTO users (id, email, created_at) VALUES
  ('user_owner', 'owner@example.local', '2026-12-11T00:00:00.000Z');

INSERT INTO projects (id, owner_id, name, kind, created_at) VALUES
  ('proj_waterfall_v3', 'user_owner', 'Waterfall 3.0 Preview', 'rd', '2026-12-11T00:00:00.000Z');

INSERT INTO phases (id, project_id, name, sort_order, status, created_at) VALUES
  ('phase_01b', 'proj_waterfall_v3', '01B Data Foundation', 1, 'active', '2026-12-11T00:00:00.000Z');

-- hashes of: wf_agent_cursor_01b_local / wf_agent_codex_01b_local / wf_agent_gpt_readonly_01b_local
INSERT INTO agent_credentials (id, owner_id, name, token_hash, scopes_json, revoked_at, last_used_at, created_at) VALUES
  ('agent_cursor', 'user_owner', 'Cursor Worker',
   '4f79befbf97e04db9df5235157729ee6efe5912f0a5d4d314c9b08a758a664c7',
   '["tasks:read","tasks:claim","tasks:update","evidence:write","handoff:write","approvals:request"]',
   NULL, NULL, '2026-12-11T00:00:00.000Z'),
  ('agent_codex', 'user_owner', 'Codex Worker',
   '0c72b2db24d92e577040281507bb44eb11afd917e19217093a19ad0fd2a38963',
   '["tasks:read","tasks:claim","tasks:update","evidence:write","handoff:write","approvals:request"]',
   NULL, NULL, '2026-12-11T00:00:00.000Z'),
  ('agent_gpt', 'user_owner', 'GPT Read-only',
   'cc8aec022d540479a3a4ec971161e2719dd362a311be4c80a3293b517fb0a726',
   '["tasks:read","evidence:read","handoff:read"]',
   NULL, NULL, '2026-12-11T00:00:00.000Z');

INSERT INTO tasks (
  id, project_id, phase_id, title, body, status, priority, blocked, blocked_reason,
  claim_holder, claim_version, claim_expires_at, risk, github_issue_id,
  acceptance_json, requirements_json, created_at, updated_at
) VALUES
  ('task_impl_claim', 'proj_waterfall_v3', 'phase_01b',
   'Atomic claim on D1',
   'Prove conditional UPDATE prevents double claim.',
   'Ready', 'P0', 0, NULL, NULL, 0, NULL, 'normal', NULL,
   '["second claim returns 409","claim lease recoverable after expiry"]',
   '["Use D1 conditional UPDATE","Do not allow update without active claim"]',
   '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z'),
  ('task_handoff_pack', 'proj_waterfall_v3', 'phase_01b',
   'Handoff + evidence persistence',
   'Persist handoff and evidence; second agent reads agentBrief.',
   'Backlog', 'P1', 0, NULL, NULL, 0, NULL, 'normal', NULL,
   '["handoff readable after restart of worker process (same D1)","evidence listed in brief"]',
   '["Release claim on handoff","Keep agentBrief under char budget with requirements"]',
   '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z'),
  ('task_risky_migrate', 'proj_waterfall_v3', 'phase_01b',
   'High-risk approval gate',
   'Agents request approval; cannot self-approve or bypass via PATCH.',
   'Review', 'P0', 0, NULL, NULL, 0, NULL, 'high', NULL,
   '["agent approve 403","PATCH status while pending 403","owner approve clears lock"]',
   '["Human-only approve","No status mutation under approval lock"]',
   '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z'),
  ('task_lease_recovery', 'proj_waterfall_v3', 'phase_01b',
   'Claim lease expiry recovery',
   'Expired claim can be taken by another agent.',
   'Ready', 'P2', 0, NULL, NULL, 0, NULL, 'normal', NULL,
   '["expired claim reclaimable"]',
   '["claim_expires_at enforced"]',
   '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z');
