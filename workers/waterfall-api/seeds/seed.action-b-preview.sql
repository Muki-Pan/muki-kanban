-- Minimal seed for isolated Stage B Preview (waterfall-action-b-preview ONLY).
-- Do NOT copy live credentials. Pilot credential is minted via Owner Console after Access.

INSERT INTO users (id, email, created_at) VALUES
  ('user_owner', 'owner@example.local', '2026-12-15T00:00:00.000Z');

INSERT INTO projects (id, owner_id, name, kind, created_at) VALUES
  ('proj_waterfall_v3', 'user_owner', 'Waterfall 3.0 Action B Preview', 'rd', '2026-12-15T00:00:00.000Z');

INSERT INTO phases (id, project_id, name, sort_order, status, created_at) VALUES
  ('phase_01b', 'proj_waterfall_v3', '01B Data Foundation', 1, 'active', '2026-12-15T00:00:00.000Z');

-- One Ready task so phase/sourceTask same-project checks have a valid target if needed.
INSERT INTO tasks (
  id, project_id, phase_id, title, body, status, priority, blocked, blocked_reason,
  claim_holder, claim_version, claim_expires_at, risk, github_issue_id,
  acceptance_json, requirements_json, created_at, updated_at
) VALUES
  ('task_action_b_seed', 'proj_waterfall_v3', 'phase_01b',
   'Action B preview seed task',
   'Minimal fixture for Stage B isolated Preview — not copied from live Connector DB.',
   'Ready', 'P2', 0, NULL, NULL, 0, NULL, 'normal', NULL,
   '[]', '[]',
   '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z');
