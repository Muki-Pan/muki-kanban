-- Stage B — Owner Action suggestions (Inbox).
-- AuthZ remains in Worker; DB UNIQUE enforces suggestion_key idempotency.

CREATE TABLE owner_actions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  suggested_priority TEXT NOT NULL CHECK (suggested_priority IN ('high', 'medium', 'low')),
  resume_url TEXT,
  bucket TEXT NOT NULL CHECK (bucket IN ('inbox', 'focus', 'later', 'done')),
  user_order INTEGER NOT NULL DEFAULT 0,
  phase_id TEXT REFERENCES phases(id),
  agent_credential_id TEXT REFERENCES agent_credentials(id),
  agent_label TEXT,
  agent_platform TEXT,
  source_task_id TEXT REFERENCES tasks(id),
  suggestion_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  ended_at TEXT
);

CREATE INDEX idx_owner_actions_project ON owner_actions(project_id);
CREATE INDEX idx_owner_actions_bucket_order ON owner_actions(bucket, user_order);

-- Partial unique: only when suggestion_key is non-null (SQLite allows multiple NULLs).
CREATE UNIQUE INDEX idx_owner_actions_suggestion_key
  ON owner_actions(project_id, suggestion_key)
  WHERE suggestion_key IS NOT NULL;
