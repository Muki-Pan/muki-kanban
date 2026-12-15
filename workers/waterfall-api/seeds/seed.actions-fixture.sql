-- Stage B verify-actions only: second project for real cross-project association tests.
-- Safe for local isolated persist dirs. Do NOT apply to production D1.

INSERT INTO projects (id, owner_id, name, kind, created_at) VALUES
  ('proj_other', 'user_owner', 'Other Project (fixture)', 'rd', '2026-12-11T00:00:00.000Z');

INSERT INTO phases (id, project_id, name, sort_order, status, created_at) VALUES
  ('phase_other', 'proj_other', 'Other Phase', 1, 'active', '2026-12-11T00:00:00.000Z');

INSERT INTO tasks (
  id, project_id, phase_id, title, body, status, priority, blocked, blocked_reason,
  claim_holder, claim_version, claim_expires_at, risk, github_issue_id,
  acceptance_json, requirements_json, created_at, updated_at
) VALUES
  ('task_other_proj', 'proj_other', 'phase_other',
   'Cross-project fixture task',
   'Used only to prove phase/task must belong to target projectId.',
   'Ready', 'P2', 0, NULL, NULL, 0, NULL, 'normal', NULL,
   '[]', '[]',
   '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z');
