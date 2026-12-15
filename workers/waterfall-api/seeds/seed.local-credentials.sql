-- LOCAL ONLY fixture agent credentials. Never apply to remote D1.
-- Plaintext tokens (local verify scripts only):
--   wf_agent_cursor_01b_local
--   wf_agent_codex_01b_local
--   wf_agent_gpt_readonly_01b_local

INSERT INTO agent_credentials (id, owner_id, name, token_hash, scopes_json, revoked_at, last_used_at, created_at) VALUES
  -- Stage B pilot: only Cursor executor gets actions:suggest (not Codex / GPT).
  ('agent_cursor', 'user_owner', 'Cursor Worker',
   '4f79befbf97e04db9df5235157729ee6efe5912f0a5d4d314c9b08a758a664c7',
   '["tasks:read","tasks:claim","tasks:update","evidence:write","handoff:write","approvals:request","actions:suggest"]',
   NULL, NULL, '2026-12-11T00:00:00.000Z'),
  ('agent_codex', 'user_owner', 'Codex Worker',
   '0c72b2db24d92e577040281507bb44eb11afd917e19217093a19ad0fd2a38963',
   '["tasks:read","tasks:claim","tasks:update","evidence:write","handoff:write","approvals:request"]',
   NULL, NULL, '2026-12-11T00:00:00.000Z'),
  ('agent_gpt', 'user_owner', 'GPT Read-only',
   'cc8aec022d540479a3a4ec971161e2719dd362a311be4c80a3293b517fb0a726',
   '["tasks:read","evidence:read","handoff:read"]',
   NULL, NULL, '2026-12-11T00:00:00.000Z');
